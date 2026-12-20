# HoneyHive

Free sports pick research and analytics for **NCAAF, NBA, MLB, and NFL**. HoneyHive is a research tool only: no wagering, deposits, sportsbook checkout, or affiliate bet placement.

## What it does

- Live games, DraftKings lines, and open-to-current movement from ESPN
- Public betting splits (% of Bets vs % of Money) from Action Network, DraftKings Network, and ScoresAndOdds
- Player prop finder with Last 5 / Last 10 / Last 20 / Season / Head-to-Head hit rates from ESPN game logs
- True Fair Odds value board and research calculators
- Personal pick tracker with win rate, units, and ROI
- Game Overview on Insights, ranking each game's best picks by a 0–100 Composite Score that still shows the real hit rate
- Projection ranges for props and game totals: mean, median, middle 80% (P10–P90), and model hit chance
- Pick ranking stays close to the posted price, adjusts for rest, home field, injuries, and football key numbers, and explains the strongest reasons in plain English
- Workload and injury gates so thin-sample or unavailable players stay off Top Plays, plus a 5-pick reserve list
- Live Picks for in-progress games, with pre-game add buttons locked once a game is live or final
- Parlay Builder with sportsbook handoff; tapping a sportsbook auto-saves the slip to My Picks. Add buttons always name the exact selection and odds, and informational cards have no add button
- Automatic win/loss/push grading from ESPN final scores and box scores when you open My Picks
- Browser accounts, favorite teams and players, and a For You insights feed. With a free Upstash Redis or Vercel KV store connected, the same sign-in syncs profile, favorites, sportsbook, My Picks, and Watchlist across devices
- Preferred sportsbook filter saved on the device; when a book is selected, picks and lines show only that book's real public odds
- Player names show the ESPN athlete headshot, with initials if the photo is missing
- Global search by game, league, team, and player
- Natural-language Ask bar. With `STATMUSE_API_KEY`, `/api/statmuse/ask` uses StatMuse and caches answers for about 12 minutes. Without the key, the same bar answers from ESPN game logs, schedules, and search.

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

Optional: set `STATMUSE_API_KEY` in the Vercel environment to answer Ask questions from the StatMuse API. The key stays on the server.

Live data is proxied through Next.js route handlers so browser CORS is not required. Responses are cached briefly on the server and with `Cache-Control` headers.

If ESPN drops scoreboard odds after kickoff, HoneyHive fills Spread, Total, and Moneyline from the ESPN game summary, Action Network, DraftKings Network, then the twice-daily snapshot in `public/data/live-snapshot.json`.

A GitHub Actions workflow refreshes that snapshot at 9:00 AM ET and 5:00 PM ET and commits it to `main`, which triggers the free Vercel deploy. The site still fetches live data on page load, and the header shows **Updated [time] ET** with a Refresh button.

`GET /api/live-picks?league=all|nfl|nba|ncaaf|mlb` returns in-progress games and ranked Best Live Picks. The Live Picks page refreshes that feed every 30 seconds.

## Deploy on Vercel

HoneyHive is a standard Next.js app and can be imported from GitHub into Vercel with the default settings:

- Framework: Next.js
- Build command: `npm run build`
- Output: Next.js default
- Node.js 20+

My Picks and the watchlist persist in the browser with `localStorage`, so they keep working on Vercel’s read-only filesystem. To sync sign-ins across devices, connect a free Upstash Redis database in Vercel Storage. HoneyHive reads `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Optional `AUTH_SECRET` signs the session cookie; if it is unset, the app derives a signing key from the Redis token. For the owner panel at `/admin`, set `ADMIN_PASSWORD` and optionally `ADMIN_USERNAME` (defaults to `owner`). `ADMIN_USERNAMES` can also list regular account usernames or emails that should see the owner panel. Without those store variables, accounts stay on the current device and Account offers a Copy Sync Code backup. Live ESPN, Action Network, DraftKings Network, and ScoresAndOdds requests go out from Vercel’s Node.js serverless functions; they do not depend on localhost.

## Data sources

- ESPN public JSON: scoreboards, summaries, player search, game logs
- ScoresAndOdds: player props and consensus splits
- Action Network v2 scoreboard: primary public splits
- DraftKings Network: DK-specific splits and movement history

If a live fetch fails, HoneyHive shows that live data is unavailable. Model numbers are never disguised as sportsbook data.
