import { cached, fetchJson } from "./http";
import { formatBookName } from "./sportsbooks";

const AN_HEADERS = { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" };
const US_STATES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "IA", "ID", "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT", "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA", "WI", "WV", "WY", "US",
]);

type AnBook = {
  id?: number;
  book_id?: number;
  name?: string;
  display_name?: string;
  parent_name?: string | null;
  source_name?: string;
  states?: string[] | null;
};

export type ResolvedAnBook = { id: string; name: string };

function bookKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "book";
}

function isConsensus(book: AnBook) {
  const id = book.id ?? book.book_id;
  const blob = `${book.name ?? ""} ${book.display_name ?? ""} ${book.parent_name ?? ""} ${book.source_name ?? ""}`.toLowerCase();
  return (
    id === 15 ||
    id === 30 ||
    blob.includes("consensus") ||
    blob.includes("opening") ||
    blob === "open" ||
    book.source_name === "open" ||
    blob.includes("polymarket") ||
    blob.includes("kalshi") ||
    blob.includes("prediction")
  );
}

function isUsBook(book: AnBook) {
  const states = book.states ?? [];
  if (!states.length) return true;
  return states.some((state) => US_STATES.has(state.toUpperCase()));
}

export async function loadAnBooks() {
  return cached("an:books-catalog", 60 * 60_000, async () => {
    const data = await fetchJson<{ books?: AnBook[] }>("https://api.actionnetwork.com/web/v1/books", {
      headers: AN_HEADERS,
      timeoutMs: 3000,
    });
    return data.books ?? [];
  });
}

export async function anBookIndex() {
  const books = await loadAnBooks().catch(() => [] as AnBook[]);
  const index = new Map<number, ResolvedAnBook>();
  for (const book of books) {
    const rawId = book.id ?? book.book_id;
    if (rawId == null || isConsensus(book) || !isUsBook(book)) continue;
    const name = formatBookName(book.parent_name || book.display_name || book.name) || `Book ${rawId}`;
    index.set(rawId, { id: bookKey(name), name });
  }
  return index;
}

export async function arbBookIds() {
  const index = await anBookIndex();
  return [...index.keys()].join(",");
}

export function resolveIndexedBook(index: Map<number, ResolvedAnBook>, rawId: number) {
  return index.get(rawId) ?? null;
}
