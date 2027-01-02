---
title: printManaCost drops the generic mana of a cost stored in `generic`, so 67 card faces print too cheap
discoveredBy: 15496
status: draft
confidence: high
---

**What is wrong.** A fixed generic cost is stored in `X` by the Oracle compiler
and in `generic` by many hand-written cards. `printManaCost` reads `generic`
only beside a variable `{X}`, so a cost such as `{ generic: 2 }` prints as
nothing. The text a language-model judge reads then shows Umezawa's Jitte and
Batterskull with no cost at all, and Jace, the Mind Sculptor as `{U}{U}`.

**Evidence.** `convex/oracle/manaCost.ts`, `printManaCost`: the
`cost.generic` branch sits inside `cost.X === "X"`. Counted over
`catalogueDefinitions()` at `a43a3a3cef`, faces included: 67 costs with
`generic` and no variable X, none with both `generic` and a numeric `X`.
`normalizeManaCost` (`convex/gre/state.ts`) charges the right amount, so only
the printed text is wrong. The judge's board uses it
(`convex/gre/ai/verdicts/judgeBoard.ts`).

**Why it may not deserve its own issue.** It is one condition. But the function
is shared with the Oracle compiler's gold comparison (`convex/oracle/gold.ts`),
so the change has to be checked there. It should land before the next round of
judging.
