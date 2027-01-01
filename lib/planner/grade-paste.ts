/*
 * Past semesters' courses pasted from a grade card (docs/PLANNER.md, Exams
 * and grades): one course a line, "CS1010 Discrete Mathematics 3 A", with
 * spaces, tabs, commas or bars between. Runs in the browser, as a preview.
 */

export interface PastedGrade {
  code: string;
  name: string;
  credits: number;
  letter: string;
}

/** The most lines a paste reads: a whole grade card, with room to spare. */
const MAX_LINES = 80;
const LINE = /^([A-Za-z]{2,4})\s?(\d{4}[A-Za-z]?)\s+(.+?)\s+(\d{1,2}(?:\.\d)?)\s+([A-Za-z]{1,2}[+-]?)$/;

/** The courses in `text`, one a line, and what couldn't be read, by line. A course named twice keeps its last line. */
export function parseGradeLines(text: string, letters: readonly string[]): { rows: PastedGrade[]; problems: string[] } {
  const known = new Set(letters);
  const rows = new Map<string, PastedGrade>();
  const problems: string[] = [];
  text
    .split(/\r?\n/)
    .slice(0, MAX_LINES)
    .forEach((raw, index) => {
      const line = raw.replace(/[\t,|;]+/g, " ").replace(/\s+/g, " ").trim();
      if (line === "") return;
      const match = LINE.exec(line);
      if (!match) {
        problems.push(`Line ${index + 1}: couldn't read a code, name, credits and grade in it.`);
        return;
      }
      const [, letters4 = "", digits = "", name = "", credits = "", letter = ""] = match;
      const grade = letter.toUpperCase();
      if (!known.has(grade)) {
        problems.push(`Line ${index + 1}: ${grade} isn't a grade on the scale.`);
        return;
      }
      const code = `${letters4}${digits}`.toUpperCase();
      rows.delete(code);
      rows.set(code, { code, name: name.slice(0, 120), credits: Number(credits), letter: grade });
    });
  return { rows: [...rows.values()], problems };
}
