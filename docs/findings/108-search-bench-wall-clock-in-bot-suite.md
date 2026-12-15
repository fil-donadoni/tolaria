---
title: searchBench.bot.test.ts asserts a wall-clock ratio inside the gated bot suite
discoveredBy: 12915
status: draft
confidence: high
---

**What is wrong.** `convex/gre/__tests__/searchBench.bot.test.ts:60` asserts
`shared.iterPerSec >= baseline.iterPerSec * 0.9` — two wall-clock throughput
measurements compared inside `test:bot`. Under load it reds: during a full
`bun run test:bot` on the owner's machine (2026-12-15, base 8e488e0d) it read
584 vs 5507 iter/s and failed; run alone it passed. A wall-clock assert
belongs in a `*.perf.test.ts` (`test:perf`, never gated, issue #3123).

**Where to look.** `convex/gre/__tests__/searchBench.bot.test.ts`;
`docs/agents/quality-gates.md` on `test:perf`.

**Next step.** Move the throughput comparison to a `*.perf.test.ts`, keeping
any deterministic assertion (`iterPerSec > 0`) in the bot test.
