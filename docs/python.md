# tradecopierapi for Python

Client for [TradeCopierAPI](https://tradecopierapi.com/): copies trades between MetaTrader 4 and 5 accounts and turns Telegram messages and TradingView alerts into trades. Python 3.10 or later, nothing else to install.

```
pip install https://tradecopierapi.com/sdk/tradecopierapi-1.2.0-py3-none-any.whl
```

```python
import tradecopierapi as tca

with tca.TradeCopier() as api:                    # the key comes from the variable TCA_KEY
    for account in api.each(api.list_accounts):   # goes through all pages
        print(account["id"], account["state"])
```

Every call of the API is a method. Orders carry an Idempotency-Key, and when the line breaks the same order goes out again with the same key.

| Error | What it means |
|---|---|
| `Problem` | The API said no. Nothing was done, `code` says why. |
| `NoAnswer` | Nothing was done either. The call never left your machine, or it only reads. |
| `OutcomeUnknown` | It may have been done. `settle()` finds out. Do not send a new order. |

Docs: https://tradecopierapi.com/docs/python/ · Faults: support@tradecopierapi.com
