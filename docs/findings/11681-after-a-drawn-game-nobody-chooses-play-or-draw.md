---
title: After a drawn game nobody chooses who plays first
discoveredBy: 11681
status: draft
confidence: high
---

**What is wrong.** CR 103.1: "If the previous game was a draw, the player who
made the choice in that game makes the choice in this game." In a best-of-three
whose last game was drawn, nobody is asked: the next game starts with the
default first seat.

**Evidence.** `recordDrawnGame` (`convex/matches.ts`) leaves
`playDrawChooserId` untouched, expecting it to still name whoever chose last.
But `chooseFirstPlayer` and `buildNextGameForMatch` (`convex/game.ts`) both
patch it to `undefined` when a game starts, so there is nothing left to keep:
`nextGameActivePlayerId` returns `undefined` and the sideboarding window offers
no choice and names no chooser.

**Why it may not deserve its own issue.** Only a drawn game inside a
best-of-three reaches it, which is rare. The fix is small: remember the chooser
across the game instead of clearing it.
