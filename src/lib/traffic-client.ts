const VISITOR_KEY = "honeyhive-visitor-id";
const SPORT_EVENT = "honeyhive-sport";

let notedSport: string | null = null;

export function visitorId() {
  const existing = window.localStorage.getItem(VISITOR_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
  const next = crypto.randomUUID();
  window.localStorage.setItem(VISITOR_KEY, next);
  return next;
}

export function noteSport(sport: string | null) {
  const next = sport && sport !== "all" ? sport.toUpperCase() : null;
  notedSport = next === "NCAAF" || next === "NFL" || next === "NBA" || next === "MLB" ? next : null;
  window.dispatchEvent(new Event(SPORT_EVENT));
}

export function resetNotedSport() {
  notedSport = null;
}

export function currentNotedSport() {
  return notedSport;
}

export function sportEventName() {
  return SPORT_EVENT;
}

export function tabFromPath(pathname: string) {
  if (pathname === "/" || pathname.startsWith("/insights") || pathname.startsWith("/top-picks")) return "Top Picks";
  if (pathname.startsWith("/games") || pathname.startsWith("/breakdowns")) return "Game Breakdowns";
  if (pathname.startsWith("/props")) return "Lines";
  if (pathname.startsWith("/splits")) return "Where's The Money?";
  if (pathname.startsWith("/live")) return "Live";
  if (pathname.startsWith("/ask")) return "Ask";
  if (pathname.startsWith("/edge")) return "Real Value";
  if (pathname.startsWith("/teams")) return "Teams";
  if (pathname.startsWith("/calculators")) return "Calc";
  if (pathname.startsWith("/picks")) return "My Picks";
  return null;
}

export function sportFromLocation(pathname: string, search: string) {
  const query = new URLSearchParams(search).get("league");
  const pathLeague = pathname.split("/")[2];
  const raw = (query || pathLeague || "").toUpperCase();
  if (raw === "NCAAF" || raw === "NFL" || raw === "NBA" || raw === "MLB") return raw;
  return null;
}
