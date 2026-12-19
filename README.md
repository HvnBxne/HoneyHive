# HoneyHive

Free sports pick research and analytics for **NCAAF, NBA, MLB, and NFL**. HoneyHive is a research tool only: no wagering, deposits, sportsbook checkout, or affiliate bet placement.

## What it does

- Live games, DraftKings lines, and open-to-current movement from ESPN
- Public betting splits (% of Bets vs % of Money) from Action Network, DraftKings Network, and ScoresAndOdds
- Player prop finder with Last 5 / Last 10 / Last 20 / Season / Head-to-Head hit rates from ESPN game logs
- True Fair Odds value board and research calculators
- Personal pick tracker with win rate, units, and ROI
- Browser accounts, favorite teams and players, and a For You insights feed
- Global search by game, league, team, and player

Every number is tagged **LIVE**, **MODEL**, or **USER**.

MLB is handled as an offseason league in December 2026: the tab stays usable for last-season results and 2026 player game logs.

## Run locally

```bash
npm install
npm run dev
```

Production:

```bash
npm run build
npm start
```

Live data is proxied through Next.js route handlers so browser CORS is not required. Responses are cached briefly on the server and with `Cache-Control` headers.

## Deploy on Vercel

HoneyHive is a standard Next.js app and can be imported from GitHub into Vercel with the default settings:

- Framework: Next.js
- Build command: `npm run build`
- Output: Next.js default
- Node.js 20+

My Picks and the watchlist persist in the browser with `localStorage`, so they keep working on Vercel’s read-only filesystem. Optional server copies use in-memory storage and `/tmp` only. Live ESPN, Action Network, DraftKings Network, and ScoresAndOdds requests go out from Vercel’s Node.js serverless functions; they do not depend on localhost.

## Data sources

- ESPN public JSON: scoreboards, summaries, player search, game logs
- ScoresAndOdds: player props and consensus splits
- Action Network v2 scoreboard: primary public splits
- DraftKings Network: DK-specific splits and movement history

If a live fetch fails, HoneyHive shows that live data is unavailable. Model numbers are never disguised as sportsbook data.
