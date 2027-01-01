import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryManager } from "@/components/money/category-manager";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadLedger } from "@/lib/money/load";
import { categoryUse } from "@/lib/money/views";
import { createClient } from "@/lib/supabase/server";
import { deleteCategory, mergeCategories, renameCategory } from "../../money-actions";

export const metadata: Metadata = { title: "Categories · Spending" };

/** Your categories: rename one, merge a duplicate into another, or delete one with no expenses. */
export default function CategoriesPage() {
  return (
    <Suspense fallback={<CategoriesSkeleton />}>
      <Categories />
    </Suspense>
  );
}

async function Categories() {
  const ledger = await loadLedger(await createClient());
  if (!ledger.ok) {
    return (
      <Card title="Categories">
        <LoadError error={`Couldn't read your categories: ${ledger.error}`} />
      </Card>
    );
  }
  const { categories, spends } = ledger.data;
  return (
    <Card title="Categories" meta="Similar names stay apart; merge only true duplicates">
      <CategoryManager
        categories={categories}
        use={Object.fromEntries(categoryUse(spends))}
        actions={{ rename: renameCategory, merge: mergeCategories, remove: deleteCategory }}
      />
    </Card>
  );
}

function CategoriesSkeleton() {
  return (
    <Card title="Categories">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="px-5 py-3.5">
            <span className="block h-4 w-40 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
