"""TradeCopierAPI for Python 3.10 and later. One file to read, and nothing but Python's own library.

    import tradecopierapi as tca

    with tca.TradeCopier() as api:                                # the key comes from the variable TCA_KEY
        order = api.place_order("acc_7PRE0ZB65WNC", type="market", side="buy", symbol="EURUSD", lots=0.1)
        print(order["ticket"])

An order is sent with an Idempotency-Key. When the line breaks, the same order goes out again with the same key, so it opens one trade and no second one.
There are three kinds of errors, and the difference is money:

    Problem           the API has said no, and nothing was done. `code` says why.
    NoAnswer          nothing was done either: the call never left this machine, or it only reads.
    OutcomeUnknown    it may have been done. settle() finds out. Never answer this one with a new order.

Everything a call takes and gives stands under https://tradecopierapi.com/docs/
"""
from __future__ import annotations

import hashlib
import hmac
import http.client
import io
import itertools
import json
import logging
import os
import platform
import random
import re
import socket
import ssl
import time
import uuid
from collections import deque
from collections.abc import Callable, Iterable, Iterator, Mapping
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal, cast
from urllib.parse import quote, urlencode, urlsplit

from .types import *  # noqa: F403  what the calls take and give, made from the API file

__version__ = "1.2.0"

ADDRESS = "https://api.tradecopierapi.com"
REPEATS = 3                          # so often a call is sent again, at most
PAUSES = (0.25, 1, 3)                # seconds before each of them, when the answer does not name its own
IDLE = 20                            # seconds an open connection may lie unused and still be taken again
IN_WORK = 40                         # seconds after which an order that has arrived stands in the order log: the broker has 30 of them to answer
KEPT = 23 * 3600                     # seconds in which the same key surely brings the same answer. The API forgets it after 24 hours
SILENCE = 40                         # seconds without a word after which a price stream counts as broken
LOG = logging.getLogger("tradecopierapi")
LEFT_OUT: Any = type("LeftOut", (), {"__repr__": lambda self: "LEFT_OUT"})()     # None is a value of its own: "hours": null takes the hours away
_NO_KEY: Any = object()              # this call takes no Idempotency-Key


# ================================================================ errors
class TradeCopierError(Exception):
    """All errors of this package. `request_id` helps support to find a call, `idempotency_key` names an order."""
    request_id: str | None = None
    idempotency_key: str | None = None


class Problem(TradeCopierError):
    """The API has said no: nothing was opened, changed or charged. Decide by `code`, the sentences can change.

    `body` holds the whole answer, also fields that are newer than this package. All codes: https://tradecopierapi.com/docs/errors/
    """

    def __init__(self, body: Mapping[str, Any], call: str = "", idempotency_key: str | None = None):
        super().__init__(body, call, idempotency_key)
        self.body, self.call, self.idempotency_key = body, call, idempotency_key
        self.status, self.code = int(body["status"]), str(body["code"])
        self.title, self.detail, self.request_id = body.get("title", ""), body.get("detail", ""), str(body["request_id"])
        self.field, self.retry_after, self.broker_code = body.get("field"), body.get("retry_after"), body.get("broker_code")

    def __str__(self) -> str:
        return f"{self.code} ({self.status}): {self.detail} [{self.request_id}]"


class NoAnswer(TradeCopierError):
    """No answer came, and nothing was done: the call never left this machine, or it only reads."""

    def __init__(self, call: str, why: str, idempotency_key: str | None = None):
        super().__init__(call, why, idempotency_key)
        self.call, self.why, self.idempotency_key = call, why, idempotency_key

    def __str__(self) -> str:
        return f"{self.call}: no answer, and nothing was done: {self.why}"


class OutcomeUnknown(TradeCopierError):
    """The call may have been done or not. Ask settle(), and do not send it with a new Idempotency-Key.

    `why` tells what happened, `problem` is the answer of the API when there was one, like order_unknown.
    """

    def __init__(self, request: _Request, why: str, problem: Problem | None = None):
        super().__init__(request, why, problem)
        self.request, self.why, self.problem = request, why, problem
        self.call, self.idempotency_key = request.call, request.key
        self.request_id = problem.request_id if problem else None

    def __str__(self) -> str:
        todo = (f"Ask settle(), or send it again with the same Idempotency-Key {self.request.key} and never with a new one." if self.request.key
                else "Look into the list of alerts before you send it again." if self.request.call == "receive_alert"
                else "It can be sent again, a second time changes nothing more.")
        return f"{self.call}: nobody knows whether it was done: {self.why}. {todo}" + (f" [{self.request_id}]" if self.request_id else "")


class SignatureWrong(TradeCopierError):
    """This call to your server did not come from us, or it is too old. Answer it with 400 and do nothing."""


# ================================================================ webhooks
def verify_webhook(headers: Mapping[str, str], body: bytes, secret: str, *, max_age: int = 300) -> Event:  # noqa: F405
    """Gives the event when the call to your server really came from us. Otherwise it raises SignatureWrong.

    `body` has to be the raw bytes as they arrived, before anybody has read them as JSON. `max_age` is in seconds.
    The same event can arrive twice: remember its `id`. https://tradecopierapi.com/docs/webhooks/#signature
    """
    if not isinstance(body, (bytes, bytearray, memoryview)):
        raise TypeError("body has to be the raw bytes of the request, not text or an object that was read from them")
    if not isinstance(secret, str) or not secret:
        raise ValueError("the secret of the webhook is missing")
    there = {str(name).lower().replace("_", "-").removeprefix("http-"): value for name, value in headers.items()}       # a WSGI server says HTTP_TCA_SIGNATURE
    stamp, signatures = there.get("tca-timestamp", ""), there.get("tca-signature", "")
    if not re.fullmatch(r"[0-9]{1,12}", stamp) or not signatures:
        raise SignatureWrong("the headers TCA-Timestamp and TCA-Signature are missing")
    own = "v1=" + hmac.new(secret.encode(), stamp.encode() + b"." + bytes(body), hashlib.sha256).hexdigest()
    # two of them stand there for 24 hours after a new secret was made
    if not any([hmac.compare_digest(own.encode(), one.strip().encode()) for one in signatures.split(",")]):
        raise SignatureWrong("the signature does not fit: another secret, or a body that was changed on the way")
    if abs(time.time() - int(stamp)) > max_age:
        raise SignatureWrong(f"the call is older than {max_age} seconds, or the clock of this machine is wrong")
    return json.loads(bytes(body))


# ================================================================ one connection
class _Hidden(str):
    """Text that no log and no tool for errors writes down by accident."""

    def __repr__(self) -> str:
        return "'(hidden)'"


class _Request:
    """One call, ready to be sent. It stays the same however often it goes out. `reads`: it changes nothing."""

    def __init__(self, call: str, method: str, path: str, body: bytes | None, key: str | None, reads: bool):
        self.call, self.method, self.path, self.body, self.key, self.reads = call, method, path, body, key, reads
        self.first = self.last = time.time()                      # when it was sent for the first and for the last time

    def __repr__(self) -> str:                                    # without body and path: a password or the code of a feed may stand there
        return f"<{self.call} {self.key or ''}>"


class _Broken(Exception):
    """The line broke or brought something that is no answer of the API. `sent`: the call may have arrived all the same."""

    def __init__(self, why: str, sent: bool):
        super().__init__(why, sent)
        self.why, self.sent = why, sent


class _Wire:
    """What http.client needs of a socket. All waiting ends at `until`, however slowly the bytes come."""

    def __init__(self, sock: socket.socket, until: float):
        self.sock, self.until, self.sent = sock, until, False

    def timed(self) -> socket.socket:
        left = self.until - time.monotonic()
        if left <= 0:
            raise TimeoutError("the time was over")
        self.sock.settimeout(left)
        return self.sock

    def sendall(self, data: bytes) -> None:
        wire = self.timed()
        self.sent = True                                          # from here on nobody can say that nothing has arrived
        wire.sendall(data)

    def makefile(self, *_: Any) -> io.BufferedReader:
        return io.BufferedReader(_Reader(self))

    def close(self) -> None:
        self.sock.close()


class _Reader(io.RawIOBase):
    def __init__(self, wire: _Wire):
        self.wire, self.file = wire, wire.sock.makefile("rb", buffering=0)

    def readable(self) -> bool:
        return True

    def readinto(self, room: Any) -> int | None:
        self.wire.timed()
        return self.file.readinto(room)

    def close(self) -> None:
        self.file.close()
        super().close()


class _Line(http.client.HTTPConnection):
    """One connection to the API, used by one call at a time."""
    auto_open = 0                                                 # never connects again behind our back

    def __init__(self, host: str, port: int, tls: ssl.SSLContext | None):
        self.default_port = 443 if tls else 80
        super().__init__(host, port)
        self.tls, self.process, self.since = tls, os.getpid(), 0.0
        self.wire: _Wire | None = None                            # http.client forgets its socket when the line breaks, and then nobody knew what was sent

    def open(self, until: float) -> None:
        fault: Exception = OSError("the address has no server")
        for family, kind, proto, _, place in socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM):
            sock = socket.socket(family, kind, proto)
            try:
                _Wire(sock, min(until, time.monotonic() + 5)).timed().connect(place)
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                if self.tls:
                    sock = self.tls.wrap_socket(_Wire(sock, until).timed(), server_hostname=self.host)
                self.sock = self.wire = _Wire(sock, until)
                return
            except OSError as e:
                sock.close()
                fault = e
            except BaseException:
                sock.close()
                raise
        raise fault

    def usable(self) -> bool:
        """Can it be used once more? Not when the other side has hung up meanwhile, and not in a copy of the process, where two would write at once."""
        if self.sock is None or self.process != os.getpid() or time.monotonic() - self.since > IDLE:
            return False
        try:
            self.wire.sock.settimeout(0)
            socket.socket.recv(self.wire.sock, 1, socket.MSG_PEEK)
            return False                                          # the end, or words nobody has asked for
        except BlockingIOError:
            return True
        except OSError:
            return False


def _text(value: Any) -> str:
    """A value as it stands in an address."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, datetime):
        if value.tzinfo is None:
            raise ValueError("a time needs its zone, for example datetime.now(timezone.utc)")
        return value.isoformat()
    return ",".join(map(_text, value)) if isinstance(value, (list, tuple, set)) else str(value)


def _part(name: str, value: Any) -> str:
    """One piece of the path. An id that got lost stops here and not at another address."""
    text = "" if value is None else str(value)
    if not text or set(text) <= {"."}:
        raise ValueError(f"{name} is empty")
    return quote(text, safe="")


def _json(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    raise TypeError(f"{type(value).__name__} cannot be written as JSON")


def _given(**fields: Any) -> dict[str, Any]:
    return {name: value for name, value in fields.items() if value is not LEFT_OUT}


def _own_key(given: Any) -> str:
    """The key of the caller, or a new one when there is none. An empty one is a mistake: its order must not go out with a new key."""
    if given is LEFT_OUT:
        return str(uuid.uuid4())
    if not isinstance(given, str):
        raise TypeError(f"idempotency_key has to be a text, not {type(given).__name__}. Leave it out to have one made")
    if not re.fullmatch(r"[\x21-\x7e]{1,64}", given):
        raise ValueError("idempotency_key has to have 1 to 64 letters, digits and signs, without spaces")
    return given


# ================================================================ the client
class TradeCopier:
    """All calls of the API. One client serves a whole program, threads included.

    key       your key. Without it the variable TCA_KEY counts
    mode      "test" or "live": what this program is written for. A key of the other mode is refused here, before anything is sent
    timeout   seconds one call may take at most, with every wait and every second try
    address   for a stand-in of the API on your own machine
    """

    def __init__(self, key: str = LEFT_OUT, *, mode: Literal["test", "live"] | None = None, timeout: float = 60, address: str = ADDRESS):
        key = os.environ.get("TCA_KEY", "") if key is LEFT_OUT else key
        kind = re.fullmatch(r"tca_(live|test|play)_[A-Za-z0-9]{20,}", key.strip()) if isinstance(key, str) else None
        if not kind:
            raise ValueError("this is no key: one begins with tca_test_ or tca_live_ and stands in the variable TCA_KEY or in the first argument")
        self.mode: Literal["test", "live"] = "live" if kind[1] == "live" else "test"
        if mode is not None and mode != self.mode:
            raise ValueError(f"this program wants a key for {mode} mode, and the key is for {self.mode} mode")
        at = urlsplit(address)
        here = at.hostname in ("localhost", "127.0.0.1", "::1")
        if at.scheme not in ("https", "http") or at.scheme == "http" and not here or not at.hostname or at.path not in ("", "/") or at.query or at.username:
            raise ValueError("address has to look like https://api.tradecopierapi.com, without anything behind it")
        self._host, self._port = at.hostname, at.port or (443 if at.scheme == "https" else 80)
        self._tls = ssl.create_default_context() if at.scheme == "https" else None
        self._timeout, self._free = timeout, deque[_Line]()
        self._headers = {"Authorization": _Hidden("Bearer " + kind[0]), "Accept": "application/json", "User-Agent": f"tradecopierapi-python/{__version__} Python/{platform.python_version()}"}

    def __repr__(self) -> str:
        return f"<TradeCopier {self.mode}>"

    def __enter__(self) -> TradeCopier:
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def close(self) -> None:
        """Hangs up the lines that lie ready. The client can be used again afterwards."""
        while self._free:
            self._free.pop().close()

    # ------------------------------------------------------------ sending once
    def _line(self, fresh: bool, until: float) -> _Line:
        """An open line. A call that must not go out twice gets a new one, because one that lay ready may be dead without anybody knowing."""
        while self._free and not fresh:
            try:
                line = self._free.pop()
            except IndexError:                                    # another thread was faster
                break
            if line.usable():
                line.wire.until, line.wire.sent = until, False
                return line
            line.close()
        line = _Line(self._host, self._port, self._tls)
        line.open(until)
        return line

    def _send(self, request: _Request, until: float) -> tuple[int, http.client.HTTPMessage, bytes]:
        """Sends it once and reads the whole answer."""
        request.last = time.time()
        headers = dict(self._headers)
        if request.body is not None:
            headers["Content-Type"] = "application/json"
        if request.key:
            headers["Idempotency-Key"] = request.key
        line = None
        try:
            line = self._line(not request.key and not request.reads, until)
            line.request(request.method, request.path, request.body, headers)
            answer = line.getresponse()
            data = answer.read()
        except (OSError, http.client.HTTPException) as e:
            sent = line is not None and line.wire is not None and line.wire.sent
            why = "no answer in time" if isinstance(e, TimeoutError) else f"{'the line broke' if sent else 'no connection'} ({str(e) or type(e).__name__})"
            if line:
                line.close()
            raise _Broken(why, sent) from e.with_traceback(None)      # its frames hold the headers, and the key among them
        except BaseException:                                     # Ctrl+C: nobody may read this answer later and take it for his own
            if line:
                line.close()
            raise
        if answer.will_close:
            line.close()
        else:
            self._back(line)
        return answer.status, answer.headers, data

    def _back(self, line: _Line) -> None:
        """Lays a line ready for the next call and hangs up those that nobody has taken for a while."""
        line.since = time.monotonic()
        self._free.append(line)
        try:
            while line.since - self._free[0].since > IDLE:
                self._free.popleft().close()
        except IndexError:                                        # another thread was faster
            pass

    def _try(self, request: _Request, until: float) -> tuple[Problem | None, Any]:
        """One try: a problem, or the answer. Whatever is neither counts as a broken line, because it is not from the API."""
        begin = time.monotonic()
        status, headers, data = self._send(request, until)
        LOG.debug("%s: %s in %.0f ms %s", request.call, status, (time.monotonic() - begin) * 1000, headers.get("X-Request-Id", ""))
        if status == 204:
            return None, None
        try:
            body = json.loads(data)
            if 200 <= status < 300 and isinstance(body, dict):
                return None, body
            return Problem(body | {"status": status}, request.call, request.key), None
        except (ValueError, KeyError, TypeError):
            raise _Broken(f"the answer {status} is cut off or not from the API", True) from None

    # ------------------------------------------------------------ sending until it is clear
    def _ask(self, request: _Request, timeout: float | None = None, doubt: bool = False) -> Any:
        """Sends a call, again when that is safe, and says honestly how it ended. `doubt`: an earlier try may have been done."""
        most = self._timeout if timeout is None else timeout
        until, repeats, again = time.monotonic() + most, 0, bool(request.key or request.reads)
        while True:
            problem, fault, wait = None, None, PAUSES[min(repeats, len(PAUSES) - 1)]
            try:
                problem, answer = self._try(request, min(until, time.monotonic() + most * 2 / 3) if again else until)
                if problem is None:
                    return answer
                why = str(problem)
            except _Broken as e:
                why, fault = e.why, e.__cause__ or e
                doubt = doubt or e.sent and not request.reads

            running = problem is not None and problem.code == "request_running"
            if problem is not None and not request.reads:
                if running:                                       # an earlier try is in work
                    doubt = True
                elif problem.status >= 500 and problem.status != 503:        # order_unknown, internal: the API does not know either
                    raise OutcomeUnknown(request, why, problem)
                elif problem.status not in (400, 401, 403, 429, 503):        # the API has looked for the key and found nothing: a clear no
                    doubt = False
            if problem is not None and (running or problem.status in (429, 503)):
                wait = problem.retry_after or wait
            elif problem is not None:
                wait = float("inf")                               # the same call would get the same answer
            wait *= random.uniform(1, 1.2)
            if not again or repeats == REPEATS and not running or time.monotonic() + wait >= until:
                if doubt:
                    raise OutcomeUnknown(request, why, problem) from fault
                raise problem or NoAnswer(request.call, why, request.key) from fault
            repeats += not running
            LOG.warning("%s: %s. Once more in %.1f s%s", request.call, why, wait, f" with the same Idempotency-Key {request.key}" if request.key else "")
            time.sleep(wait)

    def _do(self, call: str, method: str, path: str, *, query: Mapping[str, Any] | None = None, body: Any = LEFT_OUT, key: Any = _NO_KEY, reads: bool = False,
            timeout: float | None = None) -> Any:
        """Every call goes through here. `key`: what the caller has given, LEFT_OUT to have one made."""
        ask = urlencode({name: _text(value) for name, value in (query or {}).items()})
        text = None if body is LEFT_OUT else json.dumps(body, ensure_ascii=False, allow_nan=False, default=_json).encode()
        request = _Request(call, method, path + ("?" + ask if ask else ""), text, None if key is _NO_KEY else _own_key(key), reads)
        if request.key:
            LOG.info("%s: Idempotency-Key %s", call, request.key)
        return self._ask(request, timeout)

    def call(self, method: str, path: str, body: Any = LEFT_OUT, *, query: Mapping[str, Any] | None = None, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Any:
        """A call that has no method here yet, because it is newer than this package: api.call("POST", "/v1/routes", {...})."""
        method = method.upper()
        if not re.fullmatch(r"/[\x21-\x7e]*", path):
            raise ValueError("path has to begin with / and to hold no spaces")
        if method != "POST" and idempotency_key is not LEFT_OUT:
            raise ValueError("an Idempotency-Key counts for POST only")
        return self._do(f"{method} {path}", method, path, query=query, body=body, key=idempotency_key if method == "POST" else _NO_KEY, reads=method == "GET", timeout=timeout)

    # ------------------------------------------------------------ what became of it
    def settle(self, unknown: OutcomeUnknown, timeout: float = 90) -> Any:
        """Finds out what became of a call after OutcomeUnknown.

        It gives the answer when the call was done, and None when it never arrived: then you may send it anew, with a new Idempotency-Key.
        It raises Problem when it was refused, and OutcomeUnknown again when nobody knows after `timeout` seconds. For an order or a close it
        reads the order log and sends nothing that is not there, so no trade is opened late. An order that is missing in the log counts as
        "never arrived" 40 seconds after it was sent for the last time, because it can be on its way or at the broker until then.
        """
        request, until = unknown.request, time.monotonic() + timeout
        if not request.key:
            raise ValueError(f"{request.call} has no Idempotency-Key. Send it again, or look at what it should have changed")
        account = re.match(r"(/v1/accounts/[^/]+)/(?:orders|positions/[^/]+/close)$", request.path)
        for wait in itertools.chain((1, 2, 3, 4), itertools.repeat(5)):
            result = self._logged(account[1], request.key, unknown.request_id, until - time.monotonic()) if account else "done"
            if result == "not_found" or result == "" and time.time() - request.last >= IN_WORK:
                return None
            if result not in ("", "unknown"):
                if time.time() - request.first > KEPT:            # by now the same key would open a second trade
                    raise ValueError(f"{request.call} with the Idempotency-Key {request.key} is a day old, and the API has forgotten its answer. "
                                     + (f"The order log says: {result}. Look there." if account else "Look at what it should have changed."))
                try:
                    return self._ask(request, until - time.monotonic(), doubt=True)       # the same key brings the first answer
                except OutcomeUnknown:
                    pass
            if time.monotonic() + wait >= until:
                raise OutcomeUnknown(request, f"after {timeout:g} seconds it is still open. {unknown.why}", unknown.problem) from None
            time.sleep(wait)

    def _logged(self, account: str, key: str, request_id: str | None, left: float) -> str:
        """The word that stands in the order log of the account, empty when there is no line. When the log cannot be read, nothing is known."""
        try:
            lines = self._do("list_order_log", "GET", account + "/order-log", query={"limit": 200}, reads=True, timeout=left)["data"]
        except (Problem, NoAnswer):
            return "unknown"
        return next((x["result"] for x in lines if x.get("idempotency_key") == key or request_id and x["request_id"] == request_id), "")

    # ------------------------------------------------------------ lists and prices
    def each(self, call: Callable[..., Any], *args: Any, **ask: Any) -> Iterator[Any]:
        """Every entry of a list, page after page: for event in api.each(api.list_events, type="copy.refused"): ..."""
        ask = {"limit": 200} | ask
        while True:
            page = call(*args, **ask)
            yield from page["data"]
            if not page["next_cursor"]:
                return
            ask["cursor"] = page["next_cursor"]

    def stream_prices(self, account: str, symbols: str | Iterable[str]) -> Iterator[Price]:  # noqa: F405
        """Every new price of up to 20 symbols, for as long as you read. It connects again by itself. https://tradecopierapi.com/docs/price-stream/

        for price in api.stream_prices("acc_7PRE0ZB65WNC", ["EURUSD", "XAUUSD"]): ...
        """
        names = symbols if isinstance(symbols, str) else ",".join(symbols)
        path = f"/v1/accounts/{_part('account', account)}/prices?{urlencode({'symbols': names})}"
        wait = 1
        while True:
            line = None
            try:
                line = self._line(True, time.monotonic() + 10)
                line.request("GET", path, headers=self._headers | {"Accept": "text/event-stream"})
                answer = line.getresponse()
                if answer.status != 200:
                    raise Problem(json.loads(answer.read()) | {"status": answer.status}, "stream_prices")
                kind, text = "", b"\n"
                while text:
                    line.wire.until = time.monotonic() + SILENCE  # only the silence of the line counts, not the time you need for a price
                    text = answer.readline()
                    name, _, value = text.decode().rstrip("\r\n").partition(":")
                    if name == "event":
                        kind = value.strip()
                    elif name == "data" and kind == "price":
                        wait = 1
                        yield cast("Price", json.loads(value))    # noqa: F405
                why = "the stream has ended"
            except Problem as e:
                if e.status in (400, 401, 403, 404, 422):         # asking again changes nothing
                    raise
                why = str(e)
            except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError) as e:
                why = f"the line broke ({str(e) or type(e).__name__})"
            finally:
                if line:
                    line.close()
            LOG.info("stream_prices: %s. Connects again in %s s", why, wait)
            time.sleep(wait)
            wait = min(wait * 2, 60)

    # ================================================================ the calls, made from the API file by sdk/generate.py
    def get_me(self, *, timeout: float | None = None) -> Me:
        """Says which workspace a key belongs to, whether it works in test or live mode, and whether it may trade.

        https://tradecopierapi.com/docs/limits/#get-me
        """
        return self._do("get_me", "GET", "/v1/me", reads=True, timeout=timeout)

    def get_limits(self, *, timeout: float | None = None) -> WorkspaceLimits:
        """Shows how many requests this key has left in the running minute, how many accounts are connected and how many are possible.

        https://tradecopierapi.com/docs/limits/#get-limits
        """
        return self._do("get_limits", "GET", "/v1/limits", reads=True, timeout=timeout)

    def get_usage(self, *, days: int = LEFT_OUT, timeout: float | None = None) -> Usage:
        """Accounts, copies, refusals and requests of the last days, the oldest day first and today at the end.

        https://tradecopierapi.com/docs/limits/#get-usage
        """
        return self._do("get_usage", "GET", "/v1/usage", query=_given(days=days), reads=True, timeout=timeout)

    def get_billing(self, *, timeout: float | None = None) -> Billing:
        """Your balance, the price of each product at the number of accounts you have, the paid places and the charges of the next 30 days.

        https://tradecopierapi.com/docs/limits/#get-billing
        """
        return self._do("get_billing", "GET", "/v1/billing", reads=True, timeout=timeout)

    def stop_all(self, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> StopAll:
        """From now on no account of this mode opens anything new, neither a copy nor an order by API.

        https://tradecopierapi.com/docs/limits/#stop-all
        """
        return self._do("stop_all", "POST", "/v1/stop-all", key=idempotency_key, timeout=timeout)

    def start_all(self, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> StopAll:
        """Ends the stop for all accounts of this mode.

        https://tradecopierapi.com/docs/limits/#start-all
        """
        return self._do("start_all", "POST", "/v1/start-all", key=idempotency_key, timeout=timeout)

    def find_servers(self, *, platform: Literal["mt4", "mt5"] = LEFT_OUT, q: str = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT,
                     timeout: float | None = None) -> ServerPage:
        """Type a few letters of the server and get the exact names that hold them, those that begin with the letters first.

        https://tradecopierapi.com/docs/accounts/#find-servers
        """
        return self._do("find_servers", "GET", "/v1/servers", query=_given(platform=platform, q=q, limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def ask_for_server(self, *, platform: Literal["mt4", "mt5"], server: str, note: str = LEFT_OUT, idempotency_key: str = LEFT_OUT,
                       timeout: float | None = None) -> ServerRequest:
        """Sends us the name of a server that `GET /v1/servers` does not have.

        https://tradecopierapi.com/docs/accounts/#ask-for-server
        """
        return self._do("ask_for_server", "POST", "/v1/servers/request", body=_given(platform=platform, server=server, note=note),
                        key=idempotency_key, timeout=timeout)

    def check_prop_fund(self, *, server: str, kind: AccountKind = LEFT_OUT, timeout: float | None = None) -> PropFund:
        """Says whether a server belongs to a prop firm, before you connect anything.

        https://tradecopierapi.com/docs/accounts/#check-prop-fund
        """
        return self._do("check_prop_fund", "GET", "/v1/prop-fund", query=_given(server=server, kind=kind), reads=True, timeout=timeout)

    def ask_for_dedicated_ip(self, *, kind: AccountKind = LEFT_OUT, accounts: int = LEFT_OUT, server: str = LEFT_OUT, note: str = LEFT_OUT,
                             idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> DedicatedIp:
        """Sends us your wish for a server of your own with a dedicated IP address, on which HFT is supported.

        https://tradecopierapi.com/docs/accounts/#ask-for-dedicated-ip
        """
        return self._do("ask_for_dedicated_ip", "POST", "/v1/dedicated-ip", body=_given(kind=kind, accounts=accounts, server=server, note=note),
                        key=idempotency_key, timeout=timeout)

    def list_accounts(self, *, state: AccountState = LEFT_OUT, kind: AccountKind = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT,
                      timeout: float | None = None) -> AccountPage:
        """All accounts you have connected in this mode, the newest first.

        https://tradecopierapi.com/docs/accounts/#list-accounts
        """
        return self._do("list_accounts", "GET", "/v1/accounts", query=_given(state=state, kind=kind, limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def connect_account(self, *, platform: Literal["mt4", "mt5"], login: str, password: str, server: str,
                        password_type: Literal["trading", "investor"] = LEFT_OUT, label: str = LEFT_OUT, kind: AccountKind = LEFT_OUT,
                        source: Source = LEFT_OUT, rules: Rules = LEFT_OUT, shared_ip_ok: bool = LEFT_OUT, max_charge: str = LEFT_OUT,
                        idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Account:
        """Adds an own MT4 or MT5 account and starts its MetaTrader in the cloud.

        https://tradecopierapi.com/docs/accounts/#connect-account
        """
        return self._do("connect_account", "POST", "/v1/accounts",
                        body=_given(platform=platform, login=login, password=password, password_type=password_type, server=server, label=label, kind=kind, source=source, rules=rules, shared_ip_ok=shared_ip_ok, max_charge=max_charge),
                        key=idempotency_key, timeout=timeout)

    def get_account(self, account: str, *, timeout: float | None = None) -> Account:
        """One account with its state, its routes and its limits.

        https://tradecopierapi.com/docs/accounts/#get-account
        """
        return self._do("get_account", "GET", f"/v1/accounts/{_part('account', account)}", reads=True, timeout=timeout)

    def rename_account(self, account: str, *, label: str, timeout: float | None = None) -> Account:
        """Changes your own name for the account.

        https://tradecopierapi.com/docs/accounts/#rename-account
        """
        return self._do("rename_account", "PATCH", f"/v1/accounts/{_part('account', account)}", body=_given(label=label), timeout=timeout)

    def remove_account(self, account: str, *, timeout: float | None = None) -> None:
        """Ends all routes of the account, signs it out and deletes the stored password.

        https://tradecopierapi.com/docs/accounts/#remove-account
        """
        return self._do("remove_account", "DELETE", f"/v1/accounts/{_part('account', account)}", timeout=timeout)

    def set_password(self, account: str, *, password: str, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Account:
        """For an account whose password was changed at the broker or refused at the sign-in.

        https://tradecopierapi.com/docs/accounts/#set-password
        """
        return self._do("set_password", "POST", f"/v1/accounts/{_part('account', account)}/password", body=_given(password=password),
                        key=idempotency_key, timeout=timeout)

    def start_account(self, account: str, *, max_charge: str = LEFT_OUT, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Account:
        """Starts an account that you stopped, that was refused, or whose paid time has ended.

        https://tradecopierapi.com/docs/accounts/#start-account
        """
        return self._do("start_account", "POST", f"/v1/accounts/{_part('account', account)}/start", body=_given(max_charge=max_charge),
                        key=idempotency_key, timeout=timeout)

    def stop_account(self, account: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Account:
        """Shuts down the MetaTrader of this account.

        https://tradecopierapi.com/docs/accounts/#stop-account
        """
        return self._do("stop_account", "POST", f"/v1/accounts/{_part('account', account)}/stop", key=idempotency_key, timeout=timeout)

    def restart_account(self, account: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Account:
        """Ends the MetaTrader of this account and signs in again.

        https://tradecopierapi.com/docs/accounts/#restart-account
        """
        return self._do("restart_account", "POST", f"/v1/accounts/{_part('account', account)}/restart", key=idempotency_key, timeout=timeout)

    def replace_account(self, account: str, *, login: str, password: str, server: str, platform: Literal["mt4", "mt5"] = LEFT_OUT,
                        label: str = LEFT_OUT, shared_ip_ok: bool = LEFT_OUT, idempotency_key: str = LEFT_OUT,
                        timeout: float | None = None) -> Account:
        """Puts another MetaTrader account into the same place.

        https://tradecopierapi.com/docs/accounts/#replace-account
        """
        return self._do("replace_account", "POST", f"/v1/accounts/{_part('account', account)}/replace",
                        body=_given(platform=platform, login=login, password=password, server=server, label=label, shared_ip_ok=shared_ip_ok),
                        key=idempotency_key, timeout=timeout)

    def get_rules(self, account: str, *, timeout: float | None = None) -> Rules:
        """How an account of the kind `telegram` or `tradingview` trades: lots, stops, targets, limits, hours.

        https://tradecopierapi.com/docs/telegram/#get-rules
        """
        return self._do("get_rules", "GET", f"/v1/accounts/{_part('account', account)}/rules", reads=True, timeout=timeout)

    def set_rules(self, account: str, *, lots: Lots = LEFT_OUT, symbols: SymbolRules = LEFT_OUT, limits: RulesLimits = LEFT_OUT,
                  default_stop_pips: int = LEFT_OUT, default_target_pips: int = LEFT_OUT, stop_required: bool = LEFT_OUT,
                  target_required: bool = LEFT_OUT, targets: RulesTargets = LEFT_OUT,
                  entry_range: Literal["first", "middle", "second", "all"] = LEFT_OUT, break_even: RulesBreakEven = LEFT_OUT,
                  trailing: RulesTrailing = LEFT_OUT, hours: Hours | None = LEFT_OUT, words: RulesWords = LEFT_OUT,
                  timeout: float | None = None) -> Rules:
        """Replaces the whole set.

        https://tradecopierapi.com/docs/telegram/#set-rules
        """
        return self._do("set_rules", "PUT", f"/v1/accounts/{_part('account', account)}/rules",
                        body=_given(lots=lots, symbols=symbols, limits=limits, default_stop_pips=default_stop_pips, default_target_pips=default_target_pips, stop_required=stop_required, target_required=target_required, targets=targets, entry_range=entry_range, break_even=break_even, trailing=trailing, hours=hours, words=words),
                        timeout=timeout)

    def set_protection(self, account: str, *, daily_loss_percent: float = LEFT_OUT, total_loss_percent: float = LEFT_OUT,
                       then: Literal["tell", "stop_copying", "close_all"] = LEFT_OUT, timeout: float | None = None) -> Protection:
        """Stops an account when a day or the whole account has lost too much, whatever its routes say.

        https://tradecopierapi.com/docs/accounts/#set-protection
        """
        return self._do("set_protection", "PUT", f"/v1/accounts/{_part('account', account)}/protection",
                        body=_given(daily_loss_percent=daily_loss_percent, total_loss_percent=total_loss_percent, then=then), timeout=timeout)

    def get_balance(self, account: str, *, timeout: float | None = None) -> Balance:
        """Balance, equity and margin of the account at this moment, in its own currency.

        https://tradecopierapi.com/docs/accounts/#get-balance
        """
        return self._do("get_balance", "GET", f"/v1/accounts/{_part('account', account)}/balance", reads=True, timeout=timeout)

    def list_positions(self, account: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> PositionPage:
        """All trades that are open on this account, the newest first: copies, orders by API and trades you opened by hand.

        https://tradecopierapi.com/docs/accounts/#list-positions
        """
        return self._do("list_positions", "GET", f"/v1/accounts/{_part('account', account)}/positions", query=_given(limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def list_orders(self, account: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> PendingOrderPage:
        """Limit and stop orders that still wait for their price.

        https://tradecopierapi.com/docs/accounts/#list-orders
        """
        return self._do("list_orders", "GET", f"/v1/accounts/{_part('account', account)}/orders", query=_given(limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def place_order(self, account: str, *, type: Literal["market", "limit", "stop"], side: Literal["buy", "sell"], symbol: str, lots: float,
                    price: float = LEFT_OUT, stop: float = LEFT_OUT, target: float = LEFT_OUT, max_slippage_points: int = LEFT_OUT,
                    comment: str = LEFT_OUT, magic: int = LEFT_OUT, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> OrderResult:
        """Opens a trade at the market, or leaves a pending order at the broker.

        https://tradecopierapi.com/docs/orders/#place-order
        """
        return self._do("place_order", "POST", f"/v1/accounts/{_part('account', account)}/orders",
                        body=_given(type=type, side=side, symbol=symbol, lots=lots, price=price, stop=stop, target=target, max_slippage_points=max_slippage_points, comment=comment, magic=magic),
                        key=idempotency_key, timeout=timeout)

    def list_history(self, account: str, *, days: int = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT,
                     timeout: float | None = None) -> DealPage:
        """Deals of the last days, starting with the newest one.

        https://tradecopierapi.com/docs/accounts/#list-history
        """
        return self._do("list_history", "GET", f"/v1/accounts/{_part('account', account)}/history",
                        query=_given(days=days, limit=limit, cursor=cursor), reads=True, timeout=timeout)

    def get_log(self, account: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> LogLinePage:
        """What happened in the MetaTrader of this account, in plain sentences: sign-ins, opened and closed trades, refused orders.

        https://tradecopierapi.com/docs/accounts/#get-log
        """
        return self._do("get_log", "GET", f"/v1/accounts/{_part('account', account)}/log", query=_given(limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def list_symbols(self, account: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> SymbolPage:
        """All symbols of this broker under its own names, with digits, lot steps and the smallest distance for a stop.

        https://tradecopierapi.com/docs/price-stream/#list-symbols
        """
        return self._do("list_symbols", "GET", f"/v1/accounts/{_part('account', account)}/symbols", query=_given(limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def get_symbol(self, account: str, symbol: str, *, timeout: float | None = None) -> Symbol:
        """One symbol of this broker.

        https://tradecopierapi.com/docs/price-stream/#get-symbol
        """
        return self._do("get_symbol", "GET", f"/v1/accounts/{_part('account', account)}/symbols/{_part('symbol', symbol)}", reads=True,
                        timeout=timeout)

    def get_price(self, account: str, symbol: str, *, timeout: float | None = None) -> Price:
        """Bid and ask of one symbol at this moment.

        https://tradecopierapi.com/docs/price-stream/#get-price
        """
        return self._do("get_price", "GET", f"/v1/accounts/{_part('account', account)}/symbols/{_part('symbol', symbol)}/price", reads=True,
                        timeout=timeout)

    def list_candles(self, account: str, symbol: str, *, timeframe: Literal["M1", "M5", "M15", "M30", "H1", "H4", "D1"] = LEFT_OUT,
                     count: int = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> CandlePage:
        """Candles from now back in time, made from bid prices.

        https://tradecopierapi.com/docs/price-stream/#list-candles
        """
        return self._do("list_candles", "GET", f"/v1/accounts/{_part('account', account)}/symbols/{_part('symbol', symbol)}/candles",
                        query=_given(timeframe=timeframe, count=count, limit=limit, cursor=cursor), reads=True, timeout=timeout)

    def change_order(self, account: str, ticket: str, *, price: float = LEFT_OUT, stop: float = LEFT_OUT, target: float = LEFT_OUT,
                     timeout: float | None = None) -> OrderResult:
        """Moves the price, the stop or the target of an order that still waits.

        https://tradecopierapi.com/docs/orders/#change-order
        """
        return self._do("change_order", "PATCH", f"/v1/accounts/{_part('account', account)}/orders/{_part('ticket', ticket)}",
                        body=_given(price=price, stop=stop, target=target), timeout=timeout)

    def cancel_order(self, account: str, ticket: str, *, timeout: float | None = None) -> OrderResult:
        """Deletes an order that is not filled yet, and its pending copies with it.

        https://tradecopierapi.com/docs/orders/#cancel-order
        """
        return self._do("cancel_order", "DELETE", f"/v1/accounts/{_part('account', account)}/orders/{_part('ticket', ticket)}", timeout=timeout)

    def change_position(self, account: str, ticket: str, *, stop: float = LEFT_OUT, target: float = LEFT_OUT, stop_to_entry: bool = LEFT_OUT,
                        timeout: float | None = None) -> OrderResult:
        """Changes stop and target of an open trade, or moves the stop to the entry price.

        https://tradecopierapi.com/docs/orders/#change-position
        """
        return self._do("change_position", "PATCH", f"/v1/accounts/{_part('account', account)}/positions/{_part('ticket', ticket)}",
                        body=_given(stop=stop, target=target, stop_to_entry=stop_to_entry), timeout=timeout)

    def close_position(self, account: str, ticket: str, *, lots: float = LEFT_OUT, idempotency_key: str = LEFT_OUT,
                       timeout: float | None = None) -> OrderResult:
        """Closes an open trade at the market, all of it or a part.

        https://tradecopierapi.com/docs/orders/#close-position
        """
        return self._do("close_position", "POST", f"/v1/accounts/{_part('account', account)}/positions/{_part('ticket', ticket)}/close",
                        body=_given(lots=lots), key=idempotency_key, timeout=timeout)

    def list_order_log(self, account: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> OrderLogLinePage:
        """Every order, change and close that came in by API for this account, with its result and its request id, the newest first.

        https://tradecopierapi.com/docs/orders/#list-order-log
        """
        return self._do("list_order_log", "GET", f"/v1/accounts/{_part('account', account)}/order-log", query=_given(limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def list_routes(self, *, source: str = LEFT_OUT, target: str = LEFT_OUT, state: RouteState = LEFT_OUT, limit: int = LEFT_OUT,
                    cursor: str = LEFT_OUT, timeout: float | None = None) -> RoutePage:
        """All routes of this mode, the newest first.

        https://tradecopierapi.com/docs/trade-copier/#list-routes
        """
        return self._do("list_routes", "GET", "/v1/routes", query=_given(source=source, target=target, state=state, limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def create_route(self, *, source: Source, target: str, lots: Lots = LEFT_OUT, symbols: SymbolRules = LEFT_OUT, limits: RouteLimits = LEFT_OUT,
                     reverse: bool = LEFT_OUT, copy: RouteCopy = LEFT_OUT, hours: Hours = LEFT_OUT, source_lots: RouteSourceLots = LEFT_OUT,
                     default_stop_pips: int = LEFT_OUT, replace_rules: bool = LEFT_OUT, label: str = LEFT_OUT, idempotency_key: str = LEFT_OUT,
                     timeout: float | None = None) -> Route:
        """Joins one source to one account.

        https://tradecopierapi.com/docs/trade-copier/#create-route
        """
        return self._do("create_route", "POST", "/v1/routes",
                        body=_given(source=source, target=target, lots=lots, symbols=symbols, limits=limits, reverse=reverse, copy=copy, hours=hours, source_lots=source_lots, default_stop_pips=default_stop_pips, replace_rules=replace_rules, label=label),
                        key=idempotency_key, timeout=timeout)

    def get_route(self, route: str, *, timeout: float | None = None) -> Route:
        """One route with its rules, its state and the number of copies that are open.

        https://tradecopierapi.com/docs/trade-copier/#get-route
        """
        return self._do("get_route", "GET", f"/v1/routes/{_part('route', route)}", reads=True, timeout=timeout)

    def change_route(self, route: str, *, state: Literal["copying", "paused"] = LEFT_OUT, lots: Lots = LEFT_OUT, symbols: SymbolRules = LEFT_OUT,
                     limits: RouteLimits = LEFT_OUT, reverse: bool = LEFT_OUT, copy: RouteCopy = LEFT_OUT, hours: Hours | None = LEFT_OUT,
                     source_lots: RouteSourceLots = LEFT_OUT, label: str = LEFT_OUT, timeout: float | None = None) -> Route:
        """Send only what changes, everything else stays.

        https://tradecopierapi.com/docs/trade-copier/#change-route
        """
        return self._do("change_route", "PATCH", f"/v1/routes/{_part('route', route)}",
                        body=_given(state=state, lots=lots, symbols=symbols, limits=limits, reverse=reverse, copy=copy, hours=hours, source_lots=source_lots, label=label),
                        timeout=timeout)

    def delete_route(self, route: str, *, timeout: float | None = None) -> None:
        """Ends the copying for good.

        https://tradecopierapi.com/docs/trade-copier/#delete-route
        """
        return self._do("delete_route", "DELETE", f"/v1/routes/{_part('route', route)}", timeout=timeout)

    def close_copies(self, route: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> CloseCopies:
        """Closes every open copy of this route at the market and deletes the pending ones.

        https://tradecopierapi.com/docs/trade-copier/#close-copies
        """
        return self._do("close_copies", "POST", f"/v1/routes/{_part('route', route)}/close-copies", key=idempotency_key, timeout=timeout)

    def get_telegram(self, *, timeout: float | None = None) -> Telegram:
        """Whether somebody is signed in, and who.

        https://tradecopierapi.com/docs/telegram/#get-telegram
        """
        return self._do("get_telegram", "GET", "/v1/telegram", reads=True, timeout=timeout)

    def change_telegram(self, *, read_edits: bool = LEFT_OUT, timeout: float | None = None) -> Telegram:
        """Decides whether a message is read again after its author has edited it.

        https://tradecopierapi.com/docs/telegram/#change-telegram
        """
        return self._do("change_telegram", "PATCH", "/v1/telegram", body=_given(read_edits=read_edits), timeout=timeout)

    def end_telegram(self, *, timeout: float | None = None) -> None:
        """Ends the session and deletes it.

        https://tradecopierapi.com/docs/telegram/#end-telegram
        """
        return self._do("end_telegram", "DELETE", "/v1/telegram", timeout=timeout)

    def start_telegram(self, *, phone: str, notice_seen: bool, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Telegram:
        """Asks Telegram to send a code to the app of this person.

        https://tradecopierapi.com/docs/telegram/#start-telegram
        """
        return self._do("start_telegram", "POST", "/v1/telegram/sign-in", body=_given(phone=phone, notice_seen=notice_seen), key=idempotency_key,
                        timeout=timeout)

    def send_telegram_code(self, *, code: str, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Telegram:
        """Hands in the code from the Telegram app.

        https://tradecopierapi.com/docs/telegram/#send-telegram-code
        """
        return self._do("send_telegram_code", "POST", "/v1/telegram/sign-in/code", body=_given(code=code), key=idempotency_key, timeout=timeout)

    def send_telegram_password(self, *, password: str, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Telegram:
        """Needed only in the state `password_needed`: the password this person has set in Telegram for new devices.

        https://tradecopierapi.com/docs/telegram/#send-telegram-password
        """
        return self._do("send_telegram_password", "POST", "/v1/telegram/sign-in/password", body=_given(password=password), key=idempotency_key,
                        timeout=timeout)

    def get_telegram_qr(self, *, timeout: float | None = None) -> TelegramQr:
        """Whether the code was scanned.

        https://tradecopierapi.com/docs/telegram/#get-telegram-qr
        """
        return self._do("get_telegram_qr", "GET", "/v1/telegram/qr", reads=True, timeout=timeout)

    def start_telegram_qr(self, *, notice_seen: bool, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> TelegramQr:
        """Gives a text to draw as a QR code.

        https://tradecopierapi.com/docs/telegram/#start-telegram-qr
        """
        return self._do("start_telegram_qr", "POST", "/v1/telegram/qr", body=_given(notice_seen=notice_seen), key=idempotency_key, timeout=timeout)

    def list_channels(self, *, refresh: bool = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> ChannelPage:
        """Channels, groups and chats of the person who is signed in.

        https://tradecopierapi.com/docs/telegram/#list-channels
        """
        return self._do("list_channels", "GET", "/v1/telegram/channels", query=_given(refresh=refresh, limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def change_channel(self, channel: str, *, reading: bool = LEFT_OUT, fixed_lot: float | None = LEFT_OUT, default_symbol: str | None = LEFT_OUT,
                       topic: int | None = LEFT_OUT, timeout: float | None = None) -> Channel:
        """Switches reading on or off and sets a lot, a symbol or a topic for this one channel.

        https://tradecopierapi.com/docs/telegram/#change-channel
        """
        return self._do("change_channel", "PATCH", f"/v1/telegram/channels/{_part('channel', channel)}",
                        body=_given(reading=reading, fixed_lot=fixed_lot, default_symbol=default_symbol, topic=topic), timeout=timeout)

    def list_messages(self, *, channel: str = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> MessagePage:
        """Messages of the channels that are read, the newest first, each with what was read in it and what every account made of it.

        https://tradecopierapi.com/docs/telegram/#list-messages
        """
        return self._do("list_messages", "GET", "/v1/telegram/messages", query=_given(channel=channel, limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def test_message(self, *, text: str, is_reply: bool = LEFT_OUT, timeout: float | None = None) -> MessageReading:
        """Reads a text exactly as a message of a channel is read, and says what was found in it.

        https://tradecopierapi.com/docs/telegram/#test-message
        """
        return self._do("test_message", "POST", "/v1/telegram/test-message", body=_given(text=text, is_reply=is_reply), reads=True, timeout=timeout)

    def list_feeds(self, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> FeedPage:
        """Your feeds with their settings, the number of alerts today and the routes that use them.

        https://tradecopierapi.com/docs/tradingview/#list-feeds
        """
        return self._do("list_feeds", "GET", "/v1/tradingview/feeds", query=_given(limit=limit, cursor=cursor), reads=True, timeout=timeout)

    def create_feed(self, *, name: str = LEFT_OUT, state: Literal["on", "paused"] = LEFT_OUT, opposite: Literal["close", "keep", "ignore"] = LEFT_OUT,
                    only_with_words: list[str] = LEFT_OUT, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Feed:
        """Makes a secret address for your alerts.

        https://tradecopierapi.com/docs/tradingview/#create-feed
        """
        return self._do("create_feed", "POST", "/v1/tradingview/feeds",
                        body=_given(name=name, state=state, opposite=opposite, only_with_words=only_with_words), key=idempotency_key, timeout=timeout)

    def change_feed(self, feed: str, *, name: str = LEFT_OUT, state: Literal["on", "paused"] = LEFT_OUT,
                    opposite: Literal["close", "keep", "ignore"] = LEFT_OUT, only_with_words: list[str] = LEFT_OUT,
                    timeout: float | None = None) -> Feed:
        """Send only what changes.

        https://tradecopierapi.com/docs/tradingview/#change-feed
        """
        return self._do("change_feed", "PATCH", f"/v1/tradingview/feeds/{_part('feed', feed)}",
                        body=_given(name=name, state=state, opposite=opposite, only_with_words=only_with_words), timeout=timeout)

    def delete_feed(self, feed: str, *, timeout: float | None = None) -> None:
        """Its address stops working at once, and its routes end.

        https://tradecopierapi.com/docs/tradingview/#delete-feed
        """
        return self._do("delete_feed", "DELETE", f"/v1/tradingview/feeds/{_part('feed', feed)}", timeout=timeout)

    def get_feed_address(self, feed: str, *, timeout: float | None = None) -> FeedAddress:
        """Shows the complete address once more.

        https://tradecopierapi.com/docs/tradingview/#get-feed-address
        """
        return self._do("get_feed_address", "GET", f"/v1/tradingview/feeds/{_part('feed', feed)}/address", timeout=timeout)

    def rotate_feed(self, feed: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Feed:
        """Gives the feed another address, for example because somebody has seen the old one.

        https://tradecopierapi.com/docs/tradingview/#rotate-feed
        """
        return self._do("rotate_feed", "POST", f"/v1/tradingview/feeds/{_part('feed', feed)}/rotate", key=idempotency_key, timeout=timeout)

    def list_alerts(self, *, feed: str = LEFT_OUT, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> AlertPage:
        """All alerts of the last 30 days, the newest first, refused ones too.

        https://tradecopierapi.com/docs/tradingview/#list-alerts
        """
        return self._do("list_alerts", "GET", "/v1/tradingview/alerts", query=_given(feed=feed, limit=limit, cursor=cursor), reads=True,
                        timeout=timeout)

    def receive_alert(self, code: str, *, symbol: str, type: Literal["buy", "sell", "buyclose", "sellclose"], sl: float | str = LEFT_OUT,
                      tp: float | str = LEFT_OUT, tp2: float | str = LEFT_OUT, tp3: float | str = LEFT_OUT, sl_points: float | str = LEFT_OUT,
                      tp_points: float | str = LEFT_OUT, price: float | str = LEFT_OUT, key: str = LEFT_OUT, time: str = LEFT_OUT,
                      timeout: float | None = None) -> AlertAnswer:
        """TradingView calls this address when an alert fires.

        https://tradecopierapi.com/docs/tradingview/#receive-alert
        """
        return self._do("receive_alert", "POST", f"/tv/{_part('code', code)}",
                        body=_given(symbol=symbol, type=type, sl=sl, tp=tp, tp2=tp2, tp3=tp3, sl_points=sl_points, tp_points=tp_points, price=price, key=key, time=time),
                        timeout=timeout)

    def list_events(self, *, route: str = LEFT_OUT, account: str = LEFT_OUT, type: EventType = LEFT_OUT,
                    result: Literal["copied", "refused"] = LEFT_OUT, reason: Reason = LEFT_OUT, since: str = LEFT_OUT, limit: int = LEFT_OUT,
                    cursor: str = LEFT_OUT, timeout: float | None = None) -> EventPage:
        """What happened to trades, accounts, messages and alerts, the newest first, at most 90 days back.

        https://tradecopierapi.com/docs/webhooks/#list-events
        """
        return self._do("list_events", "GET", "/v1/events",
                        query=_given(route=route, account=account, type=type, result=result, reason=reason, since=since, limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def list_webhooks(self, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> WebhookPage:
        """Your addresses with their events, and whether they answer.

        https://tradecopierapi.com/docs/webhooks/#list-webhooks
        """
        return self._do("list_webhooks", "GET", "/v1/webhooks", query=_given(limit=limit, cursor=cursor), reads=True, timeout=timeout)

    def create_webhook(self, *, address: str, events: list[EventType] = LEFT_OUT, on: bool = LEFT_OUT, label: str = LEFT_OUT,
                       idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Webhook:
        """Every event of the types you choose is sent to this address as a signed POST.

        https://tradecopierapi.com/docs/webhooks/#create-webhook
        """
        return self._do("create_webhook", "POST", "/v1/webhooks", body=_given(address=address, events=events, on=on, label=label),
                        key=idempotency_key, timeout=timeout)

    def change_webhook(self, webhook: str, *, address: str = LEFT_OUT, events: list[EventType] = LEFT_OUT, on: bool = LEFT_OUT, label: str = LEFT_OUT,
                       timeout: float | None = None) -> Webhook:
        """Send only what changes: address, events, name, on or off.

        https://tradecopierapi.com/docs/webhooks/#change-webhook
        """
        return self._do("change_webhook", "PATCH", f"/v1/webhooks/{_part('webhook', webhook)}",
                        body=_given(address=address, events=events, on=on, label=label), timeout=timeout)

    def delete_webhook(self, webhook: str, *, timeout: float | None = None) -> None:
        """Nothing is sent to this address any more, and the list of its deliveries goes with it.

        https://tradecopierapi.com/docs/webhooks/#delete-webhook
        """
        return self._do("delete_webhook", "DELETE", f"/v1/webhooks/{_part('webhook', webhook)}", timeout=timeout)

    def rotate_webhook_secret(self, webhook: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Webhook:
        """Gives the webhook another secret and shows it once.

        https://tradecopierapi.com/docs/webhooks/#rotate-webhook-secret
        """
        return self._do("rotate_webhook_secret", "POST", f"/v1/webhooks/{_part('webhook', webhook)}/rotate", key=idempotency_key, timeout=timeout)

    def test_webhook(self, webhook: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Delivery:
        """Sends an event of the type `ping` to this address, also while the webhook is off.

        https://tradecopierapi.com/docs/webhooks/#test-webhook
        """
        return self._do("test_webhook", "POST", f"/v1/webhooks/{_part('webhook', webhook)}/test", key=idempotency_key, timeout=timeout)

    def list_deliveries(self, webhook: str, *, limit: int = LEFT_OUT, cursor: str = LEFT_OUT, timeout: float | None = None) -> DeliveryPage:
        """Every try to reach this address in the last 14 days: the status your server gave, the time it took and the first 500 characters of its answer.

        https://tradecopierapi.com/docs/webhooks/#list-deliveries
        """
        return self._do("list_deliveries", "GET", f"/v1/webhooks/{_part('webhook', webhook)}/deliveries", query=_given(limit=limit, cursor=cursor),
                        reads=True, timeout=timeout)

    def send_again(self, delivery: str, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Delivery:
        """Sends the event of this delivery once more, for example after a fault of your server.

        https://tradecopierapi.com/docs/webhooks/#send-again
        """
        return self._do("send_again", "POST", f"/v1/deliveries/{_part('delivery', delivery)}/send-again", key=idempotency_key, timeout=timeout)

    def send_test_trade(self, *, action: Literal["open", "change", "close"], source: Source = LEFT_OUT, side: Literal["buy", "sell"] = LEFT_OUT,
                        symbol: str = LEFT_OUT, lots: float = LEFT_OUT, stop: float = LEFT_OUT, target: float = LEFT_OUT, text: str = LEFT_OUT,
                        ticket: str = LEFT_OUT, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> TestTradeResult:
        """Opens, changes or closes a trade on a sample account, or sends a message to a sample channel or an alert to a sample feed.

        https://tradecopierapi.com/docs/test-mode/#send-test-trade
        """
        return self._do("send_test_trade", "POST", "/v1/test/trades",
                        body=_given(source=source, action=action, side=side, symbol=symbol, lots=lots, stop=stop, target=target, text=text, ticket=ticket),
                        key=idempotency_key, timeout=timeout)

    def reset_test(self, *, idempotency_key: str = LEFT_OUT, timeout: float | None = None) -> Me:
        """Puts the sample accounts, routes, channels and feeds back to the first day.

        https://tradecopierapi.com/docs/test-mode/#reset-test
        """
        return self._do("reset_test", "POST", "/v1/test/reset", key=idempotency_key, timeout=timeout)
    # ================================================================ the end of the calls
