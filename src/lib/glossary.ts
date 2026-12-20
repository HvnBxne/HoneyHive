export const TERMS = {
  betsPct: {
    label: "% of Bets",
    text: "Bets % = how many people picked this side. Money % = share of total dollars placed on this side.",
  },
  moneyPct: {
    label: "% of Money",
    text: "Money % is the share of total dollars placed on this side. Compare it with Bets % to see whether bigger bets disagree with the crowd.",
  },
  splits: {
    label: "Public splits",
    text: "A public split shows how the crowd is divided: % of Bets is people, % of Money is dollars. HoneyHive never averages different sources together.",
  },
  bigMoney: {
    label: "Big Money vs. Crowd",
    text: "More of the dollar volume is on one side than the number of bets — a sign of larger bettors backing that side.",
  },
  lineAgainstCrowd: {
    label: "Line Moved Against Crowd",
    text: "The line shifted toward the less-popular side.",
  },
  fastLineMove: {
    label: "Fast Line Move",
    text: "The line shifted quickly across sportsbooks.",
  },
  trueFairOdds: {
    label: "True Fair Odds",
    text: "Odds with the sportsbook's built-in fee removed.",
  },
  valueEdge: {
    label: "Value Edge",
    text: "How much better this price is than the true fair odds.",
  },
  beatClosingLine: {
    label: "Beat Closing Line",
    text: "Whether you got a better line than where it finished before game time.",
  },
  suggestedPickSize: {
    label: "Suggested Pick Size",
    text: "A math guide for how large a research pick could be, based on the price and your fair chance. Informational only.",
  },
  last5: {
    label: "Last 5",
    text: "How often this player cleared the line in the last 5 games.",
  },
  last10: {
    label: "Last 10",
    text: "How often this player cleared the line in the last 10 games.",
  },
  last20: {
    label: "Last 20",
    text: "How often this player cleared the line in the last 20 games.",
  },
  season: {
    label: "Season",
    text: "How often this player has cleared the line across this season's games.",
  },
  h2h: {
    label: "Head-to-Head",
    text: "How often this player cleared the line in past games against this same opponent.",
  },
  spread: {
    label: "Spread",
    text: "The favorite must win by more than this number. The underdog can lose by less than this number, or win, and still cover.",
  },
  total: {
    label: "Total",
    text: "The combined score of both teams. Over means more points than the number; Under means fewer.",
  },
  moneyline: {
    label: "Moneyline",
    text: "A pick on which team wins the game, with no point spread.",
  },
  altLine: {
    label: "Alt-Line",
    text: "A different number than the main posted line, so you can see how the hit rate changes if the bar moves up or down.",
  },
  hitRate: {
    label: "Hit Rate",
    text: "The share of recent games where this same line hit. Player picks use the player's game log. Game lines use recent team results and are labeled as a team trend.",
  },
  prop: {
    label: "Player prop",
    text: "A line on one player's stat, such as passing yards or points, rather than which team wins.",
  },
  live: {
    label: "LIVE",
    text: "This number was pulled from a live public source just now.",
  },
  model: {
    label: "MODEL",
    text: "This number is HoneyHive's own math, not a sportsbook price.",
  },
  user: {
    label: "USER",
    text: "This is a note or pick you entered yourself.",
  },
  units: {
    label: "Units",
    text: "A simple size for tracking results. 1 unit is one standard research pick. HoneyHive does not place wagers.",
  },
  roi: {
    label: "ROI",
    text: "Return on investment: net units won or lost divided by units risked, shown as a percent.",
  },
  implied: {
    label: "Implied chance",
    text: "The win chance baked into the listed odds, including the sportsbook's built-in fee.",
  },
  sportsbookFee: {
    label: "Sportsbook fee",
    text: "The extra margin built into the odds so both sides add up to more than 100%. True Fair Odds remove this fee.",
  },
  lowSample: {
    label: "Few bets so far",
    text: "Only a small number of bets are in, so the percentages can swing a lot.",
  },
  overUnder: {
    label: "Over / Under",
    text: "Over means the player or combined score goes above the line. Under means it stays below the line.",
  },
  livePicks: {
    label: "Live Picks",
    text: "Live Picks are research leans for games that are already underway. They use the live score, clock, and current pace. They are not placed bets.",
  },
  livePace: {
    label: "Live scoring pace",
    text: "HoneyHive projects the current points per minute out to a full game and compares that pace with the posted total.",
  },
  liveWinChance: {
    label: "Live win chance",
    text: "ESPN's live win probability estimates each team's chance to win from the current score, clock, and game situation.",
  },
  pregameLocked: {
    label: "Pre-Game Locked",
    text: "Once a game starts, the old pre-game line is locked so it cannot be added to a parlay by accident. Use Live Picks for the game in progress.",
  },
  compositeScore: {
    label: "Composite Score",
    text: "A 0–100 quality score. It mixes hit chance, recent workload, how steady the role is, the opponent, and the game's scoring pace. A higher score ranks ahead of a lower one.",
  },
  modelMean: {
    label: "Mean projection",
    text: "The model's average expected result from recent games, after looking at the player's or team's recent numbers.",
  },
  modelRange: {
    label: "Middle 80% range",
    text: "The P10–P90 range. About 8 out of 10 recent-style outcomes land between these two numbers. It is a range, not a promise.",
  },
  modelHitChance: {
    label: "Model hit chance",
    text: "HoneyHive's estimated chance this line hits, blending the recent hit rate with the projected range. This is a MODEL number, not a sportsbook price.",
  },
  trackRecord: {
    label: "Model Track Record",
    text: "How the projection has done on finished games. LIVE means graded picks. MODEL means a simulation from past final scores. Pending means there is not enough history yet.",
  },
} as const;

export type TermId = keyof typeof TERMS;

export const GUIDE_SECTIONS: { title: string; ids: TermId[] }[] = [
  {
    title: "Public betting",
    ids: ["splits", "betsPct", "moneyPct", "bigMoney", "lowSample"],
  },
  {
    title: "Line movement",
    ids: ["lineAgainstCrowd", "fastLineMove", "spread", "total", "moneyline"],
  },
  {
    title: "Prices and value",
    ids: ["trueFairOdds", "valueEdge", "implied", "sportsbookFee", "suggestedPickSize", "beatClosingLine"],
  },
  {
    title: "Player props",
    ids: ["prop", "hitRate", "last5", "last10", "last20", "season", "h2h", "altLine", "overUnder"],
  },
  {
    title: "HoneyHive labels",
    ids: ["live", "model", "user", "units", "roi", "livePicks", "livePace", "liveWinChance", "pregameLocked", "compositeScore", "modelMean", "modelRange", "modelHitChance", "trackRecord"],
  },
];

export function marketLabel(market: string) {
  if (market === "spread") return "Spread";
  if (market === "total") return "Total";
  if (market === "moneyline") return "Moneyline";
  return market;
}

export function signalTermId(type: string): TermId | null {
  if (type === "SHARP_DIVERGENCE") return "bigMoney";
  if (type === "REVERSE_LINE_MOVE") return "lineAgainstCrowd";
  if (type === "STEAM") return "fastLineMove";
  if (type === "LOW_SAMPLE") return "lowSample";
  return null;
}
