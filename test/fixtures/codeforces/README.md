# Codeforces fixtures

Real replies from the Codeforces API, recorded on 25 December 2026 by
`node scripts/record-codeforces-fixtures.mjs` and trimmed to a small sample.
Tests read them instead of calling the network.

| File | Method | Kept |
| --- | --- | --- |
| `user.status.json` | `user.status?handle=Asish_Uchiha` | 40 of 1,196 submissions: the 30 newest, plus older contest and rejected ones |
| `user.rating.json` | `user.rating?handle=Asish_Uchiha` | all 29 rating changes |
| `contest.list.json` | `contest.list?gym=false` | the first 25 of 2,185 contests, upcoming ones first |
| `problemset.problems.json` | `problemset.problems` | 147 of 11,637 problems: those from the kept submissions' contests, the first 15 and a few unrated ones |

The sample has no submission still in the queue, no gym problem and no problem
outside a contest, so the tests build those cases from these entries. The
FAILED replies the tests use are hand-written in the API's documented shape.
