export type LeagueId = "ncaaf" | "nba" | "mlb" | "nfl";

export type ProvenanceKind = "LIVE" | "MODEL" | "USER";

export type Provenance = {
  kind: ProvenanceKind;
  source: string;
  fetchedAt?: string;
  note?: string;
};

export type TeamRef = {
  id: string;
  abbr: string;
  name: string;
  shortName: string;
  location?: string;
  nickname?: string;
  logo?: string;
  record?: string;
  score?: string;
  color?: string;
};

export type MarketLine = {
  line?: number | null;
  odds?: number | null;
  openLine?: number | null;
  openOdds?: number | null;
};

export type LineKind = "pregame" | "live" | "closing";

export type GameOdds = {
  provider: string;
  details?: string;
  spreadHome?: MarketLine;
  spreadAway?: MarketLine;
  total?: number | null;
  over?: MarketLine;
  under?: MarketLine;
  mlHome?: MarketLine;
  mlAway?: MarketLine;
  lineKind?: LineKind;
  lineLabel?: string;
};

export type Game = {
  id: string;
  league: LeagueId;
  name: string;
  shortName: string;
  startUtc: string;
  status: string;
  statusState: "pre" | "in" | "post" | string;
  statusDetail: string;
  completed: boolean;
  venue?: string;
  neutral?: boolean;
  headline?: string;
  period?: number;
  displayClock?: string;
  situation?: string;
  possession?: string;
  home: TeamRef;
  away: TeamRef;
  odds?: GameOdds | null;
  provenance: Provenance;
};

export type LivePickConviction = "High" | "Medium";

export type LivePick = {
  id: string;
  league: LeagueId;
  eventId: string;
  matchup: string;
  kind: "spread" | "total" | "moneyline" | "prop";
  conviction: LivePickConviction;
  score: number;
  title: string;
  why: string;
  selection: string;
  side?: string;
  line?: number | null;
  odds?: number | null;
  playerName?: string;
  playerId?: string;
  espnPlayerId?: string;
  headshot?: string;
  statType?: string;
  book?: string | null;
  market?: string;
  marketKey?: string;
  position?: string;
  teamHint?: string;
  propRowId?: string;
  homeAbbr: string;
  awayAbbr: string;
  homeLogo?: string;
  awayLogo?: string;
  homeScore?: string;
  awayScore?: string;
  liveScore: string;
  liveClock: string;
  provenance: Provenance[];
};

export type LiveGameCard = {
  game: Game;
  winProbHome: number | null;
  winProbAway: number | null;
  projectedTotal: number | null;
  elapsedLabel: string;
  picks: LivePick[];
};

export type LivePicksPayload = {
  league: string;
  updatedAt: string;
  liveCount: number;
  nextKickoff: { league: LeagueId; matchup: string; startUtc: string; label: string } | null;
  games: LiveGameCard[];
  picks: LivePick[];
};

export type PickProjection = {
  mean: number;
  median: number;
  p10: number;
  p90: number;
  hitProbability: number;
  sample: number;
};

export type GameProjection = {
  awayMean: number | null;
  homeMean: number | null;
  totalMean: number | null;
  totalMedian: number | null;
  totalP10: number | null;
  totalP90: number | null;
  hitProbability: number | null;
  side: "over" | "under" | null;
  line: number | null;
  displayAway?: number | null;
  displayHome?: number | null;
  marginClamped?: boolean;
};

export type TrackRecord = {
  provenance: "LIVE" | "MODEL";
  sample: number;
  winRate: number | null;
  avgScoreError: number | null;
  avgTotalError: number | null;
  calibration: number | null;
  note: string;
};

export type OverviewPick = {
  id: string;
  league: LeagueId;
  eventId: string;
  matchup: string;
  kind: "spread" | "total" | "moneyline" | "prop";
  basis: "player-log" | "team-trend";
  selection: string;
  label: string;
  line: number | null;
  odds: number | null;
  side: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  statType?: string;
  homeAbbr: string;
  awayAbbr: string;
  hitRate: { hits: number; total: number; pct: number | null; window: string };
  compositeScore: number;
  projection: PickProjection | null;
  availability: string;
  why: string;
  provenance: Provenance[];
  pushProb?: number | null;
  settlement?: string;
};

export type ProjectionContext = {
  modelName: string;
  modelVersion: string;
  eventId: string;
  book: string;
  dataCutoff: string;
  fingerprint: string;
};

export type GameOverviewCard = {
  game: Game;
  picks: OverviewPick[];
  projection: GameProjection | null;
  context?: ProjectionContext;
};

export type GameOverviewPayload = {
  league: string;
  updatedAt: string;
  games: GameOverviewCard[];
  reserve: OverviewPick[];
  spotlight?: OverviewPick[];
  valuePlays?: OverviewPick[];
  rankPool?: OverviewPick[];
  trackRecord: TrackRecord;
};

export type PropModelView = {
  mean: number;
  median: number;
  p10: number;
  p90: number;
  hitProbability: number;
  compositeScore: number;
  eligible: boolean;
  eligibility: string;
  availability: string;
  sample: number;
  marketReference?: "paired" | "single_price_estimate" | "none";
  vigAssumption?: number | null;
  fairProbability?: number | null;
};

export type SplitSide = {
  side: "home" | "away" | "over" | "under";
  label: string;
  line?: number | null;
  price?: number | null;
  betsPct?: number | null;
  moneyPct?: number | null;
};

export type SplitMarket = {
  market: "spread" | "total" | "moneyline";
  sides: SplitSide[];
};

export type SplitGame = {
  league: LeagueId;
  sourceGameId: string;
  dkEventId?: string;
  away: string;
  home: string;
  awayAbbr?: string;
  homeAbbr?: string;
  startUtc?: string;
  numBets?: number | null;
  markets: SplitMarket[];
  source: "ActionNetwork" | "DraftKingsNetwork" | "ScoresAndOdds";
  fetchedAt: string;
};

export type SplitSignal = {
  type: "SHARP_DIVERGENCE" | "REVERSE_LINE_MOVE" | "STEAM" | "LOW_SAMPLE";
  market: "spread" | "total" | "moneyline";
  side?: string;
  label: string;
  detail: string;
};

export type Side = "over" | "under";

export type Offer = {
  side: Side;
  threshold: number;
  odds: number;
  book: string;
  eventId: string;
  playerId: string;
  period: string;
  market: string;
  league: LeagueId;
  settlementRules: string;
};

export type Evaluation = {
  hitRates: HitRates;
  model: PropModelView | null;
  sampleUsed: "l10" | "season" | null;
  marketReference?: "paired" | "single_price_estimate" | "none";
  pairedOdds?: number | null;
  sourceTimestamps?: string[];
  snapshotId?: string;
  modelVersion?: string;
  fallbackReason?: string | null;
};

export type Sides = Record<Side, Evaluation | null>;

export type PropSide = {
  line: number | null;
  odds: number | null;
  book: string | null;
};

export type PropRow = {
  id: string;
  eventId?: string;
  league: LeagueId;
  playerName: string;
  playerSlug?: string;
  saoPlayerId?: string;
  espnPlayerId?: string;
  headshot?: string;
  teamHint?: string;
  position?: string;
  matchup?: string;
  market: string;
  marketKey: string;
  over: PropSide;
  under: PropSide;
  bookLines?: Partial<Record<string, { over: PropSide; under: PropSide }>>;
  quotes?: {
    eventId: string;
    league: string;
    playerId: string;
    market: string;
    period: string;
    settlementRules: string;
    threshold: number;
    sportsbook: string;
    side: "over" | "under";
    odds: number;
    provider: string;
    capturedAt: string;
  }[];
  gameState?: "pre" | "in" | "post";
  provenance: Provenance;
};

export type GameLogEntry = {
  eventId: string;
  date: string;
  opponent: string;
  opponentAbbr: string;
  atVs: string;
  home: boolean;
  result?: string;
  score?: string;
  stats: Record<string, number>;
  role?: "start" | "relief" | "unknown" | "dnp";
};

export type PlayerProfile = {
  id: string;
  league: LeagueId;
  name: string;
  team?: string;
  position?: string;
  headshot?: string;
  logo?: string;
  color?: string;
};

export type HitWindow = {
  hits: number;
  total: number;
  pct: number | null;
  pushes?: number;
  available?: number;
  label?: string;
};

export type HitRates = {
  l5: HitWindow;
  l10: HitWindow;
  l20: HitWindow;
  season: HitWindow;
  h2h: HitWindow;
  home: HitWindow;
  away: HitWindow;
};

export type SearchHit = {
  type: "game" | "team" | "player" | "prop" | "league";
  league: LeagueId;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  headshot?: string;
};

export type PickResult = "pending" | "win" | "loss" | "push";

export type PickMarket = "spread" | "total" | "moneyline" | "prop";

export type PickLeg = {
  id: string;
  league: LeagueId;
  eventId?: string;
  matchup: string;
  market: PickMarket | "insight";
  side?: string;
  line?: number | null;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  statType?: string;
  odds?: number | null;
  selection: string;
  title?: string;
  homeAbbr?: string;
  awayAbbr?: string;
  result?: PickResult;
  actualValue?: string;
};

export type UserPick = {
  id: string;
  createdAt: string;
  league: LeagueId;
  market: "spread" | "total" | "moneyline" | "prop" | "parlay";
  matchup: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  selection: string;
  line?: number | null;
  odds?: number | null;
  units: number;
  confidence: number;
  notes: string;
  result: PickResult;
  status?: PickResult;
  closingLine?: number | null;
  closingOdds?: number | null;
  source?: string;
  gameId?: string;
  propStat?: string;
  sportsbook?: string;
  stake?: number;
  legs?: PickLeg[];
  slipKey?: string;
  autoSaved?: boolean;
  gradedAt?: string;
};

export type WatchItem = {
  id: string;
  createdAt: string;
  league: LeagueId;
  kind: "game" | "prop";
  title: string;
  href: string;
  notes: string;
};

export type InsightCard = {
  id: string;
  league: LeagueId;
  title: string;
  body: string;
  href: string;
  tags: string[];
  provenance: Provenance;
  reason?: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  matchup?: string;
  startUtc?: string;
  pickLabel?: string;
  hitPct?: number | null;
  modelHitPct?: number | null;
  score?: number | null;
  line?: number | null;
  odds?: number | null;
  side?: string;
  statType?: string;
  book?: string | null;
  eventId?: string;
  homeAbbr?: string;
  awayAbbr?: string;
  kind?: "spread" | "total" | "moneyline" | "prop";
  projection?: PickProjection | null;
  availability?: string;
};

export type FavoriteTeam = {
  league: LeagueId;
  id: string;
  name: string;
  abbr: string;
};

export type FavoritePlayer = {
  league: LeagueId;
  id: string;
  name: string;
};

export type Favorites = {
  sports: LeagueId[];
  teams: FavoriteTeam[];
  players: FavoritePlayer[];
};

export type EdgeRow = {
  id: string;
  league: LeagueId;
  label: string;
  market: string;
  side: string;
  price: number;
  implied: number;
  fair: number;
  edge: number;
  href: string;
  provenance: Provenance;
};
