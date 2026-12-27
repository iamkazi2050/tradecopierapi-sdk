# Example: copy a trade in Python

This file runs as it is in test mode. Put a key into `TCA_KEY` first.

```python
"""Copies a trade between two MT5 accounts, then sends an order whose answer gets lost."""
import random
import sys
import time

import tradecopierapi as tca

PAIR = {"side": "buy", "symbol": "EURUSD", "stop": 1.0817, "target": 1.0892}


def connect(api, label):
    """Adds an account and waits until it can trade."""
    account = api.connect_account(
        platform="mt5",                               # or "mt4"
        login=f"{random.randrange(1000, 9999)}1234",  # test mode takes any number
        password="any-password",
        server="SampleMarkets-Demo",
        label=label,
    )
    end = time.monotonic() + 180                      # a real broker can need two minutes
    while account["state"] == "connecting" and time.monotonic() < end:
        time.sleep(2)
        account = api.get_account(account["id"])
    if account["state"] != "connected":
        raise RuntimeError(f"{label}: {account['state_text']}")
    return account["id"]


def copy_of(api, ticket, receiver):
    """The event that says what the receiver did with this trade."""
    for _ in range(20):
        for event in api.list_events(account=receiver, limit=10)["data"]:
            if event["type"].startswith("copy.") and event["trade"]["source_ticket"] == ticket:
                return event
        time.sleep(1)
    raise RuntimeError("no event after 20 seconds")


def order_once(api, account, **order):
    """The ticket, or None when the order never reached the broker."""
    try:
        result = api.place_order(account, type="market", **order)
    except tca.OutcomeUnknown as unknown:
        print("No answer yet, asking what became of it")
        result = api.settle(unknown)                  # reads the order log, sends no second order
    return result["ticket"] if result else None


def main():
    with tca.TradeCopier(mode="test", timeout=40) as api:  # the key comes from TCA_KEY
        sender, receiver = connect(api, "Sender in Python"), connect(api, "Receiver in Python")
        route = api.create_route(
            source={"account": sender},
            target=receiver,
            lots={"mode": "multiplier", "value": 0.5},
        )
        print("Route:", route["state"])
        trade = api.send_test_trade(source={"account": sender}, action="open", lots=1, **PAIR)
        event = copy_of(api, trade["ticket"], receiver)
        if event["result"] == "refused":
            sys.exit(f"Refused: {event['reason_text']}")
        done = event["trade"]
        print(f"Copied: {done['copy_lots']} lot {done['symbol']}, worked out as {done['how']}")
        # the comment "timeout" makes test mode lose the answer
        print("Ticket of the order:", order_once(api, receiver, lots=0.1, comment="timeout", **PAIR))


if __name__ == "__main__":
    try:
        main()
    except tca.Problem as no:         # the API said no
        sys.exit(f"{no.call}: {no.code}. {no.detail}")
    except tca.NoAnswer as silence:   # no connection, nothing was done
        sys.exit(f"Try again later. {silence}")
    except tca.OutcomeUnknown as unknown:
        sys.exit(f"Look before you repeat this. {unknown}")
```
