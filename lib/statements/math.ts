import katex from "katex";

/** Codeforces writes display math between $$$$$$ and inline math between $$$. */
const DISPLAY_MATH = /\$\$\$\$\$\$([\s\S]+?)\$\$\$\$\$\$/g;
const INLINE_MATH = /\$\$\$([\s\S]+?)\$\$\$/g;
const ENTITY = /&(lt|gt|amp|quot|#39|nbsp);/g;
const CHARACTERS: Readonly<Record<string, string>> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

/** The TeX sits in HTML, so its <, > and & arrive escaped. */
function asTex(html: string): string {
  return html.replace(ENTITY, (entity, name: string) => CHARACTERS[name] ?? entity);
}

function draw(tex: string, displayMode: boolean): string {
  // Bad TeX comes back as its source in a katex-error span instead of throwing.
  return katex.renderToString(asTex(tex), { displayMode, throwOnError: false, strict: "ignore" });
}

/** A cleaned statement section with its TeX drawn by KaTeX, on the server. */
export function renderMath(html: string): string {
  return html
    .replace(DISPLAY_MATH, (_, tex: string) => draw(tex, true))
    .replace(INLINE_MATH, (_, tex: string) => draw(tex, false));
}
