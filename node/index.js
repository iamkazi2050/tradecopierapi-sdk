/**
 * TradeCopierAPI for Node.js 20 and later. One file to read, and nothing but what Node brings along.
 *
 *   import { TradeCopier } from 'tradecopierapi';
 *
 *   const api = new TradeCopier();                                 // the key comes from the variable TCA_KEY
 *   const order = await api.placeOrder('acc_7PRE0ZB65WNC', { type: 'market', side: 'buy', symbol: 'EURUSD', lots: 0.1 });
 *   console.log(order.ticket);
 *
 * An order is sent with an Idempotency-Key. When the line breaks, the same order goes out again with the same key, so it opens one trade and no
 * second one. There are three kinds of errors, and the difference is money:
 *
 *   Problem          the API has said no, and nothing was done. `code` says why.
 *   NoAnswer         nothing was done either: the call never left this machine, or it only reads.
 *   OutcomeUnknown   it may have been done. settle() finds out. Never answer this one with a new order.
 *
 * Everything a call takes and gives stands under https://tradecopierapi.com/docs/
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { debuglog } from 'node:util';

export const VERSION = '1.2.0';

// all times are milliseconds
const ADDRESS = 'https://api.tradecopierapi.com';
const REPEATS = 3; // so often a call is sent again, at most
const PAUSES = [250, 1000, 3000]; // before each of them, when the answer does not name its own
const IDLE = 20_000; // so long an open connection may lie unused and still be taken again
const SILENCE = 40_000; // without a word for so long, a price stream counts as broken
const IN_WORK = 40_000; // after this time an order that has arrived stands in the order log: the broker has 30 seconds to answer
const KEPT = 23 * 3_600_000; // so long the same key surely brings the same answer. The API forgets it after 24 hours
const now = () => performance.now();

// ================================================================ errors
/** All errors of this package. `requestId` helps support to find a call, `idempotencyKey` names an order. */
export class TradeCopierError extends Error {
  constructor(message, { call, requestId, idempotencyKey, cause } = {}) {
    super(message, cause && { cause });
    this.name = this.constructor.name;
    Object.assign(this, { call, requestId, idempotencyKey });
  }
}

/** The API has said no: nothing was opened, changed or charged. Decide by `code`, the sentences can change. `body` holds the whole answer. */
export class Problem extends TradeCopierError {
  constructor(body, call, idempotencyKey) {
    super(`${body.code} (${body.status}): ${body.detail} [${body.request_id}]`, { call, requestId: body.request_id, idempotencyKey });
    const { status, code, title, detail, field, retry_after: retryAfter, broker_code: brokerCode } = body;
    Object.assign(this, { status, code, title, detail, field, retryAfter, brokerCode, body });
  }
}

/** No answer came, and nothing was done: the call never left this machine, or it only reads. */
export class NoAnswer extends TradeCopierError {
  constructor(request, why, cause) {
    super(`${request.call}: no answer, and nothing was done: ${why}`, { call: request.call, idempotencyKey: request.key, cause });
    this.why = why;
  }
}

/** The call may have been done or not. Ask settle(), and do not send it with a new Idempotency-Key. `problem` is the answer of the API when there was one. */
export class OutcomeUnknown extends TradeCopierError {
  constructor(request, why, problem, cause) {
    const todo = request.key
      ? `Ask settle(), or send it again with the same Idempotency-Key ${request.key} and never with a new one.`
      : request.call === 'receiveAlert'
        ? 'Look into the list of alerts before you send it again.'
        : 'It can be sent again, a second time changes nothing more.';
    super(`${request.call}: nobody knows whether it was done: ${why}. ${todo}`, { call: request.call, requestId: problem?.requestId, idempotencyKey: request.key, cause });
    Object.assign(this, { why, problem });
    Object.defineProperty(this, 'request', { value: request }); // stays out of every log: a password can stand in its body
  }
}

/** This call to your server did not come from us, or it is too old. Answer it with 400 and do nothing. */
export class SignatureWrong extends TradeCopierError {}

/** The line broke or brought something that is no answer of the API. `sent`: the call may have arrived all the same. */
class Broken extends Error {
  constructor(why, sent, cause) {
    super(why, { cause });
    this.sent = sent;
  }
}

// ================================================================ webhooks
/**
 * Gives the event when the call to your server really came from us. Otherwise it throws SignatureWrong.
 *
 * `body` has to be the raw bytes or the raw text as it arrived, before anybody has read it as JSON. In Express that is express.raw({ type: '*\/*' }).
 * The same event can arrive twice: remember its `id`. https://tradecopierapi.com/docs/webhooks/#signature
 */
export function verifyWebhook(headers, body, secret, { maxAge = 300_000 } = {}) {
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) throw new TypeError('body has to be the raw bytes of the request, not an object that was read from them');
  if (typeof secret !== 'string' || !secret) throw new TypeError('the secret of the webhook is missing');
  const pairs = typeof headers.entries === 'function' ? [...headers.entries()] : Object.entries(headers);
  const there = Object.fromEntries(pairs.map(([name, value]) => [name.toLowerCase(), String(value)]));
  const { 'tca-timestamp': stamp = '', 'tca-signature': signatures = '' } = there;
  if (!/^[0-9]{1,12}$/.test(stamp) || !signatures) throw new SignatureWrong('the headers TCA-Timestamp and TCA-Signature are missing');
  const own = Buffer.from(`v1=${createHmac('sha256', secret).update(`${stamp}.`).update(body).digest('hex')}`);
  // two of them stand there for 24 hours after a new secret was made
  const fits = signatures.split(',').map((one) => Buffer.from(one.trim())).filter((one) => one.length === own.length && timingSafeEqual(one, own));
  if (!fits.length) throw new SignatureWrong('the signature does not fit: another secret, or a body that was changed on the way');
  if (Math.abs(Date.now() - stamp * 1000) > maxAge) throw new SignatureWrong(`the call is older than ${maxAge / 1000} seconds, or the clock of this machine is wrong`);
  return JSON.parse(Buffer.from(body).toString());
}

// ================================================================ what is sent
/** A value that got lost stops here: JSON would leave it out without a word, and an order without its stop would go out. */
function strict(name, value) {
  if (value === undefined) throw new TypeError(`${name} is undefined. Give it a value or leave it out`);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError(`${name} is ${value}`);
  return value;
}

/** One piece of the path. An id that got lost stops here and not at another address. */
function part(name, value) {
  if (!(typeof value === 'string' && /[^.]/.test(value)) && !Number.isSafeInteger(value)) throw new TypeError(`${name} is missing`);
  return encodeURIComponent(value);
}

function ask(query) {
  const pairs = Object.entries(query).map(([name, value]) => [name, value instanceof Date ? value.toISOString() : String(strict(name, value))]);
  return pairs.length ? `?${new URLSearchParams(pairs)}` : '';
}

/** The key of the caller, or a new one when there is none. An empty one is a mistake: its order must not go out with a new key. */
function ownKey(options) {
  if (!('idempotencyKey' in options)) return randomUUID();
  if (typeof options.idempotencyKey !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(options.idempotencyKey)) {
    throw new TypeError('idempotencyKey has to be a text of 1 to 64 letters, digits and signs, without spaces. Leave it out to have one made');
  }
  return options.idempotencyKey;
}

function known(names, given, where) {
  for (const name in given) if (!names.includes(name)) throw new TypeError(`${where} takes ${names.join(', ')}, and no ${name}`);
}

function milliseconds(value) {
  if (!(value >= 1000)) throw new RangeError('timeout counts in milliseconds and has to be 1000 or more');
  return value;
}

// ================================================================ the client
/** All calls of the API. One client serves a whole program, with as many calls at the same time as you like. */
export class TradeCopier {
  #address;
  #agent;
  #headers;
  #http;
  #log;
  #timeout;

  /**
   * key       your key. Without it the variable TCA_KEY counts
   * mode      'test' or 'live': what this program is written for. A key of the other mode is refused here, before anything is sent
   * timeout   milliseconds one call may take at most, with every wait and every second try. 60000 if you leave it out
   * address   for a stand-in of the API on your own machine
   * log       a function that gets one line for each order and each second try. Without it: NODE_DEBUG=tradecopierapi
   */
  constructor(options = {}) {
    if (typeof options !== 'object') throw new TypeError('write new TradeCopier({ key }), or set the variable TCA_KEY');
    known(['key', 'mode', 'timeout', 'address', 'log'], options, 'new TradeCopier()');
    const { mode, timeout = 60_000, address = ADDRESS, log = debuglog('tradecopierapi') } = options;
    const key = String('key' in options ? options.key : process.env.TCA_KEY).trim();
    const kind = /^tca_(live|test|play)_[A-Za-z0-9]{20,}$/.exec(key)?.[1];
    if (!kind) throw new TypeError('this is no key: one begins with tca_test_ or tca_live_ and stands in the variable TCA_KEY or in { key }');
    Object.defineProperty(this, 'mode', { value: kind === 'live' ? 'live' : 'test', enumerable: true });
    if (mode !== undefined && mode !== this.mode) throw new TypeError(`this program wants a key for ${mode} mode, and the key is for ${this.mode} mode`);

    const at = URL.canParse(address) ? new URL(address) : {};
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(at.hostname);
    if (!(at.protocol === 'https:' || (at.protocol === 'http:' && here)) || at.href !== `${at.origin}/`) {
      throw new TypeError('address has to look like https://api.tradecopierapi.com, without anything behind it');
    }
    this.#address = at;
    this.#http = at.protocol === 'https:' ? https : http;
    this.#agent = new this.#http.Agent({ keepAlive: true, timeout: IDLE });
    this.#timeout = milliseconds(timeout);
    this.#log = log;
    this.#headers = { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': `tradecopierapi-node/${VERSION} Node/${process.versions.node}` };
  }

  // ------------------------------------------------------------ sending once
  /** Opens a request. `line.sent` turns true with the connection: from then on nobody can say that nothing has arrived. */
  #open({ method, path, body, key, reads }, headers = {}) {
    const line = { sent: false };
    line.request = this.#http.request(this.#address, {
      method,
      path,
      headers: { ...this.#headers, ...(body && { 'Content-Type': 'application/json', 'Content-Length': body.length }), ...(key && { 'Idempotency-Key': key }), ...headers },
      agent: key || reads ? this.#agent : false, // what must not go out twice gets a new line: one that lay ready may be dead without anybody knowing
    });
    line.request.on('socket', (socket) => {
      const connected = () => { line.sent = true; };
      if (socket.connecting || socket.secureConnecting) socket.once(this.#http === https ? 'secureConnect' : 'connect', connected);
      else connected();
    });
    return line;
  }

  /** Sends it once and reads the whole answer. */
  #send(request, limit, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) throw new Broken('you have stopped it', false, signal.reason);
      request.last = Date.now();
      const line = this.#open(request);
      const { request: out } = line;
      const over = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      };
      const broke = (why, cause) => {
        over();
        reject(new Broken(why, line.sent, cause)); // nothing happens here when the answer was complete already
      };
      const fault = (error) => broke(`${line.sent ? 'the line broke' : 'no connection'} (${error?.message || error?.code || 'closed'})`, error);
      const stop = () => {
        broke('you have stopped it', signal.reason);
        out.destroy();
      };
      const timer = setTimeout(() => {
        broke('no answer in time');
        out.destroy(); // nobody reads this answer later and takes it for his own
      }, limit);
      signal?.addEventListener('abort', stop, { once: true });
      out.on('error', fault).on('close', fault).on('response', (answer) => {
        const pieces = [];
        answer.on('error', fault).on('data', (piece) => pieces.push(piece)).on('end', () => {
          if (!answer.complete) return fault();
          over();
          resolve({ status: answer.statusCode, id: answer.headers['x-request-id'], text: Buffer.concat(pieces).toString() });
        });
      });
      out.end(request.body);
    });
  }

  /** One try: a problem, or the answer. Whatever is neither counts as a broken line, because it is not from the API. */
  async #try(request, limit, signal) {
    const begin = now();
    const { status, id = '', text } = await this.#send(request, limit, signal);
    this.#log(`${request.call}: ${status} in ${Math.round(now() - begin)} ms ${id}`);
    if (status === 204) return { answer: null };
    let body;
    try {
      body = JSON.parse(text);
    } catch {} // eslint-disable-line no-empty
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      if (status >= 200 && status < 300) return { answer: body };
      if (body.code && body.request_id) return { problem: new Problem({ ...body, status }, request.call, request.key) };
    }
    throw new Broken(`the answer ${status} is cut off or not from the API`, true);
  }

  // ------------------------------------------------------------ sending until it is clear
  /** Sends a call, again when that is safe, and says honestly how it ended. `doubt`: an earlier try may have been done. */
  async #ask(request, timeout, signal, doubt = false) {
    const until = now() + timeout;
    const again = Boolean(request.key || request.reads);
    for (let repeats = 0; ;) {
      let problem, why, cause;
      let wait = PAUSES[Math.min(repeats, PAUSES.length - 1)];
      try {
        const left = until - now();
        const got = await this.#try(request, again ? Math.min(left, (timeout * 2) / 3) : left, signal);
        if (!got.problem) return got.answer;
        problem = got.problem;
        why = problem.message;
      } catch (error) {
        if (!(error instanceof Broken)) throw error;
        why = error.message;
        cause = error.cause;
        doubt ||= error.sent && !request.reads;
      }

      const running = problem?.code === 'request_running';
      if (problem && !request.reads) {
        if (running) doubt = true; // an earlier try is in work
        else if (problem.status >= 500 && problem.status !== 503) throw new OutcomeUnknown(request, why, problem); // order_unknown, internal: the API does not know either
        else if (![400, 401, 403, 429, 503].includes(problem.status)) doubt = false; // the API has looked for the key and found nothing: a clear no
      }
      if (problem) wait = running || problem.status === 429 || problem.status === 503 ? problem.retryAfter * 1000 || wait : Infinity; // everything else would get the same answer again
      wait *= 1 + Math.random() / 5;
      if (!again || (repeats === REPEATS && !running) || now() + wait >= until || signal?.aborted) {
        if (doubt) throw new OutcomeUnknown(request, why, problem, cause);
        throw problem ?? new NoAnswer(request, why, cause);
      }
      if (!running) repeats += 1;
      this.#log(`${request.call}: ${why}. Once more in ${(wait / 1000).toFixed(1)} s${request.key ? ` with the same Idempotency-Key ${request.key}` : ''}`);
      await sleep(wait, undefined, { signal }).catch(() => {}); // stopped by you: the next round ends it
    }
  }

  /** Every call goes through here. `once`: the API takes an Idempotency-Key for it. `reads`: it changes nothing. */
  async #do(call, method, path, what, options = {}) {
    const { query = {}, body, once = false, reads = false } = what;
    known(once ? ['idempotencyKey', 'timeout', 'signal'] : ['timeout', 'signal'], options, call);
    if ('body' in what && (body === null || typeof body !== 'object')) throw new TypeError(`${call}: the body is missing`);
    for (const name of ['idempotencyKey', 'timeout', 'signal']) if (name in (body ?? query)) throw new TypeError(`${call}: ${name} belongs into the last argument, behind the fields of the call`);
    const text = body && Buffer.from(JSON.stringify(body, strict));
    const request = { call, method, path: path + ask(query), body: text, key: once ? ownKey(options) : undefined, reads, first: Date.now(), last: Date.now() };
    if (request.key) this.#log(`${call}: Idempotency-Key ${request.key}`);
    return this.#ask(request, milliseconds(options.timeout ?? this.#timeout), options.signal);
  }

  /** A call that has no method here yet, because it is newer than this package: api.call('POST', '/v1/routes', { … }). */
  async call(method, path, body, { query, ...options } = {}) {
    if (!/^\/[\x21-\x7e]*$/.test(path)) throw new TypeError('path has to begin with / and to hold no spaces');
    const name = method.toUpperCase();
    return this.#do(`${name} ${path}`, name, path, { query, ...(body !== undefined && { body }), once: name === 'POST', reads: name === 'GET' }, options);
  }

  // ------------------------------------------------------------ what became of it
  /**
   * Finds out what became of a call after OutcomeUnknown.
   *
   * It gives the answer when the call was done, and null when it never arrived: then you may send it anew, with a new Idempotency-Key. It throws
   * Problem when it was refused, and OutcomeUnknown again when nobody knows after `timeout`. For an order or a close it reads the order log and sends
   * nothing that is not there, so no trade is opened late. An order that is missing in the log counts as "never arrived" 40 seconds after it was sent
   * for the last time, because it can be on its way or at the broker until then.
   */
  async settle(unknown, { timeout = 90_000, signal } = {}) {
    const { request } = unknown;
    if (!request?.key) throw new TypeError(`${request?.call ?? 'this error'} has no Idempotency-Key. Send it again, or look at what it should have changed`);
    const until = now() + milliseconds(timeout);
    const account = /^(\/v1\/accounts\/[^/]+)\/(?:orders|positions\/[^/]+\/close)$/.exec(request.path)?.[1];
    for (let round = 1; ; round += 1) {
      const result = account ? await this.#logged(account, request.key, unknown.requestId, until - now(), signal) : 'done';
      if (result === 'not_found' || (result === '' && Date.now() - request.last >= IN_WORK)) return null;
      if (result !== '' && result !== 'unknown') {
        if (Date.now() - request.first > KEPT) { // by now the same key would open a second trade
          throw new Error(`${request.call} with the Idempotency-Key ${request.key} is a day old, and the API has forgotten its answer. ${account ? `The order log says: ${result}. Look there.` : 'Look at what it should have changed.'}`);
        }
        try {
          return await this.#ask(request, until - now(), signal, true); // the same key brings the first answer
        } catch (error) {
          if (!(error instanceof OutcomeUnknown)) throw error;
        }
      }
      const wait = Math.min(round, 5) * 1000;
      if (now() + wait >= until || signal?.aborted) throw new OutcomeUnknown(request, `after ${timeout / 1000} seconds it is still open. ${unknown.why}`, unknown.problem);
      await sleep(wait, undefined, { signal }).catch(() => {});
    }
  }

  /** The word that stands in the order log of the account, empty when there is no line. When the log cannot be read, nothing is known. */
  async #logged(account, key, requestId, left, signal) {
    const look = { call: 'listOrderLog', method: 'GET', path: `${account}/order-log?limit=200`, reads: true };
    try {
      const { data } = await this.#ask(look, left, signal);
      return data.find((line) => line.idempotency_key === key || (requestId && line.request_id === requestId))?.result ?? '';
    } catch (error) {
      if (error instanceof Problem || error instanceof NoAnswer) return 'unknown';
      throw error;
    }
  }

  // ------------------------------------------------------------ lists and prices
  /** Every entry of a list, page after page: for await (const event of api.each(api.listEvents, { type: 'copy.refused' })) … */
  async *each(list, ...args) {
    const query = { limit: 200, ...(typeof args.at(-1) === 'object' && args.pop()) };
    do {
      const page = await list.call(this, ...args, query);
      yield* page.data;
      query.cursor = page.next_cursor;
    } while (query.cursor);
  }

  /**
   * Every new price of up to 20 symbols, for as long as you read. It connects again by itself. https://tradecopierapi.com/docs/price-stream/
   *
   *   for await (const price of api.streamPrices('acc_7PRE0ZB65WNC', ['EURUSD', 'XAUUSD'])) …
   */
  async *streamPrices(account, symbols, { signal } = {}) {
    const request = { method: 'GET', path: `/v1/accounts/${part('account', account)}/prices${ask({ symbols: [symbols].flat().join(',') })}` };
    let wait = 1000;
    while (!signal?.aborted) {
      let why = 'the stream has ended';
      const { request: out } = this.#open(request, { Accept: 'text/event-stream' });
      const stop = () => out.destroy();
      const watch = (limit) => setTimeout(() => out.destroy(new Error(`nothing came for ${limit / 1000} seconds`)), limit);
      let timer = watch(10_000);
      signal?.addEventListener('abort', stop, { once: true });
      try {
        const answer = await new Promise((resolve, reject) => out.on('response', resolve).on('error', reject).end());
        let rest = '';
        let kind = '';
        for await (const piece of answer.setEncoding('utf8')) {
          clearTimeout(timer); // only the silence of the line counts, not the time you need for a price
          rest += piece;
          if (answer.statusCode === 200) {
            const lines = rest.split('\n');
            rest = lines.pop();
            for (const line of lines) {
              if (line.startsWith('event:')) kind = line.slice(6).trim();
              else if (line.startsWith('data:') && kind === 'price') {
                wait = 1000;
                yield JSON.parse(line.slice(5));
              }
            }
          }
          timer = watch(SILENCE);
        }
        if (answer.statusCode !== 200) throw new Problem({ ...JSON.parse(rest), status: answer.statusCode }, 'streamPrices');
      } catch (error) {
        if (error instanceof Problem && [400, 401, 403, 404, 422].includes(error.status)) throw error; // asking again changes nothing
        why = (out.errored ?? error).message;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        out.on('error', () => {}).destroy();
      }
      if (signal?.aborted) return;
      this.#log(`streamPrices: ${why}. Connects again in ${wait / 1000} s`);
      await sleep(wait, undefined, { signal }).catch(() => {});
      wait = Math.min(wait * 2, 60_000);
    }
  }

  // ================================================================ the calls, made from the API file by sdk/generate.py
  /** Says which workspace a key belongs to, whether it works in test or live mode, and whether it may trade. https://tradecopierapi.com/docs/limits/#get-me */
  async getMe(options) {
    return this.#do('getMe', 'GET', '/v1/me', { reads: true }, options);
  }

  /** Shows how many requests this key has left in the running minute, how many accounts are connected and how many are possible. https://tradecopierapi.com/docs/limits/#get-limits */
  async getLimits(options) {
    return this.#do('getLimits', 'GET', '/v1/limits', { reads: true }, options);
  }

  /** Accounts, copies, refusals and requests of the last days, the oldest day first and today at the end. https://tradecopierapi.com/docs/limits/#get-usage */
  async getUsage(query, options) {
    return this.#do('getUsage', 'GET', '/v1/usage', { query, reads: true }, options);
  }

  /** Your balance, the price of each product at the number of accounts you have, the paid places and the charges of the next 30 days. https://tradecopierapi.com/docs/limits/#get-billing */
  async getBilling(options) {
    return this.#do('getBilling', 'GET', '/v1/billing', { reads: true }, options);
  }

  /** From now on no account of this mode opens anything new, neither a copy nor an order by API. https://tradecopierapi.com/docs/limits/#stop-all */
  async stopAll(options) {
    return this.#do('stopAll', 'POST', '/v1/stop-all', { once: true }, options);
  }

  /** Ends the stop for all accounts of this mode. https://tradecopierapi.com/docs/limits/#start-all */
  async startAll(options) {
    return this.#do('startAll', 'POST', '/v1/start-all', { once: true }, options);
  }

  /** Type a few letters of the server and get the exact names that hold them, those that begin with the letters first. https://tradecopierapi.com/docs/accounts/#find-servers */
  async findServers(query, options) {
    return this.#do('findServers', 'GET', '/v1/servers', { query, reads: true }, options);
  }

  /** Sends us the name of a server that `GET /v1/servers` does not have. https://tradecopierapi.com/docs/accounts/#ask-for-server */
  async askForServer(body, options) {
    return this.#do('askForServer', 'POST', '/v1/servers/request', { body, once: true }, options);
  }

  /** Says whether a server belongs to a prop firm, before you connect anything. https://tradecopierapi.com/docs/accounts/#check-prop-fund */
  async checkPropFund(query, options) {
    return this.#do('checkPropFund', 'GET', '/v1/prop-fund', { query, reads: true }, options);
  }

  /** Sends us your wish for a server of your own with a dedicated IP address, on which HFT is supported. https://tradecopierapi.com/docs/accounts/#ask-for-dedicated-ip */
  async askForDedicatedIp(body, options) {
    return this.#do('askForDedicatedIp', 'POST', '/v1/dedicated-ip', { body, once: true }, options);
  }

  /** All accounts you have connected in this mode, the newest first. https://tradecopierapi.com/docs/accounts/#list-accounts */
  async listAccounts(query, options) {
    return this.#do('listAccounts', 'GET', '/v1/accounts', { query, reads: true }, options);
  }

  /** Adds an own MT4 or MT5 account and starts its MetaTrader in the cloud. https://tradecopierapi.com/docs/accounts/#connect-account */
  async connectAccount(body, options) {
    return this.#do('connectAccount', 'POST', '/v1/accounts', { body, once: true }, options);
  }

  /** One account with its state, its routes and its limits. https://tradecopierapi.com/docs/accounts/#get-account */
  async getAccount(account, options) {
    return this.#do('getAccount', 'GET', `/v1/accounts/${part('account', account)}`, { reads: true }, options);
  }

  /** Changes your own name for the account. https://tradecopierapi.com/docs/accounts/#rename-account */
  async renameAccount(account, body, options) {
    return this.#do('renameAccount', 'PATCH', `/v1/accounts/${part('account', account)}`, { body }, options);
  }

  /** Ends all routes of the account, signs it out and deletes the stored password. https://tradecopierapi.com/docs/accounts/#remove-account */
  async removeAccount(account, options) {
    return this.#do('removeAccount', 'DELETE', `/v1/accounts/${part('account', account)}`, {}, options);
  }

  /** For an account whose password was changed at the broker or refused at the sign-in. https://tradecopierapi.com/docs/accounts/#set-password */
  async setPassword(account, body, options) {
    return this.#do('setPassword', 'POST', `/v1/accounts/${part('account', account)}/password`, { body, once: true }, options);
  }

  /** Starts an account that you stopped, that was refused, or whose paid time has ended. https://tradecopierapi.com/docs/accounts/#start-account */
  async startAccount(account, body, options) {
    return this.#do('startAccount', 'POST', `/v1/accounts/${part('account', account)}/start`, { body: body ?? {}, once: true }, options);
  }

  /** Shuts down the MetaTrader of this account. https://tradecopierapi.com/docs/accounts/#stop-account */
  async stopAccount(account, options) {
    return this.#do('stopAccount', 'POST', `/v1/accounts/${part('account', account)}/stop`, { once: true }, options);
  }

  /** Ends the MetaTrader of this account and signs in again. https://tradecopierapi.com/docs/accounts/#restart-account */
  async restartAccount(account, options) {
    return this.#do('restartAccount', 'POST', `/v1/accounts/${part('account', account)}/restart`, { once: true }, options);
  }

  /** Puts another MetaTrader account into the same place. https://tradecopierapi.com/docs/accounts/#replace-account */
  async replaceAccount(account, body, options) {
    return this.#do('replaceAccount', 'POST', `/v1/accounts/${part('account', account)}/replace`, { body, once: true }, options);
  }

  /** How an account of the kind `telegram` or `tradingview` trades: lots, stops, targets, limits, hours. https://tradecopierapi.com/docs/telegram/#get-rules */
  async getRules(account, options) {
    return this.#do('getRules', 'GET', `/v1/accounts/${part('account', account)}/rules`, { reads: true }, options);
  }

  /** Replaces the whole set. https://tradecopierapi.com/docs/telegram/#set-rules */
  async setRules(account, body, options) {
    return this.#do('setRules', 'PUT', `/v1/accounts/${part('account', account)}/rules`, { body }, options);
  }

  /** Stops an account when a day or the whole account has lost too much, whatever its routes say. https://tradecopierapi.com/docs/accounts/#set-protection */
  async setProtection(account, body, options) {
    return this.#do('setProtection', 'PUT', `/v1/accounts/${part('account', account)}/protection`, { body }, options);
  }

  /** Balance, equity and margin of the account at this moment, in its own currency. https://tradecopierapi.com/docs/accounts/#get-balance */
  async getBalance(account, options) {
    return this.#do('getBalance', 'GET', `/v1/accounts/${part('account', account)}/balance`, { reads: true }, options);
  }

  /** All trades that are open on this account, the newest first: copies, orders by API and trades you opened by hand. https://tradecopierapi.com/docs/accounts/#list-positions */
  async listPositions(account, query, options) {
    return this.#do('listPositions', 'GET', `/v1/accounts/${part('account', account)}/positions`, { query, reads: true }, options);
  }

  /** Limit and stop orders that still wait for their price. https://tradecopierapi.com/docs/accounts/#list-orders */
  async listOrders(account, query, options) {
    return this.#do('listOrders', 'GET', `/v1/accounts/${part('account', account)}/orders`, { query, reads: true }, options);
  }

  /** Opens a trade at the market, or leaves a pending order at the broker. https://tradecopierapi.com/docs/orders/#place-order */
  async placeOrder(account, body, options) {
    return this.#do('placeOrder', 'POST', `/v1/accounts/${part('account', account)}/orders`, { body, once: true }, options);
  }

  /** Deals of the last days, starting with the newest one. https://tradecopierapi.com/docs/accounts/#list-history */
  async listHistory(account, query, options) {
    return this.#do('listHistory', 'GET', `/v1/accounts/${part('account', account)}/history`, { query, reads: true }, options);
  }

  /** What happened in the MetaTrader of this account, in plain sentences: sign-ins, opened and closed trades, refused orders. https://tradecopierapi.com/docs/accounts/#get-log */
  async getLog(account, query, options) {
    return this.#do('getLog', 'GET', `/v1/accounts/${part('account', account)}/log`, { query, reads: true }, options);
  }

  /** All symbols of this broker under its own names, with digits, lot steps and the smallest distance for a stop. https://tradecopierapi.com/docs/price-stream/#list-symbols */
  async listSymbols(account, query, options) {
    return this.#do('listSymbols', 'GET', `/v1/accounts/${part('account', account)}/symbols`, { query, reads: true }, options);
  }

  /** One symbol of this broker. https://tradecopierapi.com/docs/price-stream/#get-symbol */
  async getSymbol(account, symbol, options) {
    return this.#do('getSymbol', 'GET', `/v1/accounts/${part('account', account)}/symbols/${part('symbol', symbol)}`, { reads: true }, options);
  }

  /** Bid and ask of one symbol at this moment. https://tradecopierapi.com/docs/price-stream/#get-price */
  async getPrice(account, symbol, options) {
    return this.#do('getPrice', 'GET', `/v1/accounts/${part('account', account)}/symbols/${part('symbol', symbol)}/price`, { reads: true }, options);
  }

  /** Candles from now back in time, made from bid prices. https://tradecopierapi.com/docs/price-stream/#list-candles */
  async listCandles(account, symbol, query, options) {
    return this.#do('listCandles', 'GET', `/v1/accounts/${part('account', account)}/symbols/${part('symbol', symbol)}/candles`,
                    { query, reads: true }, options);
  }

  /** Moves the price, the stop or the target of an order that still waits. https://tradecopierapi.com/docs/orders/#change-order */
  async changeOrder(account, ticket, body, options) {
    return this.#do('changeOrder', 'PATCH', `/v1/accounts/${part('account', account)}/orders/${part('ticket', ticket)}`, { body }, options);
  }

  /** Deletes an order that is not filled yet, and its pending copies with it. https://tradecopierapi.com/docs/orders/#cancel-order */
  async cancelOrder(account, ticket, options) {
    return this.#do('cancelOrder', 'DELETE', `/v1/accounts/${part('account', account)}/orders/${part('ticket', ticket)}`, {}, options);
  }

  /** Changes stop and target of an open trade, or moves the stop to the entry price. https://tradecopierapi.com/docs/orders/#change-position */
  async changePosition(account, ticket, body, options) {
    return this.#do('changePosition', 'PATCH', `/v1/accounts/${part('account', account)}/positions/${part('ticket', ticket)}`, { body }, options);
  }

  /** Closes an open trade at the market, all of it or a part. https://tradecopierapi.com/docs/orders/#close-position */
  async closePosition(account, ticket, body, options) {
    return this.#do('closePosition', 'POST', `/v1/accounts/${part('account', account)}/positions/${part('ticket', ticket)}/close`,
                    { body: body ?? {}, once: true }, options);
  }

  /** Every order, change and close that came in by API for this account, with its result and its request id, the newest first. https://tradecopierapi.com/docs/orders/#list-order-log */
  async listOrderLog(account, query, options) {
    return this.#do('listOrderLog', 'GET', `/v1/accounts/${part('account', account)}/order-log`, { query, reads: true }, options);
  }

  /** All routes of this mode, the newest first. https://tradecopierapi.com/docs/trade-copier/#list-routes */
  async listRoutes(query, options) {
    return this.#do('listRoutes', 'GET', '/v1/routes', { query, reads: true }, options);
  }

  /** Joins one source to one account. https://tradecopierapi.com/docs/trade-copier/#create-route */
  async createRoute(body, options) {
    return this.#do('createRoute', 'POST', '/v1/routes', { body, once: true }, options);
  }

  /** One route with its rules, its state and the number of copies that are open. https://tradecopierapi.com/docs/trade-copier/#get-route */
  async getRoute(route, options) {
    return this.#do('getRoute', 'GET', `/v1/routes/${part('route', route)}`, { reads: true }, options);
  }

  /** Send only what changes, everything else stays. https://tradecopierapi.com/docs/trade-copier/#change-route */
  async changeRoute(route, body, options) {
    return this.#do('changeRoute', 'PATCH', `/v1/routes/${part('route', route)}`, { body }, options);
  }

  /** Ends the copying for good. https://tradecopierapi.com/docs/trade-copier/#delete-route */
  async deleteRoute(route, options) {
    return this.#do('deleteRoute', 'DELETE', `/v1/routes/${part('route', route)}`, {}, options);
  }

  /** Closes every open copy of this route at the market and deletes the pending ones. https://tradecopierapi.com/docs/trade-copier/#close-copies */
  async closeCopies(route, options) {
    return this.#do('closeCopies', 'POST', `/v1/routes/${part('route', route)}/close-copies`, { once: true }, options);
  }

  /** Whether somebody is signed in, and who. https://tradecopierapi.com/docs/telegram/#get-telegram */
  async getTelegram(options) {
    return this.#do('getTelegram', 'GET', '/v1/telegram', { reads: true }, options);
  }

  /** Decides whether a message is read again after its author has edited it. https://tradecopierapi.com/docs/telegram/#change-telegram */
  async changeTelegram(body, options) {
    return this.#do('changeTelegram', 'PATCH', '/v1/telegram', { body }, options);
  }

  /** Ends the session and deletes it. https://tradecopierapi.com/docs/telegram/#end-telegram */
  async endTelegram(options) {
    return this.#do('endTelegram', 'DELETE', '/v1/telegram', {}, options);
  }

  /** Asks Telegram to send a code to the app of this person. https://tradecopierapi.com/docs/telegram/#start-telegram */
  async startTelegram(body, options) {
    return this.#do('startTelegram', 'POST', '/v1/telegram/sign-in', { body, once: true }, options);
  }

  /** Hands in the code from the Telegram app. https://tradecopierapi.com/docs/telegram/#send-telegram-code */
  async sendTelegramCode(body, options) {
    return this.#do('sendTelegramCode', 'POST', '/v1/telegram/sign-in/code', { body, once: true }, options);
  }

  /** Needed only in the state `password_needed`: the password this person has set in Telegram for new devices. https://tradecopierapi.com/docs/telegram/#send-telegram-password */
  async sendTelegramPassword(body, options) {
    return this.#do('sendTelegramPassword', 'POST', '/v1/telegram/sign-in/password', { body, once: true }, options);
  }

  /** Whether the code was scanned. https://tradecopierapi.com/docs/telegram/#get-telegram-qr */
  async getTelegramQr(options) {
    return this.#do('getTelegramQr', 'GET', '/v1/telegram/qr', { reads: true }, options);
  }

  /** Gives a text to draw as a QR code. https://tradecopierapi.com/docs/telegram/#start-telegram-qr */
  async startTelegramQr(body, options) {
    return this.#do('startTelegramQr', 'POST', '/v1/telegram/qr', { body, once: true }, options);
  }

  /** Channels, groups and chats of the person who is signed in. https://tradecopierapi.com/docs/telegram/#list-channels */
  async listChannels(query, options) {
    return this.#do('listChannels', 'GET', '/v1/telegram/channels', { query, reads: true }, options);
  }

  /** Switches reading on or off and sets a lot, a symbol or a topic for this one channel. https://tradecopierapi.com/docs/telegram/#change-channel */
  async changeChannel(channel, body, options) {
    return this.#do('changeChannel', 'PATCH', `/v1/telegram/channels/${part('channel', channel)}`, { body }, options);
  }

  /** Messages of the channels that are read, the newest first, each with what was read in it and what every account made of it. https://tradecopierapi.com/docs/telegram/#list-messages */
  async listMessages(query, options) {
    return this.#do('listMessages', 'GET', '/v1/telegram/messages', { query, reads: true }, options);
  }

  /** Reads a text exactly as a message of a channel is read, and says what was found in it. https://tradecopierapi.com/docs/telegram/#test-message */
  async testMessage(body, options) {
    return this.#do('testMessage', 'POST', '/v1/telegram/test-message', { body, reads: true }, options);
  }

  /** Your feeds with their settings, the number of alerts today and the routes that use them. https://tradecopierapi.com/docs/tradingview/#list-feeds */
  async listFeeds(query, options) {
    return this.#do('listFeeds', 'GET', '/v1/tradingview/feeds', { query, reads: true }, options);
  }

  /** Makes a secret address for your alerts. https://tradecopierapi.com/docs/tradingview/#create-feed */
  async createFeed(body, options) {
    return this.#do('createFeed', 'POST', '/v1/tradingview/feeds', { body: body ?? {}, once: true }, options);
  }

  /** Send only what changes. https://tradecopierapi.com/docs/tradingview/#change-feed */
  async changeFeed(feed, body, options) {
    return this.#do('changeFeed', 'PATCH', `/v1/tradingview/feeds/${part('feed', feed)}`, { body }, options);
  }

  /** Its address stops working at once, and its routes end. https://tradecopierapi.com/docs/tradingview/#delete-feed */
  async deleteFeed(feed, options) {
    return this.#do('deleteFeed', 'DELETE', `/v1/tradingview/feeds/${part('feed', feed)}`, {}, options);
  }

  /** Shows the complete address once more. https://tradecopierapi.com/docs/tradingview/#get-feed-address */
  async getFeedAddress(feed, options) {
    return this.#do('getFeedAddress', 'GET', `/v1/tradingview/feeds/${part('feed', feed)}/address`, {}, options);
  }

  /** Gives the feed another address, for example because somebody has seen the old one. https://tradecopierapi.com/docs/tradingview/#rotate-feed */
  async rotateFeed(feed, options) {
    return this.#do('rotateFeed', 'POST', `/v1/tradingview/feeds/${part('feed', feed)}/rotate`, { once: true }, options);
  }

  /** All alerts of the last 30 days, the newest first, refused ones too. https://tradecopierapi.com/docs/tradingview/#list-alerts */
  async listAlerts(query, options) {
    return this.#do('listAlerts', 'GET', '/v1/tradingview/alerts', { query, reads: true }, options);
  }

  /** TradingView calls this address when an alert fires. https://tradecopierapi.com/docs/tradingview/#receive-alert */
  async receiveAlert(code, body, options) {
    return this.#do('receiveAlert', 'POST', `/tv/${part('code', code)}`, { body }, options);
  }

  /** What happened to trades, accounts, messages and alerts, the newest first, at most 90 days back. https://tradecopierapi.com/docs/webhooks/#list-events */
  async listEvents(query, options) {
    return this.#do('listEvents', 'GET', '/v1/events', { query, reads: true }, options);
  }

  /** Your addresses with their events, and whether they answer. https://tradecopierapi.com/docs/webhooks/#list-webhooks */
  async listWebhooks(query, options) {
    return this.#do('listWebhooks', 'GET', '/v1/webhooks', { query, reads: true }, options);
  }

  /** Every event of the types you choose is sent to this address as a signed POST. https://tradecopierapi.com/docs/webhooks/#create-webhook */
  async createWebhook(body, options) {
    return this.#do('createWebhook', 'POST', '/v1/webhooks', { body, once: true }, options);
  }

  /** Send only what changes: address, events, name, on or off. https://tradecopierapi.com/docs/webhooks/#change-webhook */
  async changeWebhook(webhook, body, options) {
    return this.#do('changeWebhook', 'PATCH', `/v1/webhooks/${part('webhook', webhook)}`, { body }, options);
  }

  /** Nothing is sent to this address any more, and the list of its deliveries goes with it. https://tradecopierapi.com/docs/webhooks/#delete-webhook */
  async deleteWebhook(webhook, options) {
    return this.#do('deleteWebhook', 'DELETE', `/v1/webhooks/${part('webhook', webhook)}`, {}, options);
  }

  /** Gives the webhook another secret and shows it once. https://tradecopierapi.com/docs/webhooks/#rotate-webhook-secret */
  async rotateWebhookSecret(webhook, options) {
    return this.#do('rotateWebhookSecret', 'POST', `/v1/webhooks/${part('webhook', webhook)}/rotate`, { once: true }, options);
  }

  /** Sends an event of the type `ping` to this address, also while the webhook is off. https://tradecopierapi.com/docs/webhooks/#test-webhook */
  async testWebhook(webhook, options) {
    return this.#do('testWebhook', 'POST', `/v1/webhooks/${part('webhook', webhook)}/test`, { once: true }, options);
  }

  /** Every try to reach this address in the last 14 days: the status your server gave, the time it took and the first 500 characters of its answer. https://tradecopierapi.com/docs/webhooks/#list-deliveries */
  async listDeliveries(webhook, query, options) {
    return this.#do('listDeliveries', 'GET', `/v1/webhooks/${part('webhook', webhook)}/deliveries`, { query, reads: true }, options);
  }

  /** Sends the event of this delivery once more, for example after a fault of your server. https://tradecopierapi.com/docs/webhooks/#send-again */
  async sendAgain(delivery, options) {
    return this.#do('sendAgain', 'POST', `/v1/deliveries/${part('delivery', delivery)}/send-again`, { once: true }, options);
  }

  /** Opens, changes or closes a trade on a sample account, or sends a message to a sample channel or an alert to a sample feed. https://tradecopierapi.com/docs/test-mode/#send-test-trade */
  async sendTestTrade(body, options) {
    return this.#do('sendTestTrade', 'POST', '/v1/test/trades', { body, once: true }, options);
  }

  /** Puts the sample accounts, routes, channels and feeds back to the first day. https://tradecopierapi.com/docs/test-mode/#reset-test */
  async resetTest(options) {
    return this.#do('resetTest', 'POST', '/v1/test/reset', { once: true }, options);
  }
  // ================================================================ the end of the calls
}
