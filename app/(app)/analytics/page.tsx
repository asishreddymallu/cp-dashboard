import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/page-placeholder";

export const metadata: Metadata = { title: "Analytics" };

export default function AnalyticsPage() {
  return (
    <PagePlaceholder
      title="Analytics"
      comingIn="Rating graph, tag grid, histogram and heatmap arrive in milestone 4."
    />
  );
}
