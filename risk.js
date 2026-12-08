// Risk rules: turn raw data into plain-English signals.
// IMPORTANT wording: green only means "no red flags found". Never "safe". No advice, no predictions.
const fmt = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + n.toFixed(n < 10 ? 2 : 0);

const URL_RE = /(https?:|www\.|\.(com|net|org|io|xyz|app|site|top|click|live|fun|cc|co|me|gg|ly|link|online|vip)\b|t\.me\/|bit\.ly)/i;
const BAIT_RE = /\b(claim|airdrop|reward|bonus|voucher|visit|redeem|gift|free|winner|activate|eligible|giveaway|promotion|promotione|official)\b/i;

function classify(t) {
  const reasons = []; // {level:'red'|'yellow'|'green'|'info', text}
  const add = (level, text) => reasons.push({ level, text });
  const c = t.chain, i = t.info;
  const liq = t.liquidityUsd;

  // "Established" = verified by GeckoTerminal or deep liquidity with lots of holders. Used to soften authority warnings
  // (e.g. USDC legitimately has mint/freeze authority).
  const established = !!(i && (i.gtVerified || (liq >= 5e6 && (i.holders || 0) >= 50000)));

  // --- Market signals (CoinGecko) ---
  if (!t.listed) add('red', 'No DEX pool found on CoinGecko - it has no market price and may not be sellable.');
  else if (!t.priceUsd) add('red', 'CoinGecko has no USD price for this token.');
  else {
    if (liq != null) {
      if (liq < 1000) add('red', `Almost no liquidity (${fmt(liq)}) - selling could be impossible or lose most of the value.`);
      else if (liq < 25000) add('yellow', `Low liquidity (${fmt(liq)}) - a small sale could move the price a lot.`);
    }
    if (t.volume24hUsd != null && t.volume24hUsd < 50 && liq != null && liq >= 1000) add('yellow', `Almost no trading in the last 24h (${fmt(t.volume24hUsd)}).`);
    if (t.valueUsd != null && liq != null && t.valueUsd > liq && liq > 0) add('yellow', 'Your holding is worth more than the whole pool, so the shown value is not what you could realistically get.');
  }

  // --- Security & holders (CoinGecko info endpoint) ---
  if (i) {
    if (i.isHoneypot === 'yes') add('red', 'Flagged as a honeypot - buyers may be unable to sell.');
    if (i.top10Pct != null) {
      if (i.top10Pct >= 90) add((i.holders || 0) >= 1000 && liq >= 100000 ? 'yellow' : 'red', `Top 10 holders own ${i.top10Pct.toFixed(0)}% of the supply - extreme concentration.`);
      else if (i.top10Pct >= 70 && !established) add('yellow', `Top 10 holders own ${i.top10Pct.toFixed(0)}% of the supply.`);
    }
    if (i.holders != null && i.holders < 100 && !established) add('yellow', `Only ${i.holders} holders.`);
    if (i.gtScore != null && i.gtScore < 40 && !established) add('yellow', `Low GeckoTerminal score (${i.gtScore.toFixed(0)}/100).`);
  } else if (t.infoSkipped) {
    add('info', 'Detailed security/holder data was not fetched for this token (limit per wallet).');
  }

  // --- Solana mint checks (straight from the chain) ---
  if (c) {
    if (c.freezeAuthorityActive) {
      if (established) add('yellow', 'Freeze authority is active: the issuer can freeze tokens in wallets. Common for regulated stablecoins.');
      else add(!t.priceUsd || liq == null || liq < 10000 ? 'red' : 'yellow', 'Freeze authority is active: the creator can freeze these tokens in your wallet.');
    }
    if (c.mintAuthorityActive) {
      if (established) add('yellow', 'Mint authority is active: the issuer can create more supply.');
      else add('yellow', 'Mint authority is active: the creator can still create more tokens.');
    }
    const ext = c.extensions || [];
    if (ext.includes('permanentDelegate')) add('red', 'Token-2022 "permanent delegate": someone can move or burn these tokens from any wallet.');
    if (ext.includes('nonTransferable')) add('red', 'Token is non-transferable - it cannot be sent or sold.');
    if (ext.includes('transferHook')) add('yellow', 'Token-2022 transfer hook: extra code runs on every transfer.');
    if (c.transferFeeBps != null && c.transferFeeBps > 0) add(c.transferFeeBps >= 1000 ? 'red' : 'yellow', `Token takes a transfer fee of ${(c.transferFeeBps / 100).toFixed(2)}% on every transfer.`);
  } else {
    add('info', 'Could not read the mint account from Solana.');
  }

  // --- Name signals (classic airdrop-scam bait) ---
  const label = `${t.name || ''} ${t.symbol || ''}`;
  if (URL_RE.test(label)) add('red', 'The token name contains a website link - a classic airdrop scam trick. Do not visit it.');
  else if (!t.listed && BAIT_RE.test(label)) add('yellow', 'The name uses bait words like "claim" or "reward".');
  if (!t.listed && t.nameSource === 'none') add('yellow', 'No name or symbol found for this token.');
  if (t.nameSource === 'onchain') add('info', 'Name comes from onchain metadata, which anyone can set to anything.');

  let risk = 'green';
  if (reasons.some((r) => r.level === 'red')) risk = 'red';
  else if (reasons.some((r) => r.level === 'yellow')) risk = 'yellow';
  if (risk === 'green') {
    add('green', 'No red flags found in the data we checked.');
    if (established) add('info', 'Verified / widely held token.');
  }
  return { risk, reasons, established };
}

module.exports = { classify };
