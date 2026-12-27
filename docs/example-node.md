# Example: copy a trade in Node.js

Node.js 20 or later. It works on sample accounts and never sends a real order.

```js
// Copies a trade between two MT5 accounts, then sends an order whose answer gets lost.
import { setTimeout as sleep } from 'node:timers/promises';
import { NoAnswer, OutcomeUnknown, Problem, TradeCopier } from 'tradecopierapi';

const api = new TradeCopier({ mode: 'test', timeout: 40_000 }); // the key comes from TCA_KEY
const pair = { side: 'buy', symbol: 'EURUSD', stop: 1.0817, target: 1.0892 };

async function connect(label) {
  let account = await api.connectAccount({
    platform: 'mt5', // or 'mt4'
    login: `${1000 + Math.floor(Math.random() * 9000)}1234`, // test mode takes any number
    password: 'any-password',
    server: 'SampleMarkets-Demo',
    label,
  });
  const end = Date.now() + 180_000; // a real broker can need two minutes
  while (account.state === 'connecting' && Date.now() < end) {
    await sleep(2000);
    account = await api.getAccount(account.id);
  }
  if (account.state !== 'connected') throw new Error(`${label}: ${account.state_text}`);
  return account.id;
}

async function copyOf(ticket, receiver) {
  for (let round = 0; round < 20; round++) {
    const { data } = await api.listEvents({ account: receiver, limit: 10 });
    const event = data.find((e) => e.type.startsWith('copy.') && e.trade?.source_ticket === ticket);
    if (event) return event;
    await sleep(1000);
  }
  throw new Error('no event after 20 seconds');
}

// the ticket, or undefined when the order never reached the broker
async function orderOnce(account, order) {
  try {
    return (await api.placeOrder(account, { type: 'market', ...order })).ticket;
  } catch (error) {
    if (!(error instanceof OutcomeUnknown)) throw error;
    console.log('No answer yet, asking what became of it');
    return (await api.settle(error))?.ticket; // reads the order log, sends no second order
  }
}

try {
  const [sender, receiver] = await Promise.all([connect('Sender in Node'), connect('Receiver in Node')]);
  const route = await api.createRoute({
    source: { account: sender },
    target: receiver,
    lots: { mode: 'multiplier', value: 0.5 },
  });
  console.log('Route:', route.state);
  const trade = await api.sendTestTrade({ source: { account: sender }, action: 'open', lots: 1, ...pair });
  const event = await copyOf(trade.ticket, receiver);
  if (event.result === 'refused') throw new Error(`Refused: ${event.reason_text}`);
  const { copy_lots, symbol, how } = event.trade;
  console.log(`Copied: ${copy_lots} lot ${symbol}, worked out as ${how}`);
  // the comment "timeout" makes test mode lose the answer
  console.log('Ticket of the order:', await orderOnce(receiver, { lots: 0.1, comment: 'timeout', ...pair }));
} catch (error) {
  process.exitCode = 1;
  if (error instanceof Problem) console.error(`${error.code}: ${error.detail}`); // the API said no
  else if (error instanceof NoAnswer) console.error(`Try again later. ${error.message}`); // nothing was done
  else if (error instanceof OutcomeUnknown) console.error(`Look before you repeat this. ${error.message}`);
  else throw error;
}
```
