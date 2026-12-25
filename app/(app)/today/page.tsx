import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/page-placeholder";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <PagePlaceholder
      title="Today"
      comingIn="Contests, upsolve queue and daily picks arrive in milestones 6 to 8."
    />
  );
}
