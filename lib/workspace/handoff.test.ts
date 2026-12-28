import { describe, expect, test, vi } from "vitest";
import { copyToClipboard, HANDOFF_EVENT, handOffToUserscript } from "./handoff";

const HANDOFF = { problemId: "2305C", language: "cpp" as const, code: "int main() {}\n" };

describe("handOffToUserscript", () => {
  test("is taken when the userscript cancels the event, and carries the code as JSON", () => {
    const page = new EventTarget();
    const received: unknown[] = [];
    page.addEventListener(HANDOFF_EVENT, (event) => {
      received.push(JSON.parse((event as CustomEvent<string>).detail));
      event.preventDefault();
    });

    expect(handOffToUserscript(HANDOFF, page)).toBe(true);
    expect(received).toEqual([HANDOFF]);
  });

  test("isn't taken without the userscript", () => {
    expect(handOffToUserscript(HANDOFF, new EventTarget())).toBe(false);
  });
});

describe("copyToClipboard", () => {
  test("says whether the browser copied the code", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const writeText = vi.fn(async () => {});

      await expect(copyToClipboard("code", { writeText })).resolves.toBe(true);
      expect(writeText).toHaveBeenCalledWith("code");
      await expect(
        copyToClipboard("code", { writeText: async () => Promise.reject(new Error("denied")) }),
      ).resolves.toBe(false);
      await expect(copyToClipboard("code", undefined)).resolves.toBe(false);
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });
});
