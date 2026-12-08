# 🛡️ Scam Airdrop Checker

Random tokens appear in Solana wallets all the time. Many are scams: the token name holds a link, or the token can't be sold, or the creator can freeze it. **Paste a wallet address and this app shows which tokens look risky, with the reasons in plain English.**

**Live demo:** https://scam-airdrop-checker-lynoronchain.vercel.app

Built for the CoinGecko x Superteam **Long Tail** hackathon (Consumer Apps track).

> Risk signals only, not financial advice. 🟢 green means only "no red flags found", never "safe".
> [Data provided by CoinGecko](https://www.coingecko.com)

## Screenshots

| Home | Results summary |
|---|---|
| ![Home page](media/1-home.png) | ![Results summary](media/2-results-summary.png) |

| Red filter: reasons for each token | Bottom of the results, with the CoinGecko attribution |
|---|---|
| ![Red filter](media/4-red-filter.png) | ![Attribution](media/3-results-list.png) |

In the screenshots, token cards that are not obscure test tokens are blurred, so no real project appears next to a risk label.

## How it works

1. **Solana RPC** reads the wallet's tokens straight from the blockchain.
2. **CoinGecko onchain API** adds price, liquidity, volume, holders and security data for each token.
3. **Solana RPC again** reads each token's mint account to check whether the creator can still print more tokens or freeze your wallet.
4. `risk.js` turns all this into 🔴 / 🟡 / 🟢 with a short list of reasons.

The CoinGecko API key stays on the server (`server.js`). The browser never sees it. There is no wallet connection and nothing to sign: the app only reads public data for the address you paste.

## How CoinGecko API is used

Base URL: `https://pro-api.coingecko.com/api/v3`. The key is sent in the `x-cg-pro-api-key` header, from the server only.

| Endpoint | Used for | Fields used |
|---|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` (up to 30 tokens per call) | Market data for every token in the wallet | `name`, `symbol`, `image_url`, `price_usd`, `total_reserve_in_usd` (liquidity), `volume_usd.h24`, `market_cap_usd`, `fdv_usd`, and the top pool's `name`, `reserve_in_usd` |
| `GET /onchain/networks/solana/tokens/{address}/info` (one token per call, 5 at a time, only for the 50 largest priced holdings) | Security and holder data | `gt_score`, `gt_verified`, `holders.count`, `holders.distribution_percentage.top_10`, `is_honeypot` |

How the data drives the labels:
- **No DEX pool or no USD price** on CoinGecko is a 🔴 signal: the token may not be sellable.
- **Liquidity** (`total_reserve_in_usd`): under $1,000 is 🔴, under $25,000 is 🟡.
- **24h volume** under $50 (with at least $1,000 liquidity) is 🟡.
- **Your holding is worth more than the whole pool** (value vs liquidity) is 🟡: the shown value is not what you could realistically get.
- **Top-10 holder share**: 90% or more is 🔴 (🟡 if the token has 1,000+ holders and $100K+ liquidity), 70% or more is 🟡.
- **Holders** under 100, or a **GeckoTerminal score** under 40, is 🟡 (unless the token is verified / widely held).
- **Honeypot flag** (`is_honeypot`) is 🔴.
- **Wrapped SOL** is included in the batch call to get the SOL price, used for the wallet's SOL value.

## How Solana is used

Public RPC by default: `https://api.mainnet-beta.solana.com` (override with `SOLANA_RPC_URL`). The Solana helpers in `solana.js` (base58 and the Metaplex metadata address) have no dependencies.

| Call | Why |
|---|---|
| `getTokenAccountsByOwner` for the **Token** program and the **Token-2022** program (`jsonParsed`) | list every token the wallet holds and how many; empty accounts are skipped |
| `getBalance` | the wallet's SOL balance |
| `getMultipleAccounts` on the **mint** accounts (`jsonParsed`, in batches of 100) | **mint authority** (can make more tokens?), **freeze authority** (can freeze your tokens?), supply, decimals, and **Token-2022 extensions** such as transfer fee, permanent delegate, transfer hook and non-transferable |
| `getMultipleAccounts` on the **Metaplex metadata** accounts (classic Token program only) | name and symbol of tokens CoinGecko doesn't know. Anyone can set these to anything, so the app says so |

Solana checks drive these labels: freeze authority active is 🔴 on thin markets (under $10K liquidity or no price) and 🟡 otherwise; mint authority active is 🟡; permanent delegate and non-transferable are 🔴; a transfer fee of 10% or more is 🔴, a smaller fee is 🟡; a transfer hook is 🟡.

## Risk rules (see `risk.js`)

- 🔴 **High risk signals** (any one strong signal): no DEX pool or no price, liquidity under $1,000, honeypot flag, top-10 holders own 90%+, freeze authority active (on thin markets), Token-2022 permanent delegate / non-transferable / fee of 10%+, link in the token name
- 🟡 **Be careful** (only mild signals): low liquidity, almost no trading, mint authority active, top-10 holders 70%+, few holders, low GeckoTerminal score, transfer hook, small transfer fee, bait words in the name
- 🟢 **No red flags found**: none of the above found
- Verified, widely held tokens (like USDC) get softer warnings, because stablecoins legitimately have a freeze authority.

## Setup

You need [Node.js](https://nodejs.org) 20 or newer and a CoinGecko API key.

```bash
cd scam-airdrop-checker
npm install
cp .env.example .env        # then open .env and paste your key after COINGECKO_API_KEY=
npm start                   # then open http://localhost:3000
```

`.env.example`:

```
COINGECKO_API_KEY=your_key_here
SOLANA_RPC_URL=
```

- `COINGECKO_API_KEY` is required.
- `SOLANA_RPC_URL` is optional: use your own RPC if the public one is busy.
- `PORT` is optional (default 3000).

`.env` is listed in `.gitignore`, so it will not be committed. Never paste your key into the code or share it.

### Deploy on Vercel
`api/index.js` and `vercel.json` already make it Vercel-ready (the files in `public/` are served as static files, `/api/*` goes to the Express app). In your Vercel project set the environment variable `COINGECKO_API_KEY` (mark it Sensitive), and optionally `SOLANA_RPC_URL`. Never put the key in the code.

### Your first CoinGecko API call
```bash
node first-call.js        # prints the price and liquidity of JUP, without showing your key
```

## CoinGecko attribution

The app shows token prices, liquidity, volume, holders and scores from the CoinGecko API. Following the [CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide), the page shows **"Data provided by CoinGecko"** as a link to https://www.coingecko.com, both directly under the results and in the footer.

## Limits
- Checks the first 200 token accounts of a wallet; NFTs are skipped.
- Detailed holder and security data (CoinGecko `/info`) is fetched for the 50 largest priced holdings only.
- The public Solana RPC is rate limited. If it is busy, wait a moment and try again.
- Results are cached for 1 minute.
- It uses signals, not certainty. A 🟢 token can still be risky and a 🔴 token is not proven to be a scam.

## Disclaimer
Risk signals only, not financial advice.
