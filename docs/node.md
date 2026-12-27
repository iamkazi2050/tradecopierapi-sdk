# tradecopierapi for Node.js

Client for [TradeCopierAPI](https://tradecopierapi.com/): copies trades between MetaTrader 4 and 5 accounts and turns Telegram messages and TradingView alerts into trades. Node.js 20 or later, types included, nothing else to install.

```
npm install https://tradecopierapi.com/sdk/tradecopierapi-1.2.0.tgz
```

```js
import { TradeCopier } from 'tradecopierapi';

const api = new TradeCopier();                    // the key comes from the variable TCA_KEY
for await (const account of api.each(api.listAccounts)) {   // goes through all pages
  console.log(account.id, account.state);
}
```

Every call of the API is a method. Orders carry an Idempotency-Key, and when the line breaks the same order goes out again with the same key.

| Error | What it means |
|---|---|
| `Problem` | The API said no. Nothing was done, `code` says why. |
| `NoAnswer` | Nothing was done either. The call never left your machine, or it only reads. |
| `OutcomeUnknown` | It may have been done. `settle()` finds out. Do not send a new order. |

Docs: https://tradecopierapi.com/docs/nodejs/ · Faults: support@tradecopierapi.com
