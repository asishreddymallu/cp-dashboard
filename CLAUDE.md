@AGENTS.md

# Kernel

A personal system with one user, the owner. Its first module, Practice, is a competitive-programming dashboard; then the Planner (`docs/PLANNER.md`) and Fitness and Food (`docs/FITNESS-FOOD.md`). Kernel was called CP Dashboard until 31 Dec 2026. The spec is `docs/SPEC.md`.

## Stack

- Next.js 16 (App Router, Cache Components, Partial Prefetching), React 19, TypeScript
- Tailwind CSS v4: the design tokens live in `@theme` in `app/globals.css`
- Supabase: Postgres, and GitHub login locked to the owner's account
- Vitest for unit tests
- Vercel with functions in `bom1` (Mumbai); Supabase in `ap-south-1`

## Commands

- `npm run dev`: local dev server
- `npm run build`: production build
- `npm run lint` and `npm run typecheck`
- `npm test`, or `npm run test:coverage` (80% minimum)

## Rules

- Follow `docs/DESIGN.md` for all UI: colours, type, spacing, components and motion.
- Ask before each push. Local commits are fine.

# Website craft rules (follow in every UI you build)

## Motion
- UI animations stay under 300 ms; dropdowns 150–250 ms. Exits are ~20% shorter than entrances and leave faster than they arrive.
- Ease-out for entrances, ease-in-out for things that move. Never linear. Move along arcs, not straight lines.
- Entrances start from scale 0.97 + opacity 0, never from scale 0. Popovers start at 0.95.
- Buttons: `button:active { scale: 0.97 }` with `transition: scale 150ms ease-out`.
- Origin awareness: popovers, menus and ripples grow from the trigger/click point and exit back into it.
- Stagger list rows by ~30 ms; stagger details as they settle. Never animate everything at once.
- Animate only transform and opacity, never top/left/width/height (no repaint every frame).
- Accordions: `:root { interpolate-size: allow-keywords }` so height:auto animates.
- Steppers/tabs slide in from the direction of travel instead of cross-fading.
- Wrong password/invalid field: shake (translateX 0,-10,10,-6,6,-3,0 px over 360 ms) and turn red.
- Theme switch: disable transitions while switching (`.theme-switching * { transition: none !important }`), or do an ink-wipe from the toggle.
- Tooltips: delay only the first one; once one is open, show the rest instantly.
- Flicks/drags: on release hand off to a spring that keeps the release velocity. Carousels and scroll ends rubber-band past the edge and spring back.
- Motion must be interruptible. Don't tween while the user is holding/dragging; track the pointer directly.
- No bounce on everyday UI. The more often something is used, the less it animates.
- Overlap old and new states (crossfade + slight blur) instead of hard swaps; use masks/clip-path for reveals; reuse the same layoutId for shared-element moves.
- Pulse or check-draw to confirm success. Count numbers up (odometer digits) instead of swapping.
- Respect `prefers-reduced-motion`.

## UX laws
- Doherty threshold: respond within 400 ms (show a skeleton/shimmer, never a blank page).
- Fitts's law: big, close targets; hit areas can be bigger than they look.
- Hick's law: fewer choices. Miller's law: chunk into groups of ~7.
- Jakob's law: work like the sites people already use. Postel's law: accept messy input, return clean output.
- Von Restorff: one thing looks different = the thing people notice. Use it for the main CTA only.
- Peak-end rule: invest in the best moment and the ending (success states, footer, contact).

## Polish before publish
- Fewer alignment lines: every line of text starts on a shared edge.
- Buttons stay on one line. No thin small text. Highlights must stick out.
- All shades of one colour share the same hue. Eased (multi-stop) gradients, never harsh two-stop ones.
- Tint shadows with the colour beneath them; grey shadows look dirty on colour.
- Keep the focus ring. Nothing scrolls sideways on mobile. Full screens use `svh`, not `vh`.
- Fade overlapping elements as one group. Hang quote marks outside the text edge. Slashed zeros in code.
- Not everyone sees red: pair colour with icons/words for errors and urgency.
- Video/animated assets at 24 fps or more. Meta tags + preview (OG) image on every page.
- Follow the project's design system (DESIGN.md) for colours, type and spacing.
