/** Types of TradeCopierAPI for Node.js. Everything a call takes and gives stands under https://tradecopierapi.com/docs/ */
export const VERSION: string;

export interface ClientOptions {
  /** Your key. Without it the variable TCA_KEY counts. */
  key?: string;
  /** What this program is written for. A key of the other mode is refused at once, before anything is sent. */
  mode?: 'test' | 'live';
  /** Milliseconds one call may take at most, with every wait and every second try. 60000 if you leave it out. */
  timeout?: number;
  /** For a stand-in of the API on your own machine. */
  address?: string;
  /** Gets one line for each order and each second try. No line holds your key. */
  log?: (text: string) => void;
}

/** The last argument of every call. */
export interface Options {
  /** Milliseconds for this call, instead of those of the client. */
  timeout?: number;
  /** Stops the waiting. When the call may have arrived by then, you get OutcomeUnknown. */
  signal?: AbortSignal;
}

/** The last argument of every call that must not be done twice. */
export interface OnceOptions extends Options {
  /** Your own number for this call, up to 64 letters, digits and signs. The same number never opens a second trade within 24 hours. Without it one is made. */
  idempotencyKey?: string;
}

/** All errors of this package. */
export class TradeCopierError extends Error {
  /** Name of the call, like placeOrder. */
  readonly call?: string;
  /** Send it along when you write to support. */
  readonly requestId?: string;
  readonly idempotencyKey?: string;
}

/** The API has said no: nothing was opened, changed or charged. Decide by `code`, the sentences can change. */
export class Problem extends TradeCopierError {
  readonly status: number;
  readonly code: ErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly field?: string;
  /** Seconds. */
  readonly retryAfter?: number;
  /** MetaTrader's own number, when the broker has refused an order. */
  readonly brokerCode?: number;
  /** The whole answer, also fields that are newer than this package. */
  readonly body: ProblemBody;
}

/** No answer came, and nothing was done: the call never left this machine, or it only reads. */
export class NoAnswer extends TradeCopierError {
  readonly why: string;
}

/** The call may have been done or not. Ask settle(), and do not send it with a new Idempotency-Key. */
export class OutcomeUnknown extends TradeCopierError {
  readonly why: string;
  /** The answer of the API when there was one, like order_unknown. */
  readonly problem?: Problem;
}

/** This call to your server did not come from us, or it is too old. Answer it with 400 and do nothing. */
export class SignatureWrong extends TradeCopierError {}

/**
 * Gives the event when the call to your server really came from us. Otherwise it throws SignatureWrong.
 * `body` has to be the raw bytes or the raw text as it arrived. `maxAge` is in milliseconds, five minutes if you leave it out.
 */
export function verifyWebhook(
  headers: Headers | Record<string, string | string[] | undefined>,
  body: Uint8Array | string,
  secret: string,
  options?: { maxAge?: number },
): Event;

/** All calls of the API. One client serves a whole program, with as many calls at the same time as you like. */
export class TradeCopier {
  constructor(options?: ClientOptions);

  /** The key decides it. */
  readonly mode: 'test' | 'live';

  /** A call that has no method here yet, because it is newer than this package: api.call('POST', '/v1/routes', { … }). */
  call<T = unknown>(method: string, path: string, body?: object, options?: OnceOptions & { query?: object }): Promise<T>;

  /**
   * Finds out what became of a call after OutcomeUnknown: its answer when it was done, null when it never arrived. Then you may send it anew, with a
   * new Idempotency-Key. Throws Problem when it was refused, and OutcomeUnknown again when nobody knows after `timeout` milliseconds (90000).
   */
  settle<T = OrderResult>(unknown: OutcomeUnknown, options?: Options): Promise<T | null>;

  /** Every entry of a list, page after page: for await (const event of api.each(api.listEvents, { type: 'copy.refused' })) … */
  each<T, Q>(list: (query?: Q, options?: Options) => Promise<Page<T>>, query?: Q): AsyncGenerator<T, void, void>;
  each<T, Q>(list: (id: string, query?: Q, options?: Options) => Promise<Page<T>>, id: string, query?: Q): AsyncGenerator<T, void, void>;
  each<T, Q>(list: (id: string, name: string, query?: Q, options?: Options) => Promise<Page<T>>, id: string, name: string, query?: Q): AsyncGenerator<T, void, void>;

  /** Every new price of up to 20 symbols, for as long as you read. It connects again by itself. https://tradecopierapi.com/docs/price-stream/ */
  streamPrices(account: string, symbols: string | string[], options?: { signal?: AbortSignal }): AsyncGenerator<Price, void, void>;

  // ================================================================ the calls, made from the API file by sdk/generate.py
  /**
   * Says which workspace a key belongs to, whether it works in test or live mode, and whether it may trade.
   * https://tradecopierapi.com/docs/limits/#get-me
   */
  getMe(options?: Options): Promise<Me>;

  /**
   * Shows how many requests this key has left in the running minute, how many accounts are connected and how many are possible.
   * https://tradecopierapi.com/docs/limits/#get-limits
   */
  getLimits(options?: Options): Promise<WorkspaceLimits>;

  /**
   * Accounts, copies, refusals and requests of the last days, the oldest day first and today at the end.
   * https://tradecopierapi.com/docs/limits/#get-usage
   */
  getUsage(query?: { days?: number }, options?: Options): Promise<Usage>;

  /**
   * Your balance, the price of each product at the number of accounts you have, the paid places and the charges of the next 30 days.
   * https://tradecopierapi.com/docs/limits/#get-billing
   */
  getBilling(options?: Options): Promise<Billing>;

  /**
   * From now on no account of this mode opens anything new, neither a copy nor an order by API.
   * https://tradecopierapi.com/docs/limits/#stop-all
   */
  stopAll(options?: OnceOptions): Promise<StopAll>;

  /**
   * Ends the stop for all accounts of this mode.
   * https://tradecopierapi.com/docs/limits/#start-all
   */
  startAll(options?: OnceOptions): Promise<StopAll>;

  /**
   * Type a few letters of the server and get the exact names that hold them, those that begin with the letters first.
   * https://tradecopierapi.com/docs/accounts/#find-servers
   */
  findServers(query?: { platform?: 'mt4' | 'mt5'; q?: string; limit?: number; cursor?: string }, options?: Options): Promise<Page<Server>>;

  /**
   * Sends us the name of a server that `GET /v1/servers` does not have.
   * https://tradecopierapi.com/docs/accounts/#ask-for-server
   */
  askForServer(body: ServerRequestIn, options?: OnceOptions): Promise<ServerRequest>;

  /**
   * Says whether a server belongs to a prop firm, before you connect anything.
   * https://tradecopierapi.com/docs/accounts/#check-prop-fund
   */
  checkPropFund(query?: { server: string; kind?: AccountKind }, options?: Options): Promise<PropFund>;

  /**
   * Sends us your wish for a server of your own with a dedicated IP address, on which HFT is supported.
   * https://tradecopierapi.com/docs/accounts/#ask-for-dedicated-ip
   */
  askForDedicatedIp(body: DedicatedIpIn, options?: OnceOptions): Promise<DedicatedIp>;

  /**
   * All accounts you have connected in this mode, the newest first.
   * https://tradecopierapi.com/docs/accounts/#list-accounts
   */
  listAccounts(query?: { state?: AccountState; kind?: AccountKind; limit?: number; cursor?: string }, options?: Options): Promise<Page<Account>>;

  /**
   * Adds an own MT4 or MT5 account and starts its MetaTrader in the cloud.
   * https://tradecopierapi.com/docs/accounts/#connect-account
   */
  connectAccount(body: AccountCreate, options?: OnceOptions): Promise<Account>;

  /**
   * One account with its state, its routes and its limits.
   * https://tradecopierapi.com/docs/accounts/#get-account
   */
  getAccount(account: string, options?: Options): Promise<Account>;

  /**
   * Changes your own name for the account.
   * https://tradecopierapi.com/docs/accounts/#rename-account
   */
  renameAccount(account: string, body: AccountPatch, options?: Options): Promise<Account>;

  /**
   * Ends all routes of the account, signs it out and deletes the stored password.
   * https://tradecopierapi.com/docs/accounts/#remove-account
   */
  removeAccount(account: string, options?: Options): Promise<null>;

  /**
   * For an account whose password was changed at the broker or refused at the sign-in.
   * https://tradecopierapi.com/docs/accounts/#set-password
   */
  setPassword(account: string, body: PasswordIn, options?: OnceOptions): Promise<Account>;

  /**
   * Starts an account that you stopped, that was refused, or whose paid time has ended.
   * https://tradecopierapi.com/docs/accounts/#start-account
   */
  startAccount(account: string, body?: StartIn, options?: OnceOptions): Promise<Account>;

  /**
   * Shuts down the MetaTrader of this account.
   * https://tradecopierapi.com/docs/accounts/#stop-account
   */
  stopAccount(account: string, options?: OnceOptions): Promise<Account>;

  /**
   * Ends the MetaTrader of this account and signs in again.
   * https://tradecopierapi.com/docs/accounts/#restart-account
   */
  restartAccount(account: string, options?: OnceOptions): Promise<Account>;

  /**
   * Puts another MetaTrader account into the same place.
   * https://tradecopierapi.com/docs/accounts/#replace-account
   */
  replaceAccount(account: string, body: AccountReplace, options?: OnceOptions): Promise<Account>;

  /**
   * How an account of the kind `telegram` or `tradingview` trades: lots, stops, targets, limits, hours.
   * https://tradecopierapi.com/docs/telegram/#get-rules
   */
  getRules(account: string, options?: Options): Promise<Rules>;

  /**
   * Replaces the whole set.
   * https://tradecopierapi.com/docs/telegram/#set-rules
   */
  setRules(account: string, body: Rules, options?: Options): Promise<Rules>;

  /**
   * Stops an account when a day or the whole account has lost too much, whatever its routes say.
   * https://tradecopierapi.com/docs/accounts/#set-protection
   */
  setProtection(account: string, body: Protection, options?: Options): Promise<Protection>;

  /**
   * Balance, equity and margin of the account at this moment, in its own currency.
   * https://tradecopierapi.com/docs/accounts/#get-balance
   */
  getBalance(account: string, options?: Options): Promise<Balance>;

  /**
   * All trades that are open on this account, the newest first: copies, orders by API and trades you opened by hand.
   * https://tradecopierapi.com/docs/accounts/#list-positions
   */
  listPositions(account: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<Position>>;

  /**
   * Limit and stop orders that still wait for their price.
   * https://tradecopierapi.com/docs/accounts/#list-orders
   */
  listOrders(account: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<PendingOrder>>;

  /**
   * Opens a trade at the market, or leaves a pending order at the broker.
   * https://tradecopierapi.com/docs/orders/#place-order
   */
  placeOrder(account: string, body: OrderCreate, options?: OnceOptions): Promise<OrderResult>;

  /**
   * Deals of the last days, starting with the newest one.
   * https://tradecopierapi.com/docs/accounts/#list-history
   */
  listHistory(account: string, query?: { days?: number; limit?: number; cursor?: string }, options?: Options): Promise<Page<Deal>>;

  /**
   * What happened in the MetaTrader of this account, in plain sentences: sign-ins, opened and closed trades, refused orders.
   * https://tradecopierapi.com/docs/accounts/#get-log
   */
  getLog(account: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<LogLine>>;

  /**
   * All symbols of this broker under its own names, with digits, lot steps and the smallest distance for a stop.
   * https://tradecopierapi.com/docs/price-stream/#list-symbols
   */
  listSymbols(account: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<Symbol>>;

  /**
   * One symbol of this broker.
   * https://tradecopierapi.com/docs/price-stream/#get-symbol
   */
  getSymbol(account: string, symbol: string, options?: Options): Promise<Symbol>;

  /**
   * Bid and ask of one symbol at this moment.
   * https://tradecopierapi.com/docs/price-stream/#get-price
   */
  getPrice(account: string, symbol: string, options?: Options): Promise<Price>;

  /**
   * Candles from now back in time, made from bid prices.
   * https://tradecopierapi.com/docs/price-stream/#list-candles
   */
  listCandles(account: string, symbol: string,
              query?: { timeframe?: 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1'; count?: number; limit?: number; cursor?: string },
              options?: Options): Promise<Page<Candle>>;

  /**
   * Moves the price, the stop or the target of an order that still waits.
   * https://tradecopierapi.com/docs/orders/#change-order
   */
  changeOrder(account: string, ticket: string, body: OrderPatch, options?: Options): Promise<OrderResult>;

  /**
   * Deletes an order that is not filled yet, and its pending copies with it.
   * https://tradecopierapi.com/docs/orders/#cancel-order
   */
  cancelOrder(account: string, ticket: string, options?: Options): Promise<OrderResult>;

  /**
   * Changes stop and target of an open trade, or moves the stop to the entry price.
   * https://tradecopierapi.com/docs/orders/#change-position
   */
  changePosition(account: string, ticket: string, body: PositionPatch, options?: Options): Promise<OrderResult>;

  /**
   * Closes an open trade at the market, all of it or a part.
   * https://tradecopierapi.com/docs/orders/#close-position
   */
  closePosition(account: string, ticket: string, body?: CloseIn, options?: OnceOptions): Promise<OrderResult>;

  /**
   * Every order, change and close that came in by API for this account, with its result and its request id, the newest first.
   * https://tradecopierapi.com/docs/orders/#list-order-log
   */
  listOrderLog(account: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<OrderLogLine>>;

  /**
   * All routes of this mode, the newest first.
   * https://tradecopierapi.com/docs/trade-copier/#list-routes
   */
  listRoutes(query?: { source?: string; target?: string; state?: RouteState; limit?: number; cursor?: string },
             options?: Options): Promise<Page<Route>>;

  /**
   * Joins one source to one account.
   * https://tradecopierapi.com/docs/trade-copier/#create-route
   */
  createRoute(body: RouteCreate, options?: OnceOptions): Promise<Route>;

  /**
   * One route with its rules, its state and the number of copies that are open.
   * https://tradecopierapi.com/docs/trade-copier/#get-route
   */
  getRoute(route: string, options?: Options): Promise<Route>;

  /**
   * Send only what changes, everything else stays.
   * https://tradecopierapi.com/docs/trade-copier/#change-route
   */
  changeRoute(route: string, body: RoutePatch, options?: Options): Promise<Route>;

  /**
   * Ends the copying for good.
   * https://tradecopierapi.com/docs/trade-copier/#delete-route
   */
  deleteRoute(route: string, options?: Options): Promise<null>;

  /**
   * Closes every open copy of this route at the market and deletes the pending ones.
   * https://tradecopierapi.com/docs/trade-copier/#close-copies
   */
  closeCopies(route: string, options?: OnceOptions): Promise<CloseCopies>;

  /**
   * Whether somebody is signed in, and who.
   * https://tradecopierapi.com/docs/telegram/#get-telegram
   */
  getTelegram(options?: Options): Promise<Telegram>;

  /**
   * Decides whether a message is read again after its author has edited it.
   * https://tradecopierapi.com/docs/telegram/#change-telegram
   */
  changeTelegram(body: TelegramPatch, options?: Options): Promise<Telegram>;

  /**
   * Ends the session and deletes it.
   * https://tradecopierapi.com/docs/telegram/#end-telegram
   */
  endTelegram(options?: Options): Promise<null>;

  /**
   * Asks Telegram to send a code to the app of this person.
   * https://tradecopierapi.com/docs/telegram/#start-telegram
   */
  startTelegram(body: PhoneIn, options?: OnceOptions): Promise<Telegram>;

  /**
   * Hands in the code from the Telegram app.
   * https://tradecopierapi.com/docs/telegram/#send-telegram-code
   */
  sendTelegramCode(body: CodeIn, options?: OnceOptions): Promise<Telegram>;

  /**
   * Needed only in the state `password_needed`: the password this person has set in Telegram for new devices.
   * https://tradecopierapi.com/docs/telegram/#send-telegram-password
   */
  sendTelegramPassword(body: TelegramPasswordIn, options?: OnceOptions): Promise<Telegram>;

  /**
   * Whether the code was scanned.
   * https://tradecopierapi.com/docs/telegram/#get-telegram-qr
   */
  getTelegramQr(options?: Options): Promise<TelegramQr>;

  /**
   * Gives a text to draw as a QR code.
   * https://tradecopierapi.com/docs/telegram/#start-telegram-qr
   */
  startTelegramQr(body: QrIn, options?: OnceOptions): Promise<TelegramQr>;

  /**
   * Channels, groups and chats of the person who is signed in.
   * https://tradecopierapi.com/docs/telegram/#list-channels
   */
  listChannels(query?: { refresh?: boolean; limit?: number; cursor?: string }, options?: Options): Promise<Page<Channel>>;

  /**
   * Switches reading on or off and sets a lot, a symbol or a topic for this one channel.
   * https://tradecopierapi.com/docs/telegram/#change-channel
   */
  changeChannel(channel: string, body: ChannelPatch, options?: Options): Promise<Channel>;

  /**
   * Messages of the channels that are read, the newest first, each with what was read in it and what every account made of it.
   * https://tradecopierapi.com/docs/telegram/#list-messages
   */
  listMessages(query?: { channel?: string; limit?: number; cursor?: string }, options?: Options): Promise<Page<Message>>;

  /**
   * Reads a text exactly as a message of a channel is read, and says what was found in it.
   * https://tradecopierapi.com/docs/telegram/#test-message
   */
  testMessage(body: TestMessage, options?: Options): Promise<MessageReading>;

  /**
   * Your feeds with their settings, the number of alerts today and the routes that use them.
   * https://tradecopierapi.com/docs/tradingview/#list-feeds
   */
  listFeeds(query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<Feed>>;

  /**
   * Makes a secret address for your alerts.
   * https://tradecopierapi.com/docs/tradingview/#create-feed
   */
  createFeed(body?: FeedIn, options?: OnceOptions): Promise<Feed>;

  /**
   * Send only what changes.
   * https://tradecopierapi.com/docs/tradingview/#change-feed
   */
  changeFeed(feed: string, body: FeedPatch, options?: Options): Promise<Feed>;

  /**
   * Its address stops working at once, and its routes end.
   * https://tradecopierapi.com/docs/tradingview/#delete-feed
   */
  deleteFeed(feed: string, options?: Options): Promise<null>;

  /**
   * Shows the complete address once more.
   * https://tradecopierapi.com/docs/tradingview/#get-feed-address
   */
  getFeedAddress(feed: string, options?: Options): Promise<FeedAddress>;

  /**
   * Gives the feed another address, for example because somebody has seen the old one.
   * https://tradecopierapi.com/docs/tradingview/#rotate-feed
   */
  rotateFeed(feed: string, options?: OnceOptions): Promise<Feed>;

  /**
   * All alerts of the last 30 days, the newest first, refused ones too.
   * https://tradecopierapi.com/docs/tradingview/#list-alerts
   */
  listAlerts(query?: { feed?: string; limit?: number; cursor?: string }, options?: Options): Promise<Page<Alert>>;

  /**
   * TradingView calls this address when an alert fires.
   * https://tradecopierapi.com/docs/tradingview/#receive-alert
   */
  receiveAlert(code: string, body: AlertBody, options?: Options): Promise<AlertAnswer>;

  /**
   * What happened to trades, accounts, messages and alerts, the newest first, at most 90 days back.
   * https://tradecopierapi.com/docs/webhooks/#list-events
   */
  listEvents(query?: { route?: string; account?: string; type?: EventType; result?: 'copied' | 'refused'; reason?: Reason; since?: string; limit?: number; cursor?: string },
             options?: Options): Promise<Page<Event>>;

  /**
   * Your addresses with their events, and whether they answer.
   * https://tradecopierapi.com/docs/webhooks/#list-webhooks
   */
  listWebhooks(query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<Webhook>>;

  /**
   * Every event of the types you choose is sent to this address as a signed POST.
   * https://tradecopierapi.com/docs/webhooks/#create-webhook
   */
  createWebhook(body: WebhookIn, options?: OnceOptions): Promise<Webhook>;

  /**
   * Send only what changes: address, events, name, on or off.
   * https://tradecopierapi.com/docs/webhooks/#change-webhook
   */
  changeWebhook(webhook: string, body: WebhookPatch, options?: Options): Promise<Webhook>;

  /**
   * Nothing is sent to this address any more, and the list of its deliveries goes with it.
   * https://tradecopierapi.com/docs/webhooks/#delete-webhook
   */
  deleteWebhook(webhook: string, options?: Options): Promise<null>;

  /**
   * Gives the webhook another secret and shows it once.
   * https://tradecopierapi.com/docs/webhooks/#rotate-webhook-secret
   */
  rotateWebhookSecret(webhook: string, options?: OnceOptions): Promise<Webhook>;

  /**
   * Sends an event of the type `ping` to this address, also while the webhook is off.
   * https://tradecopierapi.com/docs/webhooks/#test-webhook
   */
  testWebhook(webhook: string, options?: OnceOptions): Promise<Delivery>;

  /**
   * Every try to reach this address in the last 14 days: the status your server gave, the time it took and the first 500 characters of its answer.
   * https://tradecopierapi.com/docs/webhooks/#list-deliveries
   */
  listDeliveries(webhook: string, query?: { limit?: number; cursor?: string }, options?: Options): Promise<Page<Delivery>>;

  /**
   * Sends the event of this delivery once more, for example after a fault of your server.
   * https://tradecopierapi.com/docs/webhooks/#send-again
   */
  sendAgain(delivery: string, options?: OnceOptions): Promise<Delivery>;

  /**
   * Opens, changes or closes a trade on a sample account, or sends a message to a sample channel or an alert to a sample feed.
   * https://tradecopierapi.com/docs/test-mode/#send-test-trade
   */
  sendTestTrade(body: TestTrade, options?: OnceOptions): Promise<TestTradeResult>;

  /**
   * Puts the sample accounts, routes, channels and feeds back to the first day.
   * https://tradecopierapi.com/docs/test-mode/#reset-test
   */
  resetTest(options?: OnceOptions): Promise<Me>;
  // ================================================================ the end of the calls
}

// ================ types: what the calls take and give, made from the API file by sdk/generate.py

/** The form of every error, sent as `application/problem+json`. */
export interface ProblemBody {
  /** Address of the page about this error. */
  type: string;
  /** The error in a few words. The same code always has the same title. */
  title: string;
  /** The HTTP status once more. */
  status: number;
  /** Fixed word for your program: decide by this one, the sentences can change. New codes can appear. */
  code: string;
  /** What was wrong with this request, in a sentence for people. */
  detail: string;
  /** The field of your request that caused it, with a dot between a field and the field inside of it. Only there when it was one field. */
  field?: string;
  /** Seconds to wait before the next try, the same as in the header `Retry-After`. Only there when waiting helps. */
  retry_after?: number;
  /** MetaTrader's own number. Only there when the broker has refused an order. */
  broker_code?: number;
  /** What the call would cost. Only there when it was refused because of money. */
  charge?: Charge;
  /** The notice and the two ways with their prices. Only there with the code `prop_fund_needs_yes`. */
  prop_fund?: PropFund;
  /** Number of this request. Send it along when you write to support. */
  request_id: string;
}

/** A key and its workspace. */
export interface Me {
  /** Your workspace. Accounts, routes, events and keys belong to it. */
  workspace: string;
  /** `test` works on sample accounts, `live` on real ones. The key decides. */
  mode: 'test' | 'live';
  /** Whether all copying of this mode is stopped, see `POST /v1/stop-all`. */
  stopped: boolean;
  /** The key you have sent. */
  key?: {
    /** The name you gave it in the dashboard. */
    name: string;
    /**
     * What it may do.
     * - `read`: reads everything and changes nothing
     * - `trade`: may trade and change things too
     */
    scope: 'read' | 'trade';
    /** Time at which it ends by itself, `null` when it has no end. */
    ends_at: string | null;
  };
}

/** Limits of this key and of the workspace. */
export interface WorkspaceLimits {
  /** Requests a minute for this key. */
  requests_per_minute: number;
  /** What is left of them in the running minute, after this call. */
  requests_left: number;
  /** Price streams that can be open at the same time. */
  price_streams: number;
  /** Accounts you can connect in this mode. */
  accounts: number;
  /** Accounts you have connected. */
  accounts_used: number;
  /** Whether you can connect one more now. `false` in live mode means that our servers have no free place for you yet. */
  room_for_new_accounts: boolean;
}

/** What was used, day by day. */
export interface Usage {
  /** One entry for each day, the oldest first. The last one is today and still grows. */
  days: {
    /** The day, from 00:00 to 24:00 UTC. */
    date: string;
    /** Accounts that were connected. */
    accounts: number;
    /** Copies that were opened. */
    copied: number;
    /** Copies that were refused. The events hold the reason of each one. */
    refused: number;
    /** Calls to the API. */
    requests: number;
    /** Those of them that ended with a status of 400 or higher. */
    errors: number;
  }[];
}

/** Money of the workspace. Sums are US dollars as text with two decimals. Sample accounts cost nothing and are not counted. */
export interface Billing {
  /** Currency of all sums. */
  currency: string;
  /** What you have added and not used yet. */
  balance: string;
  /** Until this day the balance pays for everything that renews. `null` when nothing renews. */
  covers_until: string | null;
  /**
   * What the accounts are used for. Changed in the dashboard, it counts from the next charge.
   * - `own`: your own trading
   * - `business`: for a business, for others, or in an app or service you sell. Costs 10% more
   */
  use: 'own' | 'business';
  /** The three products. Each one counts its own live accounts, and more accounts make each of them cost less. */
  products: ({
    /**
     * The product.
     * - `copy`: MT4/MT5 copier
     * - `telegram`: Telegram copier
     * - `tradingview`: TradingView copier
     */
    kind: 'copy' | 'telegram' | 'tradingview';
    /** Live accounts you have in it. */
    accounts: number;
    /** A month for each of them, before the 10% for business use. */
    price_an_account: string;
    /** A month for all of them together. */
    price_a_month: string;
    /** A month for one account more. */
    next_account: string;
  })[];
  /** Paid places. Every account has a month of its own. */
  paid: ({
    /**
     * The product the place belongs to.
     * - `copy`: MT4/MT5 copier
     * - `telegram`: Telegram copier
     * - `tradingview`: TradingView copier
     */
    kind: 'copy' | 'telegram' | 'tradingview';
    /** The account in this place. `null`: it is free, and your next account of this kind takes it without a new charge. */
    account: string | null;
    /** End of the paid month. */
    until: string;
    /** `true`: the next month is taken from the balance. `false`: the place ends. Changed in the dashboard. */
    renews: boolean;
  })[];
  /** The trial on live accounts. */
  trial: Trial;
  /** Charges of the next 30 days, the nearest first. */
  next: {
    /** Day of the charge. */
    on: string;
    /** What will be taken. */
    charge: Charge;
  }[];
  /** What calls with a key may take from the balance within 30 days. A key can read this limit, only the dashboard can change it. */
  keys_may_spend: {
    /** The limit. */
    limit: string;
    /** What was taken in the last 30 days. */
    used: string;
  };
}

/** A sum that was taken from the balance or would be taken, in US dollars as text with two decimals. */
export interface Charge {
  /**
   * The product.
   * - `copy`: MT4/MT5 copier
   * - `telegram`: Telegram copier
   * - `tradingview`: TradingView copier
   */
  kind: 'copy' | 'telegram' | 'tradingview';
  /** Accounts it pays for. */
  accounts: number;
  /** One account for a month, at the number of accounts you have then. */
  price_an_account: string;
  /** Accounts times price. */
  amount: string;
  /** The 10% for business use. `0.00` for your own trading. */
  business: string;
  /** What is taken from the balance. This is the number `max_charge` has to reach. */
  total: string;
  /** Paid until then. `null` when the month begins with the first connection. */
  until: string | null;
}

/** The trial on live accounts: two days, one product, one account, up to 10 signals a day, while places are free. */
export interface Trial {
  /**
   * Whether you can have it.
   * - `open`: you can start it in the dashboard
   * - `running`: it is running
   * - `over`: it was used, or something was paid before
   * - `not_offered`: no place is free at the moment
   */
  state: 'open' | 'running' | 'over' | 'not_offered';
  /**
   * The product you chose, `null` before it begins.
   * - `copy`: MT4/MT5 copier
   * - `telegram`: Telegram copier
   * - `tradingview`: TradingView copier
   */
  kind: 'copy' | 'telegram' | 'tradingview' | null;
  /** Its end, two days after the first route. `null` before it begins. */
  until: string | null;
  /** Signals of today. Each new trade of the source, each message and each alert is one, however many accounts copy it. */
  signals_today: number;
  /** How many a day are copied. Closes and changes are not counted. */
  signals_a_day: number;
}

/** State of the switch for all copying. */
export interface StopAll {
  /**
   * What counts now.
   * - `stopped`: nothing new is opened
   * - `running`: new trades are copied
   */
  state: 'stopped' | 'running';
  /** Routes the switch holds back or lets go on. Those you paused yourself are not counted. */
  routes: number;
}

/** A MetaTrader server of a broker. */
export interface Server {
  /** Its name, spelled the way the sign-in needs it. */
  server: string;
  /** Version of MetaTrader it is for. */
  platform: 'mt4' | 'mt5';
  /** `true` when an account of ours has signed in there before. */
  checked: boolean;
  /** Name of the prop firm it belongs to, `null` for all others. Show the notice of `GET /v1/prop-fund` when your customer picks one. */
  prop_firm: string | null;
}

/** The server we should add. */
export interface ServerRequestIn {
  /** Version of MetaTrader it is for. */
  platform: 'mt4' | 'mt5';
  /** Its name, as the sign-in window of MetaTrader shows it. */
  server: string;
  /** Name or website of the broker. It helps us to find the server. Never a password. */
  note?: string;
}

/** Your request as we have noted it. */
export interface ServerRequest {
  /** Id of your letter to us. */
  id: string;
  /** Version of MetaTrader. */
  platform: 'mt4' | 'mt5';
  /** The server. */
  server: string;
}

/** A server that may belong to a prop firm, and the two ways an account there can go. */
export interface PropFund {
  /** Name of the prop firm, `null` when we do not know the server as one. */
  firm: string | null;
  /** What your customer has to read before the choice. Show it word for word. */
  notice: string;
  /** The way with `shared_ip_ok`: the IP address that other customers use too, at the own risk of the customer. */
  shared_ip: {
    /** Whether HFT is supported there. */
    hft: boolean;
    /** One account for a month. */
    price_an_account: string;
  };
  /** The way with `POST /v1/dedicated-ip`: a server of your own with an IP address of its own, set up on request. */
  dedicated_ip: {
    /** Whether HFT is supported there. */
    hft: boolean;
    /** One account for a month, with the dedicated IP address. */
    price_an_account: string;
    /** The part of it that the dedicated IP address adds. */
    extra_an_account: string;
  };
}

/** What you need. */
export interface DedicatedIpIn {
  /** The product. */
  kind?: AccountKind;
  /** How many accounts shall run on it. */
  accounts?: number;
  /** Server of your firm or broker. */
  server?: string;
  /** Anything we should know, for example from when. Never a password. */
  note?: string;
}

/** Your wish as we have noted it. Nothing was charged. */
export interface DedicatedIp {
  /** Id of your letter to us. */
  id: string;
  /** The product. */
  kind: AccountKind;
  /** How many accounts. */
  accounts: number;
  /** Whether HFT is supported on it. */
  hft: boolean;
  /** One account for a month, with the dedicated IP address. */
  price_an_account: string;
  /** All of them for a month, without the part for business use. */
  price_a_month: string;
}

/**
 * Where an account stands. Only `connected` accounts copy and trade.
 * - `waiting_for_room`: waits for a place on our servers, starts by itself and costs nothing until then
 * - `connecting`: MetaTrader starts and signs in, `step` says how far it is
 * - `connected`: signed in and ready
 * - `idle`: no route uses it, so its MetaTrader stands still until the next one
 * - `disconnected`: the broker's server does not answer. We keep trying
 * - `login_refused`: the broker refused the number or the password. Send the password again
 * - `server_unknown`: there is no server with this name. Look the name up and replace the account
 * - `trading_off`: the sign-in works, but trading does not: the broker forbids automated trading, or this is the investor password
 * - `in_review`: we have to look at it. You get a mail and have nothing to do
 * - `limit_reached`: a loss limit was reached. Nothing new is opened, closing works
 * - `stopped`: you stopped it
 * - `unpaid`: the paid time has ended. Start it with `max_charge`
 */
export type AccountState = 'waiting_for_room' | 'connecting' | 'connected' | 'idle' | 'disconnected' | 'login_refused' | 'server_unknown' | 'trading_off' |
                           'in_review' | 'limit_reached' | 'stopped' | 'unpaid';

/**
 * Where the trades of an account come from. An account has one kind and keeps it.
 * - `copy`: trades with your other accounts, as source or as target, and by API
 * - `telegram`: gets its trades from Telegram channels
 * - `tradingview`: gets its trades from TradingView feeds
 */
export type AccountKind = 'copy' | 'telegram' | 'tradingview';

/** An own account to connect. */
export interface AccountCreate {
  /** Version of MetaTrader. An MT4 number does not work on an MT5 server. */
  platform: 'mt4' | 'mt5';
  /** Account number, 3 to 15 digits. */
  login: string;
  /** The trading password. For an account that only sends, the investor password is enough. It is stored encrypted for the MetaTrader that signs in with it, and no call ever gives it back. */
  password: string;
  /**
   * Which of the two passwords it is.
   * - `trading`: can open and close trades
   * - `investor`: can only read. The account can be a source and nothing else, and it starts with its first route
   */
  password_type?: 'trading' | 'investor';
  /** Name of the server, exactly as MetaTrader shows it in the login window. */
  server: string;
  /** Your own name for the account. */
  label?: string;
  /** Where its trades come from. This cannot be changed later: for another kind remove the account and connect it again. */
  kind?: AccountKind;
  /** Needed for the kinds `telegram` and `tradingview`, refused for `copy`: the channel or feed to follow. The route is made together with the account. */
  source?: Source;
  /** Only for the kinds `telegram` and `tradingview`: lots, stops, limits, hours. Without them the defaults count, with 0.01 lot for each order. */
  rules?: Rules;
  /** Needed for a server of a prop firm: `true` says that the customer has read the notice and accepts the risk of the shared IP address. Send it only after that person has chosen it, never by default. */
  shared_ip_ok?: boolean;
  /** The most this call may take from your balance, in US dollars, like `"6.00"`. Without it a call that costs money takes nothing and answers `charge_needs_yes` with the sum. */
  max_charge?: string;
}

/** Only needed when the paid time has ended. */
export interface StartIn {
  /** The most this call may take from your balance, in US dollars, like `"6.00"`. Without it nothing is taken, and the answer `charge_needs_yes` names the sum. */
  max_charge?: string;
}

/** A new name. */
export interface AccountPatch {
  /** Your own name for the account. An empty text takes it away. */
  label: string;
}

/** A new password. */
export interface PasswordIn {
  /** The trading password as the broker knows it now. */
  password: string;
}

/** The MetaTrader account that takes the place. */
export interface AccountReplace {
  /** Version of MetaTrader. Without it the version stays the same. */
  platform?: 'mt4' | 'mt5';
  /** Number of the new account, 3 to 15 digits. */
  login: string;
  /** Its trading password. */
  password: string;
  /** Its server, exactly as MetaTrader shows it. */
  server: string;
  /** Your own name for it. Without it the old name stays. */
  label?: string;
  /** Needed when the new server belongs to a prop firm, as with a new account. The yes of the old account does not count for it. */
  shared_ip_ok?: boolean;
}

/** An MT4 or MT5 account in your workspace. */
export interface Account {
  /** Id of the account. It stays when you replace the MetaTrader account behind it. */
  id: string;
  /** Your own name for it. */
  label: string;
  /** Version of MetaTrader. */
  platform: 'mt4' | 'mt5';
  /** Last four digits of the account number. The whole number is never shown. */
  login_end: string;
  /** Server of the broker. */
  server: string;
  /** Where its trades come from. This cannot be changed later. */
  kind: AccountKind;
  /** Where the account stands now. */
  state: AccountState;
  /**
   * How far the sign-in is. `null` in every state except `connecting`.
   * - `starting`: MetaTrader is starting
   * - `signing_in`: it signs in to the broker, up to two minutes
   * - `enabling_trading`: automated trading is being switched on
   */
  step: 'starting' | 'signing_in' | 'enabling_trading' | null;
  /** The state in a sentence, with what to do about it. */
  state_text: string;
  /** Time since which it has this state. */
  since: string;
  /** `true` for a demo account, `false` for real money, `null` before the first sign-in. */
  demo: boolean | null;
  /** Ids of the routes that use it, as source or as target. */
  routes: string[];
  /** End of the paid month. `null` for a sample account and before the first connection. */
  paid_until: string | null;
  /** Whether the next month is paid from the balance. Changed in the dashboard. */
  renews: boolean;
  /** Whether it runs in the trial. */
  trial: boolean;
  /** Your own limits for orders by API. */
  order_limits: OrderLimits;
  /** The loss protection, `null` when none was set. */
  protection: Protection | null;
  /** Name of the prop firm its server belongs to, `null` for all others. */
  prop_firm: string | null;
  /** Time at which `shared_ip_ok` was sent for it, `null` when it was not. */
  shared_ip_ok_at: string | null;
  /** Time at which you connected it. */
  created_at: string;
}

/** Stops an account that loses too much. */
export interface Protection {
  /** Most an account may lose in a day, in percent of its balance at 00:00 UTC. Closed and open trades count together. `0` is off. */
  daily_loss_percent?: number;
  /** Most it may lose altogether, in percent below the highest equity since you set this. Open trades count. `0` is off. */
  total_loss_percent?: number;
  /**
   * What happens when a limit is reached.
   * - `tell`: nothing is stopped, you only get the event `protection.tripped`
   * - `stop_copying`: nothing new is opened. After a daily limit until 00:00 UTC, after a total limit until you set the protection again
   * - `close_all`: the same, and all open trades of the account are closed
   */
  then?: 'tell' | 'stop_copying' | 'close_all';
}

/** Your own limits for orders by API. Only the dashboard can change them, so that a stolen key cannot lift them. */
export interface OrderLimits {
  /** Largest order, in lots. */
  max_lot: number;
  /** Whether an order without a stop is refused. */
  stop_required: boolean;
  /** Most orders a day, counted from 00:00 UTC. Changes and closes are not counted. */
  max_per_day: number;
}

/** Figures of an account, in its own currency. */
export interface Balance {
  /** Balance without the open trades. */
  balance: number;
  /** Balance together with what the open trades stand at. */
  equity: number;
  /** Margin the open trades hold. */
  margin: number;
  /** What is left for new trades: equity minus margin. */
  free_margin: number;
  /** Equity in percent of the margin. `null` when no trade is open. */
  margin_level: number | null;
  /** Leverage of the account: 500 stands for 1:500. */
  leverage: number;
  /** Currency of the account. */
  currency: string;
  /** Time of these figures. */
  at: string;
}

/** An open trade. */
export interface Position {
  /** MetaTrader's number of the trade. Changing and closing need it. */
  ticket: string;
  /** Name of the symbol at this broker. */
  symbol: string;
  /** Direction of the trade. */
  side: 'buy' | 'sell';
  /** Size that is still open. */
  lots: number;
  /** Price at which it was opened. */
  open_price: number;
  /** Price at which it would be closed now: the bid for a buy, the ask for a sell. */
  price: number;
  /** Stop loss as a price, `null` when there is none. */
  stop: number | null;
  /** Target (take profit) as a price, `null` when there is none. */
  target: number | null;
  /** What the trade stands at now, in the currency of the account. Commission and swap are not in it. */
  profit: number;
  /** Time at which it was opened. */
  opened_at: string;
  /** The route that opened it, `null` when it is no copy. */
  route: string | null;
  /** Comment at the broker. Orders by API end with 8 characters of their request id. */
  comment: string;
}

/** An order that waits for its price. */
export interface PendingOrder {
  /** Number of the order. The trade keeps it when the order is filled. */
  ticket: string;
  /** Name of the symbol at this broker. */
  symbol: string;
  /**
   * When it is filled.
   * - `buy_limit`: buys when the price falls to `price`
   * - `sell_limit`: sells when the price rises to `price`
   * - `buy_stop`: buys when the price rises to `price`
   * - `sell_stop`: sells when the price falls to `price`
   */
  type: 'buy_limit' | 'sell_limit' | 'buy_stop' | 'sell_stop';
  /** Size of the order. */
  lots: number;
  /** Price it waits for. */
  price: number;
  /** Stop loss as a price, `null` when there is none. */
  stop: number | null;
  /** Target (take profit) as a price, `null` when there is none. */
  target: number | null;
  /** Time at which it was placed. */
  placed_at: string;
  /** The route that copied it, `null` when it is no copy. */
  route: string | null;
}

/** One purchase or sale at the broker. A trade consists of at least two. */
export interface Deal {
  /** Number of the deal. */
  ticket: string;
  /** Ticket of the trade it belongs to. */
  position: string;
  /** Name of the symbol at this broker. */
  symbol: string;
  /** Direction of the deal. The deal that closes a buy is a sell. */
  side: 'buy' | 'sell';
  /**
   * What it did to the trade.
   * - `in`: opened it
   * - `out`: closed it, or a part of it
   */
  entry: 'in' | 'out';
  /** Size of the deal. */
  lots: number;
  /** Price of the deal. */
  price: number;
  /** Result of the deal in the currency of the account. `0` for the one that opened the trade. */
  profit: number;
  /** Commission, as a negative number. */
  commission: number;
  /** Interest for holding the trade over night. Negative when you paid it. */
  swap: number;
  /** Time of the deal. */
  at: string;
}

/** One line of the account log. */
export interface LogLine {
  /** When it happened. */
  at: string;
  /** How serious it is. */
  level: 'info' | 'warning' | 'error';
  /** What happened. */
  text: string;
}

/** A symbol at one broker. */
export interface Symbol {
  /** Its name at this broker. */
  name: string;
  /** Its plain name, the same for every broker. */
  base_name: string;
  /** Digits after the point in a price. */
  digits: number;
  /** Smallest lot. */
  lot_min: number;
  /** Largest lot. */
  lot_max: number;
  /** Lots go up in these steps. Copies are rounded down to a step. */
  lot_step: number;
  /** Units in one lot. 100,000 for a currency pair at most brokers. */
  contract_size: number;
  /** Smallest distance from the price to a stop or target, in points. `0` when the broker asks for none. */
  stop_level_points: number;
}

/** Bid and ask of one symbol. */
export interface Price {
  /** Plain name of the symbol. */
  symbol: string;
  /** Its name at this broker. */
  name: string;
  /** Price at which you can sell. */
  bid: number;
  /** Price at which you can buy. */
  ask: number;
  /** Time of this price. */
  at: string;
}

/** One candle, made from bid prices. */
export interface Candle {
  /** Time at which it begins. */
  at: string;
  /** First bid. */
  open: number;
  /** Highest bid. */
  high: number;
  /** Lowest bid. */
  low: number;
  /** Last bid. In the running candle this is the present one. */
  close: number;
  /** Number of price changes in this time. */
  volume: number;
}

/** An order for one account. */
export interface OrderCreate {
  /**
   * How it is filled.
   * - `market`: at once, at the price of this moment
   * - `limit`: waits for a better price: below the market for a buy, above it for a sell
   * - `stop`: waits until the market reaches its price: above it for a buy, below it for a sell
   */
  type: 'market' | 'limit' | 'stop';
  /** Direction of the trade. */
  side: 'buy' | 'sell';
  /** Name of the symbol. The plain name works at every broker. */
  symbol: string;
  /** Size in lots. It has to fit the lot step of the symbol and your own `max_lot`, which is 1.00 at the start. */
  lots: number;
  /** Price the order waits for. Needed for `limit` and `stop`, refused for `market`. */
  price?: number;
  /** Stop loss as a price. Without it the trade has none. */
  stop?: number;
  /** Target (take profit) as a price. Without it the trade has none. */
  target?: number;
  /** How far the price may move until a market order is filled, in points. 10 points are one pip. */
  max_slippage_points?: number;
  /** Your own note, up to 20 characters. We add a space and 8 characters of the request id, so that the order can be found at the broker. */
  comment?: string;
  /** Number by which programs in MetaTrader know their own trades. */
  magic?: number;
}

/** What changes. At least one field is needed. */
export interface OrderPatch {
  /** New price the order waits for. */
  price?: number;
  /** New stop loss as a price. `0` takes it away. */
  stop?: number;
  /** New target (take profit) as a price. `0` takes it away. */
  target?: number;
}

/** What changes. At least one field is needed, and what you leave out stays. */
export interface PositionPatch {
  /** New stop loss as a price. `0` takes it away. */
  stop?: number;
  /** New target (take profit) as a price. `0` takes it away. */
  target?: number;
  /** `true` moves the stop to the price at which the trade was opened. Send this or `stop`, never both. */
  stop_to_entry?: boolean;
}

/** Send it to close a part. */
export interface CloseIn {
  /** Lots to close. Without it the whole trade is closed. What stays open must be at least the smallest lot of the broker. */
  lots?: number;
}

/** What came of an order. */
export interface OrderResult {
  /**
   * What was done.
   * - `done`: a trade was opened, or it was closed, all of it or in part
   * - `placed`: a pending order waits at the broker
   * - `changed`: price, stop or target were changed
   * - `cancelled`: the pending order was deleted
   */
  result: 'done' | 'placed' | 'changed' | 'cancelled';
  /** Number of the trade or of the pending order. */
  ticket: string;
  /** Number of the deal at the broker. Only there when something was bought or sold. */
  deal?: string;
  /** Name of the symbol at this broker. */
  symbol: string;
  /** Price at which it was filled, or the price a pending order waits for. After a change of stop or target: the price at which the trade was opened. */
  price: number;
  /** Lots that were traded, or the size of the order. */
  lots: number;
  /** MetaTrader's own number: 10009 stands for done, 10008 for placed. */
  broker_code: number;
  /** How long it took, in milliseconds. */
  timing_ms: {
    /** From the arrival of your request to this answer. */
    total: number;
    /** The part of it that the broker needed. `0` in test mode. */
    broker: number;
  };
}

/** One order, change or close that came in by API. */
export interface OrderLogLine {
  /** Time of the request. */
  at: string;
  /** Number of the request. */
  request_id: string;
  /** The `Idempotency-Key` you sent with it. When the line broke before an answer came, look for your key here: if it is missing, the request has not arrived. */
  idempotency_key?: string;
  /** Which call it was: `placeOrder`, `changeOrder`, `cancelOrder`, `changePosition` or `closePosition`. */
  call: string;
  /** `done`, `placed`, `changed` or `cancelled` when it worked, otherwise the reason of the refusal, like `no_money`. An order without an answer stands as `unknown` until it is found (`done`) or not (`not_found`). */
  result: string;
  /** MetaTrader's own number, when the broker has answered. */
  broker_code?: number;
  /** Number of the trade or of the pending order, when there is one. */
  ticket?: string;
}

/** How large a copy is. The result is rounded down to a lot step and then kept between `min` and `max`. */
export interface Lots {
  /**
   * How the lot is worked out. `multiplier` and `balance_ratio` need an account as source, because a message or an alert has no lot of its own. The last four need a channel or a feed.
   * - `multiplier`: lots of the source times `value`
   * - `balance_ratio`: lots of the source times balance of the target divided by balance of the source, times `value`
   * - `fixed`: `value` lots each time
   * - `risk_percent`: as many lots as lose `value` percent of the balance when the stop is hit. A trade without a stop is refused
   * - `risk_amount`: the same with a sum in the currency of the account
   * - `per_1000`: 0.01 lot times `value` for each 1,000 of balance
   * - `per_symbol`: a lot for each symbol. Symbols that are not named are refused
   * - `per_target`: a lot for each target, the first one for the first target
   */
  mode: 'multiplier' | 'balance_ratio' | 'fixed' | 'risk_percent' | 'risk_amount' | 'per_1000' | 'per_symbol' | 'per_target';
  /** Number for the mode. `per_symbol` takes an object such as `{"XAUUSD": 0.05}`, `per_target` a list of one to six lots such as `[0.03, 0.02, 0.01]`. */
  value: number | Record<string, number> | number[];
  /** Smallest lot. A smaller result is raised to it, so a small account can risk more than the rule says. 0.01 when you never set it. */
  min?: number;
  /** Largest lot. A larger result is cut to it. 100 when you never set it. */
  max?: number;
}

/** Which symbols are copied, and what they are called at the target. Names with an ending are matched by themselves, and so are common ones like `GOLD` for `XAUUSD`. */
export interface SymbolRules {
  /** Copy only these symbols. Empty means all. Plain names are enough: `XAUUSD` also stands for `GOLD` and `XAUUSD.r`. */
  only?: string[];
  /** Copy everything except these. */
  except?: string[];
  /** Names that cannot be matched by themselves: first the name at the source, then the name at the target. */
  map?: Record<string, string>;
  /** Letters in front of the plain name at the target. Only for a broker that has a symbol in several spellings. */
  prefix?: string;
  /** Letters behind the plain name at the target, for the same case. */
  suffix?: string;
}

/** When new trades are copied. Outside of these hours they are refused with `outside_hours`. Closes are still followed. */
export interface Hours {
  /** Days on which the hours begin. Hours that go past midnight belong to the day of their start. */
  days: ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[];
  /** Beginning, like `08:00`. */
  from: string;
  /** End. A time before `from` is on the next day. */
  to: string;
  /** Time zone of both times, like `Europe/London`. Summer time is taken into account. */
  time_zone?: string;
  /** `true` closes the open copies of the route when the hours end, and deletes its pending ones. */
  close_at_end?: boolean;
}

/** Limits of a route. A trade that goes beyond one is refused with a reason. */
export interface RouteLimits {
  /** When the target has lost this much since 00:00 UTC, in percent of its balance at that time, the route copies nothing new until the next day. All trades of the account count, open ones too. `0` is off, and it is off until you set it. */
  daily_loss_percent?: number;
  /** Most copies of this route that are open at the same time, pending ones counted in: 1 to 1,000, and 100 when you never set it. With a channel or a feed it counts for the whole account, and `0` means no limit. */
  max_open?: number;
  /** A trade that is older is not copied, for example after a lost connection. 5 when you never set it, 60 with a channel or a feed. */
  max_age_seconds?: number;
  /** How far the price at the target may be away from the price of the source, in points. 10 points are one pip. It counts on MT5 accounts. 20 when you never set it, 3 with a channel or a feed. */
  max_slippage_points?: number;
}

/** Where the trades come from. Exactly one of the three. */
export interface Source {
  /** Id of an account whose trades are copied. */
  account?: string;
  /** Id of a Telegram channel. */
  channel?: string;
  /** Id of a TradingView feed. */
  feed?: string;
}

/** How an account of the kind `telegram` or `tradingview` trades. One set counts for all its channels or feeds. */
export interface Rules {
  /** The lot rule. Without it 0.01 lot for each order. `multiplier` and `balance_ratio` do not exist here. */
  lots?: Lots;
  /** Which symbols are traded, and what they are called at this broker. */
  symbols?: SymbolRules;
  /** Limits of the account. `0` switches a limit off. */
  limits?: {
    /** Most trades of its routes that are open at the same time, pending orders counted in. */
    max_open?: number;
    /** Most new trades a day, counted from 00:00 UTC. */
    max_per_day?: number;
    /** Most new trades a week, counted from Monday 00:00 UTC. */
    max_per_week?: number;
    /** Most new trades a month, counted from the first day 00:00 UTC. */
    max_per_month?: number;
    /** After this loss, in the currency of the account, nothing new is opened until 00:00 UTC. Open trades count with what they stand at. */
    daily_loss_amount?: number;
    /** After this gain of a day nothing new is opened until 00:00 UTC. */
    daily_profit_amount?: number;
    /** A message or an alert that is older is not traded. For an alert this works only when it sends its `time`. */
    max_age_seconds?: number;
    /** Nothing is opened while the spread is wider, in points. */
    max_spread_points?: number;
    /** How far the price may move until the order is filled, in points. 10 points are one pip. */
    max_slippage_points?: number;
    /** A pending order that is not filled by then is deleted. */
    pending_ends_after_minutes?: number;
    /** An open trade is closed after this time, wherever the price is. */
    close_after_minutes?: number;
  };
  /** Stop loss for a message or an alert that names none, in pips. With `0` the trade has no stop. */
  default_stop_pips?: number;
  /** Target for a message or an alert that names none, in pips. With `0` the trade has no target. */
  default_target_pips?: number;
  /** `true` refuses what comes without a stop. It works only together with `default_stop_pips` 0, otherwise that stop is taken. */
  stop_required?: boolean;
  /** `true` refuses what comes without a target. It works only together with `default_target_pips` 0. */
  target_required?: boolean;
  /** Which targets are used, and with how many orders. */
  targets?: {
    /** Numbers of the targets, 1 to 6. The others are left out. An alert has three at most. */
    use?: number[];
    /**
     * How several targets are traded.
     * - `one_per_target`: an order for each target, each with the full lot of the rule
     * - `one_order`: one order that is closed in equal parts, a part at each target
     */
    orders?: 'one_per_target' | 'one_order';
  };
  /**
   * Which price counts when a message names several to enter at.
   * - `first`: the first one
   * - `middle`: the middle between the first two
   * - `second`: the second one
   * - `all`: an order at each of them
   */
  entry_range?: 'first' | 'middle' | 'second' | 'all';
  /** Moves the stop to the entry price when a trade has gone far enough. It also counts for open trades. */
  break_even?: {
    /** After this target was reached, 1 to 5. The parts of `one_order` count as well. `0` is off. */
    after_target?: number;
    /** After this many points in the right direction. `0` is off. */
    after_points?: number;
    /** Points beyond the entry price at which the stop is set. `0` is the entry price itself. */
    lock_points?: number;
  };
  /** A stop that follows the price. It needs `after_points` and `distance_points`, and it also counts for open trades. */
  trailing?: {
    /** Begins after this many points in the right direction. `0` is off. */
    after_points?: number;
    /** Distance between price and stop, in points. */
    distance_points?: number;
    /** The stop moves only when it can move by at least this many points. */
    step_points?: number;
  };
  /** When new trades are opened. `null` means at any time. */
  hours?: Hours | null;
  /** Your own words, up to 30 for each purpose. They come before our reader, in replies and in messages that name a symbol. For Telegram only. */
  words?: {
    /** Words that close the trades. */
    close?: string[];
    /** Words that close half of each trade. */
    close_part?: string[];
    /** Words that move the stop to the entry price. */
    break_even?: string[];
    /** Words that leave a message out, wherever they stand. */
    ignore?: string[];
  };
}

/** Source, target and how to copy. Everything except the first two can be left out. */
export interface RouteCreate {
  /** Where the trades come from. */
  source: Source;
  /** Id of the account that receives the trades. */
  target: string;
  /** The lot rule. Between accounts a copy has the same lots as the source when you leave this out. */
  lots?: Lots;
  /** Which symbols are copied. Without it all of them. */
  symbols?: SymbolRules;
  /** Limits of the route. */
  limits?: RouteLimits;
  /** `true` copies the other way round: a buy becomes a sell, stop and target change places, a limit order becomes a stop order. Between accounts only. */
  reverse?: boolean;
  /** What is copied besides opening and closing. Between accounts only. */
  copy?: {
    /** Stop and target with all later changes. On unless you send `false`: then the copies have no stop of their own. */
    stops?: boolean;
    /** Pending orders as pending orders. On unless you send `false`: then such a trade is copied at the moment it is filled. */
    pending_orders?: boolean;
  };
  /** When new trades are copied. Without it at any time. */
  hours?: Hours;
  /** Copies only trades of this size. Between accounts only. */
  source_lots?: {
    /** Smallest trade of the source, in lots. `0` is no limit. */
    min?: number;
    /** Largest trade of the source, in lots. `0` is no limit. */
    max?: number;
  };
  /** For a channel or a feed: stop loss for a message or an alert that names none, in pips. */
  default_stop_pips?: number;
  /** For a channel or a feed. Rules belong to the account, so a second route that brings rules is refused. `true` writes the fields you send over the rules of the account, for all its routes. */
  replace_rules?: boolean;
  /** Your own name for the route. */
  label?: string;
}

/** What changes. With a channel or a feed as source only `state` and `label` are possible: its rules belong to the account. */
export interface RoutePatch {
  /**
   * Pause it or let it go on.
   * - `copying`: copies from the next new trade on
   * - `paused`: opens nothing new
   */
  state?: 'copying' | 'paused';
  /** The new lot rule, always with `mode` and `value`. */
  lots?: Lots;
  /** A list you send replaces the old one. The lists you leave out stay. */
  symbols?: SymbolRules;
  /** Only the limits you send change. */
  limits?: RouteLimits;
  /** Direction of new copies. Change it while no copy is open: later stops of an open copy are turned round as well and then refused. */
  reverse?: boolean;
  /** What is copied besides opening and closing. */
  copy?: {
    /** Stop and target with all later changes. This also counts for copies that are open. */
    stops?: boolean;
    /** Pending orders as pending orders. */
    pending_orders?: boolean;
  };
  /** The new hours, always complete. `null` takes them away. */
  hours?: Hours | null;
  /** Size a trade of the source must have. What you leave out, `min` or `max`, stays. */
  source_lots?: {
    /** Smallest trade, in lots. `0` takes this limit away. */
    min?: number;
    /** Largest trade, in lots. `0` takes this limit away. */
    max?: number;
  };
  /** Your own name for the route. An empty text takes it away. */
  label?: string;
}

/**
 * Whether a route copies.
 * - `copying`: new trades are copied
 * - `paused`: you paused it
 * - `waiting`: its source or target is not connected, or its feed is paused. It goes on by itself
 * - `stopped`: everything is stopped, the limit of the day is reached, or one of its accounts is stopped, unpaid or at its loss limit
 */
export type RouteState = 'copying' | 'paused' | 'waiting' | 'stopped';

/** One source, one target and the rules between them. */
export interface Route {
  /** Id of the route. */
  id: string;
  /** Your own name for it. */
  label: string;
  /** Whether it copies now. */
  state: RouteState;
  /** The state in a sentence, with the reason. */
  state_text: string;
  /** Where the trades come from. */
  source: Source;
  /** Id of the account that receives them. */
  target: string;
  /**
   * Whose rules these are, and where to change them.
   * - `route`: they belong to this route
   * - `account`: they belong to the target, for all its channels or feeds
   */
  rules_of: 'route' | 'account';
  /** The lot rule. */
  lots: Lots;
  /** Which symbols are copied, and what they are called at the target. */
  symbols: SymbolRules;
  /** Limits that count for this route. */
  limits: RouteLimits;
  /** Whether it copies the other way round. Only there between accounts. */
  reverse?: boolean;
  /** What is copied besides opening and closing. Only there between accounts. */
  copy?: {
    /** Stop and target with all later changes. */
    stops?: boolean;
    /** Pending orders as pending orders. */
    pending_orders?: boolean;
  };
  /** When new trades are copied. `null` means at any time. */
  hours: Hours | null;
  /** Size a trade of the source must have. Only there between accounts. */
  source_lots?: {
    /** Smallest trade, in lots. `0` is no limit. */
    min?: number;
    /** Largest trade, in lots. `0` is no limit. */
    max?: number;
  };
  /** Copies that are open now. Pending ones are not counted. */
  open_copies: number;
  /** Time at which you made it. */
  created_at: string;
}

/** What is being closed. */
export interface CloseCopies {
  /** Number of copies, open and pending together. */
  closing: number;
  /** Address of the events that say how each of them ended. */
  events: string;
}

/** The Telegram sign-in of this workspace. */
export interface Telegram {
  /**
   * How far the sign-in is.
   * - `signed_out`: nobody is signed in
   * - `code_sent`: Telegram has sent a code. Hand it in
   * - `password_needed`: the account has a two-step password. Hand it in
   * - `signed_in`: channels can be read
   * - `ended`: Telegram has ended the session. Sign in again
   */
  state: 'signed_out' | 'code_sent' | 'password_needed' | 'signed_in' | 'ended';
  /** Name of the person who is signed in, otherwise `null`. */
  name: string | null;
  /** Last two digits of the phone number. */
  phone_end: string | null;
  /** Name of our session in the list of devices that Telegram shows this person. */
  device_name: string;
  /** Whether a message is read again after it was edited. */
  read_edits: boolean;
  /** Seconds until Telegram allows the next try. Only there while it asks us to wait. */
  wait_seconds?: number;
}

/** What to do with edited messages. */
export interface TelegramPatch {
  /** `true` reads a message again when its author edits it. `false` reads its first version only. */
  read_edits?: boolean;
}

/** A sign-in by QR code. */
export interface TelegramQr {
  /**
   * How far it is.
   * - `waiting`: nobody has scanned the code yet
   * - `password_needed`: the account has a two-step password. Hand it in
   * - `signed_in`: done
   * - `ended`: the code is too old. Ask for a new one
   */
  state: 'waiting' | 'password_needed' | 'signed_in' | 'ended';
  /** Text to draw as a QR code. Only there while the state is `waiting`. */
  qr?: string;
  /** The code can be scanned until then. Only there together with `qr`. */
  ends_at?: string;
}

/** Who signs in. */
export interface PhoneIn {
  /** Phone number of the Telegram account, with the country in front, like `+44 7700 900123`. */
  phone: string;
  /** `true` when the person has read that the sign-in adds a new device to the Telegram account. With `false` the call is refused. */
  notice_seen: boolean;
}

/** Confirms that the notice was shown. */
export interface QrIn {
  /** `true` when the person has read that the sign-in adds a new device to the Telegram account. With `false` the call is refused. */
  notice_seen: boolean;
}

/** The code of the sign-in. */
export interface CodeIn {
  /** The code from the Telegram app. */
  code: string;
}

/** The two-step password. */
export interface TelegramPasswordIn {
  /** The password this person has set in Telegram for new devices. */
  password: string;
}

/** A channel, a group or a chat. */
export interface Channel {
  /** Id of the channel. */
  id: string;
  /** Its name in Telegram. */
  name: string;
  /** What it is in Telegram. */
  kind: 'channel' | 'group' | 'chat';
  /** Whether its messages are read. A new route from this channel switches it on. */
  reading: boolean;
  /** Lot for each order from this channel, on every account. `null`: the lot rule of each account counts. */
  fixed_lot: number | null;
  /** Symbol for messages that name none. `null`: such a message opens nothing. */
  default_symbol: string | null;
  /** In a group with topics: number of the only topic that is read. `null`: all of them are read. */
  topic: number | null;
  /** Time of the last message we have read. */
  last_message_at: string | null;
  /** Ids of the routes that follow it. */
  routes: string[];
}

/** What changes. */
export interface ChannelPatch {
  /** Whether its messages are read. With `false` its routes get nothing, not even a closing message. */
  reading?: boolean;
  /** Lot for each order from this channel, on every account. `null` lets the lot rule of each account count again. */
  fixed_lot?: number | null;
  /** Symbol for messages that name none. */
  default_symbol?: string | null;
  /** In a group with topics: number of the only topic to read. */
  topic?: number | null;
}

/** A text to read. */
export interface TestMessage {
  /** The message, as it would stand in the channel. */
  text: string;
  /** `true` reads it as the reply to an earlier message. A reply needs no symbol: "close now" is enough. */
  is_reply?: boolean;
}

/** What was read in a message. */
export interface MessageReading {
  /** Whether there is something to do. */
  is_trade: boolean;
  /**
   * What to do, `null` when it is no trade.
   * - `open`: open a trade
   * - `close`: close it
   * - `close_part`: close a part of it
   * - `change`: move its stop or target
   * - `break_even`: move its stop to the entry price
   */
  action: 'open' | 'close' | 'close_part' | 'change' | 'break_even' | null;
  /** Direction of the trade, `null` when none stands in the message. */
  side: 'buy' | 'sell' | null;
  /** Plain name of the symbol, `null` when none stands in the message. */
  symbol: string | null;
  /** Prices to enter at. Empty means at the market. */
  entry: number[];
  /** Stop loss as a price. */
  stop: number | null;
  /** Targets (take profit) as prices, in the order of the message. */
  targets: number[];
  /** The words it was read from, or why it is no trade. */
  why: string;
}

/** What one account made of a message or an alert. */
export interface AccountResult {
  /** Id of the account. */
  account: string;
  /**
   * What came of it.
   * - `copied`: an order was sent, or a trade was changed or closed
   * - `refused`: a rule or the broker said no
   * - `ignored`: there was nothing to do for this account
   */
  result: 'copied' | 'refused' | 'ignored';
  /** Why it was refused or ignored, otherwise `null`. */
  reason: Reason | null;
  /** Number of the trade or of the pending order, otherwise `null`. */
  ticket: string | null;
}

/** A message and what came of it. */
export interface Message {
  /** Id of the message. */
  id: string;
  /** Id of the channel. */
  channel: string;
  /** When it came in. */
  at: string;
  /** Its text. */
  text: string;
  /** What was read in it. */
  reading: MessageReading;
  /** What each account made of it, one entry for each order. Empty when no route follows the channel. */
  results: AccountResult[];
}

/** Settings of a new feed. All of them can be left out. */
export interface FeedIn {
  /** Your own name for it. */
  name?: string;
  /**
   * Whether alerts are traded.
   * - `on`: alerts are traded
   * - `paused`: alerts are only listed
   */
  state?: 'on' | 'paused';
  /**
   * What an alert does while a trade of the same strategy and symbol is open in the other direction.
   * - `close`: closes it, then opens the new trade
   * - `keep`: leaves it open and opens the new trade as well
   * - `ignore`: leaves it open and does not trade the alert
   */
  opposite?: 'close' | 'keep' | 'ignore';
  /** Trade only alerts that contain at least one of these words. Capitals do not matter. Empty means all alerts. */
  only_with_words?: string[];
}

/** What changes. */
export interface FeedPatch {
  /** Your own name for it. */
  name?: string;
  /**
   * Whether alerts are traded.
   * - `on`: alerts are traded
   * - `paused`: alerts are only listed
   */
  state?: 'on' | 'paused';
  /**
   * What an alert does while a trade of the same strategy and symbol is open in the other direction.
   * - `close`: closes it, then opens the new trade
   * - `keep`: leaves it open and opens the new trade as well
   * - `ignore`: leaves it open and does not trade the alert
   */
  opposite?: 'close' | 'keep' | 'ignore';
  /** The new list, it replaces the old one. Empty means all alerts. */
  only_with_words?: string[];
}

/** A secret address for alerts. */
export interface Feed {
  /** Id of the feed. */
  id: string;
  /** Your own name for it. */
  name: string;
  /**
   * Whether alerts are traded.
   * - `on`: alerts are traded
   * - `paused`: alerts are only listed
   */
  state: 'on' | 'paused';
  /** The address for the alert. It is complete only in the answer that made it, later the first characters are shown. */
  address: string;
  /**
   * What an alert does while a trade of the same strategy and symbol is open in the other direction.
   * - `close`: closes it, then opens the new trade
   * - `keep`: leaves it open and opens the new trade as well
   * - `ignore`: leaves it open and does not trade the alert
   */
  opposite: 'close' | 'keep' | 'ignore';
  /** Only alerts with one of these words are traded. Empty means all. */
  only_with_words: string[];
  /** When the last alert came in. */
  last_alert_at: string | null;
  /** Alerts since 00:00 UTC. */
  alerts_today: number;
  /** Ids of the routes that follow it. */
  routes: string[];
}

/** The complete address of a feed. */
export interface FeedAddress {
  /** Treat it like a password: whoever has it can send trades. */
  address: string;
}

/** The message of the alert, as JSON. A field with another name makes it `unreadable`, and nothing is traded. Numbers may stand in quotes, and an empty one counts as not sent. */
export interface AlertBody {
  /** Symbol to trade. TradingView fills in `{{ticker}}`. */
  symbol: string;
  /**
   * What to do.
   * - `buy`: opens a buy
   * - `sell`: opens a sell
   * - `buyclose`: closes open buys
   * - `sellclose`: closes open sells
   */
  type: 'buy' | 'sell' | 'buyclose' | 'sellclose';
  /** Stop loss as a price. */
  sl?: number | string;
  /** First target as a price. */
  tp?: number | string;
  /** Second target as a price. */
  tp2?: number | string;
  /** Third target as a price. */
  tp3?: number | string;
  /** Stop loss as a distance from the entry, in points. 10 points are one pip. Left out when `sl` is there. */
  sl_points?: number | string;
  /** Target as a distance from the entry, in points. Left out when a target stands there as a price. */
  tp_points?: number | string;
  /** Price of your chart, for your own records. The order is filled at the price of the broker. */
  price?: number | string;
  /** Name of the strategy. A closing alert closes only what alerts with the same key have opened, so two strategies can share a feed. */
  key?: string;
  /** Time of the alert. TradingView fills in `{{timenow}}`. Without it a late alert cannot be told from a new one. */
  time?: string;
}

/** Says that an alert came in. */
export interface AlertAnswer {
  /** Always `true`: the alert is stored, whatever stands in it. */
  received: boolean;
  /** Number of the request. */
  request_id: string;
}

/** An alert and what came of it. */
export interface Alert {
  /** Id of the alert. */
  id: string;
  /** Id of the feed. */
  feed: string;
  /** When it came in. */
  at: string;
  /** What was sent, letter by letter. */
  body: string;
  /** What was read in it. */
  reading: {
    /** The symbol as it was sent. Empty when there was none. */
    symbol: string;
    /** `buy`, `sell`, `buyclose` or `sellclose`. Any other word is shown as it came. */
    type: string;
    /** Stop loss as a price. `null` when none was sent, or a distance in points. */
    stop: number | null;
    /** Targets as prices. Empty when none was sent, or a distance in points. */
    targets: number[];
    /** Why nothing was traded. `null` when it could be read. */
    why: string | null;
  };
  /** Whether it came from an address that TradingView has published for its alerts. Alerts from elsewhere, for example from your own test, are taken as well. */
  from_tradingview: boolean;
  /** What each account made of it, one entry for each order. Empty when no route follows the feed. */
  results: AccountResult[];
}

/**
 * What happened.
 * - `copy.opened`: a copy was opened, or placed as a pending order
 * - `copy.changed`: stop, target or size of a copy has changed, or a pending copy was filled
 * - `copy.closed`: a copy was closed, or its pending order was deleted
 * - `copy.refused`: a trade was not copied, `reason` says why
 * - `account.connected`: an account has signed in
 * - `account.disconnected`: an account cannot trade: no connection, a wrong server name, or trading switched off
 * - `account.login_refused`: the broker refused number or password
 * - `order.settled`: it is clear now what became of an order without an answer
 * - `message.read`: a message of a channel was read
 * - `alert.received`: an alert came to a feed
 * - `telegram.signed_out`: the Telegram session has ended, so no channel is read any more
 * - `position.opened`: an account opened a trade that is no copy
 * - `position.changed`: stop, target or size of such a trade has changed
 * - `position.closed`: such a trade was closed
 * - `protection.tripped`: a loss limit of an account was reached
 * - `balance.low`: the balance will not pay for the next charges
 * - `billing.charged`: something was taken from the balance
 * - `billing.ended`: the paid time of an account has ended
 * - `trial.ended`: the trial has ended
 * - `ping`: a test you asked for
 */
export type EventType = 'copy.opened' | 'copy.changed' | 'copy.closed' | 'copy.refused' | 'account.connected' | 'account.disconnected' |
                        'account.login_refused' | 'order.settled' | 'message.read' | 'alert.received' | 'telegram.signed_out' | 'position.opened' |
                        'position.changed' | 'position.closed' | 'protection.tripped' | 'balance.low' | 'billing.charged' | 'billing.ended' | 'trial.ended' |
                        'ping' | (string & {});

/**
 * Why something was not copied, as a fixed word. New reasons can appear. What to do about each one: https://tradecopierapi.com/docs/errors/#reasons
 * - `too_old`: the trade, message or alert was older than you allow when the copier saw it
 * - `daily_loss_reached`: a loss limit of the route or the account is reached
 * - `max_open_reached`: so many trades are open, or were opened in this day, week or month, as you allow
 * - `symbol_not_allowed`: your lists leave this symbol out
 * - `symbol_not_found`: the broker of the target has no symbol with this name
 * - `no_stop`: the lot rule counts from the stop loss, or you ask for one, and the trade has none
 * - `outside_hours`: it came outside of the hours you have set
 * - `route_paused`: the route or the feed is paused, or everything is stopped
 * - `account_not_connected`: the target had no connection to its broker
 * - `trading_off`: the target cannot trade: its broker forbids automated trading, or it was connected with the investor password
 * - `no_money`: the free margin of the target does not cover the lot
 * - `market_closed`: the market of this symbol is closed at the target
 * - `price_moved`: the price at the target was further away than you allow
 * - `lot_not_valid`: the lot is outside of `source_lots`, has no entry for this symbol, or is a part smaller than the smallest lot
 * - `stops_not_valid`: stop or target stands on the wrong side of the price, or too near to it for this broker
 * - `duplicate`: the same alert came to the feed twice within 2 seconds. Only the first one was traded
 * - `not_a_trade`: the message or alert holds nothing to trade, or your own words leave it out
 * - `unreadable`: it looks like a trade, but symbol, side or a price could not be read or make no sense. The reader never guesses
 * - `not_json`: the alert is plain text or broken JSON
 * - `broker_refused`: the broker has refused it for another reason
 * - `trial_limit`: the 10 signals of a day in the trial are used
 * - `unpaid`: the paid time of the target has ended
 * - `other`: something the other words do not cover, for example a wide spread or a gain after which you want to stop
 */
export type Reason = 'too_old' | 'daily_loss_reached' | 'max_open_reached' | 'symbol_not_allowed' | 'symbol_not_found' | 'no_stop' | 'outside_hours' |
                     'route_paused' | 'account_not_connected' | 'trading_off' | 'no_money' | 'market_closed' | 'price_moved' | 'lot_not_valid' |
                     'stops_not_valid' | 'duplicate' | 'not_a_trade' | 'unreadable' | 'not_json' | 'broker_refused' | 'trial_limit' | 'unpaid' | 'other' |
                     (string & {});

/** Something that happened. Webhooks get the same object. */
export interface Event {
  /** Id of the event. It stays the same when the event is sent again, so your server can leave out repeats. */
  id: string;
  /** What happened. */
  type: EventType;
  /** Mode in which it happened. */
  mode: 'test' | 'live';
  /** When it happened. */
  at: string;
  /** The route of the copy, otherwise `null`. */
  route: string | null;
  /** The account on which it happened, `null` when it was none. For a copy this is the target. */
  account: string | null;
  /**
   * Only for copies, otherwise `null`.
   * - `copied`: it was done at the target
   * - `refused`: it was not done, `reason` says why
   */
  result: 'copied' | 'refused' | null;
  /** Why something was refused, as a fixed word. */
  reason: Reason | null;
  /** The reason or what changed, in a sentence. */
  reason_text: string | null;
  /** The message or the alert behind it. Only there in `message.read`, in `alert.received`, and in `copy.…` when one of them was the cause. A copy that ends at its stop has none. */
  signal?: {
    /** Id of the Telegram channel. */
    channel?: string;
    /** Id of the message, as in `GET /v1/telegram/messages`. */
    message?: string;
    /** Id of the TradingView feed. */
    feed?: string;
    /** Id of the alert, as in `GET /v1/tradingview/alerts`. */
    alert?: string;
  };
  /** The trade. Only there in `copy.…` and `position.…`. */
  trade?: {
    /** The symbol as the source wrote it. Empty when a closing message named none. */
    symbol: string;
    /** Direction of the copy: with `reverse` the opposite of the source. `null` when a closing message named none. */
    side: 'buy' | 'sell' | null;
    /** Where the trade comes from: ticket at the source account, or id of the message or alert that opened it. It stays the same until the trade is closed. `null` when a closing message or alert fits no trade. */
    source_ticket: string | null;
    /** Ticket at the target. `null` when nothing was opened, and for a trade that is no copy. */
    copy_ticket: string | null;
    /** Lots of the source. `null` for a message or an alert. */
    source_lots: number | null;
    /** Lots of the copy. After a partial close what is still open. */
    copy_lots: number | null;
    /** Price at which it was opened or closed, otherwise `null`. */
    price: number | null;
    /** How the lot of the copy was worked out. Only when a copy is opened. */
    how: string | null;
    /** Milliseconds from the trade at the source to the copy. `null` in test mode, which has no broker to measure. */
    latency_ms: number | null;
  };
  /** Only there in `order.settled`: the order by API that had no answer. */
  order?: {
    /** Number of the request that sent it. */
    request_id: string;
    /** The `Idempotency-Key` of this request. */
    idempotency_key: string;
    /**
     * What became of it.
     * - `done`: the broker has it. The same `Idempotency-Key` now gives this result
     * - `refused`: the broker refused it
     * - `not_found`: the broker never got it. You can send it again with a new `Idempotency-Key`
     */
    state: 'done' | 'refused' | 'not_found';
    /** Number of the trade or of the pending order, `null` when there is none. */
    ticket: string | null;
    /** Price at which it was filled, or the price it waits for. */
    price: number | null;
    /** Lots of the order. */
    lots: number | null;
    /** MetaTrader's own number, when there is one. */
    broker_code: number | null;
  };
  /** Only there in `billing.charged`: what was taken. */
  charge?: Charge;
}

/** An address on your server. */
export interface WebhookIn {
  /** Where to send the events: `https`, port 443 or 8443, a public name. It must answer with a status from 200 to 299 within 8 seconds. */
  address: string;
  /** Types of events you want. Empty means all. */
  events?: EventType[];
  /** Whether events are sent. */
  on?: boolean;
  /** Your own name for it. */
  label?: string;
}

/** What changes. */
export interface WebhookPatch {
  /** A new address, with the same rules as for the first one. The secret stays. */
  address?: string;
  /** The new list, it replaces the old one. Empty means all. */
  events?: EventType[];
  /** `false` sends nothing more, and events of that time are not sent later. `true` starts again with the next event. */
  on?: boolean;
  /** Your own name for it. */
  label?: string;
}

/** An address that gets events. */
export interface Webhook {
  /** Id of the webhook. */
  id: string;
  /** Where the events go. */
  address: string;
  /** Types of events it gets. Empty means all. */
  events: EventType[];
  /** Whether events are sent. */
  on: boolean;
  /** Why it is off: you switched it off, or it gave no good answer for three days. `null` while it is on. */
  off_why: string | null;
  /** Your own name for it. */
  label: string;
  /** The secret for the signature, used with its beginning `whsec_`. Only there in the answer that made it. */
  secret?: string | null;
  /** Time of the last good answer. */
  last_ok_at: string | null;
  /** Since then there was no good answer. `null` when all is well. */
  failing_since: string | null;
}

/** One try to send an event. */
export interface Delivery {
  /** Id of the delivery. */
  id: string;
  /** Id of the event. */
  event: string;
  /** Which try it was. The first one has the number 1. */
  try: number;
  /** Status your server answered. `null` when no answer came. */
  status: number | null;
  /** Milliseconds until the answer. */
  took_ms: number | null;
  /** Time of the try. */
  at: string;
  /** When it is tried again. `null` when it arrived, or when this was the last try. */
  next_try_at: string | null;
  /**
   * How it ended.
   * - `sent`: your server answered with a status from 200 to 299
   * - `waiting`: it is not sent yet
   * - `failed`: no good answer came. `next_try_at` says whether another try follows
   */
  state: 'sent' | 'waiting' | 'failed';
  /** First 500 characters of the answer, or why the call did not reach your server. */
  answer: string;
}

/** What should happen on a sample source. */
export interface TestTrade {
  /** A sample account, channel or feed. Without it the sample sender `acc_9K2M7QXA41TD`. */
  source?: Source;
  /**
   * What it does.
   * - `open`: opens a trade
   * - `change`: moves stop and target of a trade
   * - `close`: closes a trade
   */
  action: 'open' | 'change' | 'close';
  /** Direction of the trade, `buy` when you leave it out. */
  side?: 'buy' | 'sell';
  /** Symbol of the trade, `EURUSD` when you leave it out. `CLOSED` stands for a symbol whose market is closed. */
  symbol?: string;
  /** For `open` 1 lot when you leave it out, for `close` the whole trade. With a channel any number makes the message close a half. */
  lots?: number;
  /** Stop loss as a price. With `change`, `0` takes it away. */
  stop?: number;
  /** Target (take profit) as a price. With `change`, `0` takes it away. */
  target?: number;
  /** For a channel the message, for a feed the JSON of the alert, exactly as you write it. The other fields are then left out. */
  text?: string;
  /** Which trade to change or close, without it the last one. For a channel the id of the message, for a feed the id of the alert. */
  ticket?: string;
}

/** What followed from a test trade. */
export interface TestTradeResult {
  /** Ticket of the trade, or id of the message or alert. */
  ticket: string;
  /** Every event in its order, first the trade itself and then a line for each route. */
  events: Event[];
}

/** The words of `Problem.code`. New ones can appear. */
export type ErrorCode = 'key_in_address' | 'json_not_valid' | 'key_missing' | 'key_not_valid' | 'key_read_only' | 'ip_not_allowed' | 'origin_not_allowed' |
                        'live_not_ready' | 'test_only' | 'not_found' | 'field_missing' | 'field_not_valid' | 'login_not_valid' | 'server_not_valid' |
                        'same_account' | 'lot_mode_not_for_source' | 'account_exists' | 'prop_fund_needs_yes' | 'target_has_source' | 'target_is_source' |
                        'target_read_only' | 'source_is_target' | 'account_other_kind' | 'account_has_rules' | 'route_exists' | 'source_not_ready' |
                        'account_not_connected' | 'too_many' | 'idempotency_conflict' | 'request_running' | 'orders_blocked' | 'order_refused' |
                        'order_unknown' | 'telegram_code_wrong' | 'telegram_wait' | 'telegram_signed_out' | 'body_too_large' | 'rate_limited' |
                        'too_many_streams' | 'charge_needs_yes' | 'spending_limit' | 'balance_too_low' | 'trial_account_used' | 'no_room' |
                        'cloud_unavailable' | 'offline' | 'internal' | (string & {});

/** One page of a list. each() goes through all of them. */
export interface Page<T> {
  data: T[];
  next_cursor: string | null;
}
