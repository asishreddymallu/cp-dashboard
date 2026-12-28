import sanitizeHtml from "sanitize-html";

/** Hosts a statement's images may come from: Codeforces' own. */
const IMAGE_HOSTS: ReadonlySet<string> = new Set([
  "codeforces.com",
  "codeforces.org",
  "espresso.codeforces.com",
  "assets.codeforces.com",
  "userpic.codeforces.org",
]);

/** Codeforces' classes for monospace, bold and the like: kept so the statement reads as it should. */
const SPAN_CLASSES = [
  "tex-font-style-tt",
  "tex-font-style-bf",
  "tex-font-style-it",
  "tex-font-style-sl",
  "tex-font-style-underline",
  "tex-font-style-sc",
  "tex-span",
];

const SECTION_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "b", "strong", "i", "em", "u", "s", "sup", "sub", "ul", "ol", "li", "center",
    "span", "div", "pre", "code", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "img", "a",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    span: ["class"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan"],
  },
  allowedClasses: { span: SPAN_CLASSES },
  allowedSchemes: ["https", "http"],
  allowedSchemesByTag: { img: ["https"] },
  allowProtocolRelative: false,
  transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }) },
  exclusiveFilter: (frame) => frame.tag === "img" && !isOwnImage(frame.attribs.src),
};

function isOwnImage(src: string | undefined): boolean {
  try {
    return IMAGE_HOSTS.has(new URL(src ?? "").hostname);
  } catch {
    return false;
  }
}

/**
 * A statement section cut down to plain formatting: no scripts, styles,
 * event handlers or outside images. TeX stays as text for renderMath.
 */
export function cleanSectionHtml(html: string): string {
  return sanitizeHtml(html, SECTION_OPTIONS);
}

/** "2 seconds" as 2000 ms; null when no time is given. */
export function parseTimeLimitMs(text: string | null): number | null {
  const match = /(\d+(?:\.\d+)?)\s*seconds?/i.exec(text ?? "");
  return match ? Math.round(Number(match[1]) * 1000) : null;
}

/** "256 megabytes" as 256; null when no size is given. */
export function parseMemoryLimitMb(text: string | null): number | null {
  const match = /(\d+)\s*megabytes?/i.exec(text ?? "");
  return match ? Number(match[1]) : null;
}

const PROBLEM_PATHS = [
  /^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/,
  /^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
  /^\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
];

/**
 * The problem a Codeforces page shows, with its id as cp_problems writes it
 * (contest and index, such as 1985F) and its address without the query.
 */
export function problemFromUrl(address: string): { problemId: string; url: string } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "codeforces.com") return null;
  for (const pattern of PROBLEM_PATHS) {
    const match = pattern.exec(url.pathname);
    if (match) return { problemId: `${match[1]}${match[2]?.toUpperCase()}`, url: `${url.origin}${url.pathname}` };
  }
  return null;
}
