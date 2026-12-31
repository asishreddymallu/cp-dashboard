/*
 * The problem browser's filters, as they live in the URL. A bare /problems
 * opens on your level (unsolved problems from your rating −100 to +300);
 * any filter key in the URL, even an empty one a form sends, makes it
 * explicit; view=all is the whole problemset. Everything read from a URL is
 * checked here, and nothing else turns a URL into a query.
 */

export const PAGE_SIZE = 50;
export const MIN_RATING = 800;
export const MAX_RATING = 3500;
/** Every level a rating filter offers: problems are rated in 100s. */
export const RATING_LEVELS: readonly number[] = Array.from(
  { length: (MAX_RATING - MIN_RATING) / 100 + 1 },
  (_, step) => MIN_RATING + step * 100,
);
const MAX_PAGE = 1_000;
const MAX_TAGS = 10;
const MAX_QUERY = 60;

export const STATUSES = ["unsolved", "tried", "untried", "solved"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABELS: Readonly<Record<Status, string>> = {
  unsolved: "Unsolved",
  tried: "Tried, not solved",
  untried: "Not tried",
  solved: "Solved",
};

export const ROUND_TYPES = ["div1", "div2", "div3", "div4", "div12", "edu", "global", "other"] as const;
export type RoundType = (typeof ROUND_TYPES)[number];
export const ROUND_LABELS: Readonly<Record<RoundType, string>> = {
  div1: "Div. 1",
  div2: "Div. 2",
  div3: "Div. 3",
  div4: "Div. 4",
  div12: "Div. 1 + Div. 2",
  edu: "Educational",
  global: "Global",
  other: "Other",
};

export const SORTS = ["rating", "rating-desc", "newest", "oldest", "solved", "solved-asc"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABELS: Readonly<Record<Sort, string>> = {
  rating: "Rating, low to high",
  "rating-desc": "Rating, high to low",
  newest: "Newest round first",
  oldest: "Oldest round first",
  solved: "Most solved",
  "solved-asc": "Least solved",
};

export type Match = "any" | "all";

/** The three things a list sorts by, each with the sort that is its two directions. */
export const SORT_GROUPS = [
  { key: "rating", label: "Rating", ascending: "rating", descending: "rating-desc", first: "rating" },
  { key: "newest", label: "Newest", ascending: "oldest", descending: "newest", first: "newest" },
  { key: "solved", label: "Most solved", ascending: "solved-asc", descending: "solved", first: "solved" },
] as const satisfies readonly {
  key: string;
  label: string;
  ascending: Sort;
  descending: Sort;
  first: Sort;
}[];

export interface SortLink {
  label: string;
  /** The sort the link goes to: the group's other direction when it is the one in use, else its natural one. */
  sort: Sort;
  active: boolean;
  /** Which way the active one runs, by value: ascending is low to high, oldest to newest, least to most solved. */
  direction: "ascending" | "descending" | null;
}

/** The sort links for the sort in use: clicking the active one turns it around. */
export function sortLinks(current: Sort): SortLink[] {
  return SORT_GROUPS.map((group) => {
    const active = current === group.ascending || current === group.descending;
    const direction = !active ? null : current === group.ascending ? "ascending" : "descending";
    const sort = !active ? group.first : direction === "ascending" ? group.descending : group.ascending;
    return { label: group.label, sort, active, direction };
  });
}

export interface BrowseFilters {
  /** What was typed in the search box: an id or part of a name; "" for none. */
  q: string;
  min: number | null;
  max: number | null;
  tags: string[];
  match: Match;
  status: Status | null;
  round: RoundType | null;
  sort: Sort;
  page: number;
}

/**
 * mine: no filter in the URL, so your level's defaults apply;
 * custom: filters in the URL;
 * all: the whole problemset (view=all, or filters that filter nothing).
 */
export type BrowseMode = "mine" | "custom" | "all";

export interface BrowseView {
  filters: BrowseFilters;
  mode: BrowseMode;
}

export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

const FILTER_KEYS = ["q", "min", "max", "tag", "match", "status", "round", "sort", "view"] as const;

export const NO_FILTERS: BrowseFilters = {
  q: "",
  min: null,
  max: null,
  tags: [],
  match: "any",
  status: null,
  round: null,
  sort: "rating",
  page: 1,
};

const clampRating = (value: number) => Math.min(MAX_RATING, Math.max(MIN_RATING, value));

/**
 * What the browser opens on: unsolved problems from your rating −100 to
 * +300, in 100s (1470 gives 1400 to 1700), lowest rated first. Unrated, no
 * range.
 */
export function defaultFilters(rating: number | null): BrowseFilters {
  if (rating === null) return { ...NO_FILTERS, status: "unsolved" };
  return {
    ...NO_FILTERS,
    min: clampRating(Math.ceil((rating - 100) / 100) * 100),
    max: clampRating(Math.floor((rating + 300) / 100) * 100),
    status: "unsolved",
  };
}

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

function parseRating(value: string | undefined): number | null {
  if (value === undefined || !/^\d{1,5}$/.test(value.trim())) return null;
  return clampRating(Number(value));
}

function oneOf<T extends string>(allowed: readonly T[], value: string | undefined): T | null {
  return allowed.find((candidate) => candidate === value?.trim()) ?? null;
}

function parsePage(value: string | undefined): number {
  if (value === undefined || !/^\d{1,5}$/.test(value.trim())) return 1;
  return Math.min(MAX_PAGE, Math.max(1, Number(value)));
}

function parseTags(value: string | string[] | undefined, known: ReadonlySet<string> | null): string[] {
  const given = value === undefined ? [] : Array.isArray(value) ? value : [value];
  const tags = given.map((tag) => tag.trim()).filter((tag) => tag !== "" && (known === null || known.has(tag)));
  return [...new Set(tags)].slice(0, MAX_TAGS);
}

/** Whether the URL carries any filter, even an empty one: that makes it explicit. */
export function hasFilterParams(params: SearchParams): boolean {
  return FILTER_KEYS.some((key) => params[key] !== undefined);
}

/**
 * The browser's view of a URL. `rating` is your current rating (null while
 * unrated); `knownTags`, when given, drops tags the problemset doesn't have.
 */
export function parseBrowse(params: SearchParams, rating: number | null, knownTags: readonly string[] | null): BrowseView {
  const page = parsePage(first(params.page));
  if (!hasFilterParams(params)) return { filters: { ...defaultFilters(rating), page }, mode: "mine" };

  let min = parseRating(first(params.min));
  let max = parseRating(first(params.max));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  const filters: BrowseFilters = {
    q: (first(params.q) ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY),
    min,
    max,
    tags: parseTags(params.tag, knownTags === null ? null : new Set(knownTags)),
    match: first(params.match)?.trim() === "all" ? "all" : "any",
    status: oneOf(STATUSES, first(params.status)),
    round: oneOf(ROUND_TYPES, first(params.round)),
    sort: oneOf(SORTS, first(params.sort)) ?? "rating",
    page,
  };
  return { filters, mode: filtersNothing(filters) ? "all" : "custom" };
}

/** Whether the filters leave the whole problemset (sorting and paging aside). */
export function filtersNothing(filters: BrowseFilters): boolean {
  return (
    filters.q === "" &&
    filters.min === null &&
    filters.max === null &&
    filters.tags.length === 0 &&
    filters.status === null &&
    filters.round === null
  );
}

/**
 * The query string that gives this view back, `page` included from the
 * second page. Mine needs none (it must stay free of filter keys); anything
 * explicit carries its filters, or view=all when it has none.
 */
export function queryFor(view: BrowseView, page: number = view.filters.page): string {
  const params = new URLSearchParams();
  const { filters } = view;
  if (view.mode !== "mine") {
    if (filters.q !== "") params.set("q", filters.q);
    if (filters.min !== null) params.set("min", String(filters.min));
    if (filters.max !== null) params.set("max", String(filters.max));
    for (const tag of filters.tags) params.append("tag", tag);
    if (filters.tags.length > 1 && filters.match === "all") params.set("match", "all");
    if (filters.status !== null) params.set("status", filters.status);
    if (filters.round !== null) params.set("round", filters.round);
    if (filters.sort !== "rating") params.set("sort", filters.sort);
    if (view.mode === "all") params.set("view", "all");
  }
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

/** The address of a view: /problems, then its query when it has one. */
export function hrefFor(view: BrowseView, page?: number): string {
  const query = queryFor(view, page);
  return query === "" ? "/problems" : `/problems?${query}`;
}

/** Where "Clear filters" goes: the whole problemset. */
export const ALL_PROBLEMS_HREF = "/problems?view=all";

/**
 * The browser filtered to one tag at one rating, unsolved, most solved first:
 * where a cell of the tag grid on /analytics leads.
 */
export function practiceHref(tag: string, rating: number): string {
  const params = new URLSearchParams({ tag, min: String(rating), max: String(rating), status: "unsolved", sort: "solved" });
  return `/problems?${params.toString()}`;
}

/** The arguments of cp_browse_problems for these filters. */
export interface BrowseArgs {
  p_min: number | null;
  p_max: number | null;
  p_tags: string[] | null;
  p_match: Match;
  p_status: Status | null;
  p_round: RoundType | null;
  p_id_prefix: string | null;
  p_name_part: string | null;
  p_sort: "rating" | "newest" | "solved";
  p_desc: boolean;
  p_limit: number;
  p_offset: number;
}

const SORT_ARGS: Readonly<Record<Sort, { column: BrowseArgs["p_sort"]; desc: boolean }>> = {
  rating: { column: "rating", desc: false },
  "rating-desc": { column: "rating", desc: true },
  newest: { column: "newest", desc: true },
  oldest: { column: "newest", desc: false },
  solved: { column: "solved", desc: true },
  "solved-asc": { column: "solved", desc: false },
};

/** "1985 f", "cf1985F" or "1985F" as an id to match the start of: "1985F". Null for anything else. */
export function idPrefixOf(query: string): string | null {
  const compact = query.replace(/\s+/g, "").replace(/^cf/i, "").toUpperCase();
  return /^[0-9]{1,6}(?:[A-Z][A-Z0-9]{0,3})?$/.test(compact) ? compact : null;
}

export function toArgs(filters: BrowseFilters, page: number = filters.page): BrowseArgs {
  const sort = SORT_ARGS[filters.sort];
  return {
    p_min: filters.min,
    p_max: filters.max,
    p_tags: filters.tags.length > 0 ? filters.tags : null,
    p_match: filters.match,
    p_status: filters.status,
    p_round: filters.round,
    p_id_prefix: idPrefixOf(filters.q),
    p_name_part: filters.q === "" ? null : filters.q,
    p_sort: sort.column,
    p_desc: sort.desc,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  };
}
