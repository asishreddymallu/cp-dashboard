import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { allClasses, classesAround, renderHtml, textOf } from "@/test/render";
import { Sidebar } from "./sidebar";

// vi.mock is hoisted above the imports, so Sidebar gets this usePathname.
const navigation = vi.hoisted(() => ({ pathname: "/today" as string | null }));
vi.mock("next/navigation", () => ({
  usePathname: () => {
    // Null stands for a path not known yet: the hook suspends, as it does while prerendering /contests/<id>.
    if (navigation.pathname === null) throw new Promise(() => {});
    return navigation.pathname;
  },
}));

/** The sidebar's markup at `pathname`, and just its <nav>. */
function renderAt(pathname: string | null, footer: ReactNode = null) {
  navigation.pathname = pathname;
  const html = renderHtml(<Sidebar footer={footer} />);
  const nav = html.match(/<nav[\s\S]*<\/nav>/)?.[0] ?? "";
  return { html, nav };
}

/** The opening <a> tag of the nav link to `href`. */
function navLink(nav: string, href: string): string {
  return nav.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))?.[0] ?? "";
}

describe("Sidebar", () => {
  test("marks only the current page's link, with aria-current and the active style", () => {
    const { nav } = renderAt("/problems");

    expect(navLink(nav, "/problems")).toContain('aria-current="page"');
    expect(classesAround(nav, "Problems")).toEqual(
      expect.arrayContaining(["bg-surface-active", "font-medium", "text-text"]),
    );
    for (const href of ["/today", "/contests", "/analytics"]) {
      expect(navLink(nav, href)).not.toBe("");
      expect(navLink(nav, href)).not.toContain("aria-current");
    }
  });

  test("a page inside a section keeps that section's link active", () => {
    const { nav } = renderAt("/problems/1234A");

    expect(navLink(nav, "/problems")).toContain('aria-current="page"');
  });

  test("other links are muted and pick up the row hover colour", () => {
    const { nav } = renderAt("/today");

    expect(classesAround(nav, "Contests")).toEqual(
      expect.arrayContaining(["text-text-muted", "hover:bg-surface-hover", "hover:text-text"]),
    );
  });

  test("nav links change colour instantly: DESIGN.md animates only transform and opacity", () => {
    const { nav } = renderAt("/today");

    expect(allClasses(nav).filter((name) => /^(transition|duration)/.test(name))).toEqual([]);
  });

  test("the logo says Kernel and links home", () => {
    const { html } = renderAt("/analytics");

    expect(html).toMatch(/<a[^>]*href="\/today"[^>]*>[\s\S]*Kernel<\/span><\/a>/);
    expect(textOf(html)).not.toContain("CP Dashboard");
  });

  test.each([["Practice"], ["Planner"], ["Fitness and Food"], ["Money"]])("groups links under a %s label, which names their list", (section) => {
    const { nav } = renderAt("/today");

    const label = nav.match(new RegExp(`<p[^>]*id="([^"]+)"[^>]*>${section}</p>`));
    expect(label).not.toBeNull();
    expect(nav).toMatch(new RegExp(`<ul[^>]*aria-labelledby="${label?.[1]}"`));
  });

  test("Practice holds Today, Problems, Contests and Analytics; the Planner, Tasks, Courses, Exams and Settings; then Fitness and Food, and Money", () => {
    expect(textOf(renderAt("/today").nav)).toBe("PracticeTodayProblemsContestsAnalyticsPlannerTasksCoursesExamsSettingsFitness and FoodFitnessFoodMoneySpendingInvestmentsFamily loan");
  });

  test("marks Tasks on the Tasks page, and Courses while editing one", () => {
    expect(navLink(renderAt("/tasks").nav, "/tasks")).toContain('aria-current="page"');
    expect(navLink(renderAt("/courses").nav, "/courses")).toContain('aria-current="page"');
    expect(navLink(renderAt("/exams/cgpa").nav, "/exams")).toContain('aria-current="page"');
  });

  test("marks Fitness on its Split and Progress pages, and Food on its Plan", () => {
    expect(navLink(renderAt("/fitness/split").nav, "/fitness")).toContain('aria-current="page"');
    expect(navLink(renderAt("/fitness/progress").nav, "/fitness")).toContain('aria-current="page"');
    expect(navLink(renderAt("/food/plan").nav, "/food")).toContain('aria-current="page"');
    expect(navLink(renderAt("/food/plan").nav, "/fitness")).not.toContain("aria-current");
  });

  test("the section label is DESIGN.md's uppercase label, on the links' text edge", () => {
    const { nav } = renderAt("/today");

    expect(classesAround(nav, "Practice")).toEqual(
      expect.arrayContaining(["text-xs", "font-semibold", "tracking-[0.06em]", "text-text-muted", "uppercase", "px-3"]),
    );
  });

  test("shows the account footer and the Ctrl K hint as one phrase", () => {
    const { html } = renderAt("/today", <span>asishreddymallu</span>);

    expect(textOf(html)).toContain("asishreddymallu");
    expect(textOf(html)).toContain("Ctrl K command palette");
  });

  test("marks Contests on a round's contest view", () => {
    const { nav } = renderAt("/contests/2306");

    expect(navLink(nav, "/contests")).toContain('aria-current="page"');
  });

  test("shows every link unmarked while the path isn't known, so the shell can be prerendered", () => {
    const { html, nav } = renderAt(null, <span>asishreddymallu</span>);

    expect(textOf(nav)).toBe("PracticeTodayProblemsContestsAnalyticsPlannerTasksCoursesExamsSettingsFitness and FoodFitnessFoodMoneySpendingInvestmentsFamily loan");
    expect(nav).not.toContain("aria-current");
    expect(textOf(html)).toContain("asishreddymallu");
  });
});
