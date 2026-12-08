// Scam Airdrop Checker - backend
// Reads a wallet's tokens from Solana, enriches them with CoinGecko onchain data,
// and returns plain-English risk signals. The CoinGecko key stays here (server side only).
const express = require('express');
const path = require('path');
const { isValidAddress, metadataAddress } = require('./solana');
const { classify } = require('./risk');

// Optional .env support without extra packages (never commit .env)
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch (_) {}

const PORT = process.env.PORT || 3000;
const CG_KEY = process.env.COINGECKO_API_KEY;
const CG_BASE = process.env.COINGECKO_BASE || 'https://pro-api.coingecko.com/api/v3';
const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WSOL = 'So11111111111111111111111111111111111111112';
const MAX_TOKENS = 200;      // max tokens analysed per wallet
const MAX_INFO_CALLS = 50;   // max /info (security + holders) calls per wallet

if (!CG_KEY) {
  console.error('Missing COINGECKO_API_KEY environment variable.');
  if (require.main === module) process.exit(1); // running locally: stop. On Vercel: the API answers with an error instead.
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- tiny cache ----------
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

// ---------- CoinGecko ----------
async function cg(pathAndQuery, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(CG_BASE + pathAndQuery, { headers: { 'x-cg-pro-api-key': CG_KEY, accept: 'application/json' } });
    if (res.status === 429) { await sleep(1500 * (i + 1)); continue; }
    if (res.status === 404) return null;           // token/pool not found = "no data"
    if (!res.ok) throw new Error('CoinGecko error ' + res.status);
    return res.json();
  }
  throw new Error('CoinGecko rate limit - please try again in a minute');
}

// Batch: up to 30 token addresses per call. Returns Map(address -> {attrs, topPool})
async function cgTokensBatch(addresses) {
  const out = new Map();
  for (let i = 0; i < addresses.length; i += 30) {
    const chunk = addresses.slice(i, i + 30);
    const json = await cached('multi:' + chunk.join(','), 60000, () =>
      cg(`/onchain/networks/solana/tokens/multi/${chunk.join(',')}?include=top_pools`));
    if (!json) continue;
    const pools = new Map((json.included || []).filter((x) => x.type === 'pool').map((p) => [p.id, p.attributes]));
    for (const t of json.data || []) {
      const poolIds = (t.relationships?.top_pools?.data || []).map((p) => p.id);
      const poolList = poolIds.map((id) => pools.get(id)).filter(Boolean);
      const top = poolList.sort((a, b) => Number(b.reserve_in_usd || 0) - Number(a.reserve_in_usd || 0))[0];
      out.set(t.attributes.address, { attrs: t.attributes, poolCount: poolIds.length, topPool: top ? { name: top.name, reserveUsd: Number(top.reserve_in_usd || 0), createdAt: top.pool_created_at } : null });
    }
  }
  return out;
}

// Per token: security + holders (no batch endpoint exists for this one)
async function cgInfo(address) {
  const json = await cached('info:' + address, 5 * 60000, () => cg(`/onchain/networks/solana/tokens/${address}/info`));
  return json?.data?.attributes || null;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; try { results[i] = await fn(items[i]); } catch (e) { results[i] = null; } }
  }));
  return results;
}

// ---------- Solana RPC ----------
async function rpc(method, params, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (res.status === 429) { await sleep(1200 * (i + 1)); continue; }
    if (!res.ok) throw new Error('Solana RPC error ' + res.status);
    const j = await res.json();
    if (j.error) { if (/rate|limit|too many/i.test(j.error.message) && i < retries) { await sleep(1200 * (i + 1)); continue; } throw new Error('Solana RPC: ' + j.error.message); }
    return j.result;
  }
  throw new Error('Solana RPC is busy - please try again in a moment');
}

async function getHoldings(owner) {
  const merged = new Map();
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const r = await rpc('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed' }]);
    for (const acc of r.value) {
      const info = acc.account.data.parsed.info;
      const amt = info.tokenAmount;
      if (!(Number(amt.uiAmountString) > 0)) continue; // skip empty accounts
      const m = merged.get(info.mint) || { mint: info.mint, amount: 0, decimals: amt.decimals, program: programId === TOKEN_2022_PROGRAM ? 'Token-2022' : 'Token' };
      m.amount += Number(amt.uiAmountString);
      merged.set(info.mint, m);
    }
  }
  return [...merged.values()];
}

// Mint accounts in batches of 100 (getMultipleAccounts = batch version of getAccountInfo)
async function getMints(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const r = await rpc('getMultipleAccounts', [chunk, { encoding: 'jsonParsed' }]);
    r.value.forEach((acc, k) => {
      const p = acc?.data?.parsed;
      if (p?.type === 'mint') out.set(chunk[k], { ...p.info, owner: acc.owner });
    });
  }
  return out;
}

// Metaplex token metadata (name/symbol) for tokens CoinGecko doesn't know - classic Token program only
function readStr(buf, off) { const len = buf.readUInt32LE(off); return [buf.subarray(off + 4, off + 4 + len).toString('utf8').replace(/\0+$/g, '').trim(), off + 4 + len]; }
function parseMetadata(b64) {
  try {
    const buf = Buffer.from(b64, 'base64');
    let off = 1 + 32 + 32;
    let name, symbol;
    [name, off] = readStr(buf, off);
    [symbol, off] = readStr(buf, off);
    return { name: name.slice(0, 80), symbol: symbol.slice(0, 20) };
  } catch (_) { return null; }
}
async function getOnchainNames(mints) {
  const out = new Map();
  const pdas = mints.map(metadataAddress);
  for (let i = 0; i < pdas.length; i += 100) {
    const r = await rpc('getMultipleAccounts', [pdas.slice(i, i + 100), { encoding: 'base64' }]);
    r.value.forEach((acc, k) => { if (acc) { const m = parseMetadata(acc.data[0]); if (m) out.set(mints[i + k], m); } });
  }
  return out;
}

// ---------- main analysis ----------
async function analyzeWallet(owner) {
  const [allHoldings, lamports] = await Promise.all([getHoldings(owner), rpc('getBalance', [owner]).then((r) => r.value)]);
  const solBalance = lamports / 1e9;
  // Hard cap, largest raw balances first
  const holdings = allHoldings.slice(0, MAX_TOKENS);
  const mints = holdings.map((h) => h.mint);

  const [mintInfo, cgMap] = await Promise.all([getMints(mints), cgTokensBatch([...mints, WSOL])]);
  const solPrice = Number(cgMap.get(WSOL)?.attrs?.price_usd || 0);

  // Which tokens need /info: priced tokens, biggest holdings first
  const priced = holdings.filter((h) => cgMap.has(h.mint)).map((h) => ({ h, v: h.amount * Number(cgMap.get(h.mint).attrs.price_usd || 0) })).sort((a, b) => b.v - a.v);
  const infoTargets = priced.slice(0, MAX_INFO_CALLS).map((x) => x.h.mint);
  const infos = await mapLimit(infoTargets, 5, cgInfo);
  const infoMap = new Map(infoTargets.map((m, i) => [m, infos[i]]));

  // On-chain names for tokens CoinGecko doesn't list (spam usually has a name but no market)
  const unknown = mints.filter((m) => !cgMap.has(m) && mintInfo.get(m)?.owner === TOKEN_PROGRAM);
  const names = unknown.length ? await getOnchainNames(unknown).catch((e) => { console.error('metadata lookup failed:', e.message); return new Map(); }) : new Map();

  const tokens = [];
  let skippedNfts = 0;
  for (const h of holdings) {
    const mi = mintInfo.get(h.mint) || null;
    if (mi && mi.decimals === 0 && Number(mi.supply) === 1) { skippedNfts++; continue; }
    const cgd = cgMap.get(h.mint);
    const a = cgd?.attrs;
    const info = infoMap.get(h.mint) || null;
    const price = a ? Number(a.price_usd || 0) : 0;
    const t2022 = (mi?.extensions || []).map((e) => e.extension);
    const tok = {
      mint: h.mint, program: h.program, amount: h.amount,
      name: a?.name || names.get(h.mint)?.name || null,
      symbol: (a?.symbol || names.get(h.mint)?.symbol || '').replace(/^undefined$/, '') || null,
      nameSource: a ? 'coingecko' : names.get(h.mint) ? 'onchain' : 'none',
      image: a?.image_url && !/missing/.test(a.image_url) ? a.image_url : null,
      listed: !!cgd, priceUsd: price || null,
      valueUsd: price ? h.amount * price : null,
      liquidityUsd: a?.total_reserve_in_usd ? Number(a.total_reserve_in_usd) : null,
      topPool: cgd?.topPool || null, poolCount: cgd?.poolCount || 0,
      volume24hUsd: a?.volume_usd?.h24 != null ? Number(a.volume_usd.h24) : null,
      marketCapUsd: a?.market_cap_usd ? Number(a.market_cap_usd) : null,
      fdvUsd: a?.fdv_usd ? Number(a.fdv_usd) : null,
      info: info ? {
        gtScore: info.gt_score ?? null, gtVerified: !!info.gt_verified,
        holders: info.holders?.count ?? null,
        top10Pct: info.holders?.distribution_percentage?.top_10 != null ? Number(info.holders.distribution_percentage.top_10) : null,
        isHoneypot: info.is_honeypot ?? 'unknown',
        mintAuthorityCg: info.mint_authority ?? null, freezeAuthorityCg: info.freeze_authority ?? null,
        hasWebsite: (info.websites || []).length > 0, hasTwitter: !!info.twitter_handle,
      } : null,
      infoSkipped: !!cgd && !!price && !info,
      chain: mi ? {
        mintAuthorityActive: !!mi.mintAuthority, freezeAuthorityActive: !!mi.freezeAuthority,
        supply: mi.supply, decimals: mi.decimals, extensions: t2022,
        transferFeeBps: (mi.extensions || []).find((e) => e.extension === 'transferFeeConfig')?.state?.newerTransferFee?.transferFeeBasisPoints ?? null,
      } : null,
    };
    Object.assign(tok, classify(tok));
    tokens.push(tok);
  }
  const order = { red: 0, yellow: 1, green: 2 };
  tokens.sort((a, b) => (b.valueUsd || 0) - (a.valueUsd || 0) || order[a.risk] - order[b.risk]);
  const counts = { red: 0, yellow: 0, green: 0 };
  tokens.forEach((t) => counts[t.risk]++);
  return {
    wallet: owner, solBalance, solValueUsd: solPrice ? solBalance * solPrice : null,
    totalValueUsd: tokens.reduce((s, t) => s + (t.valueUsd || 0), 0),
    counts, tokens, skippedNfts,
    truncated: allHoldings.length > MAX_TOKENS ? allHoldings.length : null,
    infoLimited: priced.length > MAX_INFO_CALLS,
    checkedAt: new Date().toISOString(),
  };
}

// ---------- web server ----------
const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/check/:wallet', async (req, res) => {
  if (!CG_KEY) return res.status(500).json({ error: 'Server is not configured (missing API key).' });
  const wallet = req.params.wallet.trim();
  if (!isValidAddress(wallet)) {
    return res.status(400).json({ error: 'That does not look like a Solana wallet address. It should be 32-44 letters and numbers.' });
  }
  try {
    const result = await cached('wallet:' + wallet, 60000, () => analyzeWallet(wallet));
    res.json(result);
  } catch (e) {
    console.error('check failed:', e.message);
    res.status(502).json({ error: e.message || 'Something went wrong. Please try again.' });
  }
});

// Run locally with `node server.js`. On Vercel the app is exported and Vercel calls it (see api/index.js).
if (require.main === module) {
  app.listen(PORT, () => console.log(`Scam Airdrop Checker running at http://localhost:${PORT}`));
}
module.exports = app;
