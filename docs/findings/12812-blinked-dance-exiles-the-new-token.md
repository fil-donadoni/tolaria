---
title: A blinked Dance of Many exiles the token its new object made, too
discoveredBy: 12812
status: draft
confidence: medium
---

**What is wrong.** "When this enchantment leaves the battlefield, exile the
token" (`convex/cards/sets/drk/blue.cards.ts`, `dance-of-many-exile-token`)
finds its token by `createdBy === <the enchantment's instance id>`. A blink
keeps the instance id, so if the returned enchantment's enters ability resolves
first, the departure trigger of the OLD object finds both copies and exiles the
new one as well. CR 400.7: the returned enchantment is a new object, and the
old one's ability names only the token the old one created.

**Evidence.** Read from the code while fixing the mirror half (issue #12812:
`linkedTokenId` survived the same blink, so the new object was sacrificed when
the old token left). Not reproduced in a test.

**Why it may not deserve its own issue.** It needs a blink of Dance of Many and
the enters trigger ordered to resolve first. The same id reuse affects every
`createdBy` scan, so a fix belongs to `createdBy`, not to this card.
