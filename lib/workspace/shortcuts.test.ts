import { describe, expect, test } from "vitest";
import { readShortcut, shortcutFor, type KeyPress } from "./shortcuts";

function press(keys: Partial<KeyPress>): KeyPress {
  return {
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    repeat: false,
    ...keys,
  };
}

describe("shortcutFor", () => {
  test.each([
    [{ ctrlKey: true, key: "Enter" }, "run-samples"],
    [{ metaKey: true, key: "Enter" }, "run-samples"],
    [{ ctrlKey: true, shiftKey: true, key: "Enter" }, "run-custom"],
    [{ ctrlKey: true, key: "s" }, "save"],
    [{ ctrlKey: true, key: "S" }, "save"],
    [{ ctrlKey: true, shiftKey: true, key: "S" }, "submit"],
    [{ metaKey: true, shiftKey: true, key: "s" }, "submit"],
    [{ altKey: true, code: "Digit1", key: "1" }, "tab-samples"],
    [{ altKey: true, code: "Digit2", key: "2" }, "tab-custom"],
    [{ altKey: true, code: "Digit3", key: "3" }, "tab-submissions"],
  ])("reads %j as %s", (keys, shortcut) => {
    expect(shortcutFor(press(keys))).toBe(shortcut);
  });

  test.each([
    { key: "Enter" },
    { ctrlKey: true, key: "Enter", defaultPrevented: true },
    { ctrlKey: true, key: "Enter", repeat: true },
    { ctrlKey: true, altKey: true, key: "Enter" },
    { ctrlKey: true, altKey: true, shiftKey: true, key: "S" },
    { shiftKey: true, key: "S" },
    { altKey: true, ctrlKey: true, code: "Digit1" },
    { altKey: true, code: "Digit4" },
  ])("leaves %j alone", (keys) => {
    expect(shortcutFor(press(keys))).toBeNull();
  });
});

describe("readShortcut", () => {
  test("reads Submit with Caps Lock on, from Shift rather than the letter's case", () => {
    expect(readShortcut(press({ ctrlKey: true, shiftKey: true, key: "s" }))).toEqual({ shortcut: "submit", repeat: false });
  });

  test("names a held-down repeat, so it can be swallowed rather than run again", () => {
    expect(readShortcut(press({ ctrlKey: true, shiftKey: true, key: "S", repeat: true }))).toEqual({
      shortcut: "submit",
      repeat: true,
    });
  });

  test("leaves a press something else has handled", () => {
    expect(readShortcut(press({ ctrlKey: true, key: "Enter", defaultPrevented: true }))).toBeNull();
  });
});
