---
title: The board a judge reads gives the front face's text only, so a modal two-faced land reads as one colour
discoveredBy: 15496
status: draft
confidence: high
---

**What is wrong.** The "Oracle text of the cards named" section prints a card's
own `oracleText` and never its `backFace`. A Pathway land reads as making one
colour although it can be played as the other, and a spell with a land on its back
reads as a spell only. A judge who trusts the board misjudges keeps, bottoms and
land drops.

**Evidence.** `convex/gre/ai/verdicts/judgeBoard.ts:85` reads
`def.oracleText`; no line of that file names `backFace`. The definition does
carry it (`backFace: { kind: "modal", … }`), and the engine offers both plays.

**Why it may not deserve its own issue.** A strong model usually remembers the
other face. It is a few lines, and worth doing with the library count finding
before the next round of judging.
