const $ = (id) => document.getElementById(id);
const EXAMPLE = 'AVPKzX2QZ8E23SWR728yhMTnnqr9UjAZdgemfaE3qHg5'; // public wallet that holds many spammy tokens
let data = null, filter = 'all', shown = 25;
const LABEL = { red: 'High risk signals', yellow: 'Be careful', green: 'No red flags found' };
const ICON = { red: '🔴', yellow: '🟡', green: '🟢' };

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function usd(n, small) {
  if (n == null) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e4) return '$' + Math.round(n).toLocaleString('en-US');
  if (n >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n === 0) return '$0';
  if (n < 0.0001) return '<$0.0001';
  return '$' + n.toFixed(small ? 6 : 4);
}
function price(p) { if (p == null) return '—'; if (p >= 1) return '$' + p.toLocaleString('en-US', { maximumFractionDigits: 2 }); if (p < 1e-8) return '<$0.00000001'; return '$' + p.toPrecision(3).replace(/0+$/, ''); }
const short = (a) => a.slice(0, 5) + '…' + a.slice(-5);

function setStatus(msg, err, spin) {
  const s = $('status'); s.hidden = !msg; s.className = 'status' + (err ? ' err' : ''); s.textContent = '';
  if (spin) s.appendChild(el('span', 'spin')); s.appendChild(document.createTextNode(msg || ''));
}

async function check(wallet) {
  wallet = wallet.trim();
  if (!wallet) return;
  $('results').hidden = true; $('go').disabled = true;
  setStatus('Reading tokens from Solana and checking each one with CoinGecko…', false, true);
  try {
    const res = await fetch('/api/check/' + encodeURIComponent(wallet));
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'Something went wrong');
    data = j; filter = 'all'; shown = 25; setStatus(''); render();
  } catch (e) { setStatus(e.message, true); }
  $('go').disabled = false;
}

function render() {
  const d = data;
  $('results').hidden = false;
  const sm = $('summary'); sm.textContent = '';
  const w = el('div', 'box'); w.append(el('div', 'k', 'Wallet'), el('div', 'addr', short(d.wallet)),
    el('div', 's', `${d.solBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })} SOL · ${d.tokens.length} tokens checked`));
  sm.appendChild(w);
  for (const k of ['red', 'yellow', 'green']) {
    const b = el('div', 'box ' + k); b.append(el('div', 'k', LABEL[k]), el('div', 'v', String(d.counts[k])),
      el('div', 's', k === 'red' ? 'strong warning signs' : k === 'yellow' ? 'some warning signs' : 'nothing flagged in our checks'));
    sm.appendChild(b);
  }
  const f = $('filters'); f.textContent = '';
  for (const k of ['all', 'red', 'yellow', 'green']) {
    const n = k === 'all' ? d.tokens.length : d.counts[k];
    const c = el('button', 'chip' + (filter === k ? ' on' : ''), (k === 'all' ? 'All' : ICON[k] + ' ' + k[0].toUpperCase() + k.slice(1)) + ' · ' + n);
    c.type = 'button'; c.onclick = () => { filter = k; shown = 25; render(); }; f.appendChild(c);
  }
  const order = { red: 0, yellow: 1, green: 2 };
  let list = d.tokens.filter((t) => filter === 'all' || t.risk === filter);
  list = [...list].sort($('sort').value === 'risk'
    ? (a, b) => order[a.risk] - order[b.risk] || (b.valueUsd || 0) - (a.valueUsd || 0)
    : (a, b) => (b.valueUsd || 0) - (a.valueUsd || 0));
  const L = $('list'); L.textContent = '';
  if (!list.length) L.appendChild(el('div', 'status', d.tokens.length ? 'No tokens in this filter.' : 'No tokens found in this wallet. Nothing to check.'));
  list.slice(0, shown).forEach((t) => L.appendChild(card(t)));
  const more = $('more'); more.hidden = list.length <= shown;
  more.textContent = `Show more (${list.length - shown} left)`; more.onclick = () => { shown += 25; render(); };
  const notes = [];
  if (d.skippedNfts) notes.push(`${d.skippedNfts} NFT(s) were skipped.`);
  if (d.truncated) notes.push(`This wallet has ${d.truncated} token accounts; only the first 200 were checked.`);
  if (d.infoLimited) notes.push('Detailed holder/security data is fetched for the 50 largest priced holdings only.');
  notes.push('"Value" is price × amount. A struck-through value is a paper value that is not realistic because the market is nearly empty.');
  $('notes').textContent = notes.join(' ');
}

function metric(k, v, cls) { const d = el('div'); d.append(el('div', 'k', k), el('div', 'v' + (cls ? ' ' + cls : ''), v)); return d; }

function card(t) {
  const c = el('article', 'tok ' + t.risk);
  const r1 = el('div', 'row1');
  const id = el('div', 'id');
  const av = el('div', 'av');
  if (t.image) { const im = el('img'); im.src = t.image; im.alt = ''; im.referrerPolicy = 'no-referrer'; im.onerror = () => { im.remove(); av.textContent = (t.symbol || '?')[0]; }; av.appendChild(im); }
  else av.textContent = (t.symbol || t.name || '?')[0].toUpperCase();
  const nm = el('div', 'nm');
  const n = el('div', 'n', t.name || 'Unknown token'); n.title = t.name || '';
  const m = el('div', 'm', (t.symbol ? t.symbol + ' · ' : '') + short(t.mint)); m.title = 'Click to copy mint address';
  m.onclick = () => navigator.clipboard?.writeText(t.mint);
  nm.append(n, m, el('span', 'pill ' + t.risk, ICON[t.risk] + ' ' + LABEL[t.risk]));
  id.append(av, nm);
  const met = el('div', 'met');
  const paper = t.valueUsd != null && (t.liquidityUsd == null || t.liquidityUsd < 1000 || t.valueUsd > t.liquidityUsd);
  met.append(
    metric('Price', price(t.priceUsd)),
    metric('Your value', usd(t.valueUsd), paper ? 'paper' : ''),
    metric('Liquidity', usd(t.liquidityUsd)),
    metric('24h volume', usd(t.volume24hUsd)),
    metric('Holders', t.info?.holders != null ? t.info.holders.toLocaleString('en-US') : '—'));
  r1.append(id, met);
  c.appendChild(r1);

  const tags = el('div', 'chain');
  if (t.chain) {
    tags.append(el('span', 'tag ' + (t.chain.mintAuthorityActive ? 'bad' : 'good'), 'Mint authority: ' + (t.chain.mintAuthorityActive ? 'active' : 'revoked')),
      el('span', 'tag ' + (t.chain.freezeAuthorityActive ? 'bad' : 'good'), 'Freeze authority: ' + (t.chain.freezeAuthorityActive ? 'active' : 'revoked')));
    for (const x of t.chain.extensions || []) if (['permanentDelegate', 'transferHook', 'transferFeeConfig', 'nonTransferable'].includes(x)) tags.appendChild(el('span', 'tag bad', x));
  }
  if (t.info?.top10Pct != null) tags.appendChild(el('span', 'tag ' + (t.info.top10Pct >= 70 ? 'bad' : ''), 'Top 10 holders: ' + Math.round(t.info.top10Pct) + '%'));
  if (t.info?.gtScore != null) tags.appendChild(el('span', 'tag', 'GeckoTerminal score: ' + Math.round(t.info.gtScore) + '/100'));
  if (t.program === 'Token-2022') tags.appendChild(el('span', 'tag', 'Token-2022'));
  if (tags.childNodes.length) c.appendChild(tags);

  const ul = el('ul', 'why');
  const rs = [...t.reasons].sort((a, b) => ['red', 'yellow', 'green', 'info'].indexOf(a.level) - ['red', 'yellow', 'green', 'info'].indexOf(b.level));
  rs.forEach((r) => ul.appendChild(el('li', r.level, r.text)));
  c.appendChild(ul);
  return c;
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); check($('wallet').value); });
$('example').addEventListener('click', (e) => { e.preventDefault(); $('wallet').value = EXAMPLE; check(EXAMPLE); });
$('sort').addEventListener('change', () => data && render());
