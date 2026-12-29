import Link from "next/link";
import { contestEnd, contestFacts, formatStart, registerUrl, registrationNote } from "@/lib/contests/format";
import type { BannerChoice } from "@/lib/contests/load";
import { Countdown } from "./countdown";

interface ContestBannerProps {
  choice: BannerChoice;
  /** The server's clock at render (epoch ms). */
  now: number;
}

const PRIMARY =
  "inline-flex h-11 items-center rounded-button bg-accent px-5 font-semibold whitespace-nowrap text-accent-ink";
const SECONDARY =
  "inline-flex h-11 items-center rounded-button border border-border-strong px-5 font-medium whitespace-nowrap text-text hover:bg-surface-hover";

/**
 * Today's contest banner (the Today mockup): the next Codeforces round within
 * a day, with its countdown and Register on Codeforces, the page's one accent
 * button. A running round shows how long it has left and opens its contest view.
 */
export function ContestBanner({ choice, now }: ContestBannerProps) {
  const { contest } = choice;
  const upcoming = choice.kind === "next";
  const label = upcoming ? "Next contest · Codeforces" : "Running now · Codeforces";
  const meta = [
    `${formatStart(contest.startAt, now)} IST`,
    contestFacts(contest.name, contest.kind, contest.durationS),
    ...(upcoming || choice.kind === "running" ? [registrationNote(contest.registered)] : []),
  ].join(" · ");
  const target = upcoming ? contest.startAt : contestEnd(contest);

  return (
    <section
      aria-label={upcoming ? "Next contest" : "Running contest"}
      className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-accent-border bg-accent-bg px-5 py-4.5 motion-safe:animate-chip-in"
    >
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1">
        <span className="text-xs font-semibold tracking-[0.06em] text-accent uppercase">{label}</span>
        <span className="text-lg font-semibold">{contest.name}</span>
        <span className="text-text-muted">{meta}</span>
      </div>
      <div className="flex flex-col items-start gap-0.5 sm:items-end">
        <span className="text-xs text-text-muted">{upcoming ? "Starts in" : "Ends in"}</span>
        <Countdown to={target} serverNow={now} refreshAtZero className="text-[28px] leading-none font-semibold text-accent" />
      </div>
      {upcoming ? (
        <a
          href={registerUrl(contest.contestId)}
          target="_blank"
          rel="noopener noreferrer"
          className={contest.registered === true ? SECONDARY : PRIMARY}
        >
          {contest.registered === true ? "Registered: see it on Codeforces" : "Register on Codeforces"}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <Link href={`/contests/${contest.contestId}`} className={choice.kind === "yours" ? PRIMARY : SECONDARY}>
          Open contest view
        </Link>
      )}
    </section>
  );
}
