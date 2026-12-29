---
title: A trigger from a mana source tapped by hand for a mid-resolution payment lands above the suspended item, and the answer resolves the trigger instead
discoveredBy: 15119
status: draft
confidence: high
---

**What is wrong.** While a `may-pay` choice is open, a player may tap a mana
source by hand. `tapUntap` (`convex/game.ts`) flushes that tap's triggers onto
the stack at once, above the item whose resolution is suspended.
`resumeAfterChoice` (`convex/gre/pendingChoiceResume.ts`) then calls
`resolveTopOfStack`, which resolves the trigger. The suspended item stays on
the stack until both players pass again.

**Evidence.** Reproduced by the issue #15119 review, on two shapes:

- Force Spike, its {1} paid with a hand-tapped City of Brass: already so before
  issue #15119.
- Rhystic Cave: p1 names a colour and declines, p2 taps City of Brass by hand.
  The mana ability then waits on the stack for two passes.

Paying through the Pay button (auto-tap) is right in both cases, and the game
does not hang.

**Why it was not fixed in issue #15119.** The cause is the shared trigger flush,
not that card. The direction is to hold the flush while a resolution is
suspended. The as-enters twin is
`2672-mid-resolution-land-entry-pushes-triggers-above-resolving-item.md`.
