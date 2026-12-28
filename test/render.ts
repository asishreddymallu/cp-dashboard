import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** Static HTML for a component, so tests can check its markup without a DOM. */
export function renderHtml(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

// The five characters React escapes in text and attributes.
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
};

/**
 * The text a reader gets: the markup without its tags and scripts (React adds
 * one after a form whose action is a function), with entities decoded.
 */
export function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** The text a sighted reader gets: textOf without the words only screen readers get. */
export function visibleTextOf(html: string): string {
  return textOf(html.replace(/<span class="sr-only">[^<]*<\/span>/g, ""));
}

/** The text a screen reader gets: textOf without what's hidden from it. */
export function spokenTextOf(html: string): string {
  return textOf(html.replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, ""));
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
