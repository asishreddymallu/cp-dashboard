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
  "tex-font-style-strikeout",
  "tex-font-style-sc",
  "tex-span",
];

/** Where a statement's relative addresses point when no page is given. */
const CODEFORCES = "https://codeforces.com/";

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
  exclusiveFilter: (frame) => frame.tag === "img" && !isOwnImage(frame.attribs.src),
};

function isOwnImage(src: string | undefined): boolean {
  try {
    return IMAGE_HOSTS.has(new URL(src ?? "").hostname);
  } catch {
    return false;
  }
}

function isCodeforcesHost(host: string): boolean {
  return ["codeforces.com", "codeforces.org"].some((site) => host === site || host.endsWith(`.${site}`));
}

/**
 * An address as the page meant it: relative and protocol-relative ones
 * resolved against it, and Codeforces' own http addresses moved to https.
 * Whatever the scheme, the allowlist still decides what may stay.
 */
function absolute(address: string, base: string): string {
  try {
    const url = new URL(address, base);
    if (url.protocol === "http:" && isCodeforcesHost(url.hostname)) url.protocol = "https:";
    return url.href;
  } catch {
    return address;
  }
}

function withAbsolute(attribs: sanitizeHtml.Attributes, name: string, base: string): sanitizeHtml.Attributes {
  const address = attribs[name];
  return address === undefined ? attribs : { ...attribs, [name]: absolute(address, base) };
}

/**
 * A statement section cut down to plain formatting: no scripts, styles,
 * event handlers or outside images. TeX stays as text for renderMath.
 * `base` is the page the section came from, for its relative addresses.
 */
export function cleanSectionHtml(html: string, base: string = CODEFORCES): string {
  return sanitizeHtml(html, {
    ...SECTION_OPTIONS,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...withAbsolute(attribs, "href", base), target: "_blank", rel: "noopener noreferrer" },
      }),
      img: (tagName, attribs) => ({ tagName, attribs: withAbsolute(attribs, "src", base) }),
    },
  });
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
