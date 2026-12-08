# 🛡️ Scam Airdrop Checker

Random tokens appear in Solana wallets all the time. Many are scams: the token name holds a link, or the token can't be sold, or the creator can freeze it. **Paste a wallet address and this app shows which tokens look risky, with the reasons in plain English.**

Built for the CoinGecko x Superteam **Long Tail** hackathon (Consumer Apps track).

> Risk signals only, not financial advice. Data: CoinGecko API + Solana.
> 🟢 green means only "no red flags found", never "safe".

## How it works

1. **Solana RPC** reads the wallet's tokens straight from the blockchain.
2. **CoinGecko onchain API** adds price, liquidity, volume, holders and security data for each token.
3. **Solana RPC again** reads each token's mint account to check whether the creator can still print more tokens or freeze your wallet.
4. `risk.js` turns all this into 🔴 / 🟡 / 🟢 with a short list of reasons.

The CoinGecko API key stays on the server (`server.js`). The browser never sees it.

## What it calls and why

### Solana (public RPC `https://api.mainnet-beta.solana.com`)
| Call | Why |
|---|---|
| `getTokenAccountsByOwner` (Token program + Token-2022 program, `jsonParsed`) | list every token the wallet holds and how many |
| `getBalance` | the wallet's SOL balance |
| `getMultipleAccounts` on the **mint** accounts (`jsonParsed`, the batch version of `getAccountInfo`) | **mint authority** (can make more tokens?), **freeze authority** (can freeze your tokens?), supply, and Token-2022 extensions like transfer fee or permanent delegate |
| `getMultipleAccounts` on Metaplex metadata accounts | the name/symbol of tokens CoinGecko doesn't know. Anyone can set these to anything, so they're marked as unverified |

### CoinGecko API (`https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`)
| Endpoint | Why |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` (30 tokens per call) | name, symbol, image, USD price, total liquidity, 24h volume, market cap, top pool |
| `GET /onchain/networks/solana/tokens/{address}/info` | GeckoTerminal score, holder count, top-10 holder share, honeypot flag, websites/socials (only for the 50 largest priced holdings) |

If CoinGecko has no pool or price for a token, that itself is a red flag.

## Risk rules (see `risk.js`)
- 🔴 no DEX pool or no price, liquidity under $1,000, honeypot flag, top-10 holders own 90%+, freeze authority active (on unverified tokens), Token-2022 permanent delegate / non-transferable / fee of 10%+, link in the token name
- 🟡 low liquidity, almost no trading, mint authority active, top-10 holders 70%+, few holders, low GeckoTerminal score, transfer hook, bait words in the name
- 🟢 none of the above found
- Verified, widely held tokens (like USDC) get softer warnings, because stablecoins legitimately have a freeze authority.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer and a CoinGecko API key.

```bash
cd scam-airdrop-checker
npm install
export COINGECKO_API_KEY=your_key_here     # never paste your key into the code or share it
npm start                                   # then open http://localhost:3000
```

Or put the key in a file named `.env` (it is already in `.gitignore`, so it will not be committed):

```
COINGECKO_API_KEY=your_key_here
```

Optional settings: `PORT` (default 3000) and `SOLANA_RPC_URL` (use your own RPC if the public one is busy).

### Deploy on Vercel
`api/index.js` and `vercel.json` already make it Vercel-ready (the files in `public/` are served as static files, `/api/*` goes to the Express app). In your Vercel project set the environment variable `COINGECKO_API_KEY` (mark it Sensitive), and optionally `SOLANA_RPC_URL`. Never put the key in the code.

### Your first CoinGecko API call
```bash
node first-call.js        # prints the price and liquidity of JUP, without showing your key
```

## Limits
- Checks the first 200 token accounts of a wallet; NFTs are skipped.
- The public Solana RPC is rate limited. If it is busy, wait a moment and try again.
- Results are cached for 1 minute.
- It uses signals, not certainty. A 🟢 token can still be risky and a 🔴 token is not proven to be a scam.
