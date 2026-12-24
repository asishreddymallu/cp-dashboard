import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/page-placeholder";

export const metadata: Metadata = { title: "Contests" };

export default function ContestsPage() {
  return (
    <PagePlaceholder
      title="Contests"
      comingIn="Contest calendar and live contest mode arrive in milestone 7."
    />
  );
}
