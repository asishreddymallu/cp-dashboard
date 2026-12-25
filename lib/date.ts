/** The owner's time zone. Dates in the UI follow it, not the server's (UTC on Vercel). */
export const OWNER_TIME_ZONE = "Asia/Kolkata";

const DAY_PARTS = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: OWNER_TIME_ZONE,
});

/** "Thursday, 24 December" in India time: the date line on the Today page. */
export function formatDayLabel(date: Date): string {
  const parts = Object.fromEntries(
    DAY_PARTS.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}
