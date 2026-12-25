import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/page-placeholder";

export const metadata: Metadata = { title: "Problems" };

export default function ProblemsPage() {
  return (
    <PagePlaceholder
      title="Problems"
      comingIn="Problem browser and workspace arrive in milestones 3 and 5."
    />
  );
}
