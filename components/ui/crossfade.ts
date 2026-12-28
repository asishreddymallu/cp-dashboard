/*
 * Old and new states overlap rather than swap (craft rules): the outgoing one
 * fades and blurs a little as the incoming one fades in. Put both in one grid
 * cell and give each FADE plus SHOWN or GONE; only under motion-safe:.
 */
export const FADE = "motion-safe:transition-[opacity,filter]";
export const SHOWN = "opacity-100 duration-180 ease-out";
export const GONE = "opacity-0 blur-[2px] duration-150 ease-in";
