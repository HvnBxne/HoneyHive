import type { PropRow, UserPick } from "./types";

export const SPORTSBOOK_EVENT = "honeyhive-sportsbook";
export const SPORTSBOOK_KEY = "honeyhive-preferred-book";

export const PREFERRED_BOOKS = [
  { id: "all", name: "All Sportsbooks", aliases: [] as string[], anIds: [] as number[] },
  { id: "draftkings", name: "DraftKings", aliases: ["draftkings", "draft kings", "dk nj", "dk network"], anIds: [68] },
  { id: "fanduel", name: "FanDuel", aliases: ["fanduel", "fan duel"], anIds: [69] },
  { id: "betmgm", name: "BetMGM", aliases: ["betmgm", "bet mgm", "mgm"], anIds: [75, 248] },
  { id: "caesars", name: "Caesars", aliases: ["caesars", "william hill", "williamhill"], anIds: [13, 49, 123] },
  { id: "espnbet", name: "ESPN BET", aliases: ["espn bet", "espnbet", "espn"], anIds: [] as number[] },
  { id: "fanatics", name: "Fanatics", aliases: ["fanatics"], anIds: [2396, 2988, 2821, 2789, 2791] },
  { id: "bet365", name: "bet365", aliases: ["bet365", "bet 365"], anIds: [79, 24] },
  { id: "prizepicks", name: "PrizePicks", aliases: ["prizepicks", "prize picks"], anIds: [2194] },
  { id: "underdog", name: "Underdog", aliases: ["underdog"], anIds: [3348] },
] as const;

export type PreferredBookId = (typeof PREFERRED_BOOKS)[number]["id"];

export const ACTION_BOOK_IDS = [...new Set(PREFERRED_BOOKS.flatMap((book) => book.anIds))].join(",");

export function isPreferredBookId(value: string | null | undefined): value is PreferredBookId {
  return PREFERRED_BOOKS.some((book) => book.id === value);
}

export function parseBookParam(value: string | null | undefined): PreferredBookId {
  return isPreferredBookId(value) ? value : "all";
}

export function bookById(id: PreferredBookId) {
  return PREFERRED_BOOKS.find((book) => book.id === id) ?? PREFERRED_BOOKS[0];
}

export function bookDisplayName(id: PreferredBookId) {
  return bookById(id).name;
}

const EXTRA_BOOK_NAMES: { name: string; aliases: string[] }[] = [
  { name: "Pinnacle", aliases: ["pinnacle", "pinny"] },
  { name: "BetRivers", aliases: ["betrivers", "bet rivers"] },
  { name: "Hard Rock Bet", aliases: ["hard rock", "hardrock", "hard rock bet"] },
  { name: "theScore", aliases: ["thescore", "the score"] },
];

export function formatBookName(raw?: string | null) {
  if (!raw) return "";
  const needle = normalizeBook(raw);
  if (!needle) return "";
  for (const book of PREFERRED_BOOKS) {
    if (book.id === "all") continue;
    if (normalizeBook(book.name) === needle || book.aliases.some((alias) => needle === alias || needle.includes(alias))) {
      return book.name;
    }
  }
  for (const book of EXTRA_BOOK_NAMES) {
    if (normalizeBook(book.name) === needle || book.aliases.some((alias) => needle === alias || needle.includes(alias))) {
      return book.name;
    }
  }
  if (needle === "bet365") return "bet365";
  if (needle === "dk") return "DraftKings";
  return raw
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function normalizeBook(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function canonicalSportsbookId(raw?: string | null) {
  if (!raw) return "";
  for (const book of PREFERRED_BOOKS) {
    if (book.id === "all") continue;
    if (bookNameMatches(raw, book.id)) return book.id;
  }
  return normalizeBook(raw);
}

export function bookNameMatches(raw: string | null | undefined, bookId: PreferredBookId) {
  if (bookId === "all") return true;
  if (!raw) return false;
  const needle = normalizeBook(raw);
  const book = bookById(bookId);
  if (normalizeBook(book.name) === needle) return true;
  return book.aliases.some((alias) => needle === alias || needle.includes(alias));
}

export function oddsLookLikeBook(provider: string | null | undefined, lineLabel: string | null | undefined, bookId: PreferredBookId) {
  if (bookId === "all") return true;
  return bookNameMatches(provider, bookId) || bookNameMatches(lineLabel, bookId);
}

export function loadPreferredBook(): PreferredBookId {
  if (typeof window === "undefined") return "all";
  const raw = window.localStorage.getItem(SPORTSBOOK_KEY);
  return parseBookParam(raw);
}

export function savePreferredBook(bookId: PreferredBookId) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SPORTSBOOK_KEY, bookId);
  window.dispatchEvent(new Event(SPORTSBOOK_EVENT));
  void import("./cloud-sync").then((mod) => mod.queueAccountSync());
}

export function subscribePreferredBook(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SPORTSBOOK_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(SPORTSBOOK_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function bookQuery(bookId: PreferredBookId) {
  return bookId === "all" ? "" : `&book=${encodeURIComponent(bookId)}`;
}

const PARLAY_BOOK_IDS: Record<string, PreferredBookId> = {
  dk: "draftkings",
  fd: "fanduel",
  mgm: "betmgm",
  czr: "caesars",
  espn: "espnbet",
  fanatics: "fanatics",
  bet365: "bet365",
  prizepicks: "prizepicks",
  underdog: "underdog",
};

export function parlayLinkMatchesBook(linkId: string, linkName: string, bookId: PreferredBookId) {
  if (bookId === "all") return false;
  return PARLAY_BOOK_IDS[linkId] === bookId || bookNameMatches(linkName, bookId);
}

export function filterPropForBook(row: PropRow, bookId: PreferredBookId): PropRow | null {
  if (bookId === "all") return row;
  const posted = row.bookLines?.[bookId];
  if (posted && (posted.over.odds != null || posted.under.odds != null)) {
    return {
      ...row,
      over: posted.over.odds != null ? posted.over : { line: null, odds: null, book: null },
      under: posted.under.odds != null ? posted.under : { line: null, odds: null, book: null },
    };
  }
  const overOk = bookNameMatches(row.over.book, bookId) && row.over.odds != null;
  const underOk = bookNameMatches(row.under.book, bookId) && row.under.odds != null;
  if (!overOk && !underOk) return null;
  return {
    ...row,
    over: overOk ? row.over : { line: null, odds: null, book: null },
    under: underOk ? row.under : { line: null, odds: null, book: null },
  };
}

export function pickMatchesBook(pick: UserPick, bookId: PreferredBookId) {
  if (bookId === "all") return true;
  if (bookNameMatches(pick.sportsbook, bookId)) return true;
  if (pick.notes && bookNameMatches(pick.notes, bookId)) return true;
  return false;
}

export function missingBookNote(bookId: PreferredBookId, noun: string) {
  const name = bookDisplayName(bookId);
  return `No ${noun} in the current public feed have a real ${name} line. HoneyHive does not invent odds for a sportsbook that is not listing the market.`;
}
