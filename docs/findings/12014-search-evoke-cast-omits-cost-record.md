---
title: The search's evoke cast stamps no cost-payment record
discoveredBy: 12014
status: draft
confidence: medium
---

**What is wrong.** Grief was cast for its evoke cost (exile a black card from
hand) through the blade `cast` setup step, which applies the move through the
search's own applier. The spell went on the stack with `evoked: true` but
with neither `castExiledCardIds` nor `additionalSacrificeSnapshot`. The real
cast commit (`tryAutoCommitPendingCast`) stamps both for the same cast.
Inside the search tree, a pitch-evoked spell therefore resolves without the
record a live game reads ("for each card exiled with it", "the discarded
card's mana value").

**Evidence.** A probe during issue #12014 printed the stack item after
`{ kind: "cast", card: "Grief" }` with one Swamp and Dark Ritual in hand:
`castFromZone`, `evoked` and `spellsCastBefore`, with no cost record. The
`tryAutoCommitPendingCast` path in `verdictStackLowering.bot.test.ts` stamps
both fields.

**Why it may not deserve its own issue.** It is the same shape as
`2232-search-sacrifice-snapshot-still-absent.md` and
`2378-search-cast-executors-drop-notedmanaspent.md`: search executors that
drop a cast-commit field. It is probably a line on whichever issue unifies
the search and live cast commits. No shipped evoke card reads the record from
its own enter trigger today.
