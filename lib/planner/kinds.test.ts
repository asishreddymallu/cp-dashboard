import { describe, expect, test } from "vitest";
import { isDateWord, isKindKeyword, kindOfWord } from "./kinds";

describe("isDateWord", () => {
  test.each([["SAT"], ["sun"], ["Tues"], ["thurs"], ["tomorrow"], ["Tonight"], ["Dec"], ["sept"]])(
    "%s is a word quick add reads as a date",
    (word) => {
      expect(isDateWord(word)).toBe(true);
    },
  );

  test.each([["DS"], ["CA"], ["OS"], ["Calc"]])("%s isn't", (word) => {
    expect(isDateWord(word)).toBe(false);
  });
});

describe("kindOfWord", () => {
  test.each([
    ["assignment", "assignment"],
    ["Assignments", "assignment"],
    ["HW", "assignment"],
    ["homework", "assignment"],
    ["asgn", "assignment"],
    ["pset", "assignment"],
    ["quiz", "quiz"],
    ["quizzes", "quiz"],
    ["lab", "lab"],
    ["project", "project"],
    ["proj", "project"],
    ["exam", "exam"],
    ["midsem", "exam"],
    ["Mid-sem", "exam"],
    ["endsem", "exam"],
    ["end-sem", "exam"],
    ["test", "exam"],
    ["quiz:", "quiz"],
  ])("reads %s as %s", (word, kind) => {
    expect(kindOfWord(word)).toBe(kind);
  });

  test.each([["finish"], ["revise"], ["assign"], ["labour"], [""]])("reads %s as no kind", (word) => {
    expect(kindOfWord(word)).toBeNull();
  });
});

describe("isKindKeyword", () => {
  test("says which words quick add reads as a kind, so a short name can't be one", () => {
    expect(isKindKeyword("Lab")).toBe(true);
    expect(isKindKeyword("DS")).toBe(false);
  });
});
