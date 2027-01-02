---
title: A flickered exile source keeps its exile-and-return link
discoveredBy: 5189
status: draft
confidence: medium
---

**What is wrong.** The exile-and-return bundle is keyed to the source's
instance id, and ids persist across zone changes. An O-Ring-style source
flickered in response to its own exile trigger comes back under the same id,
so both the CR 610.3b guard (`exileUntilEventOccurred` → `sourceAlreadyLeftBattlefield`)
and the new CR 607.2a `linkedReturn` check read it as never having left. The
exile then arms a bundle the NEW object's departure returns, where CR 400.7
makes that object unrelated: an "until" exile should move nothing, and a
linked exile should stay exiled for good.

**Evidence.** `convex/gre/state.ts` `sourceAlreadyLeftBattlefield` tests
`findOnBattlefield(state, sourceId)` only; no bundle is dropped when its
source re-enters (`exileHeld` has no re-entry cleanup, unlike the
`linkExileToSource` stamp, which is dropped at the id's next battlefield entry).

**Also noticed.** Icy Prison (`convex/cards/sets/ice/blue.cards.ts`) exiles
with `includeAttachments: true`, so the creature's Auras travel with it and
return attached. Its Oracle text exiles only the creature; its Auras should
fall to the orphan-aura SBA (CR 704.5n) as with every other O-Ring-style card.

**Why it may not deserve its own issue.** Flickering a source in response to
its own enters trigger is rare; the fix (an entry-epoch on the bundle, or a
drop on re-entry) touches every bundle producer at once.
