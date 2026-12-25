import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** Static HTML for a component, so tests can check its markup without a DOM. */
export function renderHtml(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

/** The text a reader gets: the markup with its tags stripped. */
export function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

/** Class names on the outermost element. */
export function rootClasses(html: string): string[] {
  return html.match(/^<[^>]*\sclass="([^"]*)"/)?.[1].split(/\s+/) ?? [];
}

/** Class names on the first element whose whole text content is `text`. */
export function classesAround(html: string, text: string): string[] {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return html.match(new RegExp(`class="([^"]*)"[^>]*>${escaped}<`))?.[1].split(/\s+/) ?? [];
}

/** Every class name anywhere in the markup. */
export function allClasses(html: string): string[] {
  return [...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
}
