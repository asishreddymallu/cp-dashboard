import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";

interface PagePlaceholderProps {
  title: string;
  /** Muted line above the title. */
  meta?: ReactNode;
  /** What will live here and the spec milestone that builds it. */
  comingIn: string;
}

/** The page header plus a "not built yet" card, for pages a later milestone fills. */
export function PagePlaceholder({ title, meta, comingIn }: PagePlaceholderProps) {
  return (
    <>
      <PageHeader title={title} meta={meta} />
      <Card title="Not built yet">
        <p className="px-5 py-4 text-text-soft">{comingIn}</p>
      </Card>
    </>
  );
}
