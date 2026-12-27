# TradeCopierAPI: clients for Python and Node.js

Copy trades between MT4 and MT5 accounts from your own program, and turn messages of a Telegram channel or TradingView alerts into MetaTrader orders. MetaTrader runs in the cloud, so your machine needs neither a terminal nor Windows.

This repository holds the two clients of [TradeCopierAPI](https://tradecopierapi.com/), the OpenAPI file, a Postman collection and examples that run as they are.

**Where it stands:** test mode is open to everybody, free and without an end date. It works on sample accounts with sample prices and never sends a real order. Live accounts open in small groups.

## Install

Python 3.10 or later, no other packages:

```bash
pip install https://tradecopierapi.com/sdk/tradecopierapi-1.2.0-py3-none-any.whl
```

Node.js 20 or later, types included:

```bash
npm install https://tradecopierapi.com/sdk/tradecopierapi-1.2.0.tgz
```

## First copied trade

1. Take a key. The [playground](https://tradecopierapi.com/playground/#key) gives you one for an hour without a sign-up. A [test workspace](https://app.tradecopierapi.com/sign-up) keeps its accounts.
2. Put the key into the variable `TCA_KEY`.
3. Start an example:

```bash
python examples/python/copy_trade.py
node examples/node/copy-trade.mjs
```

It connects two sample MT5 accounts, links them, opens 1.00 lot EURUSD on the first and reads what the second one did with it. Then it sends an order whose answer gets lost and finds out whether that order went through.

The core of it in Python:

```python
import tradecopierapi as tca

with tca.TradeCopier(mode="test") as api:   # the key comes from TCA_KEY
    api.create_route(
        source={"account": sender},
        target=receiver,
        lots={"mode": "multiplier", "value": 0.5},
    )
    api.send_test_trade(source={"account": sender}, action="open",
                        side="buy", symbol="EURUSD", lots=1)
```

## When something goes wrong

Both clients tell three cases apart, because each one asks for something else:

| Error | What it means |
|---|---|
| `Problem` | The API said no. Nothing was done, `code` says why. |
| `NoAnswer` | Nothing was done either. The call never left your machine, or it only reads. |
| `OutcomeUnknown` | It may have been done. `settle()` finds out. Do not send a new order. |

Orders carry an `Idempotency-Key`. When the line breaks, the same order goes out again with the same key and is not opened twice.

## What is in here

| Folder or file | Content |
|---|---|
| [`python/`](https://github.com/iamkazi2050/tradecopierapi-sdk/blob/main/python/) | Client for Python, typed |
| [`node/`](https://github.com/iamkazi2050/tradecopierapi-sdk/blob/main/node/) | Client for Node.js with TypeScript types |
| [`examples/`](https://github.com/iamkazi2050/tradecopierapi-sdk/blob/main/examples/) | One complete program for each language |
| [`openapi.json`](https://github.com/iamkazi2050/tradecopierapi-sdk/blob/main/openapi.json) | OpenAPI 3.1 description of every call |
| [`postman.json`](https://github.com/iamkazi2050/tradecopierapi-sdk/blob/main/postman.json) | Collection for Postman |

## Docs

- [Quickstart](https://tradecopierapi.com/docs/quickstart/)
- [Trade copier](https://tradecopierapi.com/docs/trade-copier/), [Telegram](https://tradecopierapi.com/docs/telegram/), [TradingView](https://tradecopierapi.com/docs/tradingview/)
- [Webhooks](https://tradecopierapi.com/docs/webhooks/) and [errors](https://tradecopierapi.com/docs/errors/)

Questions and faults: support@tradecopierapi.com

## Good to know

Copying a trade copies its losses too. Try your program in test mode before you connect an account with money. TradeCopierAPI is not affiliated with MetaQuotes, Telegram or TradingView.

MIT licence
