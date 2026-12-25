/** True on a nav item's own page and on its sub-pages, e.g. /problems/2305D. */
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
