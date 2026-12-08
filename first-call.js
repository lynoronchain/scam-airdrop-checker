// My first CoinGecko onchain API call (Solana).
// Asks CoinGecko for data about one Solana token (JUP by default) and prints it.
// The API key is read from the COINGECKO_API_KEY environment variable and is never printed.
//
// Run:  COINGECKO_API_KEY=your_key node first-call.js
//   or: node first-call.js <another Solana token address>

try { process.loadEnvFile(__dirname + '/.env'); } catch (_) {} // optional local .env (never commit it)

const KEY = process.env.COINGECKO_API_KEY;
if (!KEY) { console.error('Set the COINGECKO_API_KEY environment variable first.'); process.exit(1); }

const TOKEN = process.argv[2] || 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'; // Jupiter (JUP)
const URL = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${TOKEN}?include=top_pools`;

const money = (x) => '$' + Number(x).toLocaleString('en-US', { maximumFractionDigits: 4 });

(async () => {
  const res = await fetch(URL, { headers: { 'x-cg-pro-api-key': KEY, accept: 'application/json' } });
  console.log(`GET /onchain/networks/solana/tokens/${TOKEN}  ->  HTTP ${res.status}`);
  if (!res.ok) process.exit(1);
  const { data, included } = await res.json();
  const t = data.attributes;
  const pool = (included || []).filter((p) => p.type === 'pool').sort((a, b) => b.attributes.reserve_in_usd - a.attributes.reserve_in_usd)[0];

  console.log('\nToken        :', `${t.name} (${t.symbol})`);
  console.log('Price (USD)  :', money(t.price_usd));
  console.log('24h volume   :', money(t.volume_usd.h24));
  console.log('Liquidity    :', money(t.total_reserve_in_usd), '(total across its pools)');
  if (pool) console.log('Top pool     :', pool.attributes.name, '-', money(pool.attributes.reserve_in_usd), 'in reserves');
  console.log('\nFetched at   :', new Date().toISOString());
})();
