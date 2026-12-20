export function shortPropMarket(market?: string | null, marketKey?: string | null) {
  const key = `${marketKey ?? ""} ${market ?? ""}`.toLowerCase();
  if (key.includes("passing-tds") || key.includes("passing tds") || key.includes("passing touchdown")) return "Pass TDs";
  if (key.includes("anytime") || (key.includes("touchdown") && !key.includes("passing"))) return "Anytime TD";
  if (key.includes("passing")) return "Pass Yds";
  if (key.includes("rushing")) return "Rush Yds";
  if (key.includes("receiving")) return "Rec Yds";
  if (key.includes("reception")) return "Rec";
  if (key.includes("point")) return "Pts";
  if (key.includes("rebound")) return "Reb";
  if (key.includes("assist")) return "Ast";
  if (key.includes("strikeout")) return "Ks";
  if (key.includes("home-run") || key.includes("home run")) return "HR";
  if (key.includes("rbi")) return "RBIs";
  if (/\bhits?\b/.test(key)) return "Hits";
  return market?.trim() || "Prop";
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
