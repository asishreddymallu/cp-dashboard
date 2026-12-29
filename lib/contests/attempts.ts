/**
 * What to say beside a problem about its failed tries before the Accepted (or
 * all of them while it's unsolved): the attempts Codeforces counts as wrong,
 * then the ones that failed on test 1, which it doesn't count (they carry no
 * penalty: they usually mean the wrong file or problem was submitted).
 */
export function attemptNotes({ wrongAttempts, failedTest1 }: { wrongAttempts: number; failedTest1: number }): string[] {
  const notes: string[] = [];
  if (wrongAttempts > 0) notes.push(`${wrongAttempts} wrong`);
  if (failedTest1 > 0) notes.push(failedTest1 === 1 ? "failed test 1" : `failed test 1 \u00d7${failedTest1}`);
  return notes;
}
