---
title: "a card"-scoped graveyard redirects (Dauthi Voidwalker) also exile tokens, so they never die
discoveredBy: 10576
status: draft
confidence: medium
---

**What is wrong.** Dauthi Voidwalker reads "If a **card** would be put into an
opponent's graveyard from anywhere, exile it with a void counter on it
instead." A token is not a card (CR 111.1). Its `graveyard-bound` replacement
(`convex/cards/sets/mh2/black.cards.ts`, `dauthi-voidwalker-void-exile`) scopes
only on `event.ownerId`, so an opponent's dying creature TOKEN is exiled
instead. It never dies (no `CREATURE_DIED`, so no "dies" trigger), and it
picks up a void counter in exile until the CR 704.5d SBA removes it. Rest in
Peace's "card or token" is right to ignore the flag. Only the "card" wordings
are affected.

**Evidence.** Issue #10576 added `GraveyardBoundReplacementEvent.isToken`
(`convex/gre/replacements.ts` § `graveyardDestinationFor`) for Valgavoth,
Terror Eater's "a card you didn't control". The token case is covered in
`convex/gre/__tests__/linkedExilePlay.test.ts` ("leaves an opponent's TOKEN
alone"). Dauthi's `appliesTo` does not read the flag, and nor would any other
"a card would be put into … graveyard" replacement. The fix is one predicate
line per card (`event.isToken !== true`), plus a token test.

**Why it may not deserve its own issue.** It might fit better as a line on a
graveyard-replacement tracker, or as a sweep of every `graveyard-bound`
`appliesTo` whose Oracle says "card" without "or token".
