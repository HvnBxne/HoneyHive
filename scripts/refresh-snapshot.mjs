#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 HoneyHive/1.0";

const LEAGUES = [
  { id: "nfl", espnSport: "football", espnLeague: "nfl", anLeague: "nfl", saoLeague: "nfl", dkEventGroup: "88808", propMarket: "passing-yards", propPath: "" },
  { id: "nba", espnSport: "basketball", espnLeague: "nba", anLeague: "nba", saoLeague: "nba", dkEventGroup: "42648", propMarket: "points", propPath: "" },
  { id: "ncaaf", espnSport: "football", espnLeague: "college-football", anLeague: "ncaaf", saoLeague: "ncaaf", dkEventGroup: "87637", propMarket: "passing-yards", propPath: "", scoreboardQuery: "groups=80&limit=300" },
  { id: "mlb", espnSport: "baseball", espnLeague: "mlb", anLeague: "mlb", saoLeague: "mlb", dkEventGroup: "84240", propMarket: "hits", propPath: "" },
];

function nowIso() {
  return new Date().toISOString();
}

function parseAmerican(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[\u2212\u2013\u2014]/g, "-").replace(/[^0-9+-.]/g, "");
  if (!cleaned || cleaned === "+" || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseLine(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const match = String(value).replace(/[\u2212\u2013\u2014]/g, "-").replace(/[^0-9+.\-]/g, " ").trim().match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

async function fetchText(url, headers = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.8", ...headers },
    redirect: "follow",
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function fetchJson(url, headers = {}) {
  const res = await fetchText(url, { Accept: "application/json", ...headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return JSON.parse(res.text);
}

function hasOdds(odds) {
  return Boolean(
    odds &&
      (odds.spreadAway?.line != null ||
        odds.spreadHome?.line != null ||
        odds.total != null ||
        odds.mlAway?.odds != null ||
        odds.mlHome?.odds != null ||
        odds.details),
  );
}

function lineKind(game) {
  if (game.statusState === "in" || game.statusState === "post" || game.completed) return "closing";
  return "pregame";
}

function labelOdds(game, odds, source) {
  const kind = odds.lineKind ?? lineKind(game);
  const kindLabel = kind === "live" ? "Live" : kind === "closing" ? "Closing Line" : "Pre-Game";
  return { ...odds, provider: odds.provider || source, lineKind: kind, lineLabel: `${kindLabel} · ${source}` };
}

function mapScoreboardOdds(raw) {
  if (!raw) return null;
  const side = (node) => {
    if (!node) return undefined;
    const close = node.close ?? node;
    const open = node.open;
    return {
      line: parseLine(close.line),
      odds: parseAmerican(close.odds),
      openLine: parseLine(open?.line),
      openOdds: parseAmerican(open?.odds),
    };
  };
  return {
    provider: raw.provider?.name ?? "DraftKings",
    details: raw.details,
    spreadHome: side(raw.pointSpread?.home),
    spreadAway: side(raw.pointSpread?.away),
    total: typeof raw.overUnder === "number" ? raw.overUnder : parseLine(raw.overUnder),
    over: side(raw.total?.over),
    under: side(raw.total?.under),
    mlHome: side(raw.moneyline?.home),
    mlAway: side(raw.moneyline?.away),
  };
}

function pickSide(node, field) {
  const chosen = node?.[field] ?? (field === "close" ? node?.current : undefined);
  return { line: parseLine(chosen?.line), odds: parseAmerican(chosen?.odds) };
}

function oddsFromPickcenter(pick) {
  if (!pick) return null;
  const homeSpread = pickSide(pick.pointSpread?.home, "close");
  const awaySpread = pickSide(pick.pointSpread?.away, "close");
  const over = pickSide(pick.total?.over, "close");
  const under = pickSide(pick.total?.under, "close");
  const homeMl = pickSide(pick.moneyline?.home, "close");
  const awayMl = pickSide(pick.moneyline?.away, "close");
  const odds = {
    provider: pick.provider?.name ?? "DraftKings",
    details: pick.details,
    spreadHome: { ...homeSpread, openLine: pickSide(pick.pointSpread?.home, "open").line, openOdds: pickSide(pick.pointSpread?.home, "open").odds },
    spreadAway: { ...awaySpread, openLine: pickSide(pick.pointSpread?.away, "open").line, openOdds: pickSide(pick.pointSpread?.away, "open").odds },
    total: over.line ?? parseLine(pick.overUnder),
    over: { line: over.line ?? parseLine(pick.overUnder), odds: over.odds ?? parseAmerican(pick.overOdds), openLine: pickSide(pick.total?.over, "open").line, openOdds: pickSide(pick.total?.over, "open").odds },
    under: { line: under.line ?? parseLine(pick.overUnder), odds: under.odds ?? parseAmerican(pick.underOdds), openLine: pickSide(pick.total?.under, "open").line, openOdds: pickSide(pick.total?.under, "open").odds },
    mlHome: { odds: homeMl.odds ?? parseAmerican(pick.homeTeamOdds?.moneyLine), openOdds: pickSide(pick.moneyline?.home, "open").odds },
    mlAway: { odds: awayMl.odds ?? parseAmerican(pick.awayTeamOdds?.moneyLine), openOdds: pickSide(pick.moneyline?.away, "open").odds },
  };
  return hasOdds(odds) ? odds : null;
}

function mapEvent(league, event) {
  const comp = event.competitions?.[0];
  if (!comp) return null;
  const competitors = comp.competitors ?? [];
  const homeC = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
  const awayC = competitors.find((c) => c.homeAway === "away") ?? competitors[1];
  const status = event.status?.type ?? {};
  const team = (raw, extra) => ({
    id: String(raw?.team?.id ?? ""),
    abbr: raw?.team?.abbreviation ?? "",
    name: raw?.team?.displayName ?? "",
    shortName: raw?.team?.shortDisplayName ?? "",
    score: raw?.score !== undefined ? String(raw.score) : undefined,
    record: raw?.records?.[0]?.summary,
    logo: raw?.team?.logo,
    ...extra,
  });
  return {
    id: String(event.id),
    league,
    name: String(event.name ?? ""),
    shortName: String(event.shortName ?? ""),
    startUtc: String(event.date ?? ""),
    status: String(status.name ?? ""),
    statusState: String(status.state ?? "pre"),
    statusDetail: String(status.shortDetail ?? status.detail ?? ""),
    completed: Boolean(status.completed),
    venue: comp.venue?.fullName,
    headline: comp.notes?.[0]?.headline,
    home: team(homeC),
    away: team(awayC),
    odds: mapScoreboardOdds(comp.odds?.[0]),
    provenance: { kind: "LIVE", source: "ESPN", fetchedAt: nowIso() },
  };
}

function anOdds(game, raw) {
  if (!raw) return null;
  const event = raw.markets?.["15"]?.event ?? raw.markets?.["30"]?.event;
  if (!event) return null;
  const started = game.statusState !== "pre";
  const pick = (rows, side) => {
    const list = rows ?? [];
    const pre = list.find((row) => row.side === side && row.is_live === false);
    const live = list.find((row) => row.side === side && row.is_live);
    const any = list.find((row) => row.side === side);
    return started ? pre ?? any ?? live : pre ?? live ?? any;
  };
  const spreadAway = pick(event.spread, "away");
  const spreadHome = pick(event.spread, "home");
  const over = pick(event.total, "over");
  const under = pick(event.total, "under");
  const mlAway = pick(event.moneyline, "away");
  const mlHome = pick(event.moneyline, "home");
  const odds = {
    provider: "Action Network",
    spreadAway: { line: spreadAway?.value ?? null, odds: spreadAway?.odds ?? null },
    spreadHome: { line: spreadHome?.value ?? null, odds: spreadHome?.odds ?? null },
    total: over?.value ?? under?.value ?? null,
    over: { line: over?.value ?? null, odds: over?.odds ?? null },
    under: { line: under?.value ?? null, odds: under?.odds ?? null },
    mlAway: { odds: mlAway?.odds ?? null },
    mlHome: { odds: mlHome?.odds ?? null },
  };
  return hasOdds(odds) ? odds : null;
}

function matchAn(game, games) {
  return (games ?? []).find((raw) => {
    const home = raw.teams?.find((t) => t.id === raw.home_team_id);
    const away = raw.teams?.find((t) => t.id === raw.away_team_id);
    return home?.abbr === game.home.abbr && away?.abbr === game.away.abbr;
  });
}

function anSplits(league, games) {
  const fetchedAt = nowIso();
  return (games ?? []).map((game) => {
    const home = game.teams?.find((t) => t.id === game.home_team_id);
    const away = game.teams?.find((t) => t.id === game.away_team_id);
    const event = game.markets?.["15"]?.event ?? {};
    const markets = [];
    for (const market of ["spread", "total", "moneyline"]) {
      const outcomes = (event[market] ?? []).filter((o) => o.is_live !== true);
      if (!outcomes.length) continue;
      const sides = outcomes.map((o) => ({
        side: o.side ?? "home",
        label: o.side === "home" ? home?.abbr ?? "Home" : o.side === "away" ? away?.abbr ?? "Away" : o.side === "over" ? "Over" : "Under",
        line: o.value ?? null,
        price: o.odds ?? null,
        betsPct: o.bet_info?.tickets?.percent ?? null,
        moneyPct: o.bet_info?.money?.percent ?? null,
      }));
      const best = new Map();
      for (const side of sides) {
        const prev = best.get(side.side);
        const weight = (side.betsPct ?? 0) + (side.moneyPct ?? 0);
        const prevWeight = prev ? (prev.betsPct ?? 0) + (prev.moneyPct ?? 0) : -1;
        if (!prev || weight > prevWeight) best.set(side.side, side);
      }
      markets.push({
        market,
        sides: ["away", "home", "over", "under"].map((side) => best.get(side)).filter(Boolean),
      });
    }
    return {
      league,
      sourceGameId: String(game.id ?? ""),
      away: away?.full_name ?? "",
      home: home?.full_name ?? "",
      awayAbbr: away?.abbr,
      homeAbbr: home?.abbr,
      startUtc: game.start_time,
      numBets: game.num_bets ?? null,
      markets,
      source: "ActionNetwork",
      fetchedAt,
    };
  });
}

function parseProps(html, league, marketKey) {
  const rows = [];
  const parts = html.split('<li class="border"');
  for (const part of parts.slice(1)) {
    const chunk = part.slice(0, 6000);
    const attr = (name) => chunk.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "";
    const playerName = attr("data-name");
    if (!playerName) continue;
    const display =
      chunk.match(/props-name">\s*<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/) ??
      chunk.match(/<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/);
    const side = (prefix) => {
      const match = chunk.match(new RegExp(`data-moneyline">${prefix}([0-9.]+)</span>\\s*<small class="data-odds[^"]*">([^<]+)</small>[\\s\\S]*?alt="([^"]+)"`));
      if (!match) return { line: null, odds: null, book: null };
      return { line: Number(match[1]), odds: parseAmerican(match[2]), book: match[3] };
    };
    const over = side("o");
    const under = side("u");
    if (over.line === null && under.line === null) continue;
    const name = display?.[3] ?? playerName;
    rows.push({
      id: `${league}-${marketKey}-${display?.[1] ?? name}-${over.line ?? under.line}`,
      league,
      playerName: name,
      playerSlug: display?.[2],
      saoPlayerId: display?.[1],
      matchup: chunk.match(/class="bold small gray">([^<]+)</)?.[1]?.trim(),
      market: marketKey,
      marketKey,
      over,
      under,
      provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: nowIso() },
    });
  }
  return rows;
}

function insightsFrom(league, games, splits) {
  const cards = [];
  for (const game of games.slice(0, 12)) {
    if (game.odds?.spreadAway?.openLine != null && game.odds.spreadAway.line != null) {
      const move = game.odds.spreadAway.line - game.odds.spreadAway.openLine;
      if (Math.abs(move) >= 1) {
        cards.push({
          id: `${game.id}-move`,
          league,
          title: `Line move: ${game.away.abbr} spread`,
          body: `${game.away.abbr} opened ${game.odds.spreadAway.openLine > 0 ? "+" : ""}${game.odds.spreadAway.openLine} and is now ${game.odds.spreadAway.line > 0 ? "+" : ""}${game.odds.spreadAway.line} (${game.odds.provider}).`,
          href: `/games/${league}/${game.id}`,
          tags: ["line-move"],
          provenance: { kind: "LIVE", source: game.odds.lineLabel ?? "ESPN", fetchedAt: nowIso() },
        });
      }
    }
    const split = splits.find((s) => s.homeAbbr === game.home.abbr && s.awayAbbr === game.away.abbr);
    const ml = split?.markets.find((m) => m.market === "moneyline");
    for (const side of ml?.sides ?? []) {
      if (side.moneyPct == null || side.betsPct == null) continue;
      if (Math.abs(side.moneyPct - side.betsPct) >= 10) {
        cards.push({
          id: `${game.id}-big-money-${side.side}`,
          league,
          title: `Big Money vs. Crowd: ${game.away.abbr} @ ${game.home.abbr}`,
          body: `${side.label} moneyline: ${side.moneyPct}% of money vs ${side.betsPct}% of bets.`,
          href: `/games/${league}/${game.id}`,
          tags: ["splits"],
          provenance: { kind: "MODEL", source: "HoneyHive", fetchedAt: nowIso() },
        });
        break;
      }
    }
  }
  return cards.slice(0, 20);
}

async function fillGame(leagueMeta, game, anGames) {
  if (hasOdds(game.odds)) return { ...game, odds: labelOdds(game, game.odds, game.odds.provider || "ESPN") };
  try {
    const summary = await fetchJson(
      `https://site.api.espn.com/apis/site/v2/sports/${leagueMeta.espnSport}/${leagueMeta.espnLeague}/summary?event=${game.id}`,
    );
    const fromSummary = oddsFromPickcenter(summary.pickcenter?.[0]);
    if (fromSummary) return { ...game, odds: labelOdds(game, fromSummary, `ESPN / ${fromSummary.provider}`) };
  } catch {
    // continue
  }
  const fromAn = anOdds(game, matchAn(game, anGames));
  if (fromAn) return { ...game, odds: labelOdds(game, fromAn, "Action Network") };
  return game;
}

async function refreshLeague(leagueMeta) {
  const qs = leagueMeta.scoreboardQuery ? `?${leagueMeta.scoreboardQuery}` : "";
  const board = await fetchJson(
    `https://site.api.espn.com/apis/site/v2/sports/${leagueMeta.espnSport}/${leagueMeta.espnLeague}/scoreboard${qs}`,
  );
  let games = (board.events ?? []).map((event) => mapEvent(leagueMeta.id, event)).filter(Boolean);
  let anGames = [];
  try {
    const an = await fetchJson(`https://api.actionnetwork.com/web/v2/scoreboard/${leagueMeta.anLeague}?period=game&bookIds=15,30`, {
      Origin: "https://www.actionnetwork.com",
      Referer: "https://www.actionnetwork.com/",
    });
    anGames = an.games ?? [];
  } catch (err) {
    console.warn(`${leagueMeta.id} Action Network unavailable:`, err.message);
  }
  const filled = [];
  for (const game of games) {
    filled.push(await fillGame(leagueMeta, game, anGames));
  }
  games = filled;
  const splits = anSplits(leagueMeta.id, anGames);
  let props = [];
  try {
    const path = leagueMeta.propPath ? `/${leagueMeta.propPath}` : "";
    const res = await fetchText(`https://www.scoresandodds.com/${leagueMeta.saoLeague}/props${path}`);
    if (res.ok) props = parseProps(res.text, leagueMeta.id, leagueMeta.propMarket);
  } catch (err) {
    console.warn(`${leagueMeta.id} props unavailable:`, err.message);
  }
  return {
    games,
    splits,
    props,
    insights: insightsFrom(leagueMeta.id, games, splits),
  };
}

async function main() {
  const snapshot = { updatedAt: nowIso(), leagues: {} };
  for (const league of LEAGUES) {
    try {
      snapshot.leagues[league.id] = await refreshLeague(league);
      const entry = snapshot.leagues[league.id];
      const withLines = entry.games.filter((g) => hasOdds(g.odds)).length;
      console.log(`${league.id}: ${entry.games.length} games, ${withLines} with lines, ${entry.splits.length} splits, ${entry.props.length} props`);
    } catch (err) {
      console.warn(`${league.id} refresh failed:`, err.message);
      snapshot.leagues[league.id] = { games: [], splits: [], props: [], insights: [] };
    }
  }
  const outDir = path.join(process.cwd(), "public/data");
  await mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, "live-snapshot.json");
  await writeFile(outFile, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Wrote ${outFile} at ${snapshot.updatedAt}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
