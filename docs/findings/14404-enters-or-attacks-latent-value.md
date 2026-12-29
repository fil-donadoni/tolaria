---
title: The Bot prices an "enters or attacks" ability at half, its entry included
discoveredBy: 14404
status: triaged
issue: 15156
confidence: high
---

**What is wrong.** "Whenever this creature enters or attacks, …" is one
`enters-or-attacks` descriptor (ADR 0182). `firesOnOwnEntry`
(`convex/gre/ai/triggerHead.ts`) reads only the `entered` head, so the whole
ability counts as a standing one: its script is priced once, at
`ABILITY_SCRIPT_DISCOUNT`. The entry, which is certain when the creature
resolves, is never priced at full worth, as "When this creature enters" is.

**Evidence.** `dslAbilityScriptValue` of Archon of Cruelty read 363 while the
card file split the line into an `entered` and an `attacks` descriptor (242 for
the entry + 121 for the attack). Written as the one ability it prints
(issue #14404) it reads 121. Sun Titan and Grave Titan already read that way.
The `latentValue` cap is 300, so a card in hand or in a graveyard loses up to
179 points.

**Shape of a fix.** Price the merged head as both of its events: the entry at
full worth while the card is latent, the attack at the standing discount, and
the attack alone once the permanent is on the battlefield. A Bot change, with
its own verification (`/bot-change`).

**Why it may not deserve its own issue.** It moves the evaluation of a class of
cards, so it needs a blade measurement; it may be a line on the next
evaluation-weights ticket.
