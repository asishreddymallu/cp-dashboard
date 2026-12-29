import { Card } from "@/components/ui/card";
import { CrossIcon } from "@/components/ui/icons";
import type { UpsolveChange } from "@/lib/upsolve/dismiss";
import { upsolveDetail } from "@/lib/upsolve/format";
import type { UpsolveLoad } from "@/lib/upsolve/load";
import { UpsolveQueue } from "./upsolve-queue";

const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";
const SKELETON_ROWS = ["w-40", "w-28", "w-48"] as const;

interface UpsolveCardProps {
  load: UpsolveLoad;
  /** The server's clock at render: how long ago each problem was tried. */
  now: number;
  dismiss: (input: { problemId: string }) => Promise<UpsolveChange>;
  restore: (input: { problemId: string }) => Promise<UpsolveChange>;
}

/** The upsolve queue on Today, worded on the server so every row's "3 days ago" uses one clock. */
export function UpsolveCard({ load, now, dismiss, restore }: UpsolveCardProps) {
  if (!load.ok) {
    return (
      <Card title="Upsolve queue" meta="Tried, not solved yet">
        <p role="alert" className="flex items-start gap-2 px-5 py-4 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {load.error}
        </p>
      </Card>
    );
  }
  const rows = load.items.map((item) => ({
    problemId: item.problemId,
    name: item.name,
    rating: item.rating,
    detail: upsolveDetail(item, now),
  }));
  return <UpsolveQueue rows={rows} dismiss={dismiss} restore={restore} />;
}

/** Holds the card's place while the queue loads (Doherty: never a blank page). */
export function UpsolveSkeleton() {
  return (
    <Card title="Upsolve queue" meta="Tried, not solved yet">
      <div aria-hidden="true" className="flex flex-col">
        {SKELETON_ROWS.map((width) => (
          <div key={width} className="flex items-center gap-3.5 border-b border-border-subtle px-5 py-4 last:border-b-0">
            <span className={`h-3.5 w-14 ${BAR}`} />
            <span className="flex flex-1 flex-col gap-2">
              <span className={`h-3.5 ${width} ${BAR}`} />
              <span className={`h-3 w-32 ${BAR}`} />
            </span>
            <span className={`h-9 w-16 ${BAR}`} />
          </div>
        ))}
      </div>
    </Card>
  );
}
