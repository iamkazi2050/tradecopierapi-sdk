"""What the calls take and what they give, as types. Made from the API file by sdk/generate.py: a change by hand is lost.

At run time all of it is plain dict, list, str, float, int, bool and None. A field of a class without `total=False` is always there. New fields can
appear at any time: leave out what you do not know.
"""
from __future__ import annotations

from typing import Any, Literal, TypedDict

__all__ = [
    "Account", "AccountCreate", "AccountKind", "AccountPage", "AccountPatch", "AccountReplace", "AccountResult", "AccountState", "Alert",
    "AlertAnswer", "AlertBody", "AlertPage", "AlertReading", "Balance", "Billing", "BillingKeysMaySpend", "BillingNext", "BillingPaid",
    "BillingProduct", "Candle", "CandlePage", "Channel", "ChannelPage", "ChannelPatch", "Charge", "CloseCopies", "CloseIn", "CodeIn", "Deal",
    "DealPage", "DedicatedIp", "DedicatedIpIn", "Delivery", "DeliveryPage", "Event", "EventOrder", "EventPage", "EventSignal", "EventTrade",
    "EventType", "Feed", "FeedAddress", "FeedIn", "FeedPage", "FeedPatch", "Hours", "LogLine", "LogLinePage", "Lots", "Me", "MeKey", "Message",
    "MessagePage", "MessageReading", "OrderCreate", "OrderLimits", "OrderLogLine", "OrderLogLinePage", "OrderPatch", "OrderResult",
    "OrderResultTimingMs", "PasswordIn", "PendingOrder", "PendingOrderPage", "PhoneIn", "Position", "PositionPage", "PositionPatch", "Price",
    "ProblemBody", "PropFund", "PropFundDedicatedIp", "PropFundSharedIp", "Protection", "QrIn", "Reason", "Route", "RouteCopy", "RouteCreate",
    "RouteLimits", "RoutePage", "RoutePatch", "RouteSourceLots", "RouteState", "Rules", "RulesBreakEven", "RulesLimits", "RulesTargets",
    "RulesTrailing", "RulesWords", "Server", "ServerPage", "ServerRequest", "ServerRequestIn", "Source", "StartIn", "StopAll", "Symbol",
    "SymbolPage", "SymbolRules", "Telegram", "TelegramPasswordIn", "TelegramPatch", "TelegramQr", "TestMessage", "TestTrade", "TestTradeResult",
    "Trial", "Usage", "UsageDay", "Webhook", "WebhookIn", "WebhookPage", "WebhookPatch", "WorkspaceLimits",
]


class _ProblemBody(TypedDict):
    type: str
    """Address of the page about this error."""
    title: str
    """The error in a few words. The same code always has the same title."""
    status: int
    """The HTTP status once more."""
    code: str
    """Fixed word for your program: decide by this one, the sentences can change. New codes can appear."""
    detail: str
    """What was wrong with this request, in a sentence for people."""
    request_id: str
    """Number of this request. Send it along when you write to support."""


class ProblemBody(_ProblemBody, total=False):
    """The form of every error, sent as `application/problem+json`."""
    field: str
    """The field of your request that caused it, with a dot between a field and the field inside of it. Only there when it was one field."""
    retry_after: int
    """Seconds to wait before the next try, the same as in the header `Retry-After`. Only there when waiting helps."""
    broker_code: int
    """MetaTrader's own number. Only there when the broker has refused an order."""
    charge: Charge
    """What the call would cost. Only there when it was refused because of money."""
    prop_fund: PropFund
    """The notice and the two ways with their prices. Only there with the code `prop_fund_needs_yes`."""


class MeKey(TypedDict):
    """The key you have sent."""
    name: str
    """The name you gave it in the dashboard."""
    scope: Literal["read", "trade"]
    """What it may do."""
    ends_at: str | None
    """Time at which it ends by itself, `null` when it has no end."""


class _Me(TypedDict):
    workspace: str
    """Your workspace. Accounts, routes, events and keys belong to it."""
    mode: Literal["test", "live"]
    """`test` works on sample accounts, `live` on real ones. The key decides."""
    stopped: bool
    """Whether all copying of this mode is stopped, see `POST /v1/stop-all`."""


class Me(_Me, total=False):
    """A key and its workspace."""
    key: MeKey
    """The key you have sent."""


class WorkspaceLimits(TypedDict):
    """Limits of this key and of the workspace."""
    requests_per_minute: int
    """Requests a minute for this key."""
    requests_left: int
    """What is left of them in the running minute, after this call."""
    price_streams: int
    """Price streams that can be open at the same time."""
    accounts: int
    """Accounts you can connect in this mode."""
    accounts_used: int
    """Accounts you have connected."""
    room_for_new_accounts: bool
    """Whether you can connect one more now. `false` in live mode means that our servers have no free place for you yet."""


class UsageDay(TypedDict):
    date: str
    """The day, from 00:00 to 24:00 UTC."""
    accounts: int
    """Accounts that were connected."""
    copied: int
    """Copies that were opened."""
    refused: int
    """Copies that were refused. The events hold the reason of each one."""
    requests: int
    """Calls to the API."""
    errors: int
    """Those of them that ended with a status of 400 or higher."""


class Usage(TypedDict):
    """What was used, day by day."""
    days: list[UsageDay]
    """One entry for each day, the oldest first. The last one is today and still grows."""


class BillingProduct(TypedDict):
    kind: Literal["copy", "telegram", "tradingview"]
    """The product."""
    accounts: int
    """Live accounts you have in it."""
    price_an_account: str
    """A month for each of them, before the 10% for business use."""
    price_a_month: str
    """A month for all of them together."""
    next_account: str
    """A month for one account more."""


class BillingPaid(TypedDict):
    kind: Literal["copy", "telegram", "tradingview"]
    """The product the place belongs to."""
    account: str | None
    """The account in this place. `null`: it is free, and your next account of this kind takes it without a new charge."""
    until: str
    """End of the paid month."""
    renews: bool
    """`true`: the next month is taken from the balance. `false`: the place ends. Changed in the dashboard."""


class BillingNext(TypedDict):
    on: str
    """Day of the charge."""
    charge: Charge
    """What will be taken."""


class BillingKeysMaySpend(TypedDict):
    """What calls with a key may take from the balance within 30 days. A key can read this limit, only the dashboard can change it."""
    limit: str
    """The limit."""
    used: str
    """What was taken in the last 30 days."""


class Billing(TypedDict):
    """Money of the workspace. Sums are US dollars as text with two decimals. Sample accounts cost nothing and are not counted."""
    currency: str
    """Currency of all sums."""
    balance: str
    """What you have added and not used yet."""
    covers_until: str | None
    """Until this day the balance pays for everything that renews. `null` when nothing renews."""
    use: Literal["own", "business"]
    """What the accounts are used for. Changed in the dashboard, it counts from the next charge."""
    products: list[BillingProduct]
    """The three products. Each one counts its own live accounts, and more accounts make each of them cost less."""
    paid: list[BillingPaid]
    """Paid places. Every account has a month of its own."""
    trial: Trial
    """The trial on live accounts."""
    next: list[BillingNext]
    """Charges of the next 30 days, the nearest first."""
    keys_may_spend: BillingKeysMaySpend
    """What calls with a key may take from the balance within 30 days. A key can read this limit, only the dashboard can change it."""


class Charge(TypedDict):
    """A sum that was taken from the balance or would be taken, in US dollars as text with two decimals."""
    kind: Literal["copy", "telegram", "tradingview"]
    """The product."""
    accounts: int
    """Accounts it pays for."""
    price_an_account: str
    """One account for a month, at the number of accounts you have then."""
    amount: str
    """Accounts times price."""
    business: str
    """The 10% for business use. `0.00` for your own trading."""
    total: str
    """What is taken from the balance. This is the number `max_charge` has to reach."""
    until: str | None
    """Paid until then. `null` when the month begins with the first connection."""


class Trial(TypedDict):
    """The trial on live accounts: two days, one product, one account, up to 10 signals a day, while places are free."""
    state: Literal["open", "running", "over", "not_offered"]
    """Whether you can have it."""
    kind: Literal["copy", "telegram", "tradingview"] | None
    """The product you chose, `null` before it begins."""
    until: str | None
    """Its end, two days after the first route. `null` before it begins."""
    signals_today: int
    """Signals of today. Each new trade of the source, each message and each alert is one, however many accounts copy it."""
    signals_a_day: int
    """How many a day are copied. Closes and changes are not counted."""


class StopAll(TypedDict):
    """State of the switch for all copying."""
    state: Literal["stopped", "running"]
    """What counts now."""
    routes: int
    """Routes the switch holds back or lets go on. Those you paused yourself are not counted."""


class Server(TypedDict):
    """A MetaTrader server of a broker."""
    server: str
    """Its name, spelled the way the sign-in needs it."""
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader it is for."""
    checked: bool
    """`true` when an account of ours has signed in there before."""
    prop_firm: str | None
    """Name of the prop firm it belongs to, `null` for all others. Show the notice of `GET /v1/prop-fund` when your customer picks one."""


class _ServerRequestIn(TypedDict):
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader it is for."""
    server: str
    """Its name, as the sign-in window of MetaTrader shows it."""


class ServerRequestIn(_ServerRequestIn, total=False):
    """The server we should add."""
    note: str
    """Name or website of the broker. It helps us to find the server. Never a password."""


class ServerRequest(TypedDict):
    """Your request as we have noted it."""
    id: str
    """Id of your letter to us."""
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader."""
    server: str
    """The server."""


class PropFundSharedIp(TypedDict):
    """The way with `shared_ip_ok`: the IP address that other customers use too, at the own risk of the customer."""
    hft: bool
    """Whether HFT is supported there."""
    price_an_account: str
    """One account for a month."""


class PropFundDedicatedIp(TypedDict):
    """The way with `POST /v1/dedicated-ip`: a server of your own with an IP address of its own, set up on request."""
    hft: bool
    """Whether HFT is supported there."""
    price_an_account: str
    """One account for a month, with the dedicated IP address."""
    extra_an_account: str
    """The part of it that the dedicated IP address adds."""


class PropFund(TypedDict):
    """A server that may belong to a prop firm, and the two ways an account there can go."""
    firm: str | None
    """Name of the prop firm, `null` when we do not know the server as one."""
    notice: str
    """What your customer has to read before the choice. Show it word for word."""
    shared_ip: PropFundSharedIp
    """The way with `shared_ip_ok`: the IP address that other customers use too, at the own risk of the customer."""
    dedicated_ip: PropFundDedicatedIp
    """The way with `POST /v1/dedicated-ip`: a server of your own with an IP address of its own, set up on request."""


class DedicatedIpIn(TypedDict, total=False):
    """What you need."""
    kind: AccountKind
    """The product."""
    accounts: int
    """How many accounts shall run on it."""
    server: str
    """Server of your firm or broker."""
    note: str
    """Anything we should know, for example from when. Never a password."""


class DedicatedIp(TypedDict):
    """Your wish as we have noted it. Nothing was charged."""
    id: str
    """Id of your letter to us."""
    kind: AccountKind
    """The product."""
    accounts: int
    """How many accounts."""
    hft: bool
    """Whether HFT is supported on it."""
    price_an_account: str
    """One account for a month, with the dedicated IP address."""
    price_a_month: str
    """All of them for a month, without the part for business use."""

AccountState = Literal["waiting_for_room", "connecting", "connected", "idle", "disconnected", "login_refused", "server_unknown", "trading_off", "in_review", "limit_reached", "stopped", "unpaid"]
"""Where an account stands. Only `connected` accounts copy and trade."""

AccountKind = Literal["copy", "telegram", "tradingview"]
"""Where the trades of an account come from. An account has one kind and keeps it."""


class _AccountCreate(TypedDict):
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader. An MT4 number does not work on an MT5 server."""
    login: str
    """Account number, 3 to 15 digits."""
    password: str
    """The trading password. For an account that only sends, the investor password is enough. It is stored encrypted for the MetaTrader that signs in with it, and no call ever gives it back."""
    server: str
    """Name of the server, exactly as MetaTrader shows it in the login window."""


class AccountCreate(_AccountCreate, total=False):
    """An own account to connect."""
    password_type: Literal["trading", "investor"]
    """Which of the two passwords it is."""
    label: str
    """Your own name for the account."""
    kind: AccountKind
    """Where its trades come from. This cannot be changed later: for another kind remove the account and connect it again."""
    source: Source
    """Needed for the kinds `telegram` and `tradingview`, refused for `copy`: the channel or feed to follow. The route is made together with the account."""
    rules: Rules
    """Only for the kinds `telegram` and `tradingview`: lots, stops, limits, hours. Without them the defaults count, with 0.01 lot for each order."""
    shared_ip_ok: bool
    """Needed for a server of a prop firm: `true` says that the customer has read the notice and accepts the risk of the shared IP address. Send it only after that person has chosen it, never by default."""
    max_charge: str
    """The most this call may take from your balance, in US dollars, like `"6.00"`. Without it a call that costs money takes nothing and answers `charge_needs_yes` with the sum."""


class StartIn(TypedDict, total=False):
    """Only needed when the paid time has ended."""
    max_charge: str
    """The most this call may take from your balance, in US dollars, like `"6.00"`. Without it nothing is taken, and the answer `charge_needs_yes` names the sum."""


class AccountPatch(TypedDict):
    """A new name."""
    label: str
    """Your own name for the account. An empty text takes it away."""


class PasswordIn(TypedDict):
    """A new password."""
    password: str
    """The trading password as the broker knows it now."""


class _AccountReplace(TypedDict):
    login: str
    """Number of the new account, 3 to 15 digits."""
    password: str
    """Its trading password."""
    server: str
    """Its server, exactly as MetaTrader shows it."""


class AccountReplace(_AccountReplace, total=False):
    """The MetaTrader account that takes the place."""
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader. Without it the version stays the same."""
    label: str
    """Your own name for it. Without it the old name stays."""
    shared_ip_ok: bool
    """Needed when the new server belongs to a prop firm, as with a new account. The yes of the old account does not count for it."""


class Account(TypedDict):
    """An MT4 or MT5 account in your workspace."""
    id: str
    """Id of the account. It stays when you replace the MetaTrader account behind it."""
    label: str
    """Your own name for it."""
    platform: Literal["mt4", "mt5"]
    """Version of MetaTrader."""
    login_end: str
    """Last four digits of the account number. The whole number is never shown."""
    server: str
    """Server of the broker."""
    kind: AccountKind
    """Where its trades come from. This cannot be changed later."""
    state: AccountState
    """Where the account stands now."""
    step: Literal["starting", "signing_in", "enabling_trading"] | None
    """How far the sign-in is. `null` in every state except `connecting`."""
    state_text: str
    """The state in a sentence, with what to do about it."""
    since: str
    """Time since which it has this state."""
    demo: bool | None
    """`true` for a demo account, `false` for real money, `null` before the first sign-in."""
    routes: list[str]
    """Ids of the routes that use it, as source or as target."""
    paid_until: str | None
    """End of the paid month. `null` for a sample account and before the first connection."""
    renews: bool
    """Whether the next month is paid from the balance. Changed in the dashboard."""
    trial: bool
    """Whether it runs in the trial."""
    order_limits: OrderLimits
    """Your own limits for orders by API."""
    protection: Protection | None
    """The loss protection, `null` when none was set."""
    prop_firm: str | None
    """Name of the prop firm its server belongs to, `null` for all others."""
    shared_ip_ok_at: str | None
    """Time at which `shared_ip_ok` was sent for it, `null` when it was not."""
    created_at: str
    """Time at which you connected it."""


class Protection(TypedDict, total=False):
    """Stops an account that loses too much."""
    daily_loss_percent: float
    """Most an account may lose in a day, in percent of its balance at 00:00 UTC. Closed and open trades count together. `0` is off."""
    total_loss_percent: float
    """Most it may lose altogether, in percent below the highest equity since you set this. Open trades count. `0` is off."""
    then: Literal["tell", "stop_copying", "close_all"]
    """What happens when a limit is reached."""


class OrderLimits(TypedDict):
    """Your own limits for orders by API. Only the dashboard can change them, so that a stolen key cannot lift them."""
    max_lot: float
    """Largest order, in lots."""
    stop_required: bool
    """Whether an order without a stop is refused."""
    max_per_day: int
    """Most orders a day, counted from 00:00 UTC. Changes and closes are not counted."""


class Balance(TypedDict):
    """Figures of an account, in its own currency."""
    balance: float
    """Balance without the open trades."""
    equity: float
    """Balance together with what the open trades stand at."""
    margin: float
    """Margin the open trades hold."""
    free_margin: float
    """What is left for new trades: equity minus margin."""
    margin_level: float | None
    """Equity in percent of the margin. `null` when no trade is open."""
    leverage: int
    """Leverage of the account: 500 stands for 1:500."""
    currency: str
    """Currency of the account."""
    at: str
    """Time of these figures."""


class Position(TypedDict):
    """An open trade."""
    ticket: str
    """MetaTrader's number of the trade. Changing and closing need it."""
    symbol: str
    """Name of the symbol at this broker."""
    side: Literal["buy", "sell"]
    """Direction of the trade."""
    lots: float
    """Size that is still open."""
    open_price: float
    """Price at which it was opened."""
    price: float
    """Price at which it would be closed now: the bid for a buy, the ask for a sell."""
    stop: float | None
    """Stop loss as a price, `null` when there is none."""
    target: float | None
    """Target (take profit) as a price, `null` when there is none."""
    profit: float
    """What the trade stands at now, in the currency of the account. Commission and swap are not in it."""
    opened_at: str
    """Time at which it was opened."""
    route: str | None
    """The route that opened it, `null` when it is no copy."""
    comment: str
    """Comment at the broker. Orders by API end with 8 characters of their request id."""


class PendingOrder(TypedDict):
    """An order that waits for its price."""
    ticket: str
    """Number of the order. The trade keeps it when the order is filled."""
    symbol: str
    """Name of the symbol at this broker."""
    type: Literal["buy_limit", "sell_limit", "buy_stop", "sell_stop"]
    """When it is filled."""
    lots: float
    """Size of the order."""
    price: float
    """Price it waits for."""
    stop: float | None
    """Stop loss as a price, `null` when there is none."""
    target: float | None
    """Target (take profit) as a price, `null` when there is none."""
    placed_at: str
    """Time at which it was placed."""
    route: str | None
    """The route that copied it, `null` when it is no copy."""


class Deal(TypedDict):
    """One purchase or sale at the broker. A trade consists of at least two."""
    ticket: str
    """Number of the deal."""
    position: str
    """Ticket of the trade it belongs to."""
    symbol: str
    """Name of the symbol at this broker."""
    side: Literal["buy", "sell"]
    """Direction of the deal. The deal that closes a buy is a sell."""
    entry: Literal["in", "out"]
    """What it did to the trade."""
    lots: float
    """Size of the deal."""
    price: float
    """Price of the deal."""
    profit: float
    """Result of the deal in the currency of the account. `0` for the one that opened the trade."""
    commission: float
    """Commission, as a negative number."""
    swap: float
    """Interest for holding the trade over night. Negative when you paid it."""
    at: str
    """Time of the deal."""


class LogLine(TypedDict):
    """One line of the account log."""
    at: str
    """When it happened."""
    level: Literal["info", "warning", "error"]
    """How serious it is."""
    text: str
    """What happened."""


class Symbol(TypedDict):
    """A symbol at one broker."""
    name: str
    """Its name at this broker."""
    base_name: str
    """Its plain name, the same for every broker."""
    digits: int
    """Digits after the point in a price."""
    lot_min: float
    """Smallest lot."""
    lot_max: float
    """Largest lot."""
    lot_step: float
    """Lots go up in these steps. Copies are rounded down to a step."""
    contract_size: float
    """Units in one lot. 100,000 for a currency pair at most brokers."""
    stop_level_points: int
    """Smallest distance from the price to a stop or target, in points. `0` when the broker asks for none."""


class Price(TypedDict):
    """Bid and ask of one symbol."""
    symbol: str
    """Plain name of the symbol."""
    name: str
    """Its name at this broker."""
    bid: float
    """Price at which you can sell."""
    ask: float
    """Price at which you can buy."""
    at: str
    """Time of this price."""


class Candle(TypedDict):
    """One candle, made from bid prices."""
    at: str
    """Time at which it begins."""
    open: float
    """First bid."""
    high: float
    """Highest bid."""
    low: float
    """Lowest bid."""
    close: float
    """Last bid. In the running candle this is the present one."""
    volume: float
    """Number of price changes in this time."""


class _OrderCreate(TypedDict):
    type: Literal["market", "limit", "stop"]
    """How it is filled."""
    side: Literal["buy", "sell"]
    """Direction of the trade."""
    symbol: str
    """Name of the symbol. The plain name works at every broker."""
    lots: float
    """Size in lots. It has to fit the lot step of the symbol and your own `max_lot`, which is 1.00 at the start."""


class OrderCreate(_OrderCreate, total=False):
    """An order for one account."""
    price: float
    """Price the order waits for. Needed for `limit` and `stop`, refused for `market`."""
    stop: float
    """Stop loss as a price. Without it the trade has none."""
    target: float
    """Target (take profit) as a price. Without it the trade has none."""
    max_slippage_points: int
    """How far the price may move until a market order is filled, in points. 10 points are one pip."""
    comment: str
    """Your own note, up to 20 characters. We add a space and 8 characters of the request id, so that the order can be found at the broker."""
    magic: int
    """Number by which programs in MetaTrader know their own trades."""


class OrderPatch(TypedDict, total=False):
    """What changes. At least one field is needed."""
    price: float
    """New price the order waits for."""
    stop: float
    """New stop loss as a price. `0` takes it away."""
    target: float
    """New target (take profit) as a price. `0` takes it away."""


class PositionPatch(TypedDict, total=False):
    """What changes. At least one field is needed, and what you leave out stays."""
    stop: float
    """New stop loss as a price. `0` takes it away."""
    target: float
    """New target (take profit) as a price. `0` takes it away."""
    stop_to_entry: bool
    """`true` moves the stop to the price at which the trade was opened. Send this or `stop`, never both."""


class CloseIn(TypedDict, total=False):
    """Send it to close a part."""
    lots: float
    """Lots to close. Without it the whole trade is closed. What stays open must be at least the smallest lot of the broker."""


class OrderResultTimingMs(TypedDict):
    """How long it took, in milliseconds."""
    total: int
    """From the arrival of your request to this answer."""
    broker: int
    """The part of it that the broker needed. `0` in test mode."""


class _OrderResult(TypedDict):
    result: Literal["done", "placed", "changed", "cancelled"]
    """What was done."""
    ticket: str
    """Number of the trade or of the pending order."""
    symbol: str
    """Name of the symbol at this broker."""
    price: float
    """Price at which it was filled, or the price a pending order waits for. After a change of stop or target: the price at which the trade was opened."""
    lots: float
    """Lots that were traded, or the size of the order."""
    broker_code: int
    """MetaTrader's own number: 10009 stands for done, 10008 for placed."""
    timing_ms: OrderResultTimingMs
    """How long it took, in milliseconds."""


class OrderResult(_OrderResult, total=False):
    """What came of an order."""
    deal: str
    """Number of the deal at the broker. Only there when something was bought or sold."""


class _OrderLogLine(TypedDict):
    at: str
    """Time of the request."""
    request_id: str
    """Number of the request."""
    call: str
    """Which call it was: `placeOrder`, `changeOrder`, `cancelOrder`, `changePosition` or `closePosition`."""
    result: str
    """`done`, `placed`, `changed` or `cancelled` when it worked, otherwise the reason of the refusal, like `no_money`. An order without an answer stands as `unknown` until it is found (`done`) or not (`not_found`)."""


class OrderLogLine(_OrderLogLine, total=False):
    """One order, change or close that came in by API."""
    idempotency_key: str
    """The `Idempotency-Key` you sent with it. When the line broke before an answer came, look for your key here: if it is missing, the request has not arrived."""
    broker_code: int
    """MetaTrader's own number, when the broker has answered."""
    ticket: str
    """Number of the trade or of the pending order, when there is one."""


class _Lots(TypedDict):
    mode: Literal["multiplier", "balance_ratio", "fixed", "risk_percent", "risk_amount", "per_1000", "per_symbol", "per_target"]
    """How the lot is worked out. `multiplier` and `balance_ratio` need an account as source, because a message or an alert has no lot of its own. The last four need a channel or a feed."""
    value: float | dict[str, float] | list[float]
    """Number for the mode. `per_symbol` takes an object such as `{"XAUUSD": 0.05}`, `per_target` a list of one to six lots such as `[0.03, 0.02, 0.01]`."""


class Lots(_Lots, total=False):
    """How large a copy is. The result is rounded down to a lot step and then kept between `min` and `max`."""
    min: float
    """Smallest lot. A smaller result is raised to it, so a small account can risk more than the rule says. 0.01 when you never set it."""
    max: float
    """Largest lot. A larger result is cut to it. 100 when you never set it."""


SymbolRules = TypedDict("SymbolRules", {"only": "list[str]", "except": "list[str]", "map": "dict[str, str]", "prefix": "str", "suffix": "str"}, total=False)
"""Which symbols are copied, and what they are called at the target. Names with an ending are matched by themselves, and so are common ones like `GOLD` for `XAUUSD`."""


_Hours = TypedDict("_Hours", {"days": list[Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]], "from": "str", "to": "str"})


class Hours(_Hours, total=False):
    """When new trades are copied. Outside of these hours they are refused with `outside_hours`. Closes are still followed."""
    time_zone: str
    """Time zone of both times, like `Europe/London`. Summer time is taken into account."""
    close_at_end: bool
    """`true` closes the open copies of the route when the hours end, and deletes its pending ones."""


class RouteLimits(TypedDict, total=False):
    """Limits of a route. A trade that goes beyond one is refused with a reason."""
    daily_loss_percent: float
    """When the target has lost this much since 00:00 UTC, in percent of its balance at that time, the route copies nothing new until the next day. All trades of the account count, open ones too. `0` is off, and it is off until you set it."""
    max_open: int
    """Most copies of this route that are open at the same time, pending ones counted in: 1 to 1,000, and 100 when you never set it. With a channel or a feed it counts for the whole account, and `0` means no limit."""
    max_age_seconds: int
    """A trade that is older is not copied, for example after a lost connection. 5 when you never set it, 60 with a channel or a feed."""
    max_slippage_points: int
    """How far the price at the target may be away from the price of the source, in points. 10 points are one pip. It counts on MT5 accounts. 20 when you never set it, 3 with a channel or a feed."""


class Source(TypedDict, total=False):
    """Where the trades come from. Exactly one of the three."""
    account: str
    """Id of an account whose trades are copied."""
    channel: str
    """Id of a Telegram channel."""
    feed: str
    """Id of a TradingView feed."""


class RulesLimits(TypedDict, total=False):
    """Limits of the account. `0` switches a limit off."""
    max_open: int
    """Most trades of its routes that are open at the same time, pending orders counted in."""
    max_per_day: int
    """Most new trades a day, counted from 00:00 UTC."""
    max_per_week: int
    """Most new trades a week, counted from Monday 00:00 UTC."""
    max_per_month: int
    """Most new trades a month, counted from the first day 00:00 UTC."""
    daily_loss_amount: float
    """After this loss, in the currency of the account, nothing new is opened until 00:00 UTC. Open trades count with what they stand at."""
    daily_profit_amount: float
    """After this gain of a day nothing new is opened until 00:00 UTC."""
    max_age_seconds: int
    """A message or an alert that is older is not traded. For an alert this works only when it sends its `time`."""
    max_spread_points: int
    """Nothing is opened while the spread is wider, in points."""
    max_slippage_points: int
    """How far the price may move until the order is filled, in points. 10 points are one pip."""
    pending_ends_after_minutes: int
    """A pending order that is not filled by then is deleted."""
    close_after_minutes: int
    """An open trade is closed after this time, wherever the price is."""


class RulesTargets(TypedDict, total=False):
    """Which targets are used, and with how many orders."""
    use: list[int]
    """Numbers of the targets, 1 to 6. The others are left out. An alert has three at most."""
    orders: Literal["one_per_target", "one_order"]
    """How several targets are traded."""


class RulesBreakEven(TypedDict, total=False):
    """Moves the stop to the entry price when a trade has gone far enough. It also counts for open trades."""
    after_target: int
    """After this target was reached, 1 to 5. The parts of `one_order` count as well. `0` is off."""
    after_points: int
    """After this many points in the right direction. `0` is off."""
    lock_points: int
    """Points beyond the entry price at which the stop is set. `0` is the entry price itself."""


class RulesTrailing(TypedDict, total=False):
    """A stop that follows the price. It needs `after_points` and `distance_points`, and it also counts for open trades."""
    after_points: int
    """Begins after this many points in the right direction. `0` is off."""
    distance_points: int
    """Distance between price and stop, in points."""
    step_points: int
    """The stop moves only when it can move by at least this many points."""


class RulesWords(TypedDict, total=False):
    """Your own words, up to 30 for each purpose. They come before our reader, in replies and in messages that name a symbol. For Telegram only."""
    close: list[str]
    """Words that close the trades."""
    close_part: list[str]
    """Words that close half of each trade."""
    break_even: list[str]
    """Words that move the stop to the entry price."""
    ignore: list[str]
    """Words that leave a message out, wherever they stand."""


class Rules(TypedDict, total=False):
    """How an account of the kind `telegram` or `tradingview` trades. One set counts for all its channels or feeds."""
    lots: Lots
    """The lot rule. Without it 0.01 lot for each order. `multiplier` and `balance_ratio` do not exist here."""
    symbols: SymbolRules
    """Which symbols are traded, and what they are called at this broker."""
    limits: RulesLimits
    """Limits of the account. `0` switches a limit off."""
    default_stop_pips: int
    """Stop loss for a message or an alert that names none, in pips. With `0` the trade has no stop."""
    default_target_pips: int
    """Target for a message or an alert that names none, in pips. With `0` the trade has no target."""
    stop_required: bool
    """`true` refuses what comes without a stop. It works only together with `default_stop_pips` 0, otherwise that stop is taken."""
    target_required: bool
    """`true` refuses what comes without a target. It works only together with `default_target_pips` 0."""
    targets: RulesTargets
    """Which targets are used, and with how many orders."""
    entry_range: Literal["first", "middle", "second", "all"]
    """Which price counts when a message names several to enter at."""
    break_even: RulesBreakEven
    """Moves the stop to the entry price when a trade has gone far enough. It also counts for open trades."""
    trailing: RulesTrailing
    """A stop that follows the price. It needs `after_points` and `distance_points`, and it also counts for open trades."""
    hours: Hours | None
    """When new trades are opened. `null` means at any time."""
    words: RulesWords
    """Your own words, up to 30 for each purpose. They come before our reader, in replies and in messages that name a symbol. For Telegram only."""


class RouteCopy(TypedDict, total=False):
    """What is copied besides opening and closing. Between accounts only."""
    stops: bool
    """Stop and target with all later changes. On unless you send `false`: then the copies have no stop of their own."""
    pending_orders: bool
    """Pending orders as pending orders. On unless you send `false`: then such a trade is copied at the moment it is filled."""


class RouteSourceLots(TypedDict, total=False):
    """Copies only trades of this size. Between accounts only."""
    min: float
    """Smallest trade of the source, in lots. `0` is no limit."""
    max: float
    """Largest trade of the source, in lots. `0` is no limit."""


class _RouteCreate(TypedDict):
    source: Source
    """Where the trades come from."""
    target: str
    """Id of the account that receives the trades."""


class RouteCreate(_RouteCreate, total=False):
    """Source, target and how to copy. Everything except the first two can be left out."""
    lots: Lots
    """The lot rule. Between accounts a copy has the same lots as the source when you leave this out."""
    symbols: SymbolRules
    """Which symbols are copied. Without it all of them."""
    limits: RouteLimits
    """Limits of the route."""
    reverse: bool
    """`true` copies the other way round: a buy becomes a sell, stop and target change places, a limit order becomes a stop order. Between accounts only."""
    copy: RouteCopy
    """What is copied besides opening and closing. Between accounts only."""
    hours: Hours
    """When new trades are copied. Without it at any time."""
    source_lots: RouteSourceLots
    """Copies only trades of this size. Between accounts only."""
    default_stop_pips: int
    """For a channel or a feed: stop loss for a message or an alert that names none, in pips."""
    replace_rules: bool
    """For a channel or a feed. Rules belong to the account, so a second route that brings rules is refused. `true` writes the fields you send over the rules of the account, for all its routes."""
    label: str
    """Your own name for the route."""


class RoutePatch(TypedDict, total=False):
    """What changes. With a channel or a feed as source only `state` and `label` are possible: its rules belong to the account."""
    state: Literal["copying", "paused"]
    """Pause it or let it go on."""
    lots: Lots
    """The new lot rule, always with `mode` and `value`."""
    symbols: SymbolRules
    """A list you send replaces the old one. The lists you leave out stay."""
    limits: RouteLimits
    """Only the limits you send change."""
    reverse: bool
    """Direction of new copies. Change it while no copy is open: later stops of an open copy are turned round as well and then refused."""
    copy: RouteCopy
    """What is copied besides opening and closing."""
    hours: Hours | None
    """The new hours, always complete. `null` takes them away."""
    source_lots: RouteSourceLots
    """Size a trade of the source must have. What you leave out, `min` or `max`, stays."""
    label: str
    """Your own name for the route. An empty text takes it away."""

RouteState = Literal["copying", "paused", "waiting", "stopped"]
"""Whether a route copies."""


class _Route(TypedDict):
    id: str
    """Id of the route."""
    label: str
    """Your own name for it."""
    state: RouteState
    """Whether it copies now."""
    state_text: str
    """The state in a sentence, with the reason."""
    source: Source
    """Where the trades come from."""
    target: str
    """Id of the account that receives them."""
    rules_of: Literal["route", "account"]
    """Whose rules these are, and where to change them."""
    lots: Lots
    """The lot rule."""
    symbols: SymbolRules
    """Which symbols are copied, and what they are called at the target."""
    limits: RouteLimits
    """Limits that count for this route."""
    hours: Hours | None
    """When new trades are copied. `null` means at any time."""
    open_copies: int
    """Copies that are open now. Pending ones are not counted."""
    created_at: str
    """Time at which you made it."""


class Route(_Route, total=False):
    """One source, one target and the rules between them."""
    reverse: bool
    """Whether it copies the other way round. Only there between accounts."""
    copy: RouteCopy
    """What is copied besides opening and closing. Only there between accounts."""
    source_lots: RouteSourceLots
    """Size a trade of the source must have. Only there between accounts."""


class CloseCopies(TypedDict):
    """What is being closed."""
    closing: int
    """Number of copies, open and pending together."""
    events: str
    """Address of the events that say how each of them ended."""


class _Telegram(TypedDict):
    state: Literal["signed_out", "code_sent", "password_needed", "signed_in", "ended"]
    """How far the sign-in is."""
    name: str | None
    """Name of the person who is signed in, otherwise `null`."""
    phone_end: str | None
    """Last two digits of the phone number."""
    device_name: str
    """Name of our session in the list of devices that Telegram shows this person."""
    read_edits: bool
    """Whether a message is read again after it was edited."""


class Telegram(_Telegram, total=False):
    """The Telegram sign-in of this workspace."""
    wait_seconds: int
    """Seconds until Telegram allows the next try. Only there while it asks us to wait."""


class TelegramPatch(TypedDict, total=False):
    """What to do with edited messages."""
    read_edits: bool
    """`true` reads a message again when its author edits it. `false` reads its first version only."""


class _TelegramQr(TypedDict):
    state: Literal["waiting", "password_needed", "signed_in", "ended"]
    """How far it is."""


class TelegramQr(_TelegramQr, total=False):
    """A sign-in by QR code."""
    qr: str
    """Text to draw as a QR code. Only there while the state is `waiting`."""
    ends_at: str
    """The code can be scanned until then. Only there together with `qr`."""


class PhoneIn(TypedDict):
    """Who signs in."""
    phone: str
    """Phone number of the Telegram account, with the country in front, like `+44 7700 900123`."""
    notice_seen: bool
    """`true` when the person has read that the sign-in adds a new device to the Telegram account. With `false` the call is refused."""


class QrIn(TypedDict):
    """Confirms that the notice was shown."""
    notice_seen: bool
    """`true` when the person has read that the sign-in adds a new device to the Telegram account. With `false` the call is refused."""


class CodeIn(TypedDict):
    """The code of the sign-in."""
    code: str
    """The code from the Telegram app."""


class TelegramPasswordIn(TypedDict):
    """The two-step password."""
    password: str
    """The password this person has set in Telegram for new devices."""


class Channel(TypedDict):
    """A channel, a group or a chat."""
    id: str
    """Id of the channel."""
    name: str
    """Its name in Telegram."""
    kind: Literal["channel", "group", "chat"]
    """What it is in Telegram."""
    reading: bool
    """Whether its messages are read. A new route from this channel switches it on."""
    fixed_lot: float | None
    """Lot for each order from this channel, on every account. `null`: the lot rule of each account counts."""
    default_symbol: str | None
    """Symbol for messages that name none. `null`: such a message opens nothing."""
    topic: int | None
    """In a group with topics: number of the only topic that is read. `null`: all of them are read."""
    last_message_at: str | None
    """Time of the last message we have read."""
    routes: list[str]
    """Ids of the routes that follow it."""


class ChannelPatch(TypedDict, total=False):
    """What changes."""
    reading: bool
    """Whether its messages are read. With `false` its routes get nothing, not even a closing message."""
    fixed_lot: float | None
    """Lot for each order from this channel, on every account. `null` lets the lot rule of each account count again."""
    default_symbol: str | None
    """Symbol for messages that name none."""
    topic: int | None
    """In a group with topics: number of the only topic to read."""


class _TestMessage(TypedDict):
    text: str
    """The message, as it would stand in the channel."""


class TestMessage(_TestMessage, total=False):
    """A text to read."""
    is_reply: bool
    """`true` reads it as the reply to an earlier message. A reply needs no symbol: "close now" is enough."""


class MessageReading(TypedDict):
    """What was read in a message."""
    is_trade: bool
    """Whether there is something to do."""
    action: Literal["open", "close", "close_part", "change", "break_even"] | None
    """What to do, `null` when it is no trade."""
    side: Literal["buy", "sell"] | None
    """Direction of the trade, `null` when none stands in the message."""
    symbol: str | None
    """Plain name of the symbol, `null` when none stands in the message."""
    entry: list[float]
    """Prices to enter at. Empty means at the market."""
    stop: float | None
    """Stop loss as a price."""
    targets: list[float]
    """Targets (take profit) as prices, in the order of the message."""
    why: str
    """The words it was read from, or why it is no trade."""


class AccountResult(TypedDict):
    """What one account made of a message or an alert."""
    account: str
    """Id of the account."""
    result: Literal["copied", "refused", "ignored"]
    """What came of it."""
    reason: Reason | None
    """Why it was refused or ignored, otherwise `null`."""
    ticket: str | None
    """Number of the trade or of the pending order, otherwise `null`."""


class Message(TypedDict):
    """A message and what came of it."""
    id: str
    """Id of the message."""
    channel: str
    """Id of the channel."""
    at: str
    """When it came in."""
    text: str
    """Its text."""
    reading: MessageReading
    """What was read in it."""
    results: list[AccountResult]
    """What each account made of it, one entry for each order. Empty when no route follows the channel."""


class FeedIn(TypedDict, total=False):
    """Settings of a new feed. All of them can be left out."""
    name: str
    """Your own name for it."""
    state: Literal["on", "paused"]
    """Whether alerts are traded."""
    opposite: Literal["close", "keep", "ignore"]
    """What an alert does while a trade of the same strategy and symbol is open in the other direction."""
    only_with_words: list[str]
    """Trade only alerts that contain at least one of these words. Capitals do not matter. Empty means all alerts."""


class FeedPatch(TypedDict, total=False):
    """What changes."""
    name: str
    """Your own name for it."""
    state: Literal["on", "paused"]
    """Whether alerts are traded."""
    opposite: Literal["close", "keep", "ignore"]
    """What an alert does while a trade of the same strategy and symbol is open in the other direction."""
    only_with_words: list[str]
    """The new list, it replaces the old one. Empty means all alerts."""


class Feed(TypedDict):
    """A secret address for alerts."""
    id: str
    """Id of the feed."""
    name: str
    """Your own name for it."""
    state: Literal["on", "paused"]
    """Whether alerts are traded."""
    address: str
    """The address for the alert. It is complete only in the answer that made it, later the first characters are shown."""
    opposite: Literal["close", "keep", "ignore"]
    """What an alert does while a trade of the same strategy and symbol is open in the other direction."""
    only_with_words: list[str]
    """Only alerts with one of these words are traded. Empty means all."""
    last_alert_at: str | None
    """When the last alert came in."""
    alerts_today: int
    """Alerts since 00:00 UTC."""
    routes: list[str]
    """Ids of the routes that follow it."""


class FeedAddress(TypedDict):
    """The complete address of a feed."""
    address: str
    """Treat it like a password: whoever has it can send trades."""


class _AlertBody(TypedDict):
    symbol: str
    """Symbol to trade. TradingView fills in `{{ticker}}`."""
    type: Literal["buy", "sell", "buyclose", "sellclose"]
    """What to do."""


class AlertBody(_AlertBody, total=False):
    """The message of the alert, as JSON. A field with another name makes it `unreadable`, and nothing is traded. Numbers may stand in quotes, and an empty one counts as not sent."""
    sl: float | str
    """Stop loss as a price."""
    tp: float | str
    """First target as a price."""
    tp2: float | str
    """Second target as a price."""
    tp3: float | str
    """Third target as a price."""
    sl_points: float | str
    """Stop loss as a distance from the entry, in points. 10 points are one pip. Left out when `sl` is there."""
    tp_points: float | str
    """Target as a distance from the entry, in points. Left out when a target stands there as a price."""
    price: float | str
    """Price of your chart, for your own records. The order is filled at the price of the broker."""
    key: str
    """Name of the strategy. A closing alert closes only what alerts with the same key have opened, so two strategies can share a feed."""
    time: str
    """Time of the alert. TradingView fills in `{{timenow}}`. Without it a late alert cannot be told from a new one."""


class AlertAnswer(TypedDict):
    """Says that an alert came in."""
    received: bool
    """Always `true`: the alert is stored, whatever stands in it."""
    request_id: str
    """Number of the request."""


class AlertReading(TypedDict):
    """What was read in it."""
    symbol: str
    """The symbol as it was sent. Empty when there was none."""
    type: str
    """`buy`, `sell`, `buyclose` or `sellclose`. Any other word is shown as it came."""
    stop: float | None
    """Stop loss as a price. `null` when none was sent, or a distance in points."""
    targets: list[float]
    """Targets as prices. Empty when none was sent, or a distance in points."""
    why: str | None
    """Why nothing was traded. `null` when it could be read."""


class Alert(TypedDict):
    """An alert and what came of it."""
    id: str
    """Id of the alert."""
    feed: str
    """Id of the feed."""
    at: str
    """When it came in."""
    body: str
    """What was sent, letter by letter."""
    reading: AlertReading
    """What was read in it."""
    from_tradingview: bool
    """Whether it came from an address that TradingView has published for its alerts. Alerts from elsewhere, for example from your own test, are taken as well."""
    results: list[AccountResult]
    """What each account made of it, one entry for each order. Empty when no route follows the feed."""

EventType = Literal["copy.opened", "copy.changed", "copy.closed", "copy.refused", "account.connected", "account.disconnected", "account.login_refused", "order.settled", "message.read", "alert.received", "telegram.signed_out", "position.opened", "position.changed", "position.closed", "protection.tripped", "balance.low", "billing.charged", "billing.ended", "trial.ended", "ping"]
"""What happened."""

Reason = Literal["too_old", "daily_loss_reached", "max_open_reached", "symbol_not_allowed", "symbol_not_found", "no_stop", "outside_hours", "route_paused", "account_not_connected", "trading_off", "no_money", "market_closed", "price_moved", "lot_not_valid", "stops_not_valid", "duplicate", "not_a_trade", "unreadable", "not_json", "broker_refused", "trial_limit", "unpaid", "other"]
"""Why something was not copied, as a fixed word. New reasons can appear. What to do about each one: https://tradecopierapi.com/docs/errors/#reasons"""


class EventSignal(TypedDict, total=False):
    """The message or the alert behind it. Only there in `message.read`, in `alert.received`, and in `copy.…` when one of them was the cause. A copy that ends at its stop has none."""
    channel: str
    """Id of the Telegram channel."""
    message: str
    """Id of the message, as in `GET /v1/telegram/messages`."""
    feed: str
    """Id of the TradingView feed."""
    alert: str
    """Id of the alert, as in `GET /v1/tradingview/alerts`."""


class EventTrade(TypedDict):
    """The trade. Only there in `copy.…` and `position.…`."""
    symbol: str
    """The symbol as the source wrote it. Empty when a closing message named none."""
    side: Literal["buy", "sell"] | None
    """Direction of the copy: with `reverse` the opposite of the source. `null` when a closing message named none."""
    source_ticket: str | None
    """Where the trade comes from: ticket at the source account, or id of the message or alert that opened it. It stays the same until the trade is closed. `null` when a closing message or alert fits no trade."""
    copy_ticket: str | None
    """Ticket at the target. `null` when nothing was opened, and for a trade that is no copy."""
    source_lots: float | None
    """Lots of the source. `null` for a message or an alert."""
    copy_lots: float | None
    """Lots of the copy. After a partial close what is still open."""
    price: float | None
    """Price at which it was opened or closed, otherwise `null`."""
    how: str | None
    """How the lot of the copy was worked out. Only when a copy is opened."""
    latency_ms: int | None
    """Milliseconds from the trade at the source to the copy. `null` in test mode, which has no broker to measure."""


class EventOrder(TypedDict):
    """Only there in `order.settled`: the order by API that had no answer."""
    request_id: str
    """Number of the request that sent it."""
    idempotency_key: str
    """The `Idempotency-Key` of this request."""
    state: Literal["done", "refused", "not_found"]
    """What became of it."""
    ticket: str | None
    """Number of the trade or of the pending order, `null` when there is none."""
    price: float | None
    """Price at which it was filled, or the price it waits for."""
    lots: float | None
    """Lots of the order."""
    broker_code: int | None
    """MetaTrader's own number, when there is one."""


class _Event(TypedDict):
    id: str
    """Id of the event. It stays the same when the event is sent again, so your server can leave out repeats."""
    type: EventType
    """What happened."""
    mode: Literal["test", "live"]
    """Mode in which it happened."""
    at: str
    """When it happened."""
    route: str | None
    """The route of the copy, otherwise `null`."""
    account: str | None
    """The account on which it happened, `null` when it was none. For a copy this is the target."""
    result: Literal["copied", "refused"] | None
    """Only for copies, otherwise `null`."""
    reason: Reason | None
    """Why something was refused, as a fixed word."""
    reason_text: str | None
    """The reason or what changed, in a sentence."""


class Event(_Event, total=False):
    """Something that happened. Webhooks get the same object."""
    signal: EventSignal
    """The message or the alert behind it. Only there in `message.read`, in `alert.received`, and in `copy.…` when one of them was the cause. A copy that ends at its stop has none."""
    trade: EventTrade
    """The trade. Only there in `copy.…` and `position.…`."""
    order: EventOrder
    """Only there in `order.settled`: the order by API that had no answer."""
    charge: Charge
    """Only there in `billing.charged`: what was taken."""


class _WebhookIn(TypedDict):
    address: str
    """Where to send the events: `https`, port 443 or 8443, a public name. It must answer with a status from 200 to 299 within 8 seconds."""


class WebhookIn(_WebhookIn, total=False):
    """An address on your server."""
    events: list[EventType]
    """Types of events you want. Empty means all."""
    on: bool
    """Whether events are sent."""
    label: str
    """Your own name for it."""


class WebhookPatch(TypedDict, total=False):
    """What changes."""
    address: str
    """A new address, with the same rules as for the first one. The secret stays."""
    events: list[EventType]
    """The new list, it replaces the old one. Empty means all."""
    on: bool
    """`false` sends nothing more, and events of that time are not sent later. `true` starts again with the next event."""
    label: str
    """Your own name for it."""


class _Webhook(TypedDict):
    id: str
    """Id of the webhook."""
    address: str
    """Where the events go."""
    events: list[EventType]
    """Types of events it gets. Empty means all."""
    on: bool
    """Whether events are sent."""
    off_why: str | None
    """Why it is off: you switched it off, or it gave no good answer for three days. `null` while it is on."""
    label: str
    """Your own name for it."""
    last_ok_at: str | None
    """Time of the last good answer."""
    failing_since: str | None
    """Since then there was no good answer. `null` when all is well."""


class Webhook(_Webhook, total=False):
    """An address that gets events."""
    secret: str | None
    """The secret for the signature, used with its beginning `whsec_`. Only there in the answer that made it."""


Delivery = TypedDict("Delivery", {"id": "str", "event": "str", "try": "int", "status": "int | None", "took_ms": "int | None", "at": "str", "next_try_at": "str | None", "state": Literal["sent", "waiting", "failed"], "answer": "str"})
"""One try to send an event."""


class _TestTrade(TypedDict):
    action: Literal["open", "change", "close"]
    """What it does."""


class TestTrade(_TestTrade, total=False):
    """What should happen on a sample source."""
    source: Source
    """A sample account, channel or feed. Without it the sample sender `acc_9K2M7QXA41TD`."""
    side: Literal["buy", "sell"]
    """Direction of the trade, `buy` when you leave it out."""
    symbol: str
    """Symbol of the trade, `EURUSD` when you leave it out. `CLOSED` stands for a symbol whose market is closed."""
    lots: float
    """For `open` 1 lot when you leave it out, for `close` the whole trade. With a channel any number makes the message close a half."""
    stop: float
    """Stop loss as a price. With `change`, `0` takes it away."""
    target: float
    """Target (take profit) as a price. With `change`, `0` takes it away."""
    text: str
    """For a channel the message, for a feed the JSON of the alert, exactly as you write it. The other fields are then left out."""
    ticket: str
    """Which trade to change or close, without it the last one. For a channel the id of the message, for a feed the id of the alert."""


class TestTradeResult(TypedDict):
    """What followed from a test trade."""
    ticket: str
    """Ticket of the trade, or id of the message or alert."""
    events: list[Event]
    """Every event in its order, first the trade itself and then a line for each route."""


class ServerPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Server]
    next_cursor: str | None


class AccountPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Account]
    next_cursor: str | None


class PositionPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Position]
    next_cursor: str | None


class PendingOrderPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[PendingOrder]
    next_cursor: str | None


class DealPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Deal]
    next_cursor: str | None


class LogLinePage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[LogLine]
    next_cursor: str | None


class SymbolPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Symbol]
    next_cursor: str | None


class CandlePage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Candle]
    next_cursor: str | None


class OrderLogLinePage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[OrderLogLine]
    next_cursor: str | None


class RoutePage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Route]
    next_cursor: str | None


class ChannelPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Channel]
    next_cursor: str | None


class MessagePage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Message]
    next_cursor: str | None


class FeedPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Feed]
    next_cursor: str | None


class AlertPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Alert]
    next_cursor: str | None


class EventPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Event]
    next_cursor: str | None


class WebhookPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Webhook]
    next_cursor: str | None


class DeliveryPage(TypedDict):
    """One page of a list. each() goes through all of them."""
    data: list[Delivery]
    next_cursor: str | None
