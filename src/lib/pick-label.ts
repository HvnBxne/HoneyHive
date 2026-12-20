const LABELS: Record<string, { full: string; short: string; stat?: string }> = {
  "passing-yards": { full: "Passing Yards", short: "Pass Yds", stat: "passingYards" },
  "passingyards": { full: "Passing Yards", short: "Pass Yds", stat: "passingYards" },
  "pass-yards": { full: "Passing Yards", short: "Pass Yds", stat: "passingYards" },
  "pass-yds": { full: "Passing Yards", short: "Pass Yds", stat: "passingYards" },
  "passing-tds": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "passing-td": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "pass-tds": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "pass-td": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "passingtouchdowns": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "passing-touchdowns": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "passing-touchdown": { full: "Passing Touchdowns", short: "Pass TDs", stat: "passingTouchdowns" },
  "rushing-yards": { full: "Rushing Yards", short: "Rush Yds", stat: "rushingYards" },
  "rushingyards": { full: "Rushing Yards", short: "Rush Yds", stat: "rushingYards" },
  "rush-yards": { full: "Rushing Yards", short: "Rush Yds", stat: "rushingYards" },
  "rush-yds": { full: "Rushing Yards", short: "Rush Yds", stat: "rushingYards" },
  "receiving-yards": { full: "Receiving Yards", short: "Rec Yds", stat: "receivingYards" },
  "receivingyards": { full: "Receiving Yards", short: "Rec Yds", stat: "receivingYards" },
  "rec-yards": { full: "Receiving Yards", short: "Rec Yds", stat: "receivingYards" },
  "rec-yds": { full: "Receiving Yards", short: "Rec Yds", stat: "receivingYards" },
  receptions: { full: "Receptions", short: "Rec", stat: "receptions" },
  reception: { full: "Receptions", short: "Rec", stat: "receptions" },
  catches: { full: "Receptions", short: "Rec", stat: "receptions" },
  touchdowns: { full: "Anytime Touchdown", short: "Anytime TD", stat: "anytimeTouchdowns" },
  "anytime-touchdown": { full: "Anytime Touchdown", short: "Anytime TD", stat: "anytimeTouchdowns" },
  "anytime-td": { full: "Anytime Touchdown", short: "Anytime TD", stat: "anytimeTouchdowns" },
  "anytime-touchdowns": { full: "Anytime Touchdown", short: "Anytime TD", stat: "anytimeTouchdowns" },
  anytimetouchdowns: { full: "Anytime Touchdown", short: "Anytime TD", stat: "anytimeTouchdowns" },
  points: { full: "Points", short: "Pts", stat: "points" },
  pts: { full: "Points", short: "Pts", stat: "points" },
  rebounds: { full: "Rebounds", short: "Reb", stat: "totalRebounds" },
  "total-rebounds": { full: "Rebounds", short: "Reb", stat: "totalRebounds" },
  totalrebounds: { full: "Rebounds", short: "Reb", stat: "totalRebounds" },
  reb: { full: "Rebounds", short: "Reb", stat: "totalRebounds" },
  assists: { full: "Assists", short: "Ast", stat: "assists" },
  ast: { full: "Assists", short: "Ast", stat: "assists" },
  "three-pointers-made": { full: "3-Pointers Made", short: "3PM", stat: "threePointersMade" },
  "three-point-field-goals-made": { full: "3-Pointers Made", short: "3PM", stat: "threePointersMade" },
  "3-pointers-made": { full: "3-Pointers Made", short: "3PM", stat: "threePointersMade" },
  "3pm": { full: "3-Pointers Made", short: "3PM", stat: "threePointersMade" },
  threepointersmade: { full: "3-Pointers Made", short: "3PM", stat: "threePointersMade" },
  pra: { full: "Pts + Reb + Ast", short: "PRA", stat: "pra" },
  "pts-reb-ast": { full: "Pts + Reb + Ast", short: "PRA", stat: "pra" },
  "points-rebounds-assists": { full: "Pts + Reb + Ast", short: "PRA", stat: "pra" },
  strikeouts: { full: "Strikeouts", short: "Ks", stat: "strikeouts" },
  ks: { full: "Strikeouts", short: "Ks", stat: "strikeouts" },
  hits: { full: "Hits", short: "Hits", stat: "hits" },
  hit: { full: "Hits", short: "Hits", stat: "hits" },
  "home-runs": { full: "Home Runs", short: "HRs", stat: "homeRuns" },
  homeruns: { full: "Home Runs", short: "HRs", stat: "homeRuns" },
  hrs: { full: "Home Runs", short: "HRs", stat: "homeRuns" },
  hr: { full: "Home Runs", short: "HRs", stat: "homeRuns" },
  rbis: { full: "RBIs", short: "RBIs", stat: "RBIs" },
  rbi: { full: "RBIs", short: "RBIs", stat: "RBIs" },
  "total-bases": { full: "Total Bases", short: "TB", stat: "totalBases" },
  totalbases: { full: "Total Bases", short: "TB", stat: "totalBases" },
  tb: { full: "Total Bases", short: "TB", stat: "totalBases" },
  "earned-runs": { full: "Earned Runs", short: "ER", stat: "earnedRuns" },
  earnedruns: { full: "Earned Runs", short: "ER", stat: "earnedRuns" },
  er: { full: "Earned Runs", short: "ER", stat: "earnedRuns" },
};

function canonKey(value?: string | null) {
  if (!value) return "";
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function lookup(value?: string | null) {
  const key = canonKey(value);
  if (!key) return null;
  return LABELS[key] ?? LABELS[key.replace(/-/g, "")] ?? null;
}

export function resolveStatKey(value?: string | null) {
  return lookup(value)?.stat ?? null;
}

export function knownStatLabel(value?: string | null, style: "short" | "full" = "short") {
  return lookup(value)?.[style] ?? null;
}

export function statDisplayLabel(value?: string | null, style: "short" | "full" = "short") {
  const found = lookup(value);
  if (found) return found[style];
  if (!value?.trim()) return "Prop";
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function shortPropMarket(market?: string | null, marketKey?: string | null) {
  return knownStatLabel(marketKey, "short") ?? knownStatLabel(market, "short") ?? statDisplayLabel(marketKey || market, "short");
}

export function fullPropMarket(market?: string | null, marketKey?: string | null) {
  return knownStatLabel(marketKey, "full") ?? knownStatLabel(market, "full") ?? statDisplayLabel(marketKey || market, "full");
}

export function looksLikeAltPropLine(over: number | null | undefined, under: number | null | undefined) {
  if (over == null || under == null) return false;
  const hi = Math.max(Math.abs(over), Math.abs(under));
  const lo = Math.min(Math.abs(over), Math.abs(under));
  return hi - lo > 1 && lo / Math.max(hi, 0.5) < 0.55;
}

export function signedLine(value: number | null | undefined) {
  if (value == null) return "";
  return value > 0 ? `+${value}` : `${value}`;
}
