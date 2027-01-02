# Tolaria

An MTG gameplay engine for study and experimentation. Rules-correct, real-time reactive, two-player.

## MTG Domain

Terms from the Magic: The Gathering Comprehensive Rules. The CR is the authority — these definitions capture how we use each term in code, not the full CR definition.

### Game Structure

**Match**:
A best-of-N contest between two **Players**, composed of one or more **Games** (CR 100.6, tournament rules). Bo1 is a Match of a single **Game**; Bo3 is won by the first **Player** to win two **Games**. The Match owns the running **Game** score, the **Sideboarding** step between **Games**, and the play/draw choice for each **Game** after the first. Every **Game** belongs to exactly one Match.
_Avoid_: Series, set (that's a card collection), session

**Game**:
A single contest within a **Match** between two **Players**, proceeding in **Turns** divided into **Phases**, ending when one **Player** wins (opponent at life ≤ 0, decked, ten or more **Poison Counters**, or concede). A **Match** may contain several Games played in sequence.
_Avoid_: session

**Player**:
A participant in a **Game**, identified by a **Player ID**. Has life total, **Zones**, and a **Mana Pool**.
_Avoid_: User (that's the authenticated human; a user controls one or two players)

**Opponent**:
The other **Player** in a **Game**.
_AKA_: Oppo

**Turn**:
One full cycle of **Phases** for the **Active Player**. Numbered sequentially from 1.
_Avoid_: Round

**Poison Counter**:
A counter that sits on a **Player** rather than on a **Permanent** or **Card Instance**. A Player who accumulates ten or more loses the **Game**. A distinct player-level resource — not the named counters carried by objects.
_Avoid_: damage, life loss (poison is its own resource and its own loss condition)

**Phase**:
A subdivision of a **Turn**. Tolaria implements 14 phases: `MULLIGAN`, `UNTAP`, `UPKEEP`, `DRAW`, `PRECOMBAT_MAIN`, `BEGINNING_OF_COMBAT`, `DECLARE_ATTACKERS`, `DECLARE_BLOCKERS`, `FIRST_STRIKE_DAMAGE`, `COMBAT_DAMAGE`, `END_OF_COMBAT`, `POSTCOMBAT_MAIN`, `END_STEP`, `CLEANUP`. The list describes one canonical **Turn**, not a guarantee of occurrence: a phase may be skipped, and a phase may occur **more than once** in the same Turn (see **Extra Phase**).
_Avoid_: Step (CR distinguishes phases and steps; we flatten both into "phase"); treating the list as an order each Turn walks exactly once

**Extra Phase**:
A **Phase** an effect adds to the **Turn** already in progress, occurring directly after a named one (CR 500.8). The added phase is a full phase — every constituent step, each with its normal **Priority** windows and turn-based actions — and once created it is independent of the effect that made it. Several added after the same phase occur most-recently-created first. Tolaria grants one kind, an extra **Combat** phase; the **Turn** number does not change, so a **Turn** may contain two combats.
_Avoid_: Extra turn (that's CR 500.7, a whole additional **Turn** — a different mechanism and a different boundary), additional combat step (it is a phase, not one step of one)
_AKA_: Additional phase, additional combat phase

**Active Player**:
The **Player** whose **Turn** it is.
_Avoid_: Current player, turn player

**Priority**:
The right to take an action. Only one **Player** has priority at a time. Both must pass consecutively for the game to advance (CR 117).
_Avoid_: Turn to act

**State-Based Actions (SBA)**:
Automatic game rules checked whenever a **Player** would receive **Priority**. Applied without using the **Stack** (CR 704). Examples: creature with toughness ≤ 0 dies, player with life ≤ 0 loses.
_Avoid_: Cleanup rules, auto-checks

### Zones

**Library**:
A **Player**'s face-down draw pile. Cards are ordered.
_Avoid_: Deck (ambiguous — see **Deck** in Tolaria Engine section)

**Hand**:
Cards a **Player** has drawn but not yet played.

**Battlefield**:
The shared zone where **Permanents** exist.
_Avoid_: Board, field, play area

**Graveyard**:
A **Player**'s discard pile. Public information, ordered.
_Avoid_: Discard pile

**Order Reader**:
A card whose text depends on where a card sits in a **Graveyard**: the top or bottom card, the top N matching cards, the cards above it. Counting, targeting or choosing graveyard cards (threshold, delirium, flashback, delve) is not reading the order. A **Player** who owns none in the game and controls none is not asked to arrange cards put into their **Graveyard** together; the batch takes a seeded random order.
_Avoid_: Graveyard-matters card (too wide)

**Exile**:
A zone for cards removed from the game. Public information.
_Avoid_: Removed from game (old terminology)

**Stack**:
The zone where **Spells** and **Abilities** wait to **Resolve**. Last-in, first-out.
_Avoid_: Queue

**Hidden Zone**:
A **Zone** whose card identities are not public: **Library**, **Hand**, and face-down cards in **Exile**. Identity in a hidden zone is governed by **Card Knowledge**.
_Avoid_: Secret zone, private zone

**Card Knowledge** (`knownTo`):
The set of **Players** who currently know the identity of a specific **Card Instance** while it sits in a **Hidden Zone**. Persists on the instance across hidden→hidden moves (e.g. drawing a card whose top-of-**Library** identity an opponent had seen). Granted by _look_ effects (to the looker) and _reveal_ effects (to all). Cleared by an uncertainty event: a **Library** shuffle (whole library), a random or owner-chosen discard (all non-owner viewers, whole hand), or the card entering a public **Zone** (which makes it universally known anyway, so the stale set is emptied). Note: a **Player** never auto-knows their own **Library** order — only cards they precisely positioned (e.g. scry) are `knownTo` them.
_Avoid_: Revealed (that's one source of knowledge, not the state), Visible

**Look** (vs **Reveal**):
_Look_ at a card → only the looking **Player** gains **Card Knowledge**. _Reveal_ a card → all **Players** gain it. Both persist until an uncertainty event clears them.

### Cards

**Permanent**:
A card or **Token** on the **Battlefield**. Has types, subtypes, and may have abilities.
_Avoid_: Board card, in-play card

**Spell**:
A card on the **Stack** that has been **Cast** but hasn't **Resolved** yet.
_Avoid_: Playing (overloaded — "cast" for spells, "play" for lands)

**Creature**:
A **Permanent** type with power and toughness that can attack and block.

**Land**:
A card type that produces **Mana**. Played (not cast) — does not use the **Stack**.

**Planeswalker**:
A **Permanent** type representing an ally with **Loyalty** rather than power/toughness. Can be dealt damage (removing loyalty) and has **Loyalty Abilities**. A **Planeswalker** with 0 loyalty is put into its owner's **Graveyard** as an **SBA** (CR 704.5i).
_Avoid_: Walker, PW (in prose)

**Loyalty Counter**:
The **Counter** type (CR 122) that measures a permanent's current loyalty — a **Planeswalker**'s normally, but any permanent holding a **Loyalty Ability** can accumulate them (see that entry). Stored in the same generic `counters` map as any other counter (key `"loyalty"`); damage removes them (CR 120.3) and **Loyalty Abilities** add/remove them. Only on a **Planeswalker** does reaching 0 put the permanent into its owner's graveyard (CR 122.1e).
_Avoid_: Loyalty point, life (a planeswalker doesn't have life)

**Starting Loyalty**:
The printed number of **Loyalty Counters** a **Planeswalker** enters the **Battlefield** with (CR 306.5b), declared as `CardDefinition.loyalty` and placed on ETB.
_Avoid_: Base loyalty, initial life

**Loyalty Ability**:
An **Activated Ability** whose cost is a signed **Loyalty** change (`+N`/`-N`/`0`, `cost.loyalty`). That signed cost is the WHOLE marker (CR 606.2) — no separate flag, and no type gate: "normally, only planeswalkers have loyalty abilities" is normally, not only, so a non-**Planeswalker** permanent granted one (a creature holding Grist, the Hunger Tide's abilities through Agatha's Soul Cauldron) has a real loyalty ability and accumulates real **Loyalty** counters on ITSELF. Sorcery-speed and once per PERMANENT per turn (CR 606.3); a `-N` cost may not take loyalty below 0 (CR 606.6). What stays planeswalker-only is the death rule: CR 704.5i puts a PLANESWALKER at 0 loyalty into its owner's graveyard, and a creature at 0 loyalty simply stays.
_Avoid_: Planeswalker ability (both narrower and broader — a planeswalker can have non-loyalty abilities, and a non-planeswalker can have a loyalty one), tick

**Shock Land**:
A dual land whose entry offers a **Land-Entry Pay-Choice**: "as it enters, you
may pay 2 life; if you don't, it enters tapped" (the RAV/GPT/DIS cycle — Steam
Vents, Godless Shrine, …). Distinguished from a **fast land** / check-land,
whose tapped-on-entry is a pure board predicate with no player decision.
_Avoid_: dual land (that's the broader family — a Shock Land is one kind of dual)

**Land-Entry Pay-Choice**:
A player decision made **as a land enters** the battlefield that determines
whether it enters tapped — "you may pay a cost; if you don't, it enters
tapped." Because a **Land** is played and never touches the **Stack**, this is
the one enters-tapped source that is not a deterministic board predicate: it
suspends land entry on a stackless **Pending Choice** rather than resolving
synchronously (ADR 0051). Paying satisfies only the land's own tapped clause —
any other tapped source (Kismet) still applies independently.

**As-Enters Choice**:
A player decision a **Replacement Effect** requires before a **Permanent**
enters the **Battlefield** (CR 614.1c / 614.12a) — the copy pick of a Clone, the
colour of Voice of All, the name of Meddling Mage, the body of Primal Clay, and
the **Land-Entry Pay-Choice** as its land-only special case. Declared as data on
`entersWith.asEnters`, never as an **Effect Script**: a replacement is a
declaration, not an effect that resolves. Owed on _every_ entry path, not only
on a cast (ADR 0100), and the owed list GROWS mid-flight — a copy's choice is
answered first, and the copied card's own as-enters choices are then discovered
and owed afresh (CR 707.6).
_Avoid_: ETB choice (an ETB **Trigger** resolves off the **Stack** after the
permanent has entered — the opposite timing)

**Staged Entry**:
A **Permanent** that has left its origin zone but has not yet entered the
**Battlefield** because its controller still owes an **As-Enters Choice**. Held
in `GameState.stagedEntries`, **off every zone**, so no **SBA** sweep and no
wire projection ever observes it mid-choice — which is what keeps a copy card
from entering as its printed 0/0 and dying (CR 704.5f) before it becomes a copy
(CR 707.5). Resumed by a single finalize once the owed list empties.
_Avoid_: pending entry, provisional entry (that is the opposite shape — the
permanent already on the battlefield with its event deferred)

**Token**:
A **Permanent** not represented by a physical card. Created by effects. Ceases to exist when it leaves the **Battlefield**.

**Attachment**:
A **Permanent** attached to another **Permanent** — an **Aura** or an **Equipment**. The umbrella term for anything that tracks a **Host**. Grants its static/triggered abilities to the Host while attached.
_Avoid_: Attached card, buff (a buff is one possible effect, not the object)

**Host**:
The **Permanent** an **Attachment** is currently attached to (the enchanted or equipped object).
_Avoid_: Target (the Host is chosen by targeting, but "host" is the ongoing relationship), parent

**Aura**:
An **Enchantment** **Attachment**. If its **Host** becomes illegal or it ends up unattached, it is put into its owner's **Graveyard** (CR 704.5m/704.5n) — with one exception, a **Bestowed Permanent**, which stays on the **Battlefield** and becomes a **Creature** instead.
_Avoid_: Enchantment (broader — not every enchantment is an Aura)

**Enchant Restriction**:
What an **Aura** may legally be attached to (CR 303.4 — "defined by its enchant keyword ability"). Two origins, and an object can carry both at once: **printed**, normalized from the card's cast-time target requirement (Control Magic's "enchant creature"), and **granted**, stamped on a single **Permanent** that _becomes_ an Aura while on the **Battlefield** ("it becomes an Aura with enchant creature"). ONE predicate resolves them, and it conjoins rather than ranks — CR 702.5c, "all of them apply … only objects or players that match all of its enchant abilities". A granted restriction may name one specific object rather than a characteristic, which no printed one can. It is **Battlefield-scoped**: it exists only while the object does (CR 400.7), so it is cleared on every departure _and_ before any entry-time legality question — an Aura leaving and re-entering keeps only its printed clause. That scoping is what makes the offered **Host** set (CR 303.4f) and the enforced one (the CR 704.5m **SBA**) agree: one predicate is not enough on its own if the two sites read it at moments where the data differs.
_Avoid_: Target requirement (that is the cast-time announcement; the enchant restriction outlives it and applies to a Permanent), enchant ability

**Bestowed Permanent**:
An enchantment creature card cast for its **Bestow** cost, which is an **Aura** for as long as it stays attached (CR 702.103). While attached it is **not a Creature**; the moment it becomes unattached it stops being an Aura and reverts to being a creature on the **Battlefield**, rather than going to the **Graveyard**. The type change is a **Continuous Effect**, recomputed at every read (ADR 0084) — never a stored rewrite of the card's types, which is reserved for copiable-value changes like **Turn Face Up** and transform.
_Avoid_: Aura (a Bestowed Permanent is one only conditionally), Enchantment Creature (that is the card; "bestowed" is how it was cast)

**Equipment**:
An **Artifact** **Attachment** (subtype Equipment) attached to a **Creature** via **Equip**. Unlike an **Aura**, when its **Host** becomes illegal it **detaches and stays on the Battlefield** unattached (CR 704.5q). **Control-independent**: it stays attached to its **Host** even if its **Controller** no longer controls that Host (CR 301.5c) — the "you control" restriction binds only at **Equip** time.
_Avoid_: Artifact (broader), Aura (different detach outcome)

**Equip**:
The sorcery-speed **Activated Ability** of an **Equipment** — "Equip {cost}: attach to target creature you control" (CR 702.6). Uses the **Stack**; its target must be a **Creature** the **Controller** controls at activation and at resolution.
_Avoid_: Attach (Attach is the underlying keyword action; Equip is the ability that performs it), cast

**Enchanted**:
Said of a **Permanent** that is the **Host** of at least one **Aura**, whoever controls that Aura. Strictly narrower than "has an **Attachment**": an **Equipment** makes its Host _equipped_, never enchanted, and a Fortification makes a **Land** _fortified_. The distinction is load-bearing wherever a card selects by it ("target permanent that isn't enchanted"), because counting attachments instead of Auras silently changes which permanents are legal.
_Avoid_: Attached (broader — covers Equipment and Fortification), equipped (a different attachment relation)

**Snow**:
A supertype (CR 205.4a) marking a **Permanent** as snow. In the Ice Age block snow is referenced only _by type_ ("a snow-covered land", "sacrifice a snow Mountain"); the `{S}` snow-mana symbol is a later (Coldsnap) addition and is **not** used by these sets, so snow needs no mana-system support here — only the supertype on the five snow-covered basics and the few cards that filter on it.
_Avoid_: Snow-covered (the printed basic-land name, not the supertype)

**Face-Down Permanent**:
A **Permanent** on the **Battlefield** whose identity is hidden from players other than its **Controller** (CR 708). Presented to everyone as a 2/2 colorless nameless **Creature** with no abilities; the real card underneath is known only to the **Controller** until it is **Turned Face Up**. The one exception to the otherwise-public **Battlefield** (Illusionary Mask).
_Avoid_: Morph, hidden card, masked creature

**Turn Face Up**:
The event that reveals a **Face-Down Permanent**'s true identity, after which it is a normal **Permanent** with its real characteristics. How it may happen depends on **why** the permanent is face down: for Illusionary Mask it happens automatically (as a replacement) the moment the creature would deal or be dealt damage or become tapped, and can never be paid for; for a **Manifested** permanent its **Controller** may choose to turn it face up by paying the real card's **Mana Cost**, as a **Special Action** (ADR 0083).
_Avoid_: Flip, unmorph, reveal

**Manifest Dread**:
Look at the top two cards of your **Library**, put one onto the **Battlefield** as a **Face-Down Permanent** and the other into your **Graveyard** (CR 701.62). A permanent that arrived this way is **Manifested**: unlike a Masked one, its **Controller** may **Turn It Face Up** for its **Mana Cost** if the card underneath is a creature card.
_Avoid_: Manifest (the plain CR 701.40 keyword action — same face-down result, no look and no graveyard half; not implemented), morph

**Inset Spell**:
A second, complete set of spell characteristics — its own name, **Mana Cost**, type line and rules text — printed in a smaller frame inset within a card's text box, defining what the object may be _while it is a spell_ (CR 716.2 / 723.2). One card, never two (CR 716.2c / 723.2c): drawing or discarding it draws or discards one card. Its existence and values are part of the object's **Copiable Values**, so a card "has" its Inset Spell even while not using it (CR 716.2a / 723.2a), and an effect asking a player to name a card accepts either name (CR 716.5 / 723.5). Two kinds exist, differing only in how the half becomes castable: an **Adventure**, cast from the card itself, and a _prepare spell_, which the card can never be cast as — a copy of it is created in **Exile** instead (CR 723.3).
_Avoid_: **Back Face** (a transforming or **Modal** second face, CR 712), split half, second face, "the other side"

**Adventure**:
The **Inset Spell** of an adventurer card (CR 716), and the cast option that uses it. Its **Controller** chooses at announcement whether they are casting the card normally or as an Adventure (CR 716.3); if as an Adventure, only the Inset Spell's characteristics are evaluated to decide whether the cast is legal — its type, its cost, its timing (CR 716.3a) — and while on the **Stack** the spell has _only_ those characteristics (CR 716.3b), so a copy of it is an Adventure too (CR 716.3c). Everywhere else, and on the stack when not cast as an Adventure, the card has only its normal characteristics (CR 716.4): an adventurer creature card in a **Graveyard** is an ordinary creature card.
_Avoid_: Adventure half, adventure mode, "the instant side"

**Adventured Card**:
A card in **Exile** because a **Spell** cast as an **Adventure** resolved: instead of going to its owner's **Graveyard**, its controller exiles it and may play it from there for as long as it remains exiled (CR 716.3d) — the same open-ended shape as a **Foretold Card**, and unlike an impulse-exiled card's one-turn window. It may not be cast as an Adventure again _under that permission_, though another effect granting a cast may still allow one. A **Countered** Adventure never resolves and so is never adventured: it goes to the graveyard like any other spell, and the creature half is gone with it.
_Avoid_: Exiled on an adventure, adventure exile, impulse-exiled card

**Split Card**:
One card printed with two castable **Halves** (CR 709.2 — drawing or discarding it draws or discards ONE card). In every zone except the **Stack** its characteristics are those of both halves **combined** (CR 709.4): two names, the summed **Mana Cost**, and every card type from either half — so Life // Death is a green and black card with mana value 3 in a **Graveyard**. The combination is DERIVED from the halves, never authored beside them (ADR 0121). A split card whose halves are **Permanent** cards sharing one type line is a **Room** (CR 709.5), and its combination is a function of which **Doors** are unlocked rather than a constant (ADR 0123).
_Avoid_: Double-faced card, **Inset Spell** (that is one card with a normal form, CR 716), "the two cards", modal card

**Split Half**:
One of the two castable objects a **Split Card** offers. A player chooses which half they are casting BEFORE the spell is put onto the **Stack** (CR 709.3), only that half is evaluated for legality (CR 709.3a), and while on the stack only its characteristics exist (CR 709.3b) — so the other half's cost, type and text are not merely unused, they do not exist. For a **Room** the halves still EXIST on the stack even so (CR 709.5b, an explicit exception to 709.3b), which is what makes a copy of a Room spell still a two-doored Room; what the copy does not get is the locked half's characteristics. There is no cast that puts the combined card onto the stack. A copy of a split spell is still a split card with both halves (CR 709.3c).
_Avoid_: Side, face, mode (a **Modal** spell is one object with chosen modes, CR 700.2), **Adventure**

**Room**:
A **Split Card** whose two **Halves** are **Permanent** cards sharing one type line (CR 709.5) — every printed one is `Enchantment — Room`. Unlike an ordinary split card, whose combination is fixed, a Room's characteristics are a function of which **Doors** are unlocked: the shared type line carries two static abilities saying the permanent does not have the name, mana cost or rules text of a locked half, and those abilities are part of its **Copiable Values**. The type line itself is shared and always present, so a Room with both doors locked is a nameless, costless, textless `Enchantment — Room` (CR 709.5a).
_Avoid_: Enchantment-split, locked split card, "the Room card" for one half (that is a **Door**)

**Door**:
One **Half** of a **Room** (CR 709.5j — "a 'door' of a Room permanent … is a half of that permanent"). The word the cards use; the rule's word is half, and the two are the same thing. A door is _unlocked_ when the permanent has the matching **Unlocked Designation** and _locked_ otherwise (CR 709.5c).
_Avoid_: Side, face, mode, room (a Room is the whole permanent, its doors are the halves)

**Unlocked Designation**:
A designation a **Room** permanent can have, one per **Door** — "left half unlocked" and "right half unlocked" (CR 709.5c). Unlike the **Monarch** and the city's blessing, which a PLAYER holds, these are held by a permanent, and they are part of its **Copiable Values**, so a copy of a half-open Room is half-open the same way. A permanent enters with the designation of the door that was cast, and with neither if neither was (CR 709.5d). A player may pay a locked door's mana cost as a **Special Action** to gain the matching designation, only in their own main phase with an empty **Stack** while they hold **Priority** (CR 709.5e).
_Avoid_: Unlock counter, door flag, room state, "opened"

**Day / Night**:
The two designations the GAME itself can have (CR 732.1): neither at the start, then exactly one of the two for the rest of the game. Unlike the **Monarch**, no player holds it. **Daybound** and nightbound (CR 702.145) set it and turn their permanents with it; a turn-based check at the start of each turn (CR 502.2) changes it from how many spells the previous turn's active player cast.
_Avoid_: Day phase, time of day, "a player's night"

**Ring-bearer**:
The designation "the Ring tempts you" gives one creature its player controls (CR 701.54a). Like an **Unlocked Designation** a permanent holds it, but it is not a **Copiable Value** (CR 701.54b), and it counts only while that player controls the creature (CR 701.54e): a new Ring-bearer, another player gaining control of it, or its leaving the battlefield ends it. The player's emblem named The Ring grants it its abilities, one more each time the Ring tempts that player, up to four (CR 701.54c).
_Avoid_: Ring holder, ring counter, "the Ring" for the creature (the Ring is the emblem)

**Modal Double-Faced Card (MDFC)**:
A card with a Magic card face on each side whose faces are independent of one another (CR 712.3), unlike a transforming card, whose back face is reached by an ability. Outside the **Battlefield** and the **Stack** it has ONLY its front face's characteristics (CR 712.6a), so in a **Hand**, **Graveyard** or **Library** it is simply its front face — Sink into Stupor is a blue instant card with mana value 3, and no **Land** tutor can find its back face. Which face is up is decided by the player before the object exists: at announcement when casting (CR 712.8b) or before the permanent enters when playing it as a land (CR 712.9). Modelled as the flat front-face definition plus a registered **Back Face** twin (ADR 0122).
_Avoid_: Transforming card, **Split Card** (that is one object with combined characteristics in every zone, CR 709.4), flip card, "double-sided card"

**Back Face**:
The second card face of a double-faced card or a meld card, and the characteristics a **Permanent** has while that face is up (CR 712.6e). Three kinds, differing in the door: a _nonmodal_ back face is turned up by transforming, or by an effect that casts or puts the card onto the battlefield transformed (CR 712.2 / 712.8a); a _modal_ back face is turned up by the player's own choice while playing the card (CR 712.8b / 712.9) and never flips; a _meld_ back face is half of a pair's combined back face, turns up only as a **Melded Permanent** (CR 713.1b), and can never be transformed — an instruction to do so is ignored (CR 713.1c). A card put onto the battlefield from anywhere but the stack enters front face up (CR 712.11; a meld card, CR 713.5b), and a **Modal Double-Faced Card** whose front face is not a permanent card does not enter at all — it stays where it is (CR 712.11b).
_Avoid_: **Inset Spell** (one card with a normal form, CR 716), **Split Half**, "the other side", reverse

**Melded Permanent**:
ONE **Permanent** represented by TWO cards — the two cards of a meld pair put onto the **Battlefield** with their back faces up and combined (CR 701.42a). It has only the combined back face's characteristics, and its mana value is the sum of its front faces' (CR 713.5c). When it leaves, one permanent leaves and two cards arrive, each in its own owner's zone (CR 713.8): a "whenever a creature dies" ability triggers once, a "whenever a card is put into a graveyard" ability twice, and an effect that finds the new object finds both cards and acts on each (CR 713.8c). Only two cards of one pair can meld — never a token copy (CR 701.42b). Modelled as one instance that remembers both cards (ADR 0161).
_Avoid_: Combined permanent, meld result, "the big Urza", two permanents

**Special Action**:
Something a **Player** may do without using the **Stack** and without passing **Priority** (CR 116.2) — it cannot be responded to. Taken while they have priority. Playing a **Land** is one; so are summoning a companion, turning a **Manifested** permanent face up, **Foretell** and **Suspend**. Each carries its own timing window, and they differ: companion needs a main phase with an empty stack, foretell only needs priority during its player's own turn.
_Avoid_: Activated Ability (uses the Stack), free action

**Granted Special Action**:
_Planned, not built as of 2026-11-07 (ADR 0135 is accepted; no `grantSpecialAction` exists in `convex/`)._ A **Special Action** that a resolving spell or ability hands to its controller for a duration rather than one printed as a rule (CR 116.2c): "until end of turn, you may pay {1} any time you could cast an instant; if you do, prevent the next 1 damage…" (Guardian Angel). Taken at any **Priority**, repeatable, each use paying its cost and running the granted body against the objects fixed when the grant resolved. In an **Effect Script** it is written inline, like a **Delayed Triggered Ability** — but a player's choice fires it, not an event. It lapses only when its duration ends, not when those objects are gone.
_Avoid_: Floating ability, emblem, standing mayPay

### Abilities

**Activated Ability**:
An ability with a cost and effect, written as "cost: effect". Uses the **Stack** unless it's a **Mana Ability**.
_Avoid_: Action, skill

**Triggered Ability**:
An ability that fires automatically when a condition is met ("when/whenever/at"). Uses the **Stack**.
_Avoid_: Event handler, listener

**Trigger Descriptor**:
The data form of a **Triggered Ability**: a **Trigger Head**, an optional condition, and the body, with no function deciding when it fires. It is what a **Card Definition** carries — authored by hand or emitted by the **Oracle Compiler**, the same form either way — and the engine derives the firing test from it.
_Avoid_: Compiled trigger (provenance, not form), trigger config, trigger spec

**Trigger Head**:
The part of a **Trigger Descriptor** that says which events fire it: the kind of event ("enters", "dies", "attacks", "at the beginning of upkeep"), whose object or step it watches relative to the source, and any filter on that object. It is the "when/whenever/at" clause of the Oracle line, as data.
_Avoid_: Trigger condition (that is the "if" clause, CR 603.4), event matcher, listener

**Delayed Triggered Ability**:
A **Triggered Ability** created during the resolution of a spell or ability rather than printed on a permanent — "at the beginning of the next end step, destroy it" (CR 603.7). It waits for its timing condition, fires once, then ceases to exist — unless it states a duration ("Whenever a creature enters this turn, …", CR 603.7b): then it fires on every such event until the duration ends. In an **Effect Script** it is written inline: the scheduling **Op** carries the delayed body (itself an Effect Script) and its **Captures**, so the whole card reads like its oracle text.
_Avoid_: Scheduled effect, deferred callback, timer

**Cast Trigger**:
A **Triggered Ability** whose condition is "when you **Cast** this spell" — it fires from the **Stack** as the spell is announced, not from the **Battlefield**. Because ordinary trigger collection scans only battlefield (and just-left) sources, cast triggers are gathered by a dedicated pass at cast time and placed on the **Stack** _above_ the spell, so they resolve before it. **Storm** was the first cast trigger.
_Avoid_: On-cast hook, cast listener

**Cast Permission**:
A **Static Ability** on a battlefield permanent that lets a player **Cast** a whole CLASS of cards from hand on terms the sentence states — without paying their mana costs, and/or as though they had flash (CR 601.3 "a rule or effect allows that player to cast it", CR 118.9 for the cost half). Aluren is the archetype; Vedalken Orrery and Dracogenesis are the two halves alone. The grant-polarity sibling of a cast RESTRICTION, and read the same way: a declarative card filter plus two independent booleans, evaluated at cast time, never materialised onto the permitted card. Its `id` is DERIVED from the clause rather than named after the card (ADR 0119) — the engine deduplicates permissions on that id across both battlefields, so the id identifies the offered cast OPTION, and two cards printing one sentence must offer one option.
_Avoid_: Cast grant, free-cast static (the free half is only one of the two terms, and a permission may grant neither the cost nor the timing half exclusively)

**Cast-Copy**:
The shared mechanism behind every **Keyword** that copies its own spell as that spell is announced — **Storm** (CR 702.40), **Replicate** (CR 702.56) and **Conspire** (CR 702.78), with other cardinality variants to follow. The mechanism is one thing and the keywords differ only in the **Cast-Copy Count**: the **Cast Trigger** carries a detached **snapshot** of the spell plus a remaining-copies number, and pays out one **Spell Copy** at a time, each offered an optional **Copy-Retarget**. Because the snapshot is detached, the copies are still created when the original spell has already left the **Stack** (countered in response). Naming follows the mechanic, never the keyword that happened to arrive first.
_Avoid_: Storm machinery, spell duplication (a **Spell Copy** made at **Resolution** by a copy effect, CR 706, is a different thing — cast-copies are decided and paid for at cast time)

**Cast-Copy Count**:
The number of **Spell Copy** items a **Cast-Copy** keyword produces, fixed as the spell is **Announced** and stored on the **Cast Trigger**. Each keyword supplies it differently — **Storm** from **Spells Cast This Turn**, **Replicate** from the number of times its **Additional Cost Keyword** cost was paid — and that difference is the _whole_ of what distinguishes them.
_Avoid_: Storm count (that names one keyword's source, and the counter itself is **Spells Cast This Turn**)

**Storm**:
A **Keyword** ability (CR 702.40) that is a **Cast Trigger**: "when you cast this spell, copy it for each other spell cast before it this turn; you may choose new targets for the copies." Its **Cast-Copy Count** is the value of **Spells Cast This Turn** captured at the moment the spell is cast — a later spell cast before the trigger resolves does not count.
_Avoid_: Storm count (for the counter — that is **Spells Cast This Turn**)

**Replicate**:
A **Keyword** ability (CR 702.56) that pairs an **Additional Cost Keyword** cost payable any number of times with a **Cast Trigger**: its **Cast-Copy Count** is the number of times that cost was paid. It is a member of the additional-cost family that is repeatable but never **Kicked** — the payment count buys copies rather than a bigger effect, so a merely-replicated spell must not answer to "counter target spell if it was kicked".
_Avoid_: Multikicker (that names the repeatable cost alone, not the copies it buys)

**Static Ability**:
An ability that applies continuously while the **Permanent** is in the appropriate **Zone**. Does not use the **Stack**.
_Avoid_: Passive ability, aura effect

**Linked Abilities**:
Two abilities printed on the same object where one acts and the other refers back to what that action produced — "exile one or more cards" paired with "cards **exiled with** this", or "choose a colour" paired with "the chosen colour" (CR 607). The second ability sees **only** what the first one did: cards a different object exiled, or a colour chosen by another effect, are not in its set. The link is to the **Object**, not to the card, so a **Permanent** that leaves the **Battlefield** and returns is a new object whose linked set is empty — what its previous incarnation exiled is no longer "exiled with" it (CR 400.7). A linked set is a set, not an ordered pile: an effect that must pick one member of a multi-card set has no defined order to fall back on.
_Avoid_: Remembered cards, associated cards, its exile pile

**Ability-Copy Grant**:
A **Continuous Effect** whose granted abilities are read off OTHER cards' own ability lists rather than from a template on the granting card — Agatha's Soul Cauldron's "creatures you control with +1/+1 counters on them have all activated abilities of all creature cards exiled with this" (CR 113.1, 607.2a). Two independent halves: the RECIPIENTS (whom the grant applies to) and the ABILITY SOURCE (whose abilities are granted), and either half may read live state. The engine records which half a granted row came from as the row's **Grant Origin**; the set itself is re-read at every **Layer** derivation, so a **Linked Abilities** pile that changes at instant speed is followed without the grant being re-**Timestamp**ed.
_Avoid_: ability stealing (that is a control change), copying a creature (that is CR 706 and copies the whole object), granting an ability (the ordinary lord-style case, whose template lives on the granting card)

**Grant Origin**:
Which list on a granting card's definition holds a granted **Activated Ability**'s template — the card's `grantTemplates[]` (the lord-style default, deliberately kept off its own ability list so the source exposes no native copy) or its own `activatedAbilities[]` (an **Ability-Copy Grant**). Carried explicitly on the grant and on the **Stack** item it becomes, never inferred: falling back from one list to the other would turn a template that has gone missing into an ability that resolves by accident.
_Avoid_: grant source (that names the granting card, not the list)

**Mana Ability**:
An **Activated Ability** that produces **Mana** and has no target. Resolves immediately — does not use the **Stack** (CR 605.3a).
_Avoid_: Tap for mana

**Hand-Activated Ability**:
An **Activated Ability** that functions only while its card is in its owner's **Hand**, because a leg of its cost moves that card out of the hand (CR 113.6m — an ability whose cost moves the object out of a particular zone functions only in that zone; CR 113.6j says the same from the other side, since a cost that discards the card cannot be paid on the battlefield). The card is not a **Permanent** and never was: it is announced from the hand, its cost discards it, and the ability resolves from the **Stack** with its source already in the graveyard. **Cycling** and **Channel (ability word)** are the two families; the engine treats them as one seam (an `activateFromHand` flag), so an affordance or a **Move** built for either serves both.
_Avoid_: Cycling (that is one instance of the family), hand ability, cast from hand (that names casting a spell)

**Channel (ability word)**:
An **Ability Word** (CR 702 preamble — italic, no rules meaning) introduced in Kamigawa: it labels a **Hand-Activated Ability** whose cost is mana plus discarding the card, and whose effect is unrelated to what the card does on the **Battlefield** — a second, cheaper use for a card you don't want to play. It grants nothing by itself; every Channel ability is an ordinary activated ability and the word is decoration. The Kamigawa: Neon Dynasty legendary lands each pair a **Mana Ability** with a Channel ability, so one card is either a land or a spell-like effect, never both.
_Avoid_: Channel (the Alpha sorcery of that name is a different card — always qualify the mechanic as "Channel (ability word)"), cycling (that draws a card; Channel's effect is arbitrary), alternative cost (Channel costs are activation costs, not a replacement for a **Cast** cost)

**Keyword**:
A shorthand for a defined ability (flying, haste, first strike, etc.). Read off a **Card Instance** as an **Effective Characteristic**, never as printed text alone — a keyword may be granted or removed by a **Continuous Effect**.

**Continuous Effect**:
An effect that applies over a span of time rather than at a single moment (CR 611) — from a **Static Ability**, or generated for a duration by a resolved **Spell** or ability ("until end of turn"), or carried by a **Counter**. The CR splits them in two, and the engine follows that split: a **Characteristic-Changing** effect (CR 613 — power/toughness, color, types, subtypes, abilities, control) is ordered by the **Layer** system; a **Rules-Modifying** effect (CR 611.3 — attack and block restrictions, cost modifiers, cast timing locks, hand size, untap restrictions) changes no characteristic, never enters the layer system, and is ordered by **Timestamp** alone.
_Avoid_: Static effect (that names only the _source shape_, not the duration-based or counter-borne cases), passive effect, buff

**Layer**:
One of the seven ordered stages a **Characteristic-Changing** **Continuous Effect** is applied in (CR 613.1): 1 copy, 2 control, 3 text, 4 type, 5 color, 6 ability, 7 power/toughness. Every effect is applied in its layer regardless of when it started, so a later effect in an earlier layer still applies first. A characteristic is not stored and mutated — it is recomputed from the base object plus every applicable effect each time it is read.
_Avoid_: Pass, stage, priority (that's the **Priority** turn-order term)

**Timestamp**:
The moment a **Continuous Effect** started, and the tiebreak that orders two effects inside one **Layer** (CR 613.7) — later wins, so a **Keyword** granted after a "loses all abilities" effect comes back. A single monotonic sequence covers grants and removals alike, which is what makes them interleave correctly. Dependency (CR 613.8 — an effect applying out of timestamp order because another changes what it does) is a **Documented Divergence**, not implemented (issue #2068).
_Avoid_: Sequence number, order, priority

**Continuous Effects Registry**:
The single list of every active **Characteristic-Changing** **Continuous Effect** in a game, each entry carrying its **Layer**, **Timestamp**, and expiry. It is the sole source of truth for **Effective Characteristics**: the engine reads no materialised per-**Card Instance** copy of a granted keyword or buff. One list because the CR draws no distinction between an effect from a **Permanent** on the battlefield and one left behind by a resolved **Spell** — both are simply continuous effects with a timestamp (ADR 0082).
_Avoid_: Static effect table, buff list, modifier stack

**Effective Characteristic**:
A characteristic's value _after_ every applicable **Continuous Effect** has been applied in **Layer** and **Timestamp** order — as opposed to its printed or base value. Always derived at read time. What crosses to the client is a snapshot of the derived value, computed when the state is projected; the client never re-derives it and never holds authority over it.
_Avoid_: Current value, actual value, computed stat

**Card Type Set**:
A **Layer** 4 **Continuous Effect** that _replaces_ an object's card types rather than adding to them (CR 205.1a) — "it's an enchantment". Distinguished from a type _add_, which an effect signals by saying the object becomes the new type "in addition to its other types" (CR 205.1b); only the add leaves the prior types standing. An object with the instant or sorcery card type keeps it either way. Setting a type also drops every **Correlated Subtype** the object no longer has a type for.
_Avoid_: Type change, type override, becomes-a

**Correlated Subtype**:
A subtype belonging to one card type's subtype set — creature, land, artifact, enchantment, planeswalker, spell or battle types (CR 205.3). A subtype is only meaningful while the object has its type: when a **Card Type Set** removes that type, the subtype goes too, unless a type the object still has also claims it (CR 205.1a). The engine classifies a subtype by listing the closed non-creature sets the CR enumerates and treating everything else as a creature type, since only the creature set grows.
_Avoid_: Subtype class, tribe, type line tail

**Cumulative Upkeep**:
A **Keyword** ability (CR 702.24) on a **Permanent**: at the beginning of its **Controller**'s upkeep an **Age Counter** is put on it, then the controller _may_ pay the cumulative upkeep cost once for each age counter on it; declining — or being unable to pay — sacrifices it. The cost therefore grows by one increment each turn the **Permanent** survives. In the Ice Age era the cost is mana, life, or a sacrifice.
_Avoid_: Maintenance cost (the obsolete pre-keyword wording)

**Age Counter**:
The counter **Cumulative Upkeep** accrues on a **Permanent** — one added each upkeep — whose running total is the multiplier on that turn's cumulative upkeep cost. A plain named counter, not a player resource like a **Poison Counter**.
_Avoid_: Upkeep counter, age token

**Delve**:
A **Keyword** ability (CR 702.66) on a **Spell**: while paying its cost, its controller may exile any number of cards from their graveyard, each paying for {1} of the spell's generic cost. A chosen, variable payment made during casting — not a reduction of the printed cost, so the spell's **Mana Value** is unchanged. Colored pips are never delved. One of the **payWith** cast-cost family (the chosen-resource variant); contrast the passive **cost reduction** variant (a spell costing less "for each X"), which is applied automatically before payment.
_Avoid_: Cost reduction (delve pays pips, it does not lower the cost)

**Fading**:
A **Keyword** ability (CR 702.32) on a **Permanent** that enters with a set number of **Fade Counters**: at the beginning of its **Controller**'s upkeep, remove a fade counter from it; if it cannot (none remain), sacrifice it. A fading permanent therefore survives one upkeep longer than a **Vanishing** one of the same number, because the sacrifice waits for the turn it finds _no_ counter to remove rather than the turn it removes the last. Fade counters are an ordinary resource: an ability elsewhere on the card may spend them faster (Parallax Wave, Parallax Tide), hastening the sacrifice.
_Avoid_: Fade-out, decay

**Fade Counter**:
The named counter **Fading** places on a **Permanent** at entry and removes one-per-upkeep. A plain object counter, not a player resource like a **Poison Counter**.

**Vanishing**:
A **Keyword** ability (CR 702.63) on a **Permanent** that enters with a set number of **Time Counters**: at the beginning of its **Controller**'s upkeep, remove a time counter; and, as a _separate_ triggered ability, when the last time counter is removed — by upkeep or any other means — sacrifice it. The split into two abilities is what distinguishes it from **Fading**: the sacrifice keys off the removal that empties the permanent, so it dies the turn its final counter leaves, one upkeep sooner than fading.
_Avoid_: Time-out, fading (they are distinct keywords)

**Time Counter**:
The named counter **Vanishing** places on a **Permanent**; its removal to zero is the trigger condition for the vanishing sacrifice. A plain object counter, not a player resource like a **Poison Counter**.

**Rebound**:
A **Keyword** ability (CR 702.88) on an instant or sorcery: if the spell was **Cast** from its owner's hand it is exiled as it **Resolves** (instead of going to the graveyard), creating a **Delayed Triggered Ability** — "at the beginning of your next upkeep, you may cast this card from exile without paying its mana cost." The recast is optional; declining leaves the card in exile permanently (never the graveyard, CR 702.88c). Only the hand-cast rebounds — the exile recast is not from hand, so it resolves to the graveyard with no second rebound (CR 702.88a). The upkeep cast window reuses the **Madness** reflexive Cast/Decline shape.
_Avoid_: Flashback (that recasts from the graveyard, rebound from exile), buyback, recur

**Foretell**:
A **Keyword** ability (CR 702.143) that functions while the card is in its owner's hand: at any priority **during their own turn** — not only at sorcery timing — that player may pay {2} and exile the card face down, as a **Special Action** (CR 116.2h, so it uses no **Stack** and cannot be responded to). The card becomes a **Foretold Card**. Unlike **Madness** and **Rebound**, whose exile cast windows are opened by a triggered ability and are single-shot, foretell's permission is open-ended: it lasts as long as the card remains exiled.
_Avoid_: Suspend (that exiles with time counters and casts itself), morph, "flashback from exile"

**Foretold Card**:
A card in exile as a result of the **Foretell** special action: face down (a **Hidden Zone** exception inside the otherwise public **Exile**), lookable by its owner alone, castable by them for its **Foretell Cost** — but only once the turn it was foretold has _ended_. Any later turn qualifies, including an opponent's, so a foretold instant is a live response held outside the hand; the card's own type then governs timing as usual. A foretold card that is never cast simply stays exiled. All foretold cards are revealed to everyone when the game ends (CR 702.143f).
_Avoid_: Impulse-exiled card (face **up** in exile — CR 406.3's default, since no impulse oracle text says otherwise; what distinguishes it is its one-turn play window, not secrecy), suspended card

**Foretell Cost**:
The alternative cost (CR 601.2b) a **Foretold Card** may be cast for instead of its **Mana Cost**. Distinct from the {2} paid to foretell, which is a cost of the **Special Action**, not of the spell. A foretold card may also be cast for its normal cost by any other means — it stays "foretold" either way (CR 702.143c).
_Avoid_: Foretell tax, alternate cost (the CR term is _alternative_)

**Suspend**:
A **Keyword** ability (CR 702.62) that is three abilities. From the hand: if its owner could begin to **Cast** the card from their hand right now (its own timing, every cast prohibition — CR 702.62c — but nothing about paying, so a card with no **Mana Cost** qualifies), they may pay its suspend cost and exile it face up with N time counters, as a **Special Action** (CR 116.2f). From exile: at the beginning of its owner's upkeep, if it is a **Suspended Card**, a time counter is removed; when the last one is removed — by that upkeep or by any other effect — its owner may play it without paying its mana cost, during that trigger's resolution, or it stays exiled. A creature spell cast this way gains haste until its caster loses control of the spell or the permanent it becomes.
_Avoid_: Foretell (face down, cast for a cost on a later turn), plot, vanishing (time counters on a permanent)

**Suspended Card**:
A card in **Exile** that has **Suspend** and at least one time counter (CR 702.62b). Derived, never stored: the same card with no time counter left is just an exiled card. Public — exiled face up by a special action both players saw.
_Avoid_: Foretold card, plotted card

**Miracle**:
A **Keyword** ability (CR 702.94) functioning while the card is in its owner's hand: as its owner draws it, if it is the first card they have drawn that **Turn**, they may reveal it — a **Private Choice** raised at the draw itself, never a later trigger, so the decision is made without seeing any card drawn after it. Revealing it fires a linked (CR 603.11) **Triggered Ability** whose resolution offers a **Cast** for the **Miracle Cost**, from the hand, ignoring the card's own timing restrictions (CR 608.2g) — which is what lets a revealed sorcery be cast on an opponent's turn. Not a **Draw Replacement**: the draw happens normally and the card reaches the hand.
_Avoid_: Draw trigger, draw replacement, flash

**Miracle Cost**:
The alternative cost (CR 601.2b) a card revealed for **Miracle** may be **Cast** for instead of its **Mana Cost**. Payable only during the resolution of that one linked **Triggered Ability**; the window does not survive it, and a card that was revealed but not cast is an ordinary card in hand.
_Avoid_: Miracle trigger, alternate cost (the CR term is _alternative_)

**Cast Provenance**:
The **Zone** a **Spell** was **Cast** from, remembered on the spell itself so its own effect can read it at **Resolution** ("if this spell was cast from exile"). A single fact with one authority, not a family of per-mechanism flags. Distinct from having been **Foretold**: a foretold card cast for its normal cost is still foretold, and a card cast from exile under an unrelated permission was never foretold. The **Permanent** the spell becomes answers for it too, with the **Player** who cast it: "if it was cast" asks only for a cast, "if you cast it from your hand" for whose and from where. A permanent put onto the battlefield, a token and a copy made on the **Stack** have none.
_Avoid_: Cast source, origin zone

**Blink** (a.k.a. **Flicker**):
An effect that exiles a **Permanent** and returns it to the **Battlefield** as a brand-new object — summoning sickness reset, counters and attachments lost, enters-the-battlefield triggers refired. **Blink** returns it _immediately_, in the same **Resolve** (Ephemerate, Cloudshift); **Flicker** returns it _later_, via a **Delayed Triggered Ability** at a set timing (next end step — Liberate, Flickerwisp). Same exile-then-return shape over different return timing; contrast **Bounce** (return to hand) and reanimation (graveyard→battlefield).
_Avoid_: Bounce, reanimate, phase out

**Text Change**:
A continuous effect that rewrites a word in a card's text — a basic land type (Magical Hack) or a color word (Sleight of Mind) — lasting indefinitely until the object changes **Zone** (CR 612). Because the engine has no runtime text, a text change is modelled as a **Word Substitution** applied to structured data, not to prose.
_Avoid_: Text edit, rename

**Word Substitution**:
The mechanism implementing a **Text Change**: a `{ kind, from, to }` entry carried on a **Card Instance** (`textChanges`) that the engine applies at read time to every structured field carrying that word (land subtype, landwalk keyword, `protection from <color>`, color-based **Target** requirements). The set of word-bearing fields is enforced so a new consumer cannot be silently missed.
_Avoid_: Find-and-replace, text rewrite

**Domain (ability word)**:
An **Ability Word** (CR 702 preamble — italic, no rules meaning) introduced in Invasion: the scalar "number of basic land types among lands a **Player** controls", ranging 0–5 (Plains, Island, Swamp, Mountain, Forest — counted by land _subtype_, so one dual land can contribute several). A card's effect scales with it (Tribal Flames deals that much damage; Kavu Scout gets +1/+0 for each). In code it is one value: `getDomain(player)`, exposed to **Effect Scripts** as the `{ domain: { of } }` value member.
_Avoid_: "the domain" (the knowledge area / this glossary's subject — a homonym; always qualify the mechanic as "Domain (ability word)"), landfall, basic land count

**Cost Leg**:
One component of a composite cost, in one of four kinds: a **mana** leg, a **permanent** leg (return or sacrifice N permanents matching a filter), a **life** leg, or a **hand** leg (exile or discard cards from hand). A cost is a set of legs, all of which must be paid; the kinds compose freely. The same leg vocabulary describes an **Alternative Cost** (which _replaces_ a **Spell**'s mana cost, CR 118.9 — evoke, dash, flashback, madness) and a **Kicker** cost (which is _added on top of_ it, CR 601.2f / 702.33a). That distinction is about whether the cost replaces or adds, never about what the legs are — which is why one `CostLegs` type serves both (ADR 0079).
_Avoid_: Cost component, sub-cost, additional cost (that names the add-on _relationship_, not a leg)

**Self Cost Reduction**:
A CR 601.2f cost reduction an object declares on **itself** — "this spell costs {1} less to cast for each artifact you control", "this ability costs {1} less to activate for each legendary creature you control" — as opposed to a **Cost Modifier** carried by some other **Permanent** on the **Battlefield**. The distinction is not stylistic: the reducing object is not on the battlefield when the reduction must be computed (a **Spell** is still being **Announced**; a **Hand-Activated Ability**'s source is in the **Hand**), so no battlefield scan can discover it and it must be read off the announced object itself. Both kinds resolve to a generic-mana amount through one shared resolver and are applied at one shared site, so they can never disagree about the floor or about which pips a reduction may touch.
_Avoid_: Cost modifier (that names the other-permanent kind), discount, affinity (one card's flavour of the count-driven amount)

**Kicker Payment**:
The record of which of a **Spell**'s kickers were paid as it was **Announced**, and how many times each — a map from kicker id to a count, snapshotted on the **Stack** item at cast commit and read at **Resolution**. A card may offer several kickers payable independently ("Kicker {A} and/or {B}" — the Planeshift Battlemages), so a single total cannot answer "was it kicked with its {2}{U} kicker"; the total remains available as the sum. A per-kicker count (rather than a boolean) is what lets Multikicker (CR 702.33e) be a property of one kicker rather than of the card.
_Avoid_: Kicker count (that is the derived _total_, not the record), kicked flag

**Additional Cost Keyword**:
A **Keyword** whose cost half is "you may pay an additional [cost] as you cast this spell" — **Kicker** (CR 702.33a) and **Offspring** (CR 702.175a) word it identically, and Sticker kicker (CR 702.33h) is defined as meaning Kicker. They share one set of **Cost Legs**, one announcement, and one payment path, and are told apart only by which keyword an entry declares. That identity is load-bearing rather than cosmetic: **Kicked** is defined over kicker costs alone, so a spell whose offspring cost was paid was never kicked, and each keyword carries its own separately **Linked** abilities (CR 607).
_Avoid_: Kicker (that is one member, not the family), optional cost

**Kicked**:
A property of a **Spell** whose controller declared the intention to pay any of its **Kicker** costs, and _only_ a kicker cost (CR 702.33d). Paying a different **Additional Cost Keyword**'s cost does not make a spell kicked. The question is asked by cards other than the one that was kicked ("counter target spell if it was kicked"), so it is a public property of the spell, not a private note.
_Avoid_: Paid an additional cost (broader), kicker count (that is how many times)

**Pile**:
One of the two subsets a **Player** separates a set of objects into (all their nontoken lands, the top five cards of a **Library**, all creatures a player controls), after which _another_ player chooses one pile; an effect then applies asymmetrically to the chosen vs. unchosen pile (Fact or Fiction, Do or Die, Bend or Break). The divide-then-choose interaction is a two-step **Pending Choice** with distinct divider and chooser players.
_Avoid_: Group, stack (that's the **Stack**), heap, partition (informal only)

**Replacement Effect**:
A continuous effect that watches for an event about to happen and swaps it for a different one before it occurs ("if… would…, instead…", CR 614) — never using the **Stack**. It modifies the event, it does not respond to it (that is a **Triggered Ability**). When several apply to one event the affected **Player** chooses the order (CR 616.1).
_Avoid_: Interrupt, trigger (a replacement fires _before_ the event, a trigger _after_)

**Draw Replacement**:
A **Replacement Effect** on the draw event (CR 614, 121.x): "if a **Player** would draw, instead …". Its condition is a predicate over the draw — who is drawing, whether it is the turn-based **Draw Step** draw, and how many draws that player has already made this **Turn** (so "each opponent", "the first card drawn this turn", "in each of their draw steps" are all expressible). Its outcome may change the number drawn (draw N → N+1), redirect the draw to another effect (make a Treasure instead), or skip it. Distinct from a **Draw Cap**, which no replacement can get around, from **Miracle** (which does not replace the draw — the card is still drawn, then a trigger offers a cast window) and from a plain "when you draw" **Triggered Ability**.
_Avoid_: Draw trigger, draw hook

**Draw Cap**:
A "can't" effect on how many cards a **Player** draws each **Turn** (CR 121.2b): "each player can't draw more than one card each turn". Not a **Replacement Effect** (CR 614.17): it is asked first, and a **Draw Replacement** never applies to a draw it forbids. Cards drawn before its source entered count; a replaced draw does not. It also takes away the choice to draw: an optional draw that could not happen in full is never offered.
_Avoid_: Draw lock, draw prevention

**Saga**:
An enchantment subtype (CR 715) whose **Permanent** advances through numbered **Chapter Abilities**, tracked by **Lore Counters**, and sacrifices itself once past its **Final Chapter**. Saga-ness is the _subtype_, never "has chapter abilities" — CR 715.2d explicitly contemplates a Saga with none. A card may carry the Saga subtype alongside other types and subtypes: Urza's Saga is `Enchantment Land — Urza's` + `Saga`, two subtypes, one of them a land type.
_Avoid_: Chapter enchantment, story enchantment, quest

**Lore Counter**:
The **Counter** a **Saga** uses to track its progress (CR 715.3). The first arrives via the Saga's own intrinsic ability "this Saga enters with a lore counter on it" — a **Replacement Effect** (CR 715.3a, 614.1c), so a Saga stripped of its abilities enters with none. Thereafter one is placed as its **Controller**'s precombat main phase begins, on each Saga they control _that has at least one_ **Chapter Ability** — a turn-based action that does not use the **Stack**. Placing one is what fires a chapter ability. (Printed Saga reminder text still says "after your draw step"; that wording predates Dominaria United and is not the rule — reminder text carries no rules meaning, CR 207.2.)
_Avoid_: Chapter counter, progress counter, verse counter

**Chapter Ability**:
A **Triggered Ability** on a **Saga** introduced by a chapter symbol. "{rN} — [Effect]" is shorthand (CR 715.2b) for "when one or more **Lore Counters** are put onto this Saga, if the number of lore counters on it _was less than N and became at least N_, [effect]" — so it is an ordinary counter-placement trigger with an intervening-if over the before/after count, not a special ability kind. One ability may carry several chapter numbers ("I, II —", CR 715.2c).
_Avoid_: Chapter, verse, stage, phase (that's a **Turn** structure term)

**Final Chapter**:
The greatest chapter number among the **Chapter Abilities** a **Saga** _currently has_ (CR 715.2d) — derived from the Saga's effective abilities, never from its printed text. Once a Saga's lore counters reach its final chapter and no chapter ability of it is still on the **Stack**, its controller sacrifices it (CR 715.4, a **State Based Action**). Both that sacrifice and the precombat-main lore counter apply only to a Saga that _has_ at least one chapter ability, so a Saga whose abilities are stripped (Blood Moon on Urza's Saga, Humility) is not sacrificed and stops advancing — it simply persists, inert, with the lore counters it already had.
_Avoid_: Last chapter, chapter count, max chapter

### Spells & Stack

**Cast**:
The process of putting a **Spell** on the **Stack**: announce, choose targets, pay costs.
_Avoid_: Play (for spells — "play" is reserved for lands)

**Resolve**:
A **Spell** or **Ability** on the **Stack** completes its effect and leaves the **Stack**.
_Avoid_: Execute, trigger, fire

**Graveyard Play Permission**:
A permission held by a **Player** to use cards in their own **Graveyard** as if from **Hand** — to **Cast** them, to play **Lands** from there, or both (CR 305.1-analog / 601). It licenses an _action_, never a cost: a permission cast pays the card's normal costs and leaves the card where the action normally would (contrast **Flashback**, whose grant carries its own cost and exiles on **Resolve**). One grammar spans every source of it — which actions (`play-land` / `cast`), an optional card-type and **Mana Value** ceiling, asked of the **Spell** being cast rather than of the card (CR 601.3e: a creature-spell permission covers an adventurer card's creature face, not its Adventure), and optional once-per-**Turn** / your-turn-only limits — and sources differ only in **Duration**: **Continuous** while a **Permanent** granting it is on the **Battlefield** (Icetill Explorer, Lurrus, Yawgmoth's Agenda), or turn-scoped when a resolved effect grants it (Yawgmoth's Will).
_Avoid_: Graveyard recursion (that returns cards to a zone), flashback, "cast from graveyard" (names one of the two actions)

**Last Known Information (LKI)**:
The values an object had the instant before it left the public zone it was expected to be in, used in place of failing when a **Resolving** effect asks about that object (CR 608.2h, CR 113.7a). An **Ability** exists on the **Stack** independently of its source, so by the time it resolves the source may be gone — "when this creature dies, it deals damage equal to its power" reads the power the creature had the moment it died, layered buffs folded in, not the printed value and not nothing. LKI is read for a **Source** and for any object an effect names without **Targeting** it; a **Target** that has left its zone is instead simply illegal (CR 608.2b), which is a different rule with a different outcome. Distinct from a cast-time snapshot such as a **Kicker Payment**: that records a choice frozen when it was made, whereas LKI is a live value read as late as possible and only then falling back.
_Avoid_: Snapshot (that is the storage mechanism, not the rule), stale state, cached characteristics

**Target**:
A specific **Permanent**, **Player**, or **Spell** chosen during **Casting** that the effect will apply to.

**Target Choice Requirement**:
A **Continuous** effect that says an object MUST be chosen as a **Target** — "while an opponent is choosing targets as part of casting a spell they control or activating an ability they control, that player must choose at least one Flagbearer on the battlefield if able" (CR 601.2c, the Flagbearer cycle). It never makes a **Target** illegal; it narrows which of the legal ones may be chosen, and only once the choice can no longer be deferred to a later slot or a later **Target** group — so it is the exact mirror of a "can't be the target of" guard, which subtracts candidates outright. Obeyed "if able": a requirement no legal candidate answers narrows nothing. Binds a **Cast** and an **Activated Ability** announcement only, never a **Triggered Ability** choosing its targets nor a retarget of something already on the **Stack**.
_Avoid_: Forced target (names the outcome, not the rule), lure (that is a block requirement), taunt

**Spell Copy**:
A **Stack Item** created by copying another spell on the **Stack** (CR 707.10, e.g. Fork). It is not a real card: it carries `isCopy`, inherits the original's resolve/targets/X, may be given a different color via `colorOverride`, and ceases to exist after resolving instead of going to a **Graveyard**. The copy's controller _may_ choose new targets for it (a **Copy-Retarget** target selection).
_Avoid_: Token spell, duplicate

**Spells Cast This Turn**:
A running count of how many **Spells** have been **Cast** by any **Player** this **Turn**, reset at each turn change (`GameState.spellsCastThisTurn`). A **Spell Copy** is put onto the **Stack**, not cast, so it never increments the count. The count read at cast time (the tally of spells cast _before_ this one) rides on the cast event as `priorSpellCount` — the value **Storm** uses for its copy count. Each **Player** also carries their OWN mirror of this count (`PlayerState.spellsCastThisTurn`), reset the same way — what a **Nth-spell-this-turn** trigger condition reads when it means "the CASTER's own spells", as opposed to the global count Storm reads.
_Avoid_: Storm count, spell counter

**Spells Cast This Game**:
A running count of how many **Spells** a **Player** has **Cast**, NEVER reset (`PlayerState.spellsCastThisGame`) — the lifetime sibling of **Spells Cast This Turn**, incremented at the same choke point, never cleared at a turn change. Exists to answer "is this the first spell I've cast in the whole game" — an **Alternative Cost** condition (Once Upon a Time, issue #790), a question the per-turn count cannot answer.
_Avoid_: Lifetime spell count, total spells cast

**Permanent Copy**:
A **Permanent** that has become a copy of another (CR 707.2, e.g. Clone, Copy Artifact, Vesuvan Doppelganger). The engine overwrites the copy's `card.id` with the copied object's definition id so every characteristic reader (abilities, colors, P/T, types) observes the copy; the printed identity is kept in `copiedFrom` and restored when the copy leaves the battlefield (`revertCopy`). Copy effects copy printed/copiable values only — never counters, damage, tap state, auras, or control. Exceptions (CR 707.9d) are expressed as options: a kept color via `colorOverride`, added types via `additionalTypes`, and a retained ability via a `retainedThroughCopy`-flagged trigger.
_Avoid_: clone-as-token, transform

**Copiable Values**:
The subset of an object's characteristics a copy acquires (CR 707.2): those derived from its printed text — name, mana cost, colour indicator, card types, subtypes, supertypes, rules text, power, toughness, loyalty — as further modified by other copy effects, by **Face-Down** status, and by "as … enters" abilities that set power and toughness. Everything else is excluded: **Counters**, damage, tapped status, attached **Auras**, control, and every **Continuous Effect** from the **Layer** system. The distinction has teeth in both directions. A **Permanent Copy** made 1/1 by its own copy effect's "except" clause is 1/1 _copiably_, so a later copy of it is also 1/1 — whereas the same creature at 1/1 through a layer-7 buff would be copied at its printed size. And the values are recomputed at the moment of copying only (CR 707.2b): changing the original afterwards leaves the copy alone.
_Avoid_: Printed values (the copiable set is printed values _as modified_), effective characteristics (that is the layered read), base P/T

**Copy Choice (allControllers)**:
A mid-resolution `choose-permanents` **Pending Choice** whose candidates span **every** player's battlefield (CR 707 "a copy of any creature/artifact on the battlefield"), flagged `allControllers`. Applied as the copy enters via `SpellContext.becomeCopyOf` in a resolve step.

**Vote**:
A choice each **Player** makes in turn order, starting with the **Controller** of the **Spell** or **Ability** that instructs them to (CR 701.38). Votes are **public** as they are cast, so a later voter knows the earlier ones. What is voted _for_ is a shared candidate set — in this engine, a **Permanent**; the effect then acts on whatever tied for most votes. With two players a split vote ties, so a "most votes or tied for most" effect hits **both** choices.
_Avoid_: Choice (a Vote is one specific, ordered, public kind of choice), Will of the council (the italic ability word introducing it, with no rules meaning of its own)

**Mode**:
One option of a **Modal** **Spell** or **Ability** — a single bullet in its printed list, carrying its own effect and its own **Targets** (CR 700.2).
_Avoid_: Option, branch, choice (a **Mode** is picked at announcement; a **Pending Choice** is answered mid-**Resolve**)

**Modal**:
Describes a **Spell** or **Ability** whose printed text offers two or more **Modes**. The picking happens at **announcement** — as the spell is **Cast** or the ability activated, before **Targets** (CR 601.2b) — never during **Resolve**. Only the picked **Modes** contribute targets, and the pick can never change afterwards.
_Avoid_: Charm (a card cycle, not the concept), multi-choice

**Mode Cardinality**:
How many **Modes** a **Modal** spell or ability picks: exactly one, a fixed N, a range, and whether repeats are allowed ("You may choose the same mode more than once"). The count may be conditional on board state or on a cost chosen at announcement. Distinct from a **Mode**'s own content — cardinality is a property of the **list**.
_Avoid_: Mode count (ambiguous — reads as "how many modes the card has printed"), choose-N

**Mode Instance**:
One picked occurrence of a **Mode**. A card that picks the same **Mode** twice has two **Mode Instances**, each announcing its own **Targets** — which may be the same object for both (CR 700.2d). Instances are performed in **printed** order, never pick order (CR 608.2c).
_Avoid_: Repeat, duplicate mode, copy (a **Copy** is a different concept entirely)

### Combat

**Attacker**:
A **Creature** declared as attacking during DECLARE_ATTACKERS.

**Blocker**:
A **Creature** declared as blocking an **Attacker** during DECLARE_BLOCKERS.

**Combat Damage**:
Damage dealt by **Creatures** during COMBAT_DAMAGE (or FIRST_STRIKE_DAMAGE for first strikers).

**Band**:
A group of attacking **Creatures** (1+ with banding, at most 1 without) declared via banding (CR 702.22c). A band attacks and is blocked as a unit — blocking any member blocks them all. Tracked in `combat.bands`.

**Damage Assignment Authority**:
Who chooses how a combat-damage **Source** splits its damage among its targets. Normally the source's controller; **Band**ing flips it to the controller of the banding creature(s) opposite (CR 702.22j-k). Tracked per source in `combat.damageAssignerIds`, with a multi-party confirm handshake (`damageAssignmentConfirmedBy`).

**Attack Tax**:
A cost the attacking player must pay to make an already-declared attack legal, charged once per taxed **Attacker** as attackers are confirmed (CR 508.1c/1g) — not a restriction that hides the attack, but a price for it. Paid in mana (Propaganda) or by sacrificing **Permanents** (Flooded Woodlands, Leviathan). Two directions, and a card means exactly one: **directed** — "creatures can't attack _you_ unless…", where only the player being attacked imposes it; **undirected** — "this creature can't attack unless…", which applies whoever is being attacked. If the whole tax cannot be paid, the entire attack declaration is illegal and is re-declared.
_Avoid_: Attack restriction (a restriction forbids the attack outright; a tax prices it), upkeep cost, ward

**Combat Damage Prevention**:
A continuous effect that stops combat damage before it is dealt (CR 615), scoped by two independent axes: _whose_ damage (the **Source** side — "damage dealt **by** this creature") and _who_ would take it (the recipient side — "damage dealt **to** this creature"). A card may declare either or both (Gaseous Form declares both). The recipient side covers damage to a **Player**, not only to a **Permanent** — a prevention on the "by" axis mutes the enchanted creature's hit to the defending player too.
_Avoid_: Damage immunity (an unconditional property of one object), protection (a broader shield covering targeting, blocking, enchanting and damage), shield counter

**Activation Cap**:
An upper bound on how many times an **Activated Ability** may be activated in a single turn (CR 602.5 — "Activate only once each turn", "Activate no more than twice each turn"). A property of the ability, tallied per source per turn and reset at the turn boundary. The triggered-ability twin is a cap on how many times an ability may trigger per turn.
_Avoid_: Cooldown, sorcery-speed restriction (a timing restriction, not a count)

**Pile (Left/Right)**:
A combat-scoped grouping created by Raging River (CR 509 variant): the defender divides their non-flying **Creatures** into a "left" and a "right" pile, and each **Attacker** is labelled left or right. A labelled attacker can be blocked only by **Blockers** with flying or in the matching pile. Modelled as a `partition` **Pending Choice** plus a transient block-restriction on **GameState**, not as a card-level rule.
_Avoid_: Group, side, lane

### Mana

**Mana Cost**:
The resource cost to **Cast** a **Spell** or activate an **Ability**. Expressed as color symbols (W, U, B, R, G) and generic/colorless (C).
_Avoid_: Cost (too vague)

**Mana Pool**:
A **Player**'s current available **Mana**. Empties at end of each **Phase**.
_Avoid_: Resources, energy

**Auto-Tap**:
The engine's automatic selection of which **Mana** sources to tap to pay a **Mana Cost** when the **Player** hasn't picked sources manually. Runs server-side in the **GRE**, for a pending cast or activation and when a `may-pay` **Pending Choice** is accepted (the taps and the payment are one mutation). _Smart_ auto-tap chooses, among all minimum-tap plans that cover the cost, the one that best preserves **Demands** still playable this turn (CR-neutral UX, mirrors MTG Arena). One exception to minimum-tap plans: a source with an **Untap Price** is tapped only when the Demand it saves has a higher mana value than that price, or when no plan sparing it covers the cost (then the lowest total price) — otherwise a plan sparing it wins even if it taps more sources. A second exception, ranked above Demands: an animated creature (a non-creature permanent an effect made a creature, never a printed-Creature mana dork) that can still attack or block this turn is tapped only when no plan sparing it covers the cost — a plan sparing it wins even if it strands a Demand or taps more sources.
_Avoid_: Auto-pay, mana solver

**Untap Price**:
What untapping a mana source that does not untap by itself (CR 502.3, `does-not-untap`) costs later, in mana: the cheapest mana cost of an ability that untaps it — an activated one (Grim Monolith 4) or a triggered may-pay (Mana Vault 4) — plus 1 per damage the tapped source deals its controller per turn (Mana Vault 5). Infinite when no mana untaps it. Read by **Auto-Tap**.
_Avoid_: Untap cost, untap tax

**Demand**:
A thing the active **Player** might still want to pay mana for this turn — a **Spell** in **Hand**, an **Activated Ability** on the **Battlefield**, or an **Activated Ability** the **Permanent** being cast will have once it resolves — that smart **Auto-Tap** tries not to strand. Counted only when affordable before payment and legal at the current timing (sorcery-speed demands only at sorcery timing).
_Avoid_: Pending play, future cast

**Mana Value (MV)**:
The total mana in a card's **Mana Cost** (CR 202.3). Abbreviated `mv` in code. Formerly "converted mana cost" (CMC) — that term is obsolete.
_Avoid_: CMC, converted mana cost

**Color**:
One of the five mana colors: White (W), Blue (U), Black (B), Red (R), Green (G). Colorless (C) is not a color.

**Devotion**:
A **Player**'s count of mana symbols of a given **Color** among the **Mana Costs** of the **Permanents** they control (CR 700.6). A hybrid symbol counts for both of its colors and a Phyrexian symbol counts for its color; generic and {X} count for nothing, and a permanent with no mana cost (a token, a **Land**) contributes nothing. Distinct from **Mana Value** — devotion counts _symbols on the battlefield_, mana value counts _one card's cost_.
_Avoid_: Color identity (a deck-building property), pip count

## Tolaria Engine

Terms specific to this project. These are our design choices, not CR mandates.

### Architecture

**GRE (Game Rules Engine)**:
The server-side rules processor. Validates moves, applies effects, emits events. Pure functions, deterministic given the same input. Runs inside Convex mutations.
_Avoid_: Backend, server logic, game loop

**Projection**:
The transformation of a fat **GameState** into a client-safe view. Strips hidden information (opponent's **Hand** → null array, **Library** → count only). Two variants: public (for gameplay) and full (for debug). The **Battlefield** is otherwise public, with one exception: a **Face-Down Permanent**'s identity is shown only to its **Controller** (see ADR 0013).
_Avoid_: View, snapshot, DTO

**Feedback Event**:
What an action did, declared by the **GRE** for the save it produced — damage (source → target, amount; combat damage plays as a pair with the attacker's lunge), a permanent leaving the **Battlefield** with its cause (destroyed, sacrificed, exiled, bounced, lethal damage), counters put on or removed, a token created, a draw (the player and the count, never the card), a spell countered, damage prevented, a regeneration, an Equipment or Aura attaching, and an "until this leaves the battlefield" exile with its return. Ephemeral: one list per save, overwritten by the next, never a log; projected to every seat with no card identity. The client plays each list once, keyed to the save's sequence number, and never on first load (PRD #11621 § A).
_Avoid_: Game event (the GRE's internal trigger events), event log, animation diff

**Solo Mode**:
A single-user game where one human controls both **Players**. The UI auto-switches the viewer to whoever has **Priority**. Removes the need for two browser tabs during development and play.
_Avoid_: Single player, practice mode

**Focus View**:
The multiplayer board mode that shows two **Players** at full size — the viewer and one chosen **Opponent** — as the two-player board does today, with every other Opponent reduced to a compact portrait strip (life, **Commander Damage** dealt to the viewer, Commander whereabouts, what they are doing to the viewer). Which Opponent is in focus is the viewer's choice, nudged by the action (an attack or a target aimed at the viewer). One of two board modes, with the **Mosaic View**.
_Avoid_: Split screen, duel view, 1v1 view

**Mosaic View**:
The multiplayer board mode that shows every **Player**'s **Battlefield** at once as real miniatures — the actual boards scaled down, cards recognisable by art and position rather than readable — for "who has what" at a glance. A mode the viewer switches to and stays in, not a transient peek. The other board mode is the **Focus View**.
_Avoid_: Overview, minimap, summary tiles (a summary is not the board)

**vs-AI Game**:
A single-user game where one seat is controlled by the **AI Opponent** instead of the human. Structurally a **Solo Mode** game in which one seat's moves are chosen by the **Bot** rather than clicked by the user. Authority stays server-side: the **Bot**'s move is submitted and validated like any human move (see ADR 0000).
_Avoid_: AI mode, bot match, practice mode

**AI Opponent / Bot**:
The non-human **Player** in a **vs-AI Game**. Chooses legal moves by searching possible game continuations, not by scripted per-card rules.
_Avoid_: CPU, computer player, enemy

**Brain**:
The component that computes the **Bot**'s next move. Distinct from authority: the **Brain** only _proposes_ a move; the **GRE** still validates and applies it. Runs client-side, off the authoritative path.
_Avoid_: AI engine, solver

**Test Position**:
A **Verdict** frozen into a test: the position, a fixed seed, a fixed search budget and the move expected of the **Brain** — or the move it must avoid. There is one tier, _must_. A position enters it only by **Admission**: ten expert players would give the same answer for the same reason, never merely "worse on average". Whether the **Brain** plays it today is not part of the question: one it gets wrong is a **Known Failure**. It states its lesson in one sentence, its **Moral**; one whose answer is plain to any player is a floor, counted apart. The **Brain**'s correctness floor, as **Held-out Agreement** is its strength number. A **Verdict** never admitted is only a **Verdict**.
_Avoid_: Blade Scenario (the former name), AI test, benchmark position, puzzle

**Moral**:
The one sentence a strong player would draw from a **Test Position** after the game. It is the reason all ten experts give the same answer, so two positions with one moral are one too many unless they are the two halves of a **Minimal Pair**.
_Avoid_: concept (a tag), note (the history of an entry), rule

**Known Failure**:
A **Test Position** the **Brain** gets wrong today, listed with the issue that owns the fix. The list is held to its claim at every run: a listed position must fail, and the day it passes its row is deleted. It says nothing about the position, whose answer stays the only one; it is a debt of the **Brain**.
_Avoid_: Stretch (the tier it replaces), expected failure, skipped test, flaky

**Admission**:
A human's decision that a **Test Position** joins the _must_ tier, made by looking at the board with one question: would ten expert players all give this answer, for the same reason? The reason is their experience of the game, not only what the rules force. Tooling only proposes — an **Admission Candidate** is a **Verdict** attested by enough people whose answer has stayed satisfied across successive **Weight Fits** — and never admits. Distinct from **Promotion**, which is automatic and widens what the **Weight Fit** reads: a promoted **Verdict** teaches the **Evaluation**, an admitted one binds the gate.
_Avoid_: Promotion (that is the lock's word), approval, graduation

**Admission Candidate**:
A locked **Verdict** — a whole **Minimal Pair**, never one half — that `verdicts:promote` proposes for an **Admission** look: attested explicitly by enough distinct people (or by the owner alone), kept satisfied by the **Weight Fit** across enough consecutive **Promotions** (its **Promotion Streak**), at no **Contested Position**, and picked correctly by the whole **Brain** on every seed. Every bar is a number in `tolaria.config.json` § admission. Whether ten expert players would agree stays the reviewer's check.
_Avoid_: admitted, must candidate

**Promotion Streak**:
How many consecutive **Promotions** a locked **Verdict** has stayed satisfied by the **Weight Fit** — restarting at zero on an unsatisfied one. Kept in `data/verdicts.streaks.json`, advanced only by a **Promotion** that writes the lock, and read as zero against any lock it was not advanced with.
_Avoid_: stability score, age

**Charter Scenario**:
The four **Test Positions** that define _done_ for the credible-opponent effort: Stifle on one's own punisher trigger, fetchland timing and target, modal choice, and lethal-block defence.
_Avoid_: Acceptance test, milestone scenario

**Minimal Pair**:
Two **Verdicts** on positions identical except for one **Discriminant**, asserting opposite answers about the same move: wrong in one, right in the other. Neither proves anything alone — only the pair distinguishes a **Brain** that reads the consequence from one that always, or never, makes the play. The pair is the whole argument a judgement makes: "not this move" says what to avoid, the pair says why. The right-hand half is always written by copying the wrong-hand half's position and changing only its **Discriminant**, never linked from an unrelated position: two boards that differ in ten things explain nothing.
_Avoid_: Discriminating Pair (the former name), A/B test, control pair, counter-verdict

**Discriminant**:
The single factor that separates the two positions of a **Minimal Pair**, and so the reason the same move is wrong in one and right in the other: a card present or absent, the step or phase the decision is taken in, a life total, the mana available, what is on the **Stack**, or another move already made — the land played after the draw spell, not before. A move already made separates the pair only when it leaves a trace on the board; one that leaves none cannot be told apart by the **Evaluation**, and the pair is refused. Named by the judge, never inferred from the difference between the two boards, because one factor may move several fields. Named from a closed list of kinds, so unsatisfied pairs can be counted by what they lack, plus an _other_ kind carrying the judge's words: a phrase that recurs under _other_ is the kind the list is missing. Exactly one per pair — a judge who needs to change two things is writing two pairs.
_Avoid_: Variable, delta, condition, cause

**Conditional Verdict**:
A **Verdict** saying a move is wrong NOW, not wrong ever: the same move becomes right once its **Discriminant** changes — the instant held in one's own main phase that is right at the opponent's end step. The judge states which kind of wrong they mean; the other kind, an **Absolute Verdict**, owes nothing more. A conditional verdict whose right-hand half is not yet written is incomplete: it stays in the **Verdict Store** and out of the **Verdict Lock**, because a fit that reads only "not now" learns "never", and it cannot be admitted to the _must_ tier. The judge writes the half at judgement time; one put off then has no later place in the app to be written. Each half carries its own **Attestations**, and a half others disagree with is a **Contested Position** like any other.
_Avoid_: Timing verdict (timing is one Discriminant among several), soft verdict, partial verdict

**Absolute Verdict**:
A **Verdict** saying a move is wrong in this position whatever else changed around it — aiming Stone Rain at one's own land. No **Discriminant** exists for it, so it owes no **Minimal Pair**.
_Avoid_: Hard verdict, unconditional forbidden

**Scenario Spec**:
The vocabulary a position is written in: cards by NAME and seat, never by instance id, which every rebuild reassigns. Describes a board **and its Stack**, whose objects are named rather than derived by replaying the moves that put them there. What a **Verdict**, a **Test Position** and a preset scenario all carry, so one position means the same thing to the quiz, the suite and the Debug panel.
_Avoid_: Serialized state, save file, board dump, snapshot

**Scenario Seat**:
A **Scenario Spec**'s `"me"` / `"opp"`: a point of view, never a position at the table. Two loading contracts read it differently (issue #3786), and they must not share a positional convention. A **Test Position** ORIENTS: `"me"` is the seat under test, whose decision the entry asserts, built as whichever live seat the **Brain** drives — the other seat follows. A Debug scenario (the `debugScenarios` table / preset scenario / `/admin/scenarios` "Test") renders AS WRITTEN: `"me"` is always the human viewer's seat, resolved from the immutable `games` row, whatever order a prior **Test Position** load left the live snapshot's seats in. Reading the two as an order — first seat, second seat — is what put a **Test Position**'s question on the human's side of the board, and what later mirrored a Debug scenario onto the Bot's.
_Avoid_: Player 1, first seat, home/away, seat index

**Lowering**:
The pass from a live position to the **Scenario Spec** that describes it, always reporting what it could not carry. Not a serialisation: a translation with DECLARED loss, and the loss is what decides whether a position is judgeable at all.
_Avoid_: Export, serialization, conversion, capture

**Lowering Disposition**:
What the **Lowering** does with one optional field of the live state, declared once per field: **lowered** (the **Scenario Spec** carries it), **inert** (it changes neither the legal moves nor the outcome of any move — pure bookkeeping, so losing it loses nothing) or **inexpressible** (the spec cannot carry it, so its presence is a **Refusal**). Inert is the narrow case: a field that leaves the candidates alone but changes what they do — a "prevent all combat damage this turn" — is never inert.
_Avoid_: Allowlisted, residue, live-only state, captured

**Refusal**:
The outcome of a **Lowering** that stops with a NAMED cause instead of producing an approximate position. A refusal is data — its kinds are counted, so the tally says which missing capability costs the most positions — never an error to hide or a position to approximate past.
_Avoid_: Error, failure, skip, dropped

**Verdict**:
A player's answer to one decision the **Brain** faced: the position — written in the **Scenario Spec** — every candidate move the **Brain** could legally make there, and which one is right (the **Brain**'s own move being one possible answer). The unit of training data for the **Evaluation**: kept as the position and the answer, never as numbers, so it stays valid when the **Evaluation** gains a new term. Collected in play, from a quiz, or from the **Test Position** registry, whose expected moves are verdicts already.
_Avoid_: Label, rating, feedback, thumbs up

**Root Heuristic Share**:
The fixed share (λ, `rootHeuristicShare`) that the one-ply **Evaluation** of each root candidate — the position right after the move, before any rollout — holds in the **Brain**'s root verdict: score = (1 − λ) · mean rollout reward + λ · one-ply reward. λ = 0 is a verdict read from the rollouts alone (the pre-2026-11 Brain, whose root heard the one-ply reading only at a starved root and let it fade); λ = 1 a Brain that never simulates. Bounded by the held-trick positions, where only the rollouts see the window a greedy cast gives up; chosen by measurement on the _must_ tier and **Held-out Agreement** (issue #8954).
_Avoid_: prior share, heuristic blend, static weight

**Verdict Store**:
Where every **Verdict** lands and is read back from — one shared place for judgements given anywhere: in play against production, in a quiz, or written by hand. Each is named by its own CONTENT, so the same judgement recorded twice is one entry, and an altered one is a different entry that no **Verdict Lock** names. It holds everything ever submitted, validated or not: being in the store is not being trusted.
_Avoid_: Bucket, upload folder, database, dataset

**Attestation**:
One person's word for one **Verdict** in the **Verdict Store**: who gave it, when, their note, and where it was given. Kept apart from the **Verdict** itself, so the same judgement given by two people — or by one person on two deployments — is one **Verdict** with two attestations: agreement is counted, never fitted twice. A **Verdict** nobody attests never enters the **Verdict Lock**. The person is named by deployment and account, never by email or nickname. A person may revise their word (a new grade, other accepted moves): the revision is a new attestation, the newest is the one read, and the earlier ones stay as history.
_Avoid_: Signature, vote, author record, provenance row

**Verdict Lock**:
The committed list naming exactly which **Verdicts** a **Weight Fit** was run over — the only part of the training data that lives beside the code. It is what makes a set of weights re-derivable by anyone: fit the verdicts it names and the committed numbers come back, to the bit. A judgement the lock does not name is invisible to the fit however long it has sat in the **Verdict Store**, so widening the lock and moving the weights are one reviewed change, never two.
_Avoid_: Manifest, index, allowlist, approved list

**Promotion**:
The one step that widens the **Verdict Lock**: every **Verdict** in the **Verdict Store** that still loads and rebuilds, carries an **Attestation** from someone who gave it, is not part of a **Contested Position**, and is not a **Conditional Verdict** still missing its **Minimal Pair** enters the lock, and the **Weight Fit** is re-run in the same change so the committed weights move with it. Reviewed as its delta — which judgements came in, which pairs the fit cannot satisfy, how far each weight moved, whether the must tier still passes — never row by row, because a review that does not scale is skipped. No Promotion runs until the Prototype gate is read (ADR 0186), which waits for a reading of the **Playbook** on the exam that passes — the first one missed, so not before PRD issue #11330 closes (ADR 0187 Amendment III): until then a new **Verdict** enters the lock on the **Exam Side**, and no weight moves.
_Avoid_: Import, sync, publish, approval

**Exam Side**:
The **Verdicts** the **Verdict Lock** holds out by rule rather than by their content: the **Weight Fit** never reads them, and **Held-out Agreement** always counts them. While the Prototype gate is unread, every player **Verdict** the lock did not name goes there, or to the **Sealed Exam** once one exists. Nothing ever leaves it for the fit side, and the two halves of a **Minimal Pair** are on it together or not at all. Of every source the **Playbook** draws on, one game in five is on it whole — a game is never split, because two decisions a turn apart are near-copies.
_Avoid_: Test set, quarantine, holdout list

**Sealed Exam**:
The **Verdicts** the **Verdict Lock** names apart from its corpus, kept for a second exam that nothing reads until it is opened on purpose. The **Exam Side** has been read many times, and choices were made on it; this one has not. No **Weight Fit**, **Playbook** or **Held-out Agreement** sees a sealed Verdict, and no decision of a game it was judged in enters the **Playbook**. While one exists, a new player **Verdict** goes here, never on the **Exam Side**.
_Avoid_: Second exam side, hidden test set, private exam

**Contested Position**:
A decision about which people who GAVE a judgement disagree: two or more **Verdicts** on the same position with different answers. Every one of them is quarantined — kept out of the **Verdict Lock** until a human looks at the board and resolves it — because averaging them would teach the **Evaluation** a preference no player holds, and fitting both would make the **Weight Fit** report the disagreement as a missing term. Testers who agree are one **Verdict**, counted, never contested. Only judgements a person gave can contest; a move merely chosen in play cannot. Counted per corpus and per tester: a rising count says the question is asked badly, not that testers are careless.

**Verdict Resolution**:
A human's decision about a **Contested Position**, made by looking at the rebuilt board: which of its **Verdicts** is right — or that none is — and why each other one is not. It removes nothing: the rejected judgement stays in the **Verdict Store**, named beside the resolution with its reason, because a position that keeps producing disagreement is itself a finding. The accepted **Verdict** becomes eligible for the **Verdict Lock**; the others never are. A resolution decides over the answers the position held when it was given, so a new answer arriving later reopens the position rather than riding in under a decision nobody made about it.
_Avoid_: merge, override, averaging
_Avoid_: Conflict, disagreement, disputed verdict, quarantine (that word alone is the **Oracle Compiler**'s)

**Tester Quality**:
Four counts for each person who gives **Verdicts**: the positions they judged, the ones where someone else answered differently, the ones held in quarantine as a **Contested Position** right now, and the ones where their judgement is in the **Verdict Lock** and the **Weight Fit** cannot satisfy it. Each count lists its positions. The last count points at positions to look at and never grades the judge, because a judgement the fit cannot satisfy is as often a term the **Evaluation** lacks. Every count is re-derived from the **Verdict Store**, the lock and the fit on each read, and nothing is stored. One person's accounts on several deployments count together once an **Author Alias** joins them.
_Avoid_: tester score, judge accuracy

**Author Alias**:
The fact that two **Attestation** authors are the same person, so one person's judgements from dev and production count together. It is stored in the **Verdict Store** and never in the public repository.

**Decision Class**:
What KIND of decision a **Verdict** holds, in the words a player would use: a land drop, a cast, an activation, declaring attackers, declaring blockers, a targeting choice, a resolution choice, a mulligan. Derived from the engine's own move vocabulary rather than named separately, so a decision the engine gains cannot quietly go uncounted. The unit coverage is measured in: a corpus with three blocking judgements says nothing about blocking, however large it is overall.
_Avoid_: Move type, action kind, category

**Verdict Proposal**:
A decision telemetry noticed and queued for the player to rule on later. Most are disagreements — the play they made differed from what the **Evaluation** would have picked, by more than a margin worth recording — but a share are ordinary decisions where player and **Brain** agreed, sampled by quota per **Decision Class** so that the kinds of decision nobody argues about are judged too: a corpus made only of disagreements cannot see a change that breaks what the **Brain** already gets right. A decision the player commented while playing is always queued, whatever the quota, and carries their words and the **Plan** they had in force at it. It is a question, never an answer: confirmed, it becomes a **Verdict**; unconfirmed, it stays a position nobody has judged, whether or not the **Brain** agreed. The distinction is the whole point — a move a player chose in the middle of a game is not a move they would defend. A player reviewing their own plays after a game answers the same queue. The **Brain**'s pick is computed on the player's own device, apart from the Bot's search, at a fixed iteration budget and seed, so the same decision gets the same answer whatever device it was played on: each decision as the game goes, while the Bot is not searching, and at game end only the sampled ones still without an answer.
_Avoid_: Implicit verdict, auto-label, inferred judgement

**Synthetic Verdict**:
A language model's answer to one decision — the position, the candidate moves and the one it picks, as a **Verdict** holds them — given outside any game. Never a **Verdict**, which is a player's, and never an **Attestation**: it is a class of its own, and it enters the **Playbook** as an entry of its own source kind, only in a **Decision Class** where the model's answers, measured on players' **Verdicts** it was never shown, agree with players more often than the **Brain** does. It is never given on a position from the exam side of any source. Players' **Verdicts** are what it is measured against, so they are never replaced by it.
_Avoid_: LLM verdict, generated verdict, auto-label, **Attestation**

**Suspect Verdict**:
A **Synthetic Verdict** in the **Playbook** that a cheap signal marks as probably wrong, before anyone has judged it again: the store, asked the entry's own question with the entry's game left out, proposes another move — ranked by how confident that contrary proposal is — or a second judge answers otherwise. A wrong entry with no near neighbour is never a suspect: the signal sees errors only where the store is dense. Only a suspect is ever re-judged — never the whole store. Re-judged three times by its own judge, it is overwritten when all three answers agree on another move, kept when all three confirm it, and becomes an **Unsettled Verdict** otherwise.
_Avoid_: Flagged verdict, doubtful entry, bad verdict

**Unsettled Verdict**:
A **Suspect Verdict** whose judge, asked again three times, did not give one answer all three times. It leaves the **Playbook** until the owner has looked: a judgement the model itself is unsure of would steer the **Brain** with a confidence it does not have. The owner reads a sample of them, spread over **Decision Classes** and decks, and decides whether they come back with a ruled answer or by a rule for their class.
_Avoid_: Quarantined verdict (quarantine is the **Oracle Compiler**'s word), unstable entry

**Eval Pair**:
Two positions ordered by a **Verdict** — the board after the right move against the board after any other candidate — checked against the **Evaluation** alone: no search, microseconds. The **Evaluation**'s own correctness metric, as the **Test Position** is the search's: a test position proves a forced play is not missed, an eval pair proves the value function orders two boards the way a player would.
_Avoid_: Eval test, weight test, position test

**Weight Fit**:
The deterministic procedure that turns the accumulated **Verdicts** into the **Evaluation**'s weights: every **Eval Pair** is a constraint the weights should satisfy by a fixed margin, the fit moves the weights as little as possible from where they are to satisfy as many as it can, and reports the pairs it could not — those name a missing term, never a bad player. A **Minimal Pair** is reported as one unit: when the fit satisfies one half and not the other, it has settled on "always" or "never", and the report names the **Discriminant** no term of the **Evaluation** reads. Same verdicts, same weights, to the bit; no self-play, no **Ladder**.
_Avoid_: Training, machine learning, tuning run, calibration

**Generated Vector**:
The second set of inputs the **Evaluation** is being given, counted from what cards and the board already declare instead of written by hand. Each entry is how many of one class of thing a seat sees in one zone on one side — an effect a card's text performs, a keyword, a card type, a cost, available mana, life, the step — and is named for that class, never for a card. Some entries count a choice already made that names another object, read as the card that object is: what a spell or ability on the **Stack** targets and which of its modes were chosen, the source a prevention shield was told to watch. A permanent that is tapped, attacking or blocking is read again the same way, under its status, so which creatures attack is part of the board. A permanent that will leave the battlefield this turn whatever its controller does — lethal combat damage from a block already declared, or a state-based action it already meets — is read under that cause instead of on the battlefield, so a cost paid with it does not read as a loss of the board. What an attack does is read too: each side's attacking creatures' total power and toughness, whether they attack a player or a planeswalker, whether they were exerted or enlisted, the power and toughness of the creatures that could block, and the Evaluation's own forecast of the declared attack — damage through, loyalty lost, creatures dead. The list of classes follows the **Mechanics Registry**, so a new kind of effect is counted the day the engine gains it. A seat's vector holds only what that seat can see: a hidden hand is a number of cards. It carries no opinion: what a count is worth is for the **Weight Fit** to say.
_Avoid_: Feature set, embedding, board encoding, card vector

**Playbook**:
Tolaria's own body of judged play: positions, each kept with the move that is right there, which the **Brain** consults by likeness — the positions nearest the one it faces propose their move. Its entries have the shape of a **Verdict**. What it proposes steers the search first, and replaces it only where measurement shows the proposal is the right move often enough. It is asked at the opening hand too, which no search decides: the hand, the deck and play or draw are the position, keep, mulligan and each way of bottoming are the candidates, and a proposal decides there only when its weight says so — otherwise the Bot keeps, mulligans and bottoms as it always has. How hard a proposal steers follows how sure the Playbook is of it — how near its supporting positions are and how well their move fits — read through a curve fitted on the Playbook alone, and only above what chance among the candidates would give. It is the part of the project that is not published with the code. Part of it can be one source's alone — a named player's playbook. Its sources are **Designated Players**, **Synthetic Verdicts**, the owner, and the blade registry's `must` tier: every `must` entry is an entry, with variants around it the **Brain** is shown to still answer, except one `must` position in five, which stays out with its variants so the floor read there measures whether the Playbook generalises rather than whether it holds the answer. Several writings of one judgement — the decisions of one game, a `must` position and its variants — propose as one neighbour, by the nearest of them. The curve is fitted on the questions a game asks; a `must` entry answers them and is never asked. An entry enters only through the **Separability Gate**.
_Avoid_: Vector database, the vector (the **Generated Vector** is the inputs counted from one position, not this), case store, dataset, weights

**Playbook Policy**:
What the **Playbook** has learned from its own entries, in a form that scores every candidate move of any position, one never seen included: a second way the **Brain** reads the Playbook, beside likeness. It is fitted on the Playbook's entries alone and never on the **Exam Side**. It steers which moves the search weighs first; it does not value a position, which stays the **Evaluation**'s.
_Avoid_: The model (that is the judge whose answers the entries record), student, network, embedding, weights (those are the **Weight Fit**'s), policy prior

**Must-not**:
A blade expectation naming the moves the Bot must never play in a position, whatever else it plays — the counterpart of a `must` entry's accepted moves. `mustNot` in TypeScript, `must-not` where the format is kebab-case.
_Avoid_: Forbidden, forbidden move, never-move

**Rule of Engagement**:
What a `must` or **Must-not** entry stands for, stated in words that name no card — "never chump-block when the damage is not lethal". Not a rule of the game: something the Bot must or must not do, and the **Playbook Policy** must never propose against. The entry is its test: a given position, a certain answer. A rule can also be written for a theme no `must` entry covers (a combat trick, playing around a counterspell): its test is then an entry the owner reviewed, a **Known Failure** until the Bot plays it.
_Avoid_: Engine rule, Play Guideline (the judge's text), heuristic, constraint

**Parallel Scenario**:
A position written from a **Rule of Engagement** with other cards and another board, in which the same rule decides the move. The **Playbook Policy** is fitted on Parallel Scenarios, never on the `must` or **Must-not** entry they come from, which stays the test the fit must pass: the Policy learns the concept, not the example.
_Avoid_: Variant (a `must` variant changes only what does not matter), augmentation, Synthetic Verdict (judged from a played game)

**Separability Gate**:
The check every entry passes before it enters the **Playbook**: the **Generated Vector** must tell it apart from the entries that say the opposite. An entry that stands as near to an opposing entry as a position stands to a copy of itself changed in a way that does not matter is refused, whatever its source, because the nearer of the two would answer the other's question wrongly and read as sure. A half of a **Minimal Pair** the vector cannot separate from the other half is refused — both are, when each opposes the other — and counted under the pair's **Discriminant**: that count is the list of what the vector must learn to see, and a pair it later separates enters at the next export with no other step.
_Avoid_: Deduplication (the refused entries disagree, they are not copies), outlier filter, conflict resolution (nothing is resolved: both sides are refused)

**Designated Player**:
An account the owner names as a source of the **Playbook**, by its id in the deployment's configuration — never by a name in code. Once it has accepted a plain notice, every decision its human seat makes in a vs-Bot **Game** is kept: the position, every legal move, the one made, the **Game** and the account. Nobody else's play is a source. A captured decision is not yet a **Playbook** entry: it waits for an agent's **Moderation Ruling**, so a bad one stays traceable to its account and **Game**. Declining the notice ends the designation's effect for good.
_Avoid_: Pro player, trusted player, contributor

**Moderation Ruling**:
An agent's verdict on one decision of a **Designated Player**: admitted (the model picked the same move, or holds the player's move as good as its own) or rejected, with the kind of error (a blunder, a misclick, a concession, a misread position, or a position that no longer rebuilds). It names the decision, the model and the prompt version. It is given once and never rewritten, so a rejection is final. Only an admitted decision on the Playbook side of the split becomes a **Playbook** entry.
_Avoid_: Approval, review (the owner's review of Synthetic Verdicts is another thing), verdict (a **Verdict** is a judged position)

**Play Guideline**:
A rule of judgement for one **Decision Class**, in a player's words, agreed between the owner and the language model and read by the model before it gives a **Synthetic Verdict** in that class: "do not give a creature away in a block unless it prevents lethal damage or trades at least evenly". Written for the classes where the model judges worst. Kept only while the model, measured on players' **Verdicts** it was never shown, agrees with players more often with it than without it.
_Avoid_: Rule (the game's rules are the Comprehensive Rules'), heuristic, prompt, root rule

**Archetype Primer**:
How one plan is played, in the project's own words — a plan being an **Archetype** row, or `midrange` or `tempo` (plans of a deck, never of a card, so not Catalogue rows): what the deck is trying to do, which plays come first and why, what it fears. Distilled from what strong players have published and approved by the owner; the sources are read, never kept. Read by the language model before it gives a **Synthetic Verdict** on a position where that archetype is played, and kept on the same measured terms as a **Play Guideline**.
_Avoid_: Deck guide, strategy article, knowledge base, **Plan** (one player's stated intent in one game), **Deck Needs** (what the cards carry)

**Deck Primer**:
An **Archetype Primer** for one named deck (Merfolk, Amulet Titan, Psychatog) rather than a plan: its engine, its key turns, its role in a matchup. It names its primary plan and the plans it can switch to during a game. No deck has enough **Verdicts** to be measured alone, so deck Primers are measured as a set — one arm in which every position reads its own deck's text — and kept or dropped on that pooled figure.
_Avoid_: Decklist, deck guide, matchup guide

**Card Residual**:
A correction to what the **Evaluation** makes of one specific card, over and above what that card's mechanics are worth. The **Weight Fit** pulls it toward zero, so it stays at nothing until many judged decisions say the mechanics alone misprice the card. A large one is a finding before it is a fix: it names a mechanic the **Evaluation** does not read yet. The escape hatch, never the model — whatever a mechanic can express is priced by the mechanic.
_Avoid_: Card weight, card rating (the draft's rating of a card is a different number), per-card boost

**Held-out Agreement**:
How often the **Brain** answers the way a player did on **Verdicts** it was never tuned against. The **Verdicts** are divided once, by their own content, into a side the **Weight Fit** may read and a side it never sees; the two halves of a **Minimal Pair** always fall on the same side, since either half alone is half an argument; agreement is counted only on the unseen side, because agreement on judgements the weights were fitted to is inflated by memorisation and says nothing about a position nobody has judged yet. Counted two ways: _eval agreement_ — the share of unseen **Eval Pairs** the **Evaluation** alone orders as the player did — and _pick agreement_ — the share of unseen **Verdicts** where the whole **Brain**, search included, chooses the player's move. Pick agreement is the **Brain**'s strength number, the one that is meant to climb; the gap between the two says what the search adds to, or takes from, the **Evaluation** beneath it.
_Avoid_: Accuracy, test score, validation score, win rate

**Beyond Budget**:
A position the **Brain** solves only with more search than a real game grants. Recorded with _why_ — too many candidate moves at one decision, a payoff too far ahead, or a hidden-information coincidence that rarely occurs — because each cause names a missing piece of **Brain** knowledge, not a shortfall of thinking time.
_Avoid_: Too slow, needs more iterations, timeout

**Greedy Pick**:
The move the **Brain**'s one-ply policy chooses on its own — score every legal move by the position it leaves after resolving, take the best — with no search at all. It is the policy the search already uses to finish its rollouts, asked at the root instead. Not a way the **Brain** plays; a yardstick: run against the **Test Positions** and beside the search's own pick, it says how much of the **Brain**'s judgement the search adds over the policy it contains.
_Avoid_: Heuristic bot, easy mode, fallback

**Ladder**:
Paired bot-vs-bot games in which the two **Players** use the same decks and the same shuffles and only the **Brain** configuration differs by seat, so the verdict ("stronger", "weaker", "inconclusive") is about the **Brain**, never about the decks. An experiment, not a metric: run by hand, on an idle machine, for a large claim only — no change owes one and no pipeline runs one, because its noise floor is wide and its cost is hours. The **Brain**'s strength number is **Held-out Agreement**; its correctness floor is the **Test Position**.
_Avoid_: Self-play benchmark, deck win-rate, tournament, strength metric

**Pairing Registry**:
The curated list of deck pairs the **Ladder** plays, each row tagged with the gameplay **Dynamics** it exercises (racing, go-wide combat, discard, sacrifice outlets, two-card combos…). A change claims strength on the **Dynamics** it touches; a dynamic with no row is added with the change that needs it.
_Avoid_: Deck list, matchup table, gauntlet

**Environment Rung**:
A tier of the **Pairing Registry** ordered by how much interaction the decks carry — combat and racing first, instant-speed interaction and repeatable abilities next, cube archetypes with combos last. A label that says what a **Ladder** run exercised; no longer a sequence work on the **Brain** climbs.
_Avoid_: Level, difficulty, format

**Shortcut**:
A sequence of game choices a **Player** with **Priority** proposes in one breath instead of performing step by step (CR 733) — including a loop repeated a stated number of times ("I'll create a million tokens"), which each other **Player** may accept or cut short at the point where they would choose differently. An engine capability consumed alike by the human UI and by the **Brain**, whose search otherwise cannot see the end of a loop.
_Avoid_: Combo, infinite, macro, auto-repeat

**Determinization**:
Guessing a concrete possible world for the hidden information (the opponent's **Hand**, the order of the **Library**, and the outcome of every random event still to come, such as a coin flip) so the **Brain** can reason about an otherwise-hidden position as if it were fully known. Re-guessed once per search iteration, so the **Brain** reasons over many possible worlds rather than one.
How the opponent's hidden cards are filled in depends on whether the search has **Deck Knowledge** for that seat: without it they are anonymous placeholders the simulated opponent can never cast, with it they are real cards drawn from the **Unseen Remainder**.
_Avoid_: Sampling, guessing, simulation

**Deck Knowledge**:
The decklists the search is permitted to know, named one seat at a time. A seat with no entry is blind and keeps anonymous placeholders — that absence is the permission check, so knowledge is never acquired by accident.
_Avoid_: Cheating, peeking, perfect information

**Paranoid Reduction**:
How the **Brain** searches a game of more than two **Players**: every other Player is treated as one adversary who shares a goal — beating the Brain — so the N-player game collapses into the two-sided search the Brain already runs. Pessimistic by construction (real opponents also fight each other), chosen so a multiplayer game is one the Bot plays without freezing, not one it wins; a strength claim on top of it (max^n, threat weighting) is a later, ladder-gated change.
_Avoid_: Max-n, coalition, 2v1

**Unseen Remainder**:
What a seat's decklist could still be hiding: the whole list minus every copy already accounted for somewhere public (**Battlefield**, **Graveyard**, exile, a spell on the **Stack**). It is what keeps an imagined **Hand** honest — a four-of with three copies already visible admits exactly one more, so the **Brain** can never imagine a fifth.
_Avoid_: Remaining deck, unknown cards, the rest of the library

**World Weighting**:
Giving more weight, during **Determinization**, to the possible worlds that best explain what the opponent has done so far — a land left untapped, an attack that only makes sense with a trick in hand — instead of treating every **Hand** the **Unseen Remainder** admits as equally likely. Not built: an **Arm Census** decides first whether it is worth building.
_Avoid_: Belief-pool sampler, Bayesian weighting, opponent model

**Arm Census**:
A measurement that re-searches the same positions under several arms — search configurations — and counts the root decisions that change against the base arm, the search as it is played. Because every arm faces the same position, a changed decision is owed to the arm and not to a game that drifted apart.
_Avoid_: Ladder, A/B, corpus leg

**Placebo Arm**:
The arm of an **Arm Census** that differs from the base arm only in its random seed. The share of decisions it changes is the noise floor every other arm is read against.
_Avoid_: Noise arm, reseed

**Clairvoyant Arm**:
The arm of an **Arm Census** whose every possible world holds the opponent's true **Hand**. A measuring device, never a way the **Bot** plays: what it changes beyond the **Placebo Arm** is the ceiling of what knowing the Hand could be worth.
_Avoid_: Oracle arm, cheating, perfect information

**Dose Arm**:
The arm of an **Arm Census** that holds the opponent's true **Hand** in a fixed share of the search's possible worlds and an ordinary **Determinization** in the rest. It shows how much of the **Clairvoyant Arm**'s ceiling an imperfect read of the Hand can still capture.
_Avoid_: Partial clairvoyance

**Difficulty**:
How much thinking the **Bot** is allowed before moving, and how much **Deck Knowledge** of the opponent it may hold (today every preset knows the opponent's list). A stronger **Bot** is the same **Brain** given a larger search budget, not different logic. For now only `expert` is played: the lower presets are switched off and no surface offers a choice (issue #10113).
_Avoid_: Level, skill setting

**Time Bank**:
The search time a **Bot**'s decisions leave unused under their **Difficulty**'s time cap, credited to the game and lent to a later decision still undecided at its cap, which may then think on, up to twice its cap (16.6 s at `expert`). One per game and **Bot** seat, empty at the start and after a reload; it only spends what the game saved, so a game's total wait does not grow (issue #11994).
_Avoid_: Time credit, overtime

**DecisionTrace**:
A read-only record of what the **Brain** considered for a single move: every candidate move it weighed at the current position, how much each was explored and how good it judged each to be, plus the breakdown of the position **Evaluation** behind those judgements. Produced as a by-product of one search and surfaced for debugging — it never affects the chosen move and never leaves the client.
_Avoid_: Log, debug dump, reasoning log

**Evaluation**:
The **Brain**'s numeric judgement of how good a position is for a given **Player**, summed from weighted terms (life, cards in **Hand** via **Card Value**, creature power, board presence, available **Mana**, and the **Danger Clock**). A higher number is better for that player; the **Brain** prefers moves leading to positions it evaluates highly. Tuned for ordering, not absolute magnitude.
_Avoid_: Score, heuristic, fitness

**Card Value**:
The **Brain**'s worth of a single card, in **Evaluation** units. Has two faces: _latent_ value (potential while the card sits in **Hand**/**Library**/**Graveyard**, or in **Exile** while its owner may still play it) and _realized_ value (a **Permanent**'s contribution once on the **Battlefield**, its power/toughness/keywords). Derived from card characteristics (mana value, P/T, keywords), with an optional per-**Card Definition** override for cards the heuristic misjudges. Lets the **Brain** prefer keeping/fetching a bomb over a **Land** and refuse to spend a good card for no effect.
_Avoid_: Card weight, card score, rating

**ETB Ability** (enters-the-battlefield ability):
A triggered ability that fires when its OWN **Permanent** enters the **Battlefield** — "When this creature enters, …". Counted in the card's latent **Card Value** and never in its realized one: it is spent the moment the permanent enters, and whatever it did shows up in the game it leaves behind. Entering with no legal target therefore throws its worth away, which is how the **Brain** learns to hold a card until its ETB has something to hit. An ability that fires when ANOTHER permanent enters ("Whenever another creature enters, …") is not an ETB Ability here: it fires again and again, and stays realized. Neither is one that schedules a delayed trigger (Dash's return at the next end step): what it did is still pending after it resolves and shows nowhere on the board. An ETB Ability that sacrifices its own permanent ("sacrifice it unless it escaped", an evoke sacrifice) also takes the body out of the card's latent worth, by how surely it fires. A line that fires on the permanent's own entry AND on another of its events ("Whenever this creature enters or attacks, …") is one ability but not an ETB Ability: its entry is priced in the latent worth like one, its other event stays realized.
_Avoid_: Enters trigger, entry ability, self-ETB

**LTB Ability** (leaves-the-battlefield ability):
A triggered ability that fires when its OWN **Permanent** leaves the **Battlefield** — "When this creature leaves the battlefield, …". The mirror of the **ETB Ability**; an ability that fires when ANOTHER permanent leaves is not one.
_Avoid_: Leaves trigger, dies trigger (a dies trigger is the narrower case of leaving for a graveyard)

**Latent Weight**:
One fitted number per feature-basis dimension — the price of ONE unit of
that dimension in **Evaluation** units — and the whole of what an **Effect
Script**'s **Card Value** is built from. A valuer says how many units its Op is
worth; the weight says what a unit costs, so a **Weight Fit** can lower removal
without lowering card draw. Replaced the hand-picked per-Op point constants,
which no fit could reach and no board could move.
_Avoid_: Op value, removal constant, DESTROY_VALUE

**Representative Victim**:
The stand-in permanent a board-affecting Op is priced against when there is no
board to read — a vanilla 2/2 for two, one unit of the `boardRemoval` **Latent
Weight**. On a real board the unit count is measured instead: the best LEGAL
target's realised loss over the representative victim's, so the same removal
spell is worth four different numbers against a **Land**, a small creature, a
bomb and an empty **Battlefield**.
_Avoid_: Average creature, baseline target, default victim

**Symmetric Effect**:
An effect that acts on every **Player** alike — "each player sacrifices", "each
player draws", a lock that stops both sides untapping — whether a one-shot
**Spell** (Balance, a Wheel) or a standing static (Stasis, Winter Orb, Howling
Mine). Its worth is never a property of the card: who it hurts is decided by the
**Battlefield** it meets. Read by **Differential Reading** on a real board; worth
zero with no board to read, never a fixed sign.
_Avoid_: Each-player cost, self-cost, net-neutral effect, symmetric penalty

**Differential Reading**:
The **Card Value** of a **Symmetric Effect** on a real board: the opponent's
realised loss minus the caster's, each measured by the same lens that prices a
targeted **Effect Script** against its best legal victim (ADR 0124), so one
Balance is worth one number against five lands and another against two. Context-
free (a draft pick, no board) the reading is zero: the card is priced by its
mana-value fallback alone, never by a sign guessed from its text.
_Avoid_: Symmetric penalty, context-free sign, net cost, per-card sign override

**Latent Floor**:
The mana-value fallback (`base + MV`) a non-creature card's latent **Card
Value** never drops below while its **Effect Script** is UNMEASURED and
INCOMPLETE: an uplift that protects a card whose Ops the valuation vocabulary
cannot yet price. It does not hold for a script measured on a real board (the
lens answered) nor for a **Complete Script** read context-free — both read their
own number, floored at 0 (issue #5161: a card in hand is never cast at a loss, so
a negative reading would make dumping a self-harm spell look like profit). A
creature card has no mana-value fallback, and reads from 0 up for the same reason:
a drawback larger than its body makes it worthless in hand, never a debt.
Distinct from the UI **Floor** (a count held at zero), which shares nothing but
the word.
_Avoid_: Floor (alone), base value, minimum value, uplift (the mechanism, not the
name)

**Self-Consuming Option**:
What a non-creature **Permanent** is worth for holding an activated ability
whose cost sacrifices or exiles that same permanent (a Clue's "{2}, sacrifice:
draw a card"). The ability is never standing worth (issue #5145: the permanent
and the effect it buys are one asset), so it is read as an option instead: the
effect's value net of the rest of the cost, lifting the permanent by half that
net and never past the net itself, so trading the permanent for its effect
never reads as a loss (issue #9592). Only the best such ability counts; a mana
ability (Treasure) is the `mana` term's. An ability whose target can be a
permanent its controller does not control (Seal of Cleansing) yields a fact of
the board, so it is read against one, at its best legal victim there, net of the
permanent's own presence too (issue #9597); with no board, or a valuer that
prices its effect flat whatever it hits, it keeps the **Latent Floor**.
_Avoid_: sacrifice value, token value, standing sacrifice worth

**Complete Script**:
An **Effect Script** every Op of which resolves to a valuer whose beneficence is
declared (not `neutral`) and which names no "each player" reference — the
condition under which its context-free reading is trusted below the **Latent
Floor**. Decided by the existing Op census, never by a per-Op flag; fail-closed:
one neutral Op, one symmetric reference (`$each` over players or every player's
permanents, an `$event` player) or one clause the reader cannot see (a definition
field outside the scripts it walks — static effects, keywords, replacements, a
mana ability, an imperative body) and the script is incomplete. Two `neutral`
shapes are looked through (issue #5161): a binder (`mayPay`, `chooseNumber`, … —
its stake is the Op that reads the binding) and a `sacrifice` of the ability's
own source (priced as a cost); a sacrifice over picks is not. An ability that
consumes its own source is read when its **Self-Consuming Option** prices it
context-free (issue #12188) — its Ops then face the same check, and a card whose
every clause is read so reads the option over nothing; one the option skips (an
unpriced cost, a target only a board answers) stays an unread clause. A mana
ability of a non-creature, non-land permanent is read when its hand face prices
it as the standing source it makes (issue #12189): the `mana` term's credit for
that source at the latent body discount, a credit its board face leaves to the
`mana` term. Restricted, unrenewable or board-dependent mana, and a triggered
mana ability (a rider no board term credits as a source), stay unread clauses.
An **ETB Ability** of a non-creature permanent is read (issue #12190): casting
the card fires it, so its hand face prices it undiscounted, its target at the
best legal victim on the board when one is attached, and its board face leaves
it out; its Ops face the same check.
_Avoid_: Fully valued script, trusted script, complete card

**Floor Blocker**:
One reason a card is not a **Complete Script**, as a stable key
(`field:<key>`, `ability:<kind>`, `imperative:<site>`, `delayed:<shape>`,
`symmetric:<shape>`, `op:<name>`, `no-ops`) from `completeScriptBlockers`, the
one authority the completeness test reads (complete = no Floor Blocker). The
Latent Floor census (`bun run census:latent-floor`, issue #12186) attributes
every card the **Latent Floor** holds up to its Floor Blocker classes; each
class has a row naming its owning issue in `data/latent-floor-blockers.json`.
_Avoid_: blocker (alone, outside the census and its code — a combat term), floor
reason, gap

**Danger Clock**:
The **Brain**'s read of the race: each **Player**'s estimated turns-to-lethal (life ÷ incoming **Combat Damage**, net of available **Blockers**). The **Evaluation** rewards holding the faster clock, so the **Bot** both defends when threatened and pushes damage when ahead instead of stalling. Estimates the threat beyond the search's turn-boundary horizon.
_Avoid_: Threat level, aggro score, race

**Compact State**:
The serialized form of **GameState** stored in Convex. Strips defaults, coalesces against **Card Definitions**, and compresses **Library** entries to `[instanceId, cardId]` tuples.
_Avoid_: Blob, serialized state, stored state

**Decision Ring**:
The bounded, client-only history of every decision the **Bot** driver took — outcome, the **Expected Input** window it was resting on, phase and state version — oldest dropped at a fixed capacity. Its sibling, the _escalation ring_, records which liveness rung fired when the normal path produced nothing. Both exist because the **Brain** runs in the reporter's own tab: a decision that failed leaves no server-side trace, so without the ring a frozen **Bot** and a **Bot** that meant to pass look identical. Never persisted, never authoritative.
_Avoid_: Trace (that is the **DecisionTrace**, one search), log, history

**Client Diagnostics**:
Everything a **Bug Report** carries about the reporter's own tab that the server cannot reconstruct: the build the bundle came from, the **Decision Ring**, the console ring with its uncaught errors, failed backend requests reduced to method/path-shape/status, the realtime connection state, viewport and pointer facts, storage and service-worker state, allowlisted `tolaria:` preferences, and the monitoring correlation id. Assembled by ONE module, on a key **allowlist** — never a denylist and never a wholesale dump of browser storage, which holds the auth tokens. Every section optional; absent means absent, not zero.
_Avoid_: Telemetry (nothing here is collected continuously), analytics, client dump

**Bug Report**:
A report filed from the in-app button: the reporter's words and contact details, the authoritative board of the game they are seated in (read server-side), and — only behind the versioned **Disclosure Gate** — the **Client Diagnostics**. Stored as a row and mirrored to a PUBLIC GitHub issue that deliberately carries less: no email, no attachment, no board.
_Avoid_: Ticket, issue (that is the public mirror), feedback

**Disclosure Gate**:
The versioned consent screen shown before a **Bug Report**'s diagnostic payload leaves the browser. Names each destination separately, states that a two-player report carries the opponent's hidden information, and discloses the third-party monitoring that runs continuously regardless. Recorded on the user record, not in browser storage; when the payload widens the version rises and the gate is shown once more. Declining still files the narrative report.
_Avoid_: Consent banner, privacy notice, cookie banner

### Card System

**Card Definition**:
A static, immutable data record describing a card's properties: name, mana cost, types, abilities, and resolve behavior. Keyed by **Card ID**. Lives in the card registry.
_Avoid_: Card template, card data, card spec

**Card Instance**:
A mutable runtime representation of a specific copy of a card in a **Game**. Carries an **Instance ID**, current zone, tap state, damage, counters, and modified abilities. One **Card Definition** may have multiple **Card Instances** in a game.
_Avoid_: Card copy, card object, card state

**Card ID**:
The Scryfall UUID identifying a **Card Definition** (its mechanics). Immutable, shared across all games. Edition-specific art is selected by **Print ID**, not the **Card ID** — though for a card with a single printing the two coincide.
_Avoid_: Definition ID, Scryfall ID

**Instance ID**:
A unique identifier for a **Card Instance** within a single **Game**. Used as React keys, target references, and attachment pointers. Assigned at game creation.
_Avoid_: Card UUID, runtime ID

**Card Print**:
A per-edition record mapping a **Print ID** to the **Card ID** of the **Card Definition** it prints, with its **Set**, its **Rarity**, whether it is a promo or digital-only, and the **Token Prints** it is paired with. It carries no mechanics. Every printing Scryfall knows for a card that has a **Card Definition** — promos, Secret Lair and digital-only printings included, oversized cards excluded — is a Card Print; none is hand-written. The printing whose Print ID _is_ the Card ID is the definition itself, never a Card Print of it (ADR 0140).
_Avoid_: Edition, variant, version

**Token Print**:
The printed token card paired with one specific **Card Print**: the token of that card's own edition when the edition printed one, otherwise the token Scryfall pairs it with from another edition. A **Token** shows the Token Print paired with the printing of the object that created it — an Odyssey printing's token looks like Odyssey's, an Ikoria reprint's like Ikoria's. Purely presentational: it never affects what the token is.
_Avoid_: Token art, token image

**Print ID**:
The Scryfall UUID of one specific printing of a card. Distinct from the **Card ID** (which keys the mechanics). Chosen by the player for each card of a **Deck** — a deck entry names both — and carried into the **Game**, where it decides only which image is shown, in the deck builder and on the board; the rules engine never reads it. The one place a printing matters beyond its image is legality in an edition-scoped **Format** (Old School, Alpha 40), which judges the chosen printing's **Set** and **Rarity** (ADR 0140). A Print ID picked for a card in the deck builder's search results is saved as the user's preferred printing of that card, keyed by its name, and shown and added by default from then on, on every device — unless the **Format**'s allowed **Sets** or an active Set filter exclude it, where the default printing shows for that view; the preference never bypasses deck validation.
_Avoid_: Edition ID, art ID

**Rarity**:
The printed rarity of a card — one of `common`, `uncommon`, `rare`, `mythic` (CR 206). A property of a **printing**, not of the underlying card: a home-set **Card Definition** carries its home-set rarity and each **Card Print** carries its own, so a card reprinted at a different rarity differs per edition. Sourced from Scryfall (ADR 0140) — the card generator emits it for every new card and refuses any value outside the four. Informational for **Basic** lands (they are gated by the `Basic` supertype, not rarity). Consumed by rarity-budgeted **Formats** (Alpha 40).
_Avoid_: Frequency, tier

**Reprint**:
A card appearing in a later **Set** whose mechanics already exist as a **Card Definition** in an earlier set. Modelled as a **Card Print** only — never a duplicated definition, and never written by hand: every reprint Scryfall knows is available the moment its card has a definition (ADR 0140).
_Avoid_: Duplicate, copy (overloaded — see **Spell Copy**)

**Set**:
A published card collection, identified by a set code (e.g. `lea` = Alpha, `leb` = Beta). One source file per set. A card may be **out of scope** for the engine (declared in an ADR); such a card stays commented in every set it appears in, so "set complete" means "complete minus the named exclusions".
_Avoid_: Edition, expansion (use the set code)

**SpellContext**:
The API surface available to a **Card Definition**'s `resolve()` function. Provides composable primitives (moveZone, drawCards, damage, gainLife, etc.) that the resolver calls to apply effects.
_Avoid_: Resolver, effect context, spell API

**Effect Script**:
The declarative, serializable form of a **Card Definition**'s effect: an ordered list of **Ops** connected by exactly four structural constructs — bind, ref, if, forEach. Interpreted by the engine; the grammar is frozen while the **Op** vocabulary grows. A card whose effect cannot be expressed as an Effect Script uses `resolve()` instead (the escape hatch for protocol-like cards).
_Avoid_: DSL script, effect JSON, card script

**Op**:
A single vocabulary entry of an **Effect Script** (dealDamage, draw, destroy, choice, …). Each Op maps to an engine primitive; new Ops may be added freely, new structural constructs may not.
_Avoid_: Instruction, command, opcode

**Capture**:
The named values a **Delayed Triggered Ability**'s body carries across time. Each capture is declared explicitly on the scheduling **Op** and resolved to a plain identity or amount at scheduling; when the trigger fires, the body reads it back as a ref. Nothing crosses the schedule→fire boundary implicitly — the card's script states exactly what the future ability remembers.
_Avoid_: Closure, snapshot (that term is reserved for last-known-information binds)

**Picks Binding**:
The named set of **Card Instances** an **Op** chose or acted on, remembered as identities only — _which_ objects, never _what they were_. The sibling and opposite of a characteristics bind (see **Last Known Information**), which remembers one object's values and not the set; neither reader can answer the other's question. A rule phrased "for each nonland card discarded this way" needs both halves at once, so the **Op** that performed the action is the one that records the matching subset, at the moment it acted — never by looking up where the cards ended up, because a discarded card can be exiled or put on top of its library instead of reaching a **Graveyard**, and is discarded all the same.
_Avoid_: Pick list, chosen cards, id set, selection (reserved for **Target** selection)

**Mechanics Registry**:
The machine-readable census of every CR keyword ability (702) and keyword action (701), each with an implementation status and its engine binding (**Op** name or static ability). The single authority on mechanic names: cards and **Effect Scripts** may only reference mechanics it lists. Census is total; implementation is demand-driven.
_Avoid_: Mechanics doc, keyword list, capability matrix

**Card Corpus**:
Every card the engine knows _of_ — the full printed universe, whether or not it can be played. Distinct from the set of playable cards: a corpus entry may have no **Card Definition** at all. The corpus is the denominator every coverage claim is measured against, which is why it is named rather than left implicit.
_Avoid_: Catalogue (that's the playable subset), database, card pool (reserved for **Deck Pool**)

**Complete Card**:
A **Card Corpus** entry that ships a **Card Definition**, compiled or hand-written, AND that the **Bot** was seen playing in that very definition. What the Card coverage page counts, over the whole corpus and per **Format**. A playable card the Bot did not use, or was never tried on, is playable and not complete; the second is counted apart, because an absent measurement is not a finding.
_Avoid_: Supported card, playable card (the weaker claim), covered card

**Compiled Definition**:
A **Card Definition** produced by the **Oracle Compiler** from a card's Oracle text, rather than authored by hand. It is the same thing a hand-written definition is — consumers resolve both through one lookup and cannot tell them apart, by design. What differs is provenance, and provenance decides authority: where both exist for one card, the hand-written one wins.
_Avoid_: Generated card, parsed card, auto-card

**Compile State**:
What the **Oracle Compiler** concluded about one **Card Corpus** entry, as one of three: **ready** (the whole text compiled, and the result may be played), **quarantine** (it compiled but the result is not trusted), **unparsed** (some clause had no grammar). The states are exhaustive and fail closed — an entry the compiler cannot fully account for never reaches `ready`, so partial understanding is never mistaken for coverage.
_Avoid_: Supported/unsupported, coverage, implemented (that word belongs to the **Mechanics Registry**)

**Quarantine Class**:
Which of two kinds a reason is when the generated smoke scenario cannot run a **Compiled Definition**'s script. **Op-covered**: the Op's own mechanism stops the scenario (it waits for a decision, sets up a shield for later, draws a random bit), the same for every card that uses it, so the Op's own permanent test is the evidence and the card is not withheld. **Card-dependent**: what the card's clause gives the Op stops it (an amount read at runtime, an object in a zone the scenario does not set up), so the card stays in **quarantine** until a golden fixture of the **Grammar Rule** shows that same form compiling correctly. The card ITSELF as subject is card-dependent only where the scenario cannot seed the source — a spell site, or an ability whose source is not on the battlefield when it resolves (a trigger on its own death, an activation from a graveyard or a hand) — or where the Op's primitive refuses the kind the card actually is; at an ordinary ability site the scenario seeds the source, as the card, and runs the clause against it. Every reason has exactly one class, and a doubtful one is card-dependent.
_Avoid_: Skip type, soft quarantine, whitelist

**Compiled Pool**:
The `ready` slice of the **Oracle Lockfile**, in the shape the runtime consumes, minus every card that already has a hand-written **Card Definition**. It is what is actually delivered to a running client or server — the lockfile is the record, the pool is the payload.
_Avoid_: Compiled cards, the JSON, ready set

**Definition Index**:
The small, generated, eagerly loaded table of every **Card Definition** the runtime can serve — its Card ID, name, **Set** and where the definition itself lives (a block of the packed **Compiled Pool**, or a hand-written export). It is the only part of the catalogue built at load; a definition is decoded or built from it on first request, so what a call costs grows with the cards of the game, never with the catalogue (ADR 0113 Amendment IV) — on the server, in the page and in the Bot worker alike. Whole-catalogue features (name lists, availability, Draftability) read the index, never the definitions; deck-builder search reads the **Search Index**.
_Avoid_: Registry (the lookup API over it), manifest, card list

**Definition Manifest**:
Per seat of a Game, the **Card Definitions** that seat's client can need — both maindecks, both companions, and that seat's OWN sideboard (the opponent's is hidden information) — each with the **Set** code that keys the client shard holding it. Built server-side with the Game's state, rebuilt for every Game of a Match, widened when a debug load places a card from outside it; served seat-gated by `getDefinitionManifest`, so a client loads those definitions and nothing else (issue #5614, PRD #5602). Tokens, twins and face-down sentinels need no entry.
_Avoid_: Definition Index (that is the whole catalogue), `games.cardIds` (print ids, both decklists, for art)

**Search Index**:
One generated row per catalogue card — name, types, colours, mana value, searchable oracle text, **Set** — written by `catalogue:pack` beside the **Definition Index** and fetched only by the deck builder, so it searches the whole catalogue without decoding a definition (issue #4861).
_Avoid_: Card index (that is `data/card-index.json`), search cache

**Card Factory**:
A hand-written **Card Definition** declared as `defineCard(() => ({ … }))`: its Set module evaluates no definition when imported, the definition is built on the first request (through the **Definition Index**, or a test calling the export) and every later request returns the same object. An eagerly declared definition resolves identically; the factory only defers when it is built.
_Avoid_: Lazy card, thunk, card builder

**Oracle Compiler**:
The translation of a card's printed Oracle text into an **Effect Script** plus its declarative ability slots. It compiles, it never authors: a clause it has no grammar for stops the card rather than being approximated, so what it emits is either the whole card or nothing (ADR 0105). Runs ahead of time, never while a game is in progress.
_Avoid_: Parser (that's one stage of it), card generator, importer

**Oracle Lockfile**:
The generated, committed record of what the **Oracle Compiler** made of every **Card Corpus** entry — each with its **Compile State** and, where `ready`, its **Compiled Definition**. Committed precisely so a change in compiler behaviour shows up as a reviewable diff instead of a silent shift: a card that stops compiling, or compiles differently, is visible before it is shipped.
_Avoid_: Compiler output, cache, build artifact

**Derived-fresh Tip**:
A commit on the base branch whose DERIVED whole-file state — the **Oracle Lockfile**'s header hashes (`compilerHash`, `registryHash`, `poolHash`, `botHash`) and the four committed `data/catalogue/*` files — is exactly what the tree at that commit regenerates (ADR 0157). These files summarise the whole tree, so every PR that changes any row moved them and two PRs collided on them; now the BASE writes them after each merge (`derive:sync`, in `housekeeping`), and a merge leaves a tip stale for the minute or two until that commit lands. The post-merge `sync` moves the primary checkout — the local Convex deployment — only to a derived-fresh tip, judged offline in about a second (`check:oracle`'s header-hash tier plus `catalogue:check`), so the deployment never serves a catalogue that disagrees with its source.
_Avoid_: Clean tip (that is about the working tree), green tip (that is health's verdict), regenerated tip

**Round-Trip**:
Whether the **Oracle Compiler**, given a card's own printed text, produces that card's own **Card Definition** back. It is the measure of whether the compiler _read_ the card, and it is how a hand-written definition earns the right to be called gold. A card that does not round-trip either names the fragment that beat the grammar or sits in a shrinking baseline — never silence.
_Avoid_: Reparse, verification, self-test

**Twin Disagreement**:
What it means when a card has both a hand-written and a **Compiled Definition** and, once every declared cosmetic encoding is normalised away, the two do not match. Neither side is presumed right: the disagreement is a defect on one of them, and which one is a question a person answers, not a precedence rule. Distinct from a **documented divergence** (a clause an author knowingly dropped, which is about one definition against its own Oracle text).
_Avoid_: Divergence (taken — see the dropped-clause sense), conflict, mismatch

**Fragment**:
One line of a card's Oracle text that no slot of the **Oracle Compiler** consumed, recorded in the **Oracle Lockfile** with the count of corpus cards that share it. It is the raw evidence of a missing grammar — per line, per card — and says only THAT the line was refused, never which rule was missing.
_Avoid_: Gap (that is the attributed unit — see **Grammar Gap**), parse error, unsupported text

**Fragment Key**:
The identity a card row of the **Oracle Lockfile** cites a **Fragment** by: the head of a sha256 over the Fragment's text, reason and attribution. Derived from the Fragment's content, never from its place in the table, so a Fragment entering or leaving the table changes only its own row and the rows of the cards that carry it.
_Avoid_: Fragment index, gap key (that is the **Grammar Gap**'s key)

**Grammar Rule**:
One clause form the **Oracle Compiler** accepts in a slot or a shared sub-grammar, delivered together with the golden fixtures that fix what it must produce. The unit of grammar work: a rule is composed by other rules, so the cards it unlocks are counted across the whole corpus, not on the card that asked for it.
_Avoid_: Parser, template, pattern, line match

**Mass Subject**:
A subject that names every permanent a descriptor matches without announcing a target — "all enchantments", "all other creatures you control", "each artifact, creature, and enchantment with mana value X or less" (CR 110.1) — read by the verbs that fan out (destroy, tap, untap) and lowered to a `forEach` over the battlefield with the verb reading `$each`. Only the descriptor fields the selector expresses one-to-one are accepted (card types, subtypes, "you control", "other"); any other field refuses the line rather than being dropped, and a noun list mixing card types with subtypes, or stacked subtypes, is refused because a selector ORs within a field and ANDs across fields. An `X` bound is an `if` on the swept permanent's mana value inside the sweep, since the selector has no mana-value field. Read by the `mass subject` sub-grammar.
_Avoid_: Mass removal, board wipe, sweeper (those name the card's role, not the phrase the grammar reads), target set

**Verb Frame**:
One **Effect Script** Op read as a clause: the Op's name decides the verb, and each of its arguments is filled by a shared leaf sub-grammar (object descriptor, quantity, zone, duration, player reference, keyword) rather than by words the frame reads itself. The unit the effect-clause grammar is built from under the compositional design decided 2026-10-23: a clause is a chain of frames joined by composition rules, never a whole-sentence shape of its own, and a clause that no frame reads names a missing Op. One frame per Op, never per printed verb or per idiom. The table of whole-sentence kinds only shrinks as frames absorb it (`scripts/lib/sentence-kinds.ts`: the kinds at HEAD are a subset of those at the merge-base, no committed list).
_Avoid_: Sentence kind, verb template, idiom frame, sentence shape, whole-clause rule

**Composition Rule**:
A grammar rule that joins **Verb Frames** into one clause without reading a verb of its own: the `, then` / `, and` chain (CR 608.2c order), an object pronoun bound to the last frame that produced a referent, an `If you do` gate on the previous member, an `as long as` condition on a static. A leading duration over a member list ("Until end of turn, <member>") was one until retired with no corpus consumer (issue #6624). Each owes one golden fixture per connector and a property test on its semantics; the clauses it assembles owe none — under the compositional design, a graduated card's evidence is its pieces' fixtures, the composition's property test, the gold round-trip where a hand-written twin exists, and the generated smoke scenario plus Bot-play sweep.
_Avoid_: Glue rule, connector table, chain idiom, sentence assembly (that is the lowering step that follows)

**Grammar Gap**:
A **Grammar Rule** the corpus needs and the grammar does not have, attributed from **Fragments** and ranked by the cards it **Compiles**, then the cards it **Refuses** — in a **Ranking Target** and across the corpus. The attribution is mechanical: for every refused line the compiler records the deepest failing path — the slot, the shared sub-grammar, and the span that sub-grammar could not consume — and two Fragments failing on the same path at the same span (amounts folded) are the same gap. The backlog unit of grammar-first work, and the reason an Op may exist without the grammar that emits it: every such Op names its gap, and the list of them only shrinks.
_Avoid_: Missing feature, TODO, unparsed (that is a **Compile State**)

**Clause Family**:
The **Grammar Gaps** that fail on the same missing construct. Since 2026-10-23 the construct is the **Verb Frame** (or **Composition Rule**) the unconsumed span needs, computed by abstracting the span over the leaf sub-grammars it already reads — descriptor, quantity, zone, duration, player, keyword — so "put that card into your hand" and "put it onto the battlefield" fall under one `moveZone` family and "Search your library for a basic land card" under one `search` family. A grouping derived from the gap key, never a key itself (the key stays the raw **Fragment**, so claims and **Cluster Signatures** survive a re-ranking): it ranks the grammar backlog and proposes a **Grammar Cluster**'s cut, while the Cluster Signature written at the cut may narrow it.
_Avoid_: Gap family, head cluster, family (alone), clause shape (that is one gap's span), head family (the pre-frame grouping by opening words)

**Gap Cluster**:
The unit a gap of ANY kind — **Grammar Gap**, **Bot Gap**, **Hand Tail**, mechanic or scenario quarantine class — is ticketed and landed in: the gaps one family closes, cut as ONE issue that claims every member key, so the recompile, the lane, the review and the landing are paid once. What holds it together is per kind: a rule family (grammar), a cause plus an Op or keyword (bot), a set plus a colour (hand tail), one family or else a **Standalone Gap** (mechanic, scenario). It declares a **Cluster Signature**, and `gaps:sync` **Absorbs** into it every gap that matches: adoption is mechanical, the cut is judgment triggered by a threshold (ADR 0146). `gaps:sync` writes its managed `## Adopted gaps` block and may move its parent upward only; the hand-written body is never touched. An issue claimed by two or more keys with no signature row is a hand-cut cluster and is left alone.
_Avoid_: Batch, epic, umbrella (an umbrella parents tickets; a cluster IS one ticket)

**Grammar Cluster**:
The **Gap Cluster** of **Grammar Gaps**: the gaps one rule family closes — one shared sub-grammar, or one clause shape and its variants — the golden fixture still paid per form. A slot's unrelated one-card gaps form that slot's long-tail cluster.
_Avoid_: Batch, epic, umbrella

**Cluster Signature**:
The data that says which gaps a **Gap Cluster** owns: a row in the `clusters` array of the Grammar Gap allowlist, `{ issue, kind, match, standalone?, reason? }`, where `match` is a list of segment globs over the `›`-separated gap key or, for **Hand Tail**, a `{ set, colour }` card match. Authored by a `/cluster-gaps` session, read by `gaps:sync`; a reviewer reads a cluster's scope in the diff of its rows. When several open clusters match, the lowest issue number wins.
_Avoid_: Pattern (one glob is a pattern; the signature is the row), rule (that is a **Grammar Rule**), filter, scope

**Standalone Gap**:
A gap declared deliberately alone — a `clusters` row with `standalone: true`, a `reason`, and a signature of one exact key (a keyword that is its own CR section). It stops counting as an unabsorbed single, so no census confuses a deliberate single with a forgotten one.
_Avoid_: Orphan (a key whose issue is closed), singleton, loose gap, leftover

**Absorb**:
`gaps:sync` closing an open single it filed itself into an open, not-in-progress **Gap Cluster** whose **Cluster Signature** now matches its key: the single is closed with "absorbed into issue #N", its body copied into that comment, its claim row re-pointed. Never applied to a hand-filed issue or an issue in progress. Filing-time adoption (a new gap claimed by a cluster instead of filed) is **adopt**, the same match without a single to close.
_Avoid_: Merge, fold, dedupe, close as duplicate

**Re-home**:
`gaps:sync` moving a live key whose claim row points at a closed **Gap Cluster** — a partial PR closed it — to the oldest matching open cluster or to a new single, with a comment on the closed cluster. A closed cluster is never an adoption target, so its signature stops matching the day it closes.
_Avoid_: Reopen, reassign, migrate (that is the **Migration** kind), rescue

**Cluster Cut ticket**:
The ONE standing `ready-for-agent` issue per kind that `gaps:sync` opens or updates when the unabsorbable, non-standalone open singles of that kind reach the configured threshold (default 5): it lists them and names `/cluster-gaps`, which cuts named **Gap Clusters** with their **Cluster Signatures** and marks deliberate singles as **Standalone Gaps**. It is how the judgment of a cut is triggered without a human remembering to.
_Avoid_: Clustering ticket, cleanup ticket, triage issue

**Ranking Target**:
The set of cards a **Grammar Gap** ranking counts against — a set's printings, a format pool, or a named list (Vintage Cube, a metagame's decks) — reduced to a set of oracle ids so the ranking never learns which kind it is. The corpus count is printed beside every Target count as the leverage tie-break.
_Avoid_: Target (that is the gameplay term — an object an effect is aimed at), scope, filter

**Compiles** (of a **Grammar Gap**):
The cards for which the gap is the ONLY one left — the cards that turn from `unparsed` into compiled the day its **Grammar Rule** lands. The first ranking key: the rule's immediate, measurable yield. Always at most the gap's **Refuses**.
_Avoid_: Unlocks, sole-gap count, unblocks

**Refuses** (of a **Grammar Gap**):
The cards the gap refuses — every card with at least one line failing there, counted once however many of its lines do. The gap's potential: those cards compile only once their other gaps fall too. The second ranking key, and — over the corpus — the leverage tie-break.
_Avoid_: Blocks, blast radius, affected cards

**Target List**:
A named list of cards an objective requires — a deck list, a name list (the Vintage Cube), a set, or a format pool — registered as one row in `data/targets.json` and resolved fail-closed to **Card Corpus** ids: an unresolved name throws, the denominator never shrinks. Exactly one Target List is **active** — it alone has a priority and is enforced (ADR 0143 Amendment XIV); the others stay registered as measures. A **Grammar Gap** is ranked by the cards it unlocks in the active one, with the corpus as tie-break; changing which is active is editing data, never code.
_Avoid_: Target alone (the row is the list, the objective is what needs it), objective, pool (reserved for **Deck Pool** and **Compiled Pool**), set (a Target List may be one; most are not)

**Coverage Invariant**:
Every card of the enforced **Target List** is in exactly one state, and only one that does not play (neither `ready` nor hand-written) is asked for an issue — `ready`; `quarantine` whose reason class is claimed by an open **Gap** issue; `gap-pending`, every residual **Grammar Gap** at or above the hand-tail floor having its issue, or any gap below it claimed by a **Gap Cluster** (grammar before hand); **Hand Tail** — and anything else is red on `health` (`check:targets`). Enforcement is opt-in per Target List: a list enters the invariant once its claims are filed, and only an enforced list's cards may have their hand-authoring issues closed on its word. It is what makes closing a hand-authoring issue safe: an issue for a card may close only because the invariant proves the tooling holds that card. Playable (`ready` or hand-written) is a separate figure — the release gate, not the invariant.
_Avoid_: Coverage (the percentage; this is the guard), completeness, checklist

**Hand Tail**:
The cards of a **Target List** whose residual **Grammar Gaps** all sit below the hand-tail floor, none of them claimed by a `grammar` issue — a construct carried by fewer corpus cards than the floor (initially three; a shared construct with partial benefit counts, ADR 0143 Amendment XIV) is a per-card script in grammar's clothing (breadth, not the cards it alone would turn `ready`), so the card is written by hand instead, one issue per card, and carries a terminal `hand-tail:` marker naming its fragment. A state, never a sentence: the **Oracle Lockfile** compiles every corpus card, hand-written ones included, so a Hand Tail card whose row turns `ready` is migrated (**Card Retirement**), which is red on `health` until acted on; one whose gaps climb back above the floor is reported and migrates if a rule written for other cards covers it. A protocol card (a closure body) is Hand Tail by construction: its `ready` row proves the text compiles, not that the behaviour matches, so it is never migrated automatically — it is surfaced for a manual behaviour comparison, and leaves the tail only when a person replaces the closure. A Target List is complete at 100% playable with its Hand Tail declared by name, never at 100% grammar.
_Avoid_: Exception, unsupported, manual card, legacy card, residue (that is the queue before the floor is applied)

**Diffusion**:
The moment Tolaria is announced to strangers — the first milestone, reached when the first **Target List** (the premodern metagame) is completed, the Bot plays every card of it, the readiness work for unknown players is done, and no open defect falsifies or blocks a game, breaks a stranger's first session, or stops the pipeline. Before it the players are friends who forgive; after it a frozen game or an unplayable deck is the product's first impression. A one-way event, not a release: the code is deployed continuously on both sides of it.
_Avoid_: Launch, release (that is the branch operation), go-live, v1 alone (the milestone's label, not its meaning)

**Gap**:
Anything the tooling computed to be missing and files as an issue — never a person's observation. Six kinds, one filer (`gaps:sync`), one allowlist, a stable key each: **Grammar Gap** (a missing **Grammar Rule**); Mechanic Gap (a keyword the **Mechanics Registry** lists as planned, holding compiled cards in `quarantine`); Scenario Gap (a form the generated smoke scenario cannot exercise); Bot Gap (a compiled card the Bot ignores); **Hand Tail** (a card below the floor); Migration (hand-written cards a landed rule now compiles, clustered by that rule). Every kind is ranked per **Target List**, and a new issue is created only for a card of the active one that does not play; an issue closes through its PR, never because the gap disappeared.
_Avoid_: Bug (a Gap is an absence, not a defect), TODO, backlog item, finding (that is the drawer for what a person noticed and was not asked to fix)

**Board Priority**:
The rung of the board's `Priority` axis an issue competes at when the queue picks work — `P0`, `P1`, `P2`, `P3`, or none — and the zeroth key of that pick. The owner sets it by hand on top-level issues only; every descendant carries its root's through the **Priority Mirror**. No rule computes one (issue #13737). Not the turn-order **Priority** of CR 117.
_Avoid_: Priority alone (the turn-order term), priority band, band (retired; **Band** is only the combat term of CR 702.22), tier (that is **Format Tier**)

**Umbrella**:
A PRD whose open children are the work it names — a bounded, ordered slice of the backlog — and whose board `Priority`, hand-set by the owner, is the **Board Priority** every open child carries (**Priority Mirror**). Named after its **Target List** or its purpose, never after a priority. Each computed **Gap** kind files under one umbrella of its own. Closes when its last child does.
_Avoid_: Epic, tracker (a roll-up issue that enumerates gaps, retired by audit), parent alone (the edge; the umbrella is what the edge points at)

**Slice**:
An atomic work issue with a native parent **Umbrella**. One PR, one landing; it inherits the umbrella's **Board Priority** and its place in the queue's lineage, and is detached from the umbrella once it closes.
_Avoid_: Sub-issue (the platform's word for the edge), child alone, task, ticket (any issue)

**Priority Mirror**:
The pass that copies each open top-level issue's board `Priority` onto every open descendant, at any depth, and clears it where the root has none — run by `gaps:sync` after every batch and by hand as `bun run priority:mirror` (issue #13737). Fail-closed: a partial board or issue read writes nothing. The one place a script writes `Priority` besides `prd:copy`.
_Avoid_: Band inheritance (the retired `issue:inherit-band`), propagation, cascade

**Land-runner**:
RETIRED (issue #12440, 2026-12-21). Was the one process that merges into the base branch, on the MacBook only: it lands each PR a session handed off with `land:ready` (labelled `ready-to-land`, oldest first) through the existing `land` pipeline, one at a time. A session ends at the hand-off and never runs `land`; its claim is then `pr-open` — it stands, holds no session slot, and the runner releases it at merge. A red landing comes back labelled `land-failed`, and the queue hands it to the next pass as a repair pick, before any new work. Under RED it landed only declared repairs and held the rest. The Mergify queue and the **Batch Gate** replaced it (ADR 0191).
_Avoid_: Merge train (the retired multi-PR orchestrator), merge bot, lander, auto-merge (GitHub's feature, which gates nothing)

**Contained RED**:
RETIRED (issue #12440, 2026-12-21). Was a RED health verdict whose failing tests were named and did not stop other work: the queue and the AFK dispatcher kept running, a lane tolerated exactly those test names, and `release` still refused the tip (ADR 0163). The health verdict, its RED ladder, AMBER and the per-PR lane went with it; **Scheduled Health** files an issue per failure family instead (ADR 0191).
_Avoid_: Amber (a proved repair that landed), soft RED, non-blocking RED, yellow

**Blocking Break**:
A change that stops the app being used on the common path: it does not compile or deploy, a user cannot log in or reach the board, or a game hangs. The only kind of failure allowed to stop a merge or a release (ADR 0191); every other failure is found by **Scheduled Health** and repaired forward.
_Avoid_: Blocker (any issue that blocks another), critical bug, P0 (a board priority), RED (the retired health verdict)

**Batch Gate**:
The checks a batch of pull requests passes before the merge queue merges it: type-check of product code, the tests one import hop from the diff, and a smoke that plays a move in a real browser. It catches a **Blocking Break** and nothing else, and runs on hosted runners, never on the owner's machines.
_Avoid_: Lane (the retired per-PR gate), full gate, CI alone

**Scheduled Health**:
The full test suite run every three hours on the base branch when it has moved. It reports: one issue per failure family, never a held queue, a revert or a stopped release.
_Avoid_: Batch health (the retired verdict that held the queue), nightly (the UI walk's schedule), health gate

**Hand Ruling**:
The owner's board `Priority` on a top-level issue — the only source of a **Board Priority** (issue #13737). A value set on a child is overwritten by the **Priority Mirror**: to move one slice, move it out of its umbrella or re-rule the umbrella. No issue body states one.
_Avoid_: Override (it does not override an umbrella), fiat (the retired name of the source)

**Bot**:
The engine-driven opponent a player can face in a Match. "Bot" in every user-facing label (Play vs Bot, Bot deck, Bots: Expert), never "AI": the word sets the expectation of a search-and-evaluation player, not a conversational one (grilled 2026-10-09).
_Avoid_: AI, vs AI, CPU (in UI copy)

**Bot Finding**:
One card the play **Bot** is known to have trouble with, as the admin dashboard lists it — the per-card citizen a **Bot Gap** class is not. Keyed `(oracle id, source)`: a card may carry both a measured finding and a human-reported one, and they never overwrite each other. Its measured fields belong to the measurement artifact and are rewritten by every sweep; its human fields (note, reproducer, linked issue) are never touched by one; its state is DERIVED from the two, never declared — no "mark as resolved" button. A finding from any source other than the sweep is admissible only with a **Reproducer**: without one there is no defect, only an anecdote, and it waits in triage outside every count. A Draft Lab report (ADR 0074 Amendment I) is a finding on a seat's built deck, not a card: it carries a draft context (seed, scope, seat, scorer version) that reruns the draft.
_Avoid_: Bot bug, bot issue (that is the GitHub record), Bot Gap (that is the class, one issue per key), finding (the drawer sense)

**Bot Reach Finding**:
A **Bot Finding** whose source is the Bot-play sweep — the card was played by the Bot in a generated position and the verdict was not `played`. Carries that run's `BotReachVerdict` (outcome, cause, form) and the **Bot Gap** key it counts toward, plus `blame`: a cause that judges the BOT (`never-chosen`, `no-legal-move`) owes a fix, a cause that is a bound of the harness (`no-progress`, `position-unmodelled`) owes the sweep a better position and is outside the "to fix" count. One measurement yields exactly ONE class per card: the sweep stops where the card stops, so a second blocker behind the first is unknowable until the first is closed — the dashboard shows the first visible blocker and never claims a chain.
_Avoid_: Bot Gap (the class), bot verdict (that is the human judgement of a position — see the Verdict Lock)

**Reproducer**:
The artifact that makes a **Bot Finding** admissible and actionable: a blade entry or a saved scenario, named by its label, that rebuilds the position on demand. The dashboard's certification bar, and the same standard as proof-of-failure — a defect nobody can rebuild is not evidence. A blade entry stays a CURATED sample keyed to a class, never one entry per card (ADR 0102): the class carries the proof, the card carries the measurement.
_Avoid_: Repro steps, test case, scenario alone (a scenario is one kind of reproducer)

**Bot Audit**:
A session in which an agent reads the **Evaluation**'s seams for one **Audit Theme**, writes **Minimal Pairs** for what it suspects the **Brain** cannot read, runs them through the real search, and hands the reviewer only the pairs that came out wrong. Each reviewed pair leaves by one of two doors, by its kind: a pair ten expert players would answer alike becomes two **Test Positions**, the half the **Brain** gets wrong a **Known Failure** naming its cause's issue until the fix; a pair that is only a preference becomes a **Verdict** the reviewer attests, read by the **Weight Fit**. A diagnosed cause is an issue; a pair with no cause waits under the programme's umbrella; nothing becomes a rule at the root. Distinct from the Bot-play sweep, which measures cards, and from the seed-noise measurement of the _must_ tier, which measures positions already admitted.
_Avoid_: Bot review, blade audit, robustness audit (that is the seed-noise measurement), sweep (that is per card), QA session

**Audit Theme**:
A **Decision Class** crossed with one family of mechanics — declaring blockers against first strike, a cast against blink, a land drop against lands that enter tapped — taken from a closed list, so that two **Bot Audits** never name the same ground two ways. The unit a **Bot Audit** is seeded with and the unit its coverage is counted in, the same unit the corpus census counts **Verdicts** in.
_Avoid_: Topic, area, category, mechanic alone (a mechanic spans several decisions)

**Audit Review**:
The reviewer's pass over a **Bot Audit**'s wrong pairs, one row each, and the word given on every row. On a pair with one answer the word is the **Admission** itself; on a preference pair the word is the **Attestation** its **Verdict** carries. A pair the reviewer reclassifies changes door; a pair the reviewer rejects lands nowhere.
_Avoid_: Approval, sign-off, batch confirm

**Card Retirement**:
Deleting a hand-written **Card Definition** once its compiled twin is proven to behave identically, leaving the **Oracle Lockfile** as the only copy. The card's own test does not go with it — it moves onto the registry lookup, because it is the only standing proof that the compilation was ever right. A retired card's lockfile row is marked as such, so a later change to it is reviewed rather than merely diffed.
_Avoid_: Deletion, deprecation, cleanup

**Holding Bundle**:
A record that pulls a **Permanent** (plus the Auras attached to it and a snapshot of its counters) off the battlefield as a unit and remembers how to put it back. Two flavours: the **phased-out bundle** (`phasedOut`, ADR 0126) keeps the same object off-battlefield with no zone change or triggers; the **exile-and-return bundle** (`exileHeld`, ADR 0028) is a real exile — leaves/enters triggers fire, the returned object is new, and counters are _noted_ then re-applied. The bundle's existence doubles as the "delayed return is armed" flag.
_Avoid_: Limbo, stash, suspended permanent

**Library Tutor**:
A search effect: `requestChoice({ kind: "search-library" })` reveals the searcher's library and picks a card (optionally gated by a `candidateIds` allow-list for a typed search), then routes it — to hand (`moveCardById`) or onto the battlefield (`putFromLibraryOntoBattlefield`, ADR 0027) — and shuffles.
_Avoid_: Fetch, search primitive

**Deck**:
The list of **Card IDs** a **Player** brings to a **Match**, split into a **Maindeck** and a **Sideboard**. Used at the start of each **Game** to build the initial **Library** from the current **Maindeck**. Static metadata — never mutated during gameplay; only altered between **Games** by **Sideboarding**.
_Avoid_: Library (that's the zone), card list

**Maindeck**:
The portion of a **Deck** that builds a **Player**'s starting **Library** for a **Game**. The cards actually played. Its size is fixed for the duration of a **Match** — **Sideboarding** may swap which cards are in it but not how many.
_Avoid_: Mainboard (we use Maindeck), main, library

**Sideboard**:
The portion of a **Deck** held outside the **Maindeck** (0–15 cards). Not used to build the starting **Library**. Between **Games** of a **Match**, **Sideboarding** exchanges cards between the **Sideboard** and the **Maindeck**.
_Avoid_: Side, bench, reserve

**Sideboarding**:
The step between two **Games** of a **Match** where a **Player** may exchange cards between **Maindeck** and **Sideboard**, keeping the **Maindeck** size constant and the combined card pool unchanged. Produces the **Maindeck** used to build the next **Game**'s **Library**.
_Avoid_: Swapping, boarding, side-in/side-out

**Sideboarding Plan**:
For the **Bot**'s **Deck** against one recognised opponent **Deck**: the cards that leave the **Maindeck** and the cards that enter from the **Sideboard**, in equal counts. Rejected by the owner on 2026-12-14 (issue #12028): a plan fixed to one pair of lists breaks when either list changes and teaches the **Bot** nothing about a deck it has not seen. No plan is written; the machinery that would serve one stays dormant, so the **Maindeck** always stays, until **Sideboarding** is redesigned as a choice the **Bot** reads from concepts and labelled data.
_Avoid_: Sideboard guide, matchup swaps

**Companion**:
A card in a **Player**'s **Sideboard** carrying the **Companion** keyword and a deck-construction condition on the **Maindeck** (Lurrus: every permanent card has mana value ≤ 2; Lutri: singleton). When the condition holds, the card is revealed at **Game** start and held in the **Companion Slot** — a single per-**Player** holder outside the game. Once per **Game**, as a special action at sorcery timing, its controller pays {3} to move it to **Hand**, from where it is cast normally. A **Companion** whose condition fails is an ordinary, inert **Sideboard** card.
_Avoid_: Commander (a different singleton mechanic), pet, sidekick

**Companion Slot**:
The single per-**Player** holder for a declared **Companion**, distinct from every in-game **Zone** (it is _outside the game_, not the **Battlefield**/**Hand**/**Exile**). Holds at most one card, is revealed to both **Players**, and tracks whether the once-per-**Game** {3} summon has been spent. Not a general "outside the game" **Zone** — it models a **Companion** and nothing else.
_Avoid_: Command zone, outside-game zone (reserved for a future general zone)

**Column Layout**:
The per-**Zone** (**Maindeck** / **Sideboard**) arrangement of a **Deck** into vertical **Columns** while it is being built. Owns the **Grouping**, the ordered **Column** list (including any manual Columns and the mandatory **Catch-All Column**), and the within-Column **Ordering**. It does **not** own the Zone's build-time filter — that is a momentary tool, never persisted, so a saved Layout can never hide part of a **Deck** from its author. Each Zone owns its own Layout independently — the Maindeck may be grouped by **Mana Value** while the Sideboard is grouped by colour. Presentation and deck-intent only: a Layout never changes which cards are in the Deck, and is never a **Deck Legality** input.
_Avoid_: View, grouping (that's one field of it), sort order, arrangement (reserved for **Pool Arrangement**)

**Column**:
One vertical bucket of a **Column Layout**, with a stable namespaced id (`mv:5`, `color:R`, `custom:…`) and a label. A **generated** Column carries a predicate and is produced by the current **Grouping**; a **manual** Column carries no predicate — cards reach it only by **Card Pin** — is user-created and user-labelled, and lives in every Grouping of its **Zone**. A Column may be deleted **only while empty**. A card lands in the first Column that claims it: a `custom` **Card Pin**, else the Pin for the current **Grouping**, else a generated Column's predicate, else the **Catch-All Column**.
_Avoid_: Pile (that's the in-game stack of cards), category, bucket

**Catch-All Column**:
The mandatory last **Column** of every **Column Layout**, holding every card no other Column claims. Cannot be deleted, has no predicate, and is what makes deleting a **Column** safe — a card whose Column no longer exists is always visible somewhere.
_Avoid_: Other, misc, default column (it is not a fallback default — it is a real Column)

**Grouping**:
The rule that generates a **Column Layout**'s predicate-carrying **Columns** — by **Mana Value**, colour, card type, or none. Switching Grouping regenerates the generated Columns; manual **Columns** and every **Card Pin** survive untouched, because Column ids are namespaced per Grouping.
_Avoid_: Group by, sort (see **Ordering**), filter

**Ordering**:
The rule that sorts cards **inside** a **Column** (name, **Mana Value**, colour, rarity). Orthogonal to **Grouping**, which decides which Columns exist — "Columns by colour, ordered by Mana Value" is one Layout, not two.
_Avoid_: Sort by (ambiguous with Grouping), order

**Card Pin**:
A user's manual override placing one card in a chosen **Column**, recorded per **Grouping** namespace (`{ mv: "mv:5", color: null, … }`) plus an optional `custom` pin. A Pin is **never erased by a Grouping switch** — it simply does not apply while its namespace isn't the active **Grouping** — so the arrangement built during a **Draft** survives an exploratory look at the **Pool** by colour. A `custom` Pin outranks every other rule.
_Avoid_: Column override (the pre-unification name), assignment, manual placement

**Format**:
A named set of deck-construction constraints a **Deck** is built under, chosen at deck creation and **immutable** thereafter. Determines the **Maindeck**/**Sideboard** size bounds, the copy/category limits, and — for most Formats — which **Sets** are legal; **Premodern**, **Modern**, **Pioneer**, **Standard**, **Legacy**, **Vintage** and **Pauper** are the exceptions (issue #2695, issue #8453): their legality is a generated, name-keyed map of Scryfall's `legalities.<format>` per card, not a Set list, so a card is legal exactly when Scryfall says the CARD is, regardless of which Set its only built printing sits in. Registered today: **Freeform** (no constraints), **Limited** (pool-scoped rather than set-scoped — legality is membership in the **Deck Pool**, ≥40 main, no sideboard cap), **Premodern** (Scryfall-legality by name, ≥60 main, ≤15 sideboard, 4-copy + code-seed/DB-backed **Banned** list, no Restricted list), **Modern** (Scryfall-legality by name, ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** list seeded with the complete list at the corpus pin, no Restricted list), **Pioneer** (Modern's rules over Scryfall's `legalities.pioneer`: ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** list, no Restricted list), **Standard** (Modern's rules over Scryfall's `legalities.standard`: ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** list, no Restricted list), **Legacy** (Modern's rules over Scryfall's `legalities.legacy`: ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** list, no Restricted list), **Vintage** (Legacy's rules over Scryfall's `legalities.vintage`: ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** and **Restricted** lists — a restricted card is capped at one copy across main and sideboard), **Pauper** (Modern's rules over Scryfall's `legalities.pauper`, by card name, never by the rarity of the printing picked: ≥60 main, ≤15 sideboard, 4-copy + Scryfall-synced DB-backed **Banned** list, no Restricted list), **Manual** (Tabletop, unvalidated and unplayable by the engine), **Alpha 40** (Alpha/Beta only, ≥40 main, no sideboard, rarity- and category-based limits), **Old School** (Alpha/Beta/Arabian Nights/Antiquities/Legends/The Dark, ≥60 main, ≤15 sideboard, 4-copy + **Restricted**/**Banned** lists). A **Format** is a property of a **Deck**; a **Match** carries a **Match Format**, and which Decks may sit at it is decided against that, never deck against deck (grilled 2026-10-09, ADR 0153, superseding the 2026-09-24 pairwise **Format Compatibility**).
_Avoid_: Mode, ruleset (overloaded — see **Format Ruleset**), variant

**Game Variant**:
The rule set a **Match** is played under, chosen at Match creation and fixed for the Match's life: _Standard_ (the ordinary game) or _Commander_ (CR 903 — a **Command Zone**, a **Commander** per Player, the commander tax). Distinct from a **Format**: a Format constrains deck authoring and is never a property of a **Game**; a Game Variant IS a property of the **Game** and changes which rules apply. The Commander Variant's numbers come from its **Commander Profile**. Planned order: the two-player Formats (**Brawl**, **Duel Commander**) first, multiplayer **EDH** last.
_Avoid_: Format (deck-construction only), mode, ruleset (that is **Format Ruleset**, a banned-list policy), "Commander" alone (ambiguous between the Variant family and EDH)

**Commander Profile**:
The game-rule numbers of a Commander **Game Variant**, a pure function of a **Deck**'s **Format** — never chosen at the table: _brawl_ (life 25 in two-player / 30 in multiplayer, no **Commander Damage**, the first mulligan free, planeswalker Commanders allowed — CR 903.12), _duel-commander_ (life 20, Commander Damage), _edh_ (life 40, Commander Damage). Deck size belongs to the Format, not the Profile: **Brawl** (100 cards, Arena's ex-"Historic Brawl") and **Standard Brawl** (60 cards, CR 903.12d) share the _brawl_ Profile. A **Match** admits only **Decks** whose Formats map to the same Profile — the one place a Match reads a Deck's Format.
_Avoid_: Variant (the family), house rules, settings

**Format Compatibility** (retired):
The deck-against-deck predicate (issue #4611) that decided which two **Decks** may meet in one **Match**. Replaced by the **Match Format** (grilled 2026-10-09): a Deck is admitted against the Format of the Match, never against the other Deck. A Commander **Profile** (ADR 0145) is itself a Match Format, admitting every Deck whose Format belongs to it — so Brawl still meets Standard Brawl.
_Avoid_: using it for new work — say Match Format

**Command Zone**:
The per-**Player** **Zone** (CR 408) that holds that Player's **Commander** while it is not on the **Battlefield** — where the game starts it, and where its owner may return it instead of any other zone it would move to. Per CR 114/408 the command zone also holds a Player's emblems, but they are modelled and displayed apart: no rule ever counts commander and emblems together, and on the board they appear as two distinct areas. Not the **Companion Slot**, which is outside the game.
_Avoid_: Emblem area (that is a separate holder), outside-game zone, sideboard

**Commander**:
The legendary creature card designated as a **Deck**'s leader in the **Commander** **Game Variant** (CR 903). Starts the **Game** in its owner's **Command Zone**, may be cast from there paying two more generic mana per previous cast from that zone (the commander tax), and may be returned to the Command Zone by its owner whenever it would change zone. Its colour identity bounds the Deck.
_Avoid_: General (historical name), leader, companion

**Command Slot** (deck zone):
The third zone of a Commander-family **Deck**, beside **Maindeck** and **Sideboard**: the card or cards designated as **Commander**. A list, not a single card — Partner and Background put two there — though only one is supported until that mechanic ships whole. Counts toward the Format's deck size (CR 903.5a, "including its commander") and owns its own **Column Layout** like every zone. A Commander-family Format refuses a non-empty **Sideboard** (CR 903.11 — no cards from outside the game; no wishboard).
_Avoid_: Command zone (the in-game **Zone**), commander field, flag on a Maindeck entry

**Color Identity**:
The colours a card contributes to a Commander deck's bounds (CR 903.4): every mana symbol in its cost AND its rules text, its colour indicator and its characteristic-defining abilities — so a basic land has one (its intrinsic mana ability) and a colourless artifact with a coloured activation cost has one too. One notion, used both for Commander **Deck Legality** and for what the deck builder groups by, the search index filters on and the draft Bot counts. Authority: Scryfall's per-card `color_identity` as a generated, name-keyed map — the same shape as Premodern legality. Until that map exists, the definition-side scan (costs, basic land types, declared mana abilities — never rules text) is the interim implementation of the same term, to be replaced, not renamed.
_Avoid_: Colours (a characteristic; a colourless card can have a colour identity), casting colours, deck colours

**Commander Damage**:
The running total of combat damage one **Commander** has dealt to one **Player** over a **Game** (CR 903.10a): at 21 or more, that Player loses — a state-based action beside life and **Poison Counters**. Tracked per (commander's owner, victim), never per object: the total survives the Commander dying, returning to the **Command Zone** and being cast again as a new object. A copy of a Commander is not a Commander (CR 903.3) and deals none; a Commander controlled by another Player still deals it, credited to its owner.
_Avoid_: General damage, commander poison, infect

**Format Tier**:
What a player is told about how complete a **Format** is, derived from its **Target List** and never set by hand: _Supported_ (the Target List is completed), _Beta_ (a registered Target List at 85% playable or more, shown with its count — "Beta — 472 of 542 cards"), _Experimental_ (everything else, including a Format with no Target List). A Format changes tier only because cards became playable.
_Avoid_: Status, maturity, stable/unstable, alpha

**Format Ruleset**:
The published banned/restricted policy a **Format** is modelled on. **Old School** follows **Eternal Central** for its **Restricted** list, with the **Swedish (n00bcon)** ban of the manual-dexterity cards (Chaos Orb, Falling Star) layered on. Lives entirely in code — a policy change is a code release, not a data edit.
_Avoid_: Banlist (that's one part of it)

**Deck Legality**:
Whether a **Deck** satisfies its **Format**'s constraints — a derived boolean plus a list of human-readable reasons, computed by validating the **Deck** against its **Format** at read time. **Never stored**: it is a pure function of deck contents, **Format**, and current code, so a ruleset deploy reclassifies every **Deck** automatically. An illegal **Deck** is still saved (a draft) but cannot be selected to start a **Game**.
_Avoid_: Valid, well-formed, deck check

**Restricted Card**:
A card a **Format** limits to **one copy** in a **Deck** (Old School, per the **Eternal Central** list). Counted by **Card ID** across all **Card Prints** — two printings of the same card share the one-copy budget.
_Avoid_: Limited card, banned card (banned means zero)

**Banned Card**:
A card a **Format** forbids entirely (zero copies). In practice every **Banned Card** here is also unimplementable (ante cards, Shahrazad, manual-dexterity cards) — so the list is a documentation guard against a future stub, not an active filter.
_Avoid_: Restricted (restricted means one), illegal

**Moderated Card** (Alpha 40):
A card **Alpha 40** caps at **three copies** regardless of its **Rarity** (e.g. Lightning Bolt, Counterspell, Swords to Plowshares — commons that would otherwise be unlimited). One of Alpha 40's per-card overrides.
_Avoid_: Restricted (that's a one-copy, different-format concept)

**Category Budget** (Alpha 40):
A named list of cards from which an **Alpha 40** **Deck** may include **at most one card total** (not one of each): Fast Mana, Power, Draw, Destruction, Charm. A card appearing in two lists consumes **both** budgets (Ancestral Recall is both Power and Draw, so including it bars every other Power and Draw card).
_Avoid_: Restricted slot, power category (overloaded with the "Power" budget itself)

**Rarity**:
A card's print rarity (`common` / `uncommon` / `rare` / `mythic`), carried per **Card Print** (and on the home-set **Card Definition**) and sourced from Scryfall. Used only by **Alpha 40**, which caps copies by rarity (commons unlimited, uncommons ≤6, rares ≤3) before its **Moderated** and **Category Budget** overrides apply.
_Avoid_: Frequency, tier

**Limited Event**:
An admin-created gathering of N **Players** that produces one **Limited**-legal **Deck** per **Seat** and then plays it out: setup (admin picks sets/boosters, **Games Format**, optional **Round Deadline**) → pool generation (**Sealed**) or **Draft** → deckbuild from the **Pool** → **Play Phase** (Swiss **Rounds**, ending in **Standings**). The Event owns the whole arc; it orchestrates its round **Matches** through the existing Match flow rather than replacing it. Its lifecycle is a four-member status — `open` → `started` → `playing` → `finished` — whose meaning is only ever read through named predicates, never a literal comparison (ADR 0076). The terminal status is reached either way: the last **Round** resolving on its own, or the creator manually **closing** the Event (issue #2357) — the two are indistinguishable once reached, by design (no separate "abandoned" status).
_Historical_: ADR 0055 originally stopped the Event at the built Deck, with pairing/rounds/standings deferred; ADR 0076 reverses that — a drafted deck whose performance is never recorded loses the study loop the environment exists for.
_Avoid_: Lobby (that's constructed matchmaking)

**Draftable Set**:
A **Set** eligible for a **Limited Event**: every **Booster Sheet** of the set retains at least 80% of its cards as implemented **CardDefinitions**, after cards declared **out of scope** by ADR are treated as absent from the print run. Unimplemented cards below that per-sheet ceiling are **dropped from the sheet** (weights renormalized, same mechanism as ADR-excluded cards) — never rendered as placeholders. The 80% per-sheet floor is a **temporary onramp** to ship a Limited experience before every set is fully censused; the standing goal remains 100% implementation, and a set below 100% surfaces an **Incompleteness Notice** at event creation. A sheet under the 80% floor makes the whole set non-draftable.
_Threshold is per-sheet, not per-set: a set can be 82% overall yet have a rare sheet at 52% (its long tail of complex cards) — a broken slot a per-set average would hide._

**Incompleteness Notice**:
The user-facing warning shown at **Limited Event** creation whenever a chosen **Draftable Set** is below 100% implemented — the honest disclosure that the Limited environment is an approximation of the real print run, missing some cards. Present as long as the per-sheet 80% onramp exists; disappears per set the day that set reaches 100%.
_Avoid_: Complete set (completeness is the criterion, draftability is the status), supported set

**Booster**:
A generated pack of **Card Prints** for a **Draftable Set**, produced by sampling the set's **Booster Config**. Purely a Limited-Event artifact — a Booster never exists during gameplay.
_Avoid_: Pack (informal only), pool (that's the aggregate)

**Booster Config**:
The per-**Set** data describing how a **Booster** is assembled: slots and weighted **Booster Sheets**, imported from MTGJSON via a repo script (like the rarity backfill) and checked into the repo. Foil slots are dropped — foilness does not exist in the engine — unless every booster of the set has one (a Play Booster), where the slot deals an ordinary card. A bonus sheet of another set's cards (Bloomburrow's Special Guests) is imported when that set's MTGJSON file is vendored too, each card dealt as its own print; otherwise it is dropped with the boosters that draw from it.
_Avoid_: Booster rules (it is data, not code), pack template

**Booster Sheet**:
A weighted list of **Card Prints** (an MTGJSON print sheet) from which one **Booster** slot draws. Preserves the real print-run distribution of old sets instead of a flat per-rarity draw.
_Avoid_: Rarity slot (a sheet may mix rarities)

**Pack Source**:
What generates the packs of a **Limited Event**, picked whole from a predefined list: one **Draftable Set**'s **Booster Config** (three INV boosters), a fixed block sequence (INV → PLS → APC), or a cube (custom card list dealt into 15-card packs, Draftmancer-style). A mixed sequence is a new predefined entry, never assembled pack by pack at setup. Each one has a display name and a **Feature Card**.
_Avoid_: Booster type, product

**Feature Card**:
The one card whose art represents a **Pack Source** wherever the player chooses or recognises it (Black Lotus for the Vintage Cube, Mox Sapphire for Limited Edition Alpha). Chosen by hand beside the Pack Source; when none is chosen, the rare with the highest **Pick Rating** stands in.
_Avoid_: Featured art (that's a **Deck**'s), cover card, key card

**Open Decklists**:
A **Limited Event** setting, chosen at creation and off by default, that reveals every **Seat**'s **Deck** and pick order to every **Player** from the **Play Phase** on, instead of only once the Event is finished. Never during the **Draft**. Every human Player is warned before joining an Event that has it on.
_Avoid_: Open decks, public pools, spoiler mode

**Seat**:
A numbered position (2–8, chosen by the **Admin**) at a **Limited Event**, occupied by either a **User** (joined via the event lobby) or a **Bot Drafter** (auto-filling every seat still empty at event start). Seat order defines **Draft** passing adjacency. The solo draft — one human, all other seats bots — is a primary use case, not a degenerate one.
_Avoid_: Slot (that's a **Booster** position), player (a Seat exists before any **Game**)

**Drop**:
A **Seat**'s occupant leaving a **Limited Event** that has already started (the **Leave Event** button). Irreversible and idempotent; the **Seat** keeps its **User** and nickname and shows as Dropped in the standings. The server then drives the Seat like a **Bot Drafter** — remaining **Picks** made in the background right after, an **Auto-Built Deck** if none was submitted — and every pairing it is in resolves immediately as a loss for it (`source: "concession"`; a 0-0 draw when both sides dropped). Before the event starts, leaving just releases the **Seat**.
_Avoid_: Forfeit, quit, abandon

**Bot Drafter**:
The non-human occupant of a **Seat** in a **Limited Event**. Picks and deckbuilds are computed **server-side in Convex** (deterministic, seeded PRNG, no dependency on any connected client) — deliberately unlike the gameplay **Bot**, whose ISMCTS **Brain** runs client-side. A pick is a lightweight scoring decision, not a search.
_Avoid_: Draft AI, the Bot (that's the gameplay opponent — different component, different host)

**Pick Rating**:
A per-card score (0–5, Draftmancer-style) in an optional per-**Set** data file checked into the repo, expressing how highly a **Bot Drafter** values the card in that set's Limited environment. Curated by hand, or computed from the games of strong players in a public dataset (Bloomburrow, from 17Lands). A **Draftable Set** without ratings still drafts via the **Pick Heuristic** — ratings refine, never gate.
_Avoid_: Card Value (that's the gameplay **Brain**'s evaluation term), tier, grade

**Pick Heuristic**:
The always-available quality scoring a **Bot Drafter** falls back to when no **Pick Rating** exists: card quality (shared with the **Brain**'s **Card Value**, extracted to a server-usable module) adjusted by **Rarity**, mapped onto the same 0–5 rating scale so a rated and an unrated card are comparable in one unit. It is the BASE term's fallback, not a layer under the rating — two equally-rated cards are separated by the contextual terms (**Colour Commitment**, curve fit, later **Archetype**/**Capability**), not by raw quality.
_Avoid_: Bot logic (too broad), default rating

**Pick Candidate Trace**:
The primary result of scoring one candidate: every term with its value in rating points AND its provenance — the specific **Pool** cards that produced it. The score is DERIVED by summing the breakdown, so the explanation and the arithmetic that decides the **Pick** are the same object; there is deliberately no second narrator path that could drift from the scorer it describes. What the **Draft Lab** renders.
_Avoid_: Explanation, log, debug string

**Contextual Cap**:
The bound on the SUM of every non-base term of a **Pick**'s score, which GROWS with the pick number (~0.3 rating points at the first **Pick**, ~2.0 by the end of the **Draft**). It encodes "raw power early, fit late" as the single parameter it is: the first pick has no deck to respect, the thirtieth does. The sum is clamped to `[0, cap]`, NOT `±cap`: contextual fit is a pure BONUS — a candidate that fits nothing earns nothing and is never penalised — so the cap is exactly the bound on the DIFFERENCE between two candidates, and a rating gap wider than that pick's cap can never be overturned by context. Ratings anchor, context refines.
_Avoid_: Weight, clamp (it caps the sum of terms, not each term); penalty (a term that only ever subtracts is dead under the non-negative clamp — express it as the bonus its complement earns)

**Archetype**:
A named strategy a **Pool** can be built toward (`reanimator`, `artifacts`, `kicker`), one row of the **Archetype Catalogue**. A **Card Profile** declares the Archetypes its card belongs to within its **Pack Source** scope; a **Seat**'s accumulated **Pool** therefore has a measurable commitment per Archetype, which biases later **Picks**. Scope-free as a name, scope-bound in use: an Archetype is "in" a scope exactly when a Card Profile of that scope carries it, and its colours in that scope are COMPUTED from the cards so tagged (`aggro` reads RG in one set and WR in another), never authored. Coarse-grained on purpose — it steers colours and plan, not card-to-card fit (that is **Capability**). On a constructed deck an Archetype is only a hint: the play Bot reasons from the deck's **Deck Needs**, never from the label.
_Avoid_: Deck type, strategy, colour pair (an Archetype is not its colours), per-format archetype (the row is global; only its use is per scope)

**Archetype Catalogue**:
The single list of **Archetype** rows every **Pack Source** scope draws from: an `id` plus a description stating both sides of the row's boundary — a TAG WHEN clause and a NOT clause naming the sibling row a near-miss card belongs to instead — a two-line gloss (when, not) and an example card. Stored like **Card Profiles**: a checked-in seed (`data/archetype-catalogue.json`) layered under an **Admin**-edited database layer (`archetypeCatalogue`), so a row can be added from the editor without a code change; pure core `convex/limited/archetypeCatalogueCore.ts`. The description is load-bearing — it is the rubric a human reviewer and an LLM tagging pass both read — so a row without both clauses is refused. A row no scope uses costs nothing.
_Avoid_: Archetype registry (the code-side closed vocabulary this replaces), archetype list, per-scope archetype allowlist (membership in a scope is emergent, not configured)

**Capability**:
A named property from a small closed vocabulary on which a card sits on one of two sides, named by meaning: the **enabler** makes the goal true, the **payoff** is the card paid when it is (`value-on-death`, `reanimatable`, `value-on-attack`). Animate Dead is the enabler of `reanimatable` and Griselbrand its payoff; Goblin Bombardment is the enabler of `value-on-death` and the permanent with the death trigger its payoff. Each row also records which side's text states the condition (`statedBy`): that card NEEDS the other side, the other side MEETS it. Fit between two cards is **computed**, never enumerated: a card needing `reanimatable` (Animate Dead) is served by any card meeting it (Griselbrand) and by no other. Absence of a match is itself the veto — Flash needs `value-on-etb`, which Worldspine Wurm does not meet, so the pair scores nothing despite sharing an **Archetype**. Authoring cost is one declaration per card, not one per pair — and most Capabilities are not authored at all but read off what the card does, so a declaration is kept for the cases that need a judgement. A Capability is a fact about the CARD, not about an environment: declared once, keyed by card, valid in every scope and in constructed play alike; a judgement that looks format-relative (`reanimatable`) is not made by the row at all: the row states the fact the needing card checks (any creature card is `reanimatable`) and a **magnitude** beside it (its mana value) says how much, for the reader to weigh (ADR 0192). By ADR 0192 Amendment I a Capability is a GOAL, as wide as the check of the card that reads it (land cards in my graveyard), with three roles: the **enabler** makes it true by any means, the **payoff** is paid when it is, **hate** denies it to the other deck. Goals are grouped in families whose variants are a filter. The code names the enabler and payoff sides (issue #13072); hate is not built. An enabler also carries how much it gives, read from its structure: how many cards, chosen or not, once or repeatable (Amendment I, point 6; read for `in-graveyard`, issue #13074).
_Avoid_: Tag (too vague — an **Archetype** is also a tag), synergy edge, keyword (that is CR 702)

**Deck Needs**:
What a deck's cards require of each other, expressed as the **Needs** they carry: every **Capability** a card requires, and how much of each is satisfied right now. Read from the deck, never declared about it — a deck nobody has seen before still has Deck Needs. They change value as the game moves: supplying a Need raises the worth of the card that needed it, on the very move that supplies it. The play Bot's Evaluation prices one of them directly, the mana a board-conditional mana source is still short of (the `manaSet` term, fitted like every term); the rest are counted into the **Generated Vector**, where a required **Capability** is one more requirement beside the mana and search requirements already read there (ADR 0192). One input of a **Plan**, never the Plan itself. Named "Plan" until 2026-11-16 (ADR 0130 and PRD issue #3602 were written under that name).
_Avoid_: Plan (that is what a player intends at the table), deck plan, strategy, archetype (that is a label; Deck Needs are what the cards require)

**Plan**:
What a **Player** intends to do over the coming turns, stated before acting: "remove a creature this turn, Jace next turn, two lands open at their end step". Declared by a person in play, never read off the moves they then made, and it stands until they state another. The multi-turn intent a single **Verdict** cannot hold. Distinct from **Deck Needs**, which the cards carry whoever is playing them.
_Avoid_: Intent, game plan, strategy, **Line** (that is the moves actually played), Deck Needs (the former holder of this name)

**Line**:
A demonstrated course of play: a starting position and the moves actually made from it, decision by decision, over as many turns as it takes, the opponent's replies included. Distinct from a **Plan**: the Plan is the intention a player states, the Line is what was played. It is read twice — as a test, where the **Brain** played forward from the start must carry it to its end, and as one judged decision for each move of the player it demonstrates.
_Avoid_: Sequence (in code that names two consecutive decisions on a kept tree), combo, script, **Plan**

**Rationale**:
Why a **Player** made one decision, in their own words kept verbatim, together with its decomposition: the factors that weighed on it and which one dominated the others in that position. The decomposition may be proposed by tooling but counts only once its author confirms it. One person's word, so it is kept with their **Attestation**, never on the **Verdict** two people share.
_Avoid_: Note (the free-text field with no structure), explanation, reasoning log (that is the **DecisionTrace**, the Brain's own)

**Reference Judge**:
The person whose **Rationales** the vocabulary of factors is built from — a role, held by one person at a time and reassignable, never a property of who holds it. Everyone else's Rationales test that vocabulary: one that cannot be expressed in it names a missing factor or a different way of playing, counted per tester.
_Avoid_: Owner, expert, oracle, gold tester

**Factor**:
One strategic quantity a **Rationale** is decomposed into, computable from the position alone: what the opponent's best enabled play in their next window would cost me (exposure), whether an answer I hold stops it and stays castable (coverage), what I lose by making my own play a turn later (delay cost). Always a quantity, never a fact of one game — "reanimator, turn three, Exhume" is an instance of exposure, not a Factor — and never the name of a card or an **Archetype**. A person speaks in facts; the Factor is what those facts are a case of, and the test that the lift lost nothing is the condition under which the judge says it would stop holding (a **Discriminant**).
_Avoid_: Feature (that is the **Evaluation**'s vector), reason, condition, heuristic

**Verdict Grade**:
How clear-cut a judged decision is, stated by the judge: _Clear_ — every other move is a mistake; _Preferred_ — this move, with the alternatives the judge would also accept named beside it; _Indifferent_ — no real preference. A decision of judgement has no answer that is right every time, so a grade says how much a **Verdict** may teach: an accepted alternative counts as agreement, and an Indifferent one is neither fitted nor counted.
_Avoid_: Confidence (nobody is calibrated on a percentage), strength, certainty, margin (that is the search's)

**Need**:
One **Capability** a card in the deck needs, together with how well it is met: fully when the card meeting it is already where it is needed, partly when that card is still in hand, not at all when nothing meets it. A Need is met once — two cards meeting it do not meet it twice.
_Avoid_: Requirement (reserved for the card-level declaration), dependency, missing piece

**Combo Edge**:
An explicit, signed, directed link between two specific cards, used only for the closed combo no **Capability** vocabulary can express (Painter's Servant + Grindstone). Derived from the **Combo Corpus**, never authored by hand: an edge exists only for an **Executable** entry, its weight is a constant per class of what the combo produces (a terminal outcome above a lock above a non-terminal infinite), refined by the **Combo Census**'s reading once that has data. Still capped per candidate — the escape hatch, not the model. Everything expressible as **Capability** must be a Capability.
_Avoid_: Synergy, combo (bare — a combo in the domain sense may well be Capability-derived), authored edge (the hand-written form this replaced)

**Combo Corpus**:
The projection of an external, community-curated combo database (Commander Spellbook) onto the catalogue: every combo whose pieces are all cards the engine has, each piece with the zone it must be in, what the combo produces (a closed feature vocabulary: "Win the game", "Infinite colorless mana", "Lock"), the mana it needs and its popularity. Vendored in `data/`, keyed by Scryfall oracle id, regenerated with the card index — never fetched at run time, never authored by hand. It is first a measure (the **Combo Census** reads it) and only second a source of knowledge: a Bot seam reads a combo from it only once the census has proved that combo **Executable**.
_Avoid_: Combo registry (ADR 0102 rejects a hand-registered, per-combo boost in the evaluation; the corpus never enters the evaluation), combo database (that is the upstream site), synergy list

**Executable** (of a combo):
A **Combo Corpus** entry the play Bot, given the assembled position, actually carries through to its payoff within its search budget — measured by the **Combo Census**, never assumed from the combo's shape. The gate every knowledge seam (draft **Combo Edge**, deck build, library-search candidates) sits behind: a combo the Bot cannot finish is worth nothing to a Bot that drafts it.
_Avoid_: Known combo, supported combo, reachable (that is the enumerator question for a single Move)

**Combo Census**:
The measurement that reads the **Combo Corpus**: for every entry it assembles the position (each piece in its zone, the mana the combo needs, a passive opponent who passes throughout — the CR 733.2a shape), lets the Bot play it out with a fixed budget and fixed seeds, and records one of three readings. **Executable**: the game ends in the Bot's win within the ply cap. **Initiated**: the root Move uses a piece of the combo, but no win follows — the payoff sits behind the horizon or behind a missing sink. **Untouched**: the Bot never plays a piece — a valuation gap, not a horizon one. A combo whose `produces` has no terminal reading ("Infinite colorless mana" with no sink) is **unmeasurable** until the loop detector (CR 733.1b) emits a certificate the census can read. A report like the greedy report and the audit census, not a strength claim: a fixed position with a passive opponent is not a Ladder game.
_Avoid_: Combo test, combo blade (the census feeds `must` promotions; it is not itself an entry), combo ladder

**Card Profile**:
What a **Bot Drafter** reads about a card beyond its **Pick Rating**, in two layers keyed differently because they are true at different widths. **Card Capabilities** — the **Capabilities** the card enables and pays off — are a property of the card and hold in every **Pack Source** scope (Worldspine Wurm dies the same way in every cube), so they are keyed by card alone and are what the play Bot's **Deck Needs** read too. **Card Archetypes** — the **Archetypes** the card steers toward — are a property of the card IN an environment (Lightning Bolt is `aggro` in the Vintage Cube and removal for `control` in a set), so they are keyed by scope and card. Each layer carries its own `reviewed` flag and the **Profile Census**'s rationale; both are DB-over-seed, **Admin**-edited. The drafter's resolver recomposes the two into one lookup.
_Avoid_: Card metadata (too generic), card tags, per-format profile (only the Archetype layer is per format)

**Capability Sample**:
The cards the owner judges before a derived **Capability** is trusted: for one Capability, or a whole family of them asked as one question, and one side (enabler or payoff), some cards the derivator tagged and some it did not, each answered yes or no in the **Card Profile** editor. A Capability whose sample falls short of a threshold fixed beforehand is left out of the **Generated Vector** until its rule changes. Every judged card becomes a reviewed **Card Profile** row, and the derivator must keep agreeing with it on the question that was asked.
_Avoid_: Certification (that is reviewing a row, one card at a time), Profile Census (that proposes rows from judgement; this checks rows read from structure), spot check

**Profile Census**:
The pass that proposes **Card Profile** rows for one **Pack Source** scope: an agent session running the project skill reads the **Archetype Catalogue** and the Capability registry as its rubric, the cards' Oracle text, and what has been written about them online — declared uses, popular picks, interactions people describe — and writes its proposals as seed rows with `reviewed: false`, each with a one-line rationale. It never touches a reviewed row and never writes the database layer; a human certifies in the editor. Re-run for one new row across a scope (a delta census) or for a whole new scope. Distinct from derivation: the derivator reads a card's structure for the **Capabilities** it mechanically has (ADR 0130); the census reads judgement.
_Avoid_: Auto-tagging, LLM seed (the output, not the pass), derivation (the structural read, which needs no judgement)

**Colour Commitment**:
How far a **Seat**'s **Pool** has already invested in each colour, and therefore how strongly a **Bot Drafter** should prefer that colour in later **Picks**. Measured from **coloured pips in mana costs**, not from card count and not from mana sources: a `{U}{U}` spell commits twice as hard as a `{4}{U}` one, and a dual land does not commit at all — it _follows_ commitment rather than creating it, so a strong land early never marries a seat to a colour pair.
_Avoid_: Colour identity (CR 903.4, a different thing), on-colour (that is the derived verdict, not the measure)

**Castability**:
Whether a **Seat**'s **Pool** can actually cast a card, measured as its coloured pip requirement against the mana sources the Pool already holds for those colours. A triple-pipped bomb in a Pool with two sources of that colour is worth less to a **Bot Drafter** than its raw power says. Distinct from **Colour Commitment**: commitment is where the seat is going, castability is what it can pay for. A card that sacrifices itself for mana (Lotus Petal) counts as half a source of its colours: it pays one pip once, then is gone.
_Avoid_: Playability (broader — includes curve and role), fixing

**Fixing Value**:
What a mana source is worth to a **Seat** right now — driven by **deficit**, not by **Colour Commitment**. A source's value is the pip demand its **Pool** already has for the colours it produces, minus the sources it already holds for them. A Temur pool heavy in `{R}` pips but short on red sources values Volcanic Island above Tropical Island, though both are on-colour. Capped, so a large deficit cannot make a basic land rival a genuine bomb. A source that sacrifices itself for mana earns half the credit, as it counts for half a source in **Castability**.
_Avoid_: Mana fixing (the card property), colour fit

**Draft Signal**:
What the cards still present in a passed-around pack say about which colours — and, where cards carry **Card Profiles**, which **Archetypes** — the upstream **Seats** are not taking. Read as a running gap between what a pack still holds and what a pack of that size drawn from the same scope would be expected to hold, measured in raw card power (never the fit score the Signal then feeds into, which would make the read circular). A pack nobody has picked from yet says nothing. Kept as one read per passing direction, because the Seats feeding a drafter change every round: what a drafter learns about one side in the first round pays off in the third, not in the second. A Signal yields to **Colour Commitment** rather than fighting it: it counts for as much as the Seat is still undecided, so a drafter with no direction follows the open colour and a settled one barely notices it. A multicolour card counts partly toward each of its colours; a card with no Card Profile says nothing about Archetypes, so a set without profiles is read by colour alone. In the **Vintage Cube** the Archetype read usually matters more than the colour read — a control deck and an aggro deck of the same colours want different cards.
_Avoid_: Signal (bare — overloaded), cut, open colour (that is the conclusion drawn from a Signal)

**Pick Invariant**:
An assertion about how a **Bot Drafter**'s scoring must _respond_, never about which card it must choose: adding Flash to a **Pool** may not lower Worldspine Wurm's score; a mana source is worth more to a Pool short of that colour than to one already served. Holds for any positive weighting, so retuning never turns one red — only a broken model does (a miscensused **Capability**, an inverted deficit, a term not reading the Pool it claims to). The backbone of drafting correctness, precisely because a **Pick** is a free choice with no rules-forced right answer, unlike a gameplay move.
_Avoid_: Golden pick (promises a truth that does not exist), expected pick

**Anchor Pick**:
A small, deliberately separate set of absolute expected **Picks** where competent drafters agree and the condition is stated tightly enough to remove doubt — Black Lotus is taken from a pack containing no other Power Nine. Openly an **opinion**, not a **Pick Invariant**: it guards the base sanity of the **Bot Drafter** against gross breakage, and when one goes red the answer is a decision (accept the new behaviour and restate the anchor, or revert), never an automatic code fix. Most valuable for the **Vintage Cube**, where card power varies wildly; a set or block environment is tuned through **Pick Ratings** instead, where anchors matter less.
_Avoid_: Invariant (an Anchor is the opposite kind of claim), regression test

**Cut Experiment**:
A paired comparison run on identical seeds: one table where an upstream **Seat** is forced to take only one colour or **Archetype**, one where it drafts normally, asserting that the Seat downstream ends with less of what was cut. The evidence that a **Bot Drafter** actually reads **Draft Signals**, where a **Pick Invariant** can only prove the read is built right. Openly an opinion in the same sense as an **Anchor Pick** — it holds for sensible weightings, not for every one — so a red one calls for a decision, not a weight fix. Its read-vs-blind half is retired from the gate until the weights hold it for some colour (issue #7418); the gate keeps only the harness check that the cut reaches the downstream **Seat**.
_Avoid_: Signal test, simulation

**Draft Lab**:
A developer surface that runs a whole **Draft** in the browser and shows, for every **Pick**, the score breakdown of every candidate in the pack. Admin-only: `/draft-lab` has no navigation entry and answers a 404 to anyone else, and the two reads it depends on are `assertIsAdmin`-gated server-side. Client-only and never persisted — it imports the same pure modules the server picks with, so it cannot drift from real **Bot Drafter** behaviour. The sibling of the gameplay **Brain**'s decision trace, applied to drafting. Two modes: a **synthetic** draft from any seed (all seats bots, full visibility on every seat — the tuning instrument), and a **replay** of a real completed **Limited Event**, reconstructed from its seed plus the human **Seat**'s append-ordered **Pool** with no extra stored data. A replay diverges the moment retuned weights change a bot **Pick**; the divergence point is shown, never hidden.
_Avoid_: Draft replay (that is one of its two modes), draft debugger, simulator (it is also a replay tool)

**Draft**:
The classic booster draft flow of a **Limited Event**: three **Boosters** per **Seat**; each round every seat **Picks** one card and passes the rest to the adjacent seat (left, then right, then left per booster). Picking is **synchronous**: seats pick in parallel, a passed pack queues at the receiving seat, and an optional **Pick Timer** fires an **Auto-Pick** on expiry so an absent human never freezes the table. **Bot Drafters** pick instantly.
_Avoid_: Rochester/Winston (other draft variants, out of scope for now)

**Pick**:
The act of a **Seat** taking exactly one card from the **Booster** currently in front of it during a **Draft**. Picked cards accumulate into the seat's **Pool**. Hidden information: a seat never sees another seat's picks.
_Avoid_: Choice (that's the gameplay **Pending Choice**), selection

**Pick Timer**:
The optional per-**Pick** clock of a **Draft**: the span a human **Seat** has to take the **Booster** in front of it before an **Auto-Pick** is made for it. Configured on/off only for the whole **Limited Event**, except that a draft which starts with two or more human **Seats** always runs with it on, whatever the creator chose (decided at start, where the seat split is final; with 0 or 1 human the choice stands) — its length is never chosen, it is a pure function of the **cards remaining** in the pack being picked from, descending through an Arena-like schedule (75 s at 15 cards, 30 s floor), so a short pack simply starts further down the same table. With one card left there is no choice to time, so no clock is **shown** — but an **Auto-Pick** is still scheduled for it, at the schedule’s floor, because an absent **Seat** must never strand the whole table on the last card of a pack. It is a **readout**, never an alarm: it reports how much of this Pick's span is left and never interrupts the **Seat** to demand a decision.
_Avoid_: Draft timer (ambiguous with **Round Deadline**, which is per-**Round**), pick deadline (that's the instant it expires, not the clock), shot clock

**Auto-Pick**:
The **Pick** made on a human **Seat**'s behalf when its **Pick Timer** expires. Resolves the seat's **Selected Card** if one is set; otherwise takes the seat's **Default Pick**. Never randomly.
_Avoid_: Random pick, skip

**Default Pick**:
What the **Pick Heuristic** would take from the **Booster** currently in front of a human **Seat** — the card its **Auto-Pick** will take unless the seat sets a **Selected Card** first. Known from the moment the pack arrives, not computed at expiry, so the seat can be shown what the clock is about to do while there is still time to disagree. Deliberately **not** shown by default: a standing recommendation on the pack conditions the seat's own **Pick** even when it doesn't mean to, so the seat opts in to seeing it. Distinct from the **Selected Card** — one is the engine's declaration, the other the seat's choice, and the seat's always outranks it.
_Avoid_: Suggested pick (it is not advice, it is what will happen), fallback pick (it exists from the start of the **Pick Timer**, not only at expiry), standing pick

**Unattended Pick**:
A **Pick** the clock made for a **Seat** that had chosen nothing — an **Auto-Pick** resolved from the **Default Pick**. The resulting **Pool** card is one the seat neither chose nor selected, and is surfaced as such in the **Pool** until the seat makes its next **Pick** by hand, which is what proves it is back at the table. An **Auto-Pick** that honoured a **Selected Card** is **not** unattended: the seat chose that card, the clock only committed it.
_Avoid_: Missed pick (nothing was missed — a card was taken), unseen pick (the seat may have watched it happen and simply not acted), timeout pick

**Selected Card**:
A human **Seat**'s tentative choice within the **Booster** currently in front of it during a **Draft**, set by a single click (which only selects — it never commits the **Pick**). Server-persisted so the **Auto-Pick** timeout resolver can honour it. A committing gesture — double-click, the context-menu **Pick** action, or a drag into the **Pool**/**Sideboard** — takes the **Pick** immediately, bypassing selection.
_Avoid_: Highlight, hover (that's the transient preview)

**Sealed**:
The simpler **Limited Event** flow: each **Seat** receives N unopened **Boosters** (default 6, admin-configurable) whose contents form the seat's **Pool** directly — no picking, no passing.
_Avoid_: Sealed deck (the Deck is what gets built from the Pool afterwards)

**Pool**:
The set of **Card Prints** a **Seat** owns for deckbuilding in a **Limited Event** — the accumulated **Picks** (Draft) or the opened **Boosters**' contents (Sealed). The Pool, plus unlimited basic lands, is the universe the seat's **Deck** may draw from. It lives on the **Seat**, so it is authoritative only while the **Limited Event** exists; a saved **Deck** validates against its own **Deck Pool**, not against this one.
_Avoid_: Card pool (redundant), collection

**Deck Pool**:
The copy of a **Seat**'s **Pool** that lives beside a **Limited** **Deck** and is that Deck's own legality universe. Written whenever the Deck is saved and skipped when identical to what is already stored, so it stops being rewritten the moment the **Pool** stops changing. A Deck can never contradict its Deck Pool: the two are written in the same instant, from a **Pool** the Deck was built out of. It is what makes a **Limited** Deck outlive its **Limited Event** — the Event becomes the Deck's provenance rather than its authority, and legality is still **derived** (a **Deck Pool** is data, never a stored **Deck Legality**). Stored apart from the Deck row, because the deck list is a subscribed read and Convex bills a read by the whole document.
_Avoid_: Frozen pool (it is rewritten during a **Draft**), pool snapshot (there is only ever one), sideboard

**Limited Origin**:
What a **Limited** **Deck** was born from, as a canonical key: the **Limited Event**'s kind plus its **Pack Source** — `sealed:lea`, `draft:inv`, `draft:inv+ps` for a mixed booster sequence, `draft:cube:<slug>` for a cube. Copied onto the Deck, never resolved through the **Limited Event**, so it survives the Event's deletion exactly as the **Deck Pool** does. Deliberately coarser than the Event's full configuration: pack counts are not part of it, because they distinguish Decks nobody is trying to tell apart. It classifies, it never constrains — every **Limited** Deck has the same **Format** and the same rules; two Decks differing only in **Limited Origin** are equally legal. The label shown to a **User** is derived from the key, never stored beside it.
_Avoid_: Limited format (they are all one **Format**), pool source (collides with **Pack Source**, which is what the key is derived FROM), sub-format

**Limited Deck Archive**:
A view over the live **Limited** **Decks**, grouped by **Limited Origin**, with the Decks that have none in an unclassified group. A **User** sees their own and can open each one; an **Admin** also has a global, read-only view of every User's. A read model, never a store: it holds no snapshot, so renaming, editing or deleting a **Deck** changes the archive with it, and a Deck stays listed after its **Limited Event** is finished or gone.
_Avoid_: Deck history (it keeps no past versions), archived deck as a separate kind of **Deck** (it is the same row)

**Pool Arrangement**:
The **Seat**-scoped, server-persisted form of a **Column Layout** for a **Limited Event**: which of the **Seat**'s **Pool** cards sit in the **Maindeck** vs the **Sideboard**, plus each card's **Card Pins**. It is built up **during the Draft** — each **Pick** lands by default in the **Column** its **Mana Value** claims — and carries unchanged into the post-draft **Deck**-build: draft and deckbuild are one continuous surface, the build view merely dropping the active **Booster**. Distinct from the **Pool** itself (the authoritative card multiset on the Seat): the Arrangement is presentation/deck-intent over that multiset, never the legality authority. It is keyed by **Pool index**, not by **Card ID**, so two copies of the same card can sit in different **Columns**.
_Avoid_: Pool layout, seat layout

**Auto-Build**:
The server-side construction of a **Limited**-legal **Deck** from a **Bot Drafter**'s **Pool** at the end of a **Limited Event**. Plan-weighted: every settled **Archetype** the Pool holds above what its **Pack Source** would hand a Pool of that size (the same accumulated units the **Pick Heuristic** reads, discounted for unreviewed **Card Profiles**, minus the units expected from the Archetype's frequency in the scope — so a tag covering a quarter of the cube does not win by size) is a plan, weighed in proportion to that surplus, the deepest at full weight; a plan card's value gains a bonus scaled by the weights of the plans it carries, so a Pool split between two plans keeps both packages. It chooses its colours by **castable value** — every candidate colour set of one to five colours is built and the one whose Maindeck spells sum the most value times castability wins, so the colour count follows the Pool's fixing rather than a two-plus-a-splash rule — then fills the Maindeck by value alone: **Pick Rating**, plan weight, **Capability** fit and castability, lands sized to the curve. The drafter accumulated a plan; the builder finishes it rather than re-deciding it from pip counts. A Pool with no profiles, or no **Archetype** deep enough to count as settled, builds by colour and rating alone (`convex/limited/autoBuild.ts`, ADR 0073 Amendment I). The Deck is built ONCE, right after the Seat's **Pool** is final (or the Seat drops after that), by a scheduled build of its own, and stored: a later **Card Profile** or **Pick Rating** edit never changes a Deck already built. Until it is stored the Seat reads as not having a Deck yet. A bot's auto-built Deck is playable — a **User** can start a **vs-AI Game** against any bot **Seat**'s deck. A human can ask for the same builder over their own final **Pool** from the Limited deck builder (an "Auto-Build" button, `autoBuildMyLimitedDeck`): it is a suggestion rebuilt on each press and never stored, which the player then edits like any deck; a draft deck still shaped like the raw Pool (over 40 cards, no basic land) reads "not built yet" until it is built or trimmed.
_Avoid_: Autopilot, deck generation (too generic), two-colour build (the colour count follows the fixing)

**Play Phase**:
The stretch of a **Limited Event** after every **Seat** has a **Deck**, in which the event runs its Swiss **Rounds** (status `playing`, ending at `finished`). Entering it does not freeze the earlier artifacts: **Pools**, submitted **Decks** and **Auto-Built** bot decks stay readable — a Pool is never un-dealt — because they are exactly what the rounds are played and evaluated against. While it runs, free challenges and Play-vs-Bots are withdrawn; they return once the event is `finished`, labelled as unrecorded playtesting.
_Avoid_: Tournament phase, match phase (a Round contains Matches, the phase contains Rounds)

**Round**:
One Swiss round of a **Limited Event**'s **Play Phase**: a numbered set of **Pairings** covering every **Seat**, opened all at once and decided before the next begins. **Embedded** in the event document (with its pairings and their results) rather than living in its own table — the table is bounded at 8 seats × 3 rounds. A Round stamps its own `deadlineAt` from the event's **Round Deadline** when it opens.
_Avoid_: Turn, cycle

**Pairing**:
The unit inside a **Round**: two **Seats** matched against each other, or one Seat with a **Bye**. Keyed by **Seat** index, not by user — a bot Seat has no user. A Pairing is _chosen_ (with randomness among equal-score Seats) and therefore **persisted**, never re-derived, so a re-render can't disagree with what was actually played. It carries an optional result in **games won by each side** plus a `source` (`played` / `simulated` / `bye` / `timeout`) recording how the result came to be. A human Pairing gets a real **Match**; a bot-vs-bot Pairing is **evaluated** from both drafted decks, never simulated through the **GRE**.
_Avoid_: Matchup, match (a Pairing may have no Match at all)

**Games Format**:
Whether a **Match** is best-of-one or best-of-three (`bo1` / `bo3`). In a **Limited Event**, whether every **Round** **Match** of a **Limited Event** is best-of-one or best-of-three (`bo1` / `bo3`), chosen once at creation and fixed for the event's life. Bo3 is the default, so an unconfigured event plays like real Limited. Stored optionally (events predating the **Play Phase** carry nothing) but resolved to a definite value by a single tolerant reader, so the wire shape and every consumer only ever see a concrete format — no client re-implements the default. Maps to the existing Match's best-of setting at one seam.
_Avoid_: Match Format (that is the Format of the Decks at the Match), Format (the deck-construction constraint set), bestOf (the Match-flow field it maps onto)

**Match Format**:
The **Format** assigned to a **Match** when it is set up, which every seated **Deck** must match: a Deck is admitted when its Format equals the Match Format, and a **Freeform** Match Format admits every playable Deck. A table waiting for an opponent advertises it, so a joiner — and the picker for a Bot's Deck — is offered only admitted Decks.
_Avoid_: Games Format (Bo1/Bo3), Format Compatibility (the retired deck-against-deck predicate), game format (a Format is not a property of a single **Game**)

**Round Deadline**:
The optional per-**Round** clock of a **Limited Event**, configured at creation as a duration in **minutes** (not an epoch — each Round stamps its own expiry when it opens) and range-checked server-side. When it expires, an undecided human **Pairing** is closed as a loss with source `timeout`. Absent means the event has no clock: a relaxed table is never cut short. It is also how a Seat that goes away is handled — there is no explicit drop.
_Avoid_: Timer, **Pick Timer** (that's the per-**Pick** clock), time limit

**Match Clock**:
The optional per-**Player** chess clock of a Constructed **Match** (issue #2308), set in the setup wizard as **minutes per Player for the whole Match** (default 15 Bo1 / 25 Bo3; on by default against another Player, off against the Bot, never in Solo). A Player's clock runs while the **Game** is waiting on that Player — priority or any pending decision — and stops when it is not. Reaching zero loses the **Match**. The remainder carries from **Game** to **Game**; during **Sideboarding** both clocks are stopped and the step has a fixed 2-minute window. Distinct from the **Round Deadline**, a shared per-**Round** clock of a **Limited Event**.
_Avoid_: Timer, chess clock (informal), **Round Deadline** (shared, per Round), **Pick Timer** (per Pick)

**Bye**:
A **Pairing** with only one **Seat** — the odd Seat out at a table with an odd count — awarded the match win, worth the games its **Games Format** requires, with source `bye`. At most one per Seat per event.
_Avoid_: Forfeit, walkover (those imply an opponent who lost)

**Standings**:
The ranked table of a **Limited Event**'s **Seats** — match points, match record and game-win percentage — **derived at read time** from the recorded **Pairing** results, never stored. The complement of persisting the Pairings: persist what was _chosen_, derive what is _implied_, so the table can never disagree with the results it comes from.
_Avoid_: Leaderboard, ranking (implies persistence across events — explicitly out of scope)

**Limited (Format)**:
A **Format** whose **Deck Legality** is scoped to a **Pool** rather than to a card catalogue: the **Deck** carries its whole Pool — **Maindeck** (≥40, unlimited basic lands added freely) plus every unplayed Pool card in the **Sideboard** (no 15-card cap). Validation compares the deck's multiset (minus basics) against the authoritative Pool stored on the **Seat** (the deck references its **Limited Event** + Seat). **Sideboarding** between **Games** moves cards across the Pool boundary — already supported by the Match flow.
_Avoid_: Draft format (Sealed is Limited too), 40-card format

**Preset Deck**:
A curated, shared **Deck** that every **User** can pick but only an **Admin** can edit — the built-in decklists offered in the lobby. Has no **Owner**: it belongs to the application, not to a **User**. Identified by a stable **Slug** (not a Convex id) so external references (saved lobby selection, debug scenarios) survive edits. Distinct from a **User Deck**, which a single **User** owns and edits.
_Avoid_: Default deck, starter deck, template (overloaded)

**User Deck**:
A **Deck** owned and edited by a single **User**, private to them. The counterpart to a **Preset Deck**: same shape, but **Owner**-scoped and identified by its Convex id rather than a **Slug**.
_Avoid_: Custom deck, personal deck

**Format**:
The set of deck-construction constraints a **Deck** is built under — one of `freeform`, `alpha-40`, or `old-school`. Chosen at deck creation and immutable thereafter (cross-format reuse goes through export → new deck → import). Stored as a typed value on the **Deck** row; its rules live entirely in code (`convex/formats.ts`, the **Format Ruleset**), never in the DB (ADR 0036). Distinct from a **Match Format** (Bo1/Bo3), which is about how many **Games** a **Match** runs.
_Avoid_: Match format, Bo1/Bo3 (different concept), game mode

**Format Ruleset**:
The code-side rules for a **Format**: its label, allowed **Sets**, deck-size bounds, and a pure `validate()` seam producing the **Deck Legality**. Lives in the `FORMAT_RULES` registry in `convex/formats.ts`, imported by both server and client so the authoritative gate and the live builder panel never disagree. In the foundation slice the validators return no reasons (every deck is legal); later slices add Old School's restricted/banned lists and Alpha 40's rarity/category budgets.
_Avoid_: Format config, format data (it is code, not DB data)

**Deck Legality**:
Whether a **Deck** satisfies its **Format**'s **Format Ruleset** — an `isLegal` flag plus a list of failure reasons. Always **derived** at read time from the deck contents + the code-side rules, never stored, so a ruleset or card-pool change reclassifies every deck with no migration.
_Avoid_: Validity (too generic), legal flag (it carries reasons too)

**Slug**:
A stable, human-readable string key for a **Preset Deck** (e.g. `mono-red-burn`), derived from its name at creation and immutable thereafter. The public identity used wherever a preset is referenced outside the DB (lobby selection persisted client-side, debug scenarios). Distinct from a Convex id, which is random and per-row.
_Avoid_: ID (overloaded), handle, key

### Identity

**Player ID**:
An opaque string handle for a **Player** in a **Game**. For two-player games, equals the user's Convex ID. For **Solo Mode**, suffixed with `-p1`/`-p2`.
_Avoid_: User ID (different concept)

**Controller**:
The **Player** who currently controls a **Permanent** or **Spell**. Defaults to **Owner** but can change via effects.
_Avoid_: Player (too vague when control changes)

**Owner**:
The **Player** who started the game with a card in their **Deck**. Never changes. **Tokens** are owned by the **Controller** who created them.

**Acting Player**:
The **Player** who answers the prompts (card choice, **Targets**, X, mode, additional-cost picks, mana-source selection) for a **Cast** or **Resolve** whose **Controller** is someone else. Normally the **Acting Player** equals the **Controller**; they diverge only when one **Player** is deciding on another's behalf (Word of Command: WoC's **Controller** is the **Acting Player** for a card cast/played from the controlled **Player**'s **Hand**, while the controlled **Player** remains its **Controller** and supplies its resources). Carried as `actingPlayerId` on the cast state and on the resulting **Stack Item** so the override persists through that item's **Resolve**.
Under **Turn Control** the same split covers a whole turn: the controller is the **Acting Player** for every decision of the controlled **Player**'s seat, and nothing is carried on the prompt — `actingPlayerFor` (`convex/gre/turnControl.ts`) answers it from the state (ADR 0181).
_Avoid_: Decision-maker, proxy player, controller (that's whose object it is, not who decides)

**Turn Control**:
One **Player** makes every choice and decision of another during that **Player**'s next **Turn** (CR 724; Mindslaver, Emrakul, the Promised End). Only who decides changes: the controlled **Player** is still the active one, objects keep their **Controllers**, and costs are paid with the controlled **Player**'s own resources. Kept as `GameState.turnControls` — pending until that **Player** actually takes a turn, active for the whole of it — and never read by the rules: the surfaces that ask "who answers for this seat?" (owed players, mutation authority, the viewer, the **Projection**, **Phase Stops**, the **Bot**) map the seat to its **Acting Player** (ADR 0181). The controller sees the controlled **Hand** and face-down cards; conceding stays the controlled **Player**'s own.
_Avoid_: Mind control (that is an object changing **Controller**), possession, seat takeover

**Admin**:
A **User** flagged with elevated rights (`isAdmin` on the users row). The only **User** allowed to create, edit, or delete **Preset Decks**. The flag is the sole authority — server mutations check it directly; hiding controls in the UI is cosmetic only. Distinct from a **Player** (a seat in a **Game**) and from **Owner** (deck/card ownership in a **Game**).
_Avoid_: Superuser, moderator, root

**Match Record**:
One **User**'s permanent line about one finished **Match**: opponent, **Format**, **Deck**, result, score, how it ended. Written once per **User** when the **Match** finishes, whichever way it finishes, and never changed by what happens to the **Match**, which is deleted later. A Bo3 is one record. The source of every "Matches" number an **Admin** sees; nothing before the first record is counted (`convex/userActivityStore.ts`, issue #15571).
_Avoid_: Game history, match log (there is no event log)

**Activity Status**:
Whether a **User** is coming or going, derived when read and never stored: New (joined in the last 14 days), Active (seen in the last 7), Fading (seen 8 to 30 days ago), Gone (longer, or never). "Seen" means the app was open and visible while signed in, not that a **Match** was played.
_Avoid_: Online status, churn

### Interaction

**Play Area**:
The viewport MINUS the board's right strip (`--right-piles-w`). The right strip is reserved for the **piles** (library/exile/graveyard), the controller phase pod, and the lateral card preview, and is visually decoupled. Play-area content (dialogs, combat panels, the **Stack**) centers/anchors on the play area via the shared `.play-area-center-x` utility (`left: calc(50% - var(--right-piles-w)/2)`), so it sits over the play area, not the full viewport. The desktop seat medallions are not centered: they stand in the two left corners (issue #13159). Left-side dev overlays (**Debug** panel, AI-decision trace) simply float over the edges and never reserve width or affect centering. Portrait collapses the strip to `0px`, so everything centers on the full viewport.
_Avoid_: Board area, canvas

**Card Preview Overlay**:
A full-screen centered overlay showing a card's art and oracle text at maximum legible size. On touch devices, triggered by **Long-Press**. On desktop, the lateral zoom panel serves the same purpose (triggered by hover).
_Avoid_: Tooltip, zoom (overloaded — "zoom" is the desktop variant)

**Action Sheet**:
The bottom sheet the **Card Menu** becomes when the opener is a touch or the pointer is coarse: the same rows, full width. Never a second set of choices.
_Avoid_: Context menu, popup

**Long-Press**:
A 400ms sustained touch on a card that opens the **Card Preview Overlay**. Cancelled if finger moves >10px (scroll intent). Provides visual feedback via progressive scale (1.05×).
_Avoid_: Long tap, press-and-hold

**Peek/Lock**:
The dismiss model for the **Card Preview Overlay** on touch devices. Release before 1s = peek (closes immediately). Hold >1s = lock (stays open, dismiss via tap on backdrop).

### Flow

**Expected Input**:
The single authoritative declaration of what the **Game** is waiting for at a stable point: which **Player** must act and what kind of input is legal (choice, target, priority, blockers). Maintained by the engine — every game mutation is gated against it, and UI, bot, and timeout all read it as their one contract. The explicit form of the game's waiting-state machine.
_Avoid_: Waiting state, pending state, game mode

**Announce**:
The first step of **Casting**: the client declares intent to cast a card. Reserves the card, puts it on the **Stack**, and waits for target selection and mana payment.
_Avoid_: Start casting, begin cast

**Cast Commit**:
The one server step that turns an answered **Cast** announcement into a **Spell** on the **Stack**: pay the mana leg and capture what it produced (the riders, the mana actually spent, the one-shot substitution grant it consumed), pay every other cost leg the announcement answered (life, the hand leg, the graveyard exile picks, convoke, the filtered sacrifice or exile), spend the **Graveyard Play Permission** that licensed it, move the card out of the **Zone** it is cast from, build the stack item with its cost record and its **Cast Provenance**, apply the announced cast mode's characteristics, place the item and announce the cast (CR 601.2h–i). It takes a plan whose legs are already answered and applies it — it never decides WHICH payments a cast owes; that stays the **Payment Park** commit gate, the one owed-payment seam. Every server path that commits a cast — the deferred park commit, the immediate announcement branches, the targeted commit and a cast made during **Resolution** — is a caller, so a new cost leg or stack-item stamp is written once. The search has its own kernel of the same shape, and the two are pinned to produce the same cost record.
_Avoid_: Commit path, commit site (there is one), cast sequence, "put on the stack" (that is one of its steps), **Announce** (that is the first step of casting — the commit is the last)

**Payment Park**:
A cost-payment decision suspended inside the announcement window of a **Cast** or an **Activated Ability** (CR 601.2 / 602.2), while the object is announced but not yet on the **Stack**: which permanent to sacrifice, which card to discard or exile, which creatures to tap. The announcement stays parked and cannot commit until the payer submits the pick — mana coverage alone is never enough. Distinct from a **Pending Choice**, which happens mid-resolution, after the object is already on the **Stack**. The engine's commit gate is the single authority on which payments a given announcement still owes.
_Avoid_: Pending Choice (that one is mid-resolution), **Entry Park** (that one is entry-time), picker, prompt, parked choice

**Pending Choice**:
A mid-resolution decision point where a **Spell** or **Ability** requires a **Player** to make a selection (choose targets, divide damage, search library). **Priority** is frozen until the choice is submitted.
_Avoid_: Prompt, dialog, selection, **Payment Park** (that one is announcement-time)

**Private Choice**:
A **Pending Choice** projected only to viewers who may act for its chooser, because the mere existence of the prompt would disclose hidden information — a **Miracle** reveal window exists only when a miracle card was in fact drawn. The opponent sees the pause and nothing else, which is exactly what they would see across a table.
_Avoid_: Hidden choice, secret prompt (the choice is not secret to the player making it)

**As-Enters Choice**:
A decision a **Permanent** requires before it enters the **Battlefield** (CR 614.12a): which colour, which name, which body, which **Permanent** to copy, which host to enchant, whether to pay a cost. It belongs to the entry, not to the **Cast** — the same choice is made whether the **Permanent** is cast, reanimated, put onto the **Battlefield** by an effect, created as a **Token**, or played as a land.
_Avoid_: ETB choice (that reads as a **Triggered Ability**, which resolves once the **Permanent** is already there), mode (a modal **Spell**'s mode is announced instead, CR 601.2b), entry replacement

**Entry Park**:
A **Permanent** held outside every **Zone** while its **As-Enters Choices** are answered. Being in no **Zone** is the point: no **SBA**, no layer, no **Target** and no projection can reach it, and the entry completes only once every choice has been submitted. The entry-time sibling of the **Payment Park**.
_Avoid_: Staging, limbo, pending entry, **Payment Park** (that one is announcement-time)

**Numeric Nomination**:
A **Pending Choice** whose answer is a NUMBER rather than a set of cards or a yes/no: "choose a number", and — when it also pays — "pay any amount of mana" / "you may pay {X}" (CR 107.3f, where X is not defined by the ability's text and the controller chooses it _as the ability resolves_, never at announcement). One prompt carries the whole decision: nominating **zero** IS the decline, so there is no follow-up accept/decline question. The nominated amount becomes a value a later step of the same **Effect Script** reads back. Its ceiling is the payer's live spendable mana, recomputed when the answer arrives rather than frozen when the prompt opened — a paying nomination holds the same mana window a may-pay does, so the payer may keep tapping lands while it is open. Used by Errant Minion, Power Leak, and Decree of Justice's cycling trigger.
_Avoid_: X prompt (the announced **Cast**-time {X} is a different decision, CR 107.3a), amount dialog, pay-or-decline

**Opening Roll**:
The scene that opens a **Match**'s first **Game**: one d20 per seat, the higher chooses who plays first. It shows a decision the server has already made — the two numbers derive from the Match's identity, never tie, and are stored nowhere. Not a **Random Reveal**, whose outcome the engine draws and persists. Games two and three have none: the previous Game's loser chooses (CR 103.1).
_Avoid_: Coin toss (the former name), die roll (a card effect)

**Random Reveal**:
A special **Pending Choice** where the engine — not a **Player** — produces the value: it draws a random outcome from the seeded PRNG, persists it, and suspends the resolving step **before the consequence is applied**, so both clients can animate the outcome first. For coins it carries the whole **Flip Sequence**, its source (the card printing the ability, and the controller) and the Oracle excerpt the flip comes from, all public (CR 705). The flipper's client acknowledges when the animation ends, a Bot flipper waits the same duration, and a viewer's overlay plays to its end; the engine then resumes and applies the effect. Generalizes over **Coin Flips** and future die rolls.
_Avoid_: Random prompt, RNG dialog

**Flip Sequence**:
Every coin one effect flips, drawn at once from the seeded PRNG and shown in one **Random Reveal**: an ordered list of flip records, each naming the flipper, the face, the outcome (win, lose, or none when the effect only reads the face, CR 705.2) and its round. Coins flipped together share a round. It ends on a stop rule: a fixed count, the first loss, or a caller's predicate over a round. Its faces are persisted and read back on resume, never re-rolled; `SpellContext.requestFlipSequence` is the one primitive that draws one.
_Avoid_: Flip series (ADR 0144's Op, one caller), coin batch

**Coin Flip**:
A **Random Reveal** with two faces (CR 705.2), defaulting to WIN / LOSE relative to the flipping **Player**: a **Flip Sequence** of one. The drawn bit is generated once and read back on replay — never re-rolled. Used by Bottle of Suleiman, Mijae Djinn, Ydwen Efreet.
_Avoid_: Heads-or-tails (unless a card overrides the face labels), toss

**Pass Turn**:
A **Player**'s standing intent to yield the rest of the current turn. Permissive: it gives up response windows and turn-based decisions, so **Drain Auto-Pass** resolves the **Stack** and confirms attackers, blockers and damage on that **Player**'s behalf. Can be cancelled.
_Avoid_: Auto-pass, fast-forward

**Pass Until Action**:
A **Player**'s standing intent to yield the rest of the current turn _until the opponent acts_. Permissive like **Pass Turn** while nothing new happens — **Drain Auto-Pass** passes through empty-**Stack** steps for that **Player** — but it stops the moment **Priority** reaches that **Player** with a new opponent-controlled spell or ability on the **Stack** (a trigger counts by its controller, not by who caused it), hands them a real response window and is consumed. Objects already on the **Stack** when it was armed never stop it. Queued when pressed without **Priority**, cleared at turn advance, cancellable through the same path as **Pass Turn**. Arming it replaces that **Player**'s standing **Pass Turn** in the same move, and arming **Pass Turn** replaces it: the two never stand together.
_Avoid_: Soft pass, F4, yield

**Phase Stop**:
A per-**Phase**, per-side (own turn / opponent's turn) preference for where a **Player** wants to be handed **Priority**. Strict: a **Phase** with no stop is passed through only when nothing is awaited — never past a non-empty **Stack**, a pending choice or target, or a turn-based combat decision. Owned by the **Player**, not by the **Game**, and mirrored to the server so **Drain Auto-Pass** can honour it without a round-trip per **Phase**. The stored preference is the _complement_ of the stop the UI shows.
_Avoid_: Auto-pass, auto-skip, phase skip

**Drain Auto-Pass**:
The engine-side loop that applies consecutive passes after a **Priority** change without round-trips to the client. Honours **Pass Turn**, **Pass Until Action** and **Phase Stop**, each with its own semantics — the permissive one may resolve the **Stack**, the strict one never may, and **Pass Until Action** stops on the opponent's next spell or ability.
_Avoid_: Auto-pass chain, cascade

**Yield**:
A **Player**'s standing intent not to be handed **Priority** while one specific ABILITY is on top of the **Stack**. Its identity is _(card, which ability)_ — never a stack object and never a permanent instance — so it covers every future firing of that ability of that card, on any copy of it and after any **Zone** change, and covers neither a different ability of the same card nor the identically-worded ability of a different card. Client-side and per seat, cleared in bulk from the **Stack** panel or the in-game menu and per card from the permanent's own menu. Strict like a **Phase Stop**: it never fires while any input is owed. Lives only inside one **Game** — never stored beside the per-user settings.
_Avoid_: Auto-yield (as the domain term — the user-facing per-card menu label IS "auto-yield"), auto-pass, skip, mute

**Auto-answer**:
A **Player**'s remembered answer to one optional-action prompt ("you may …" during resolution) — "Always yes" or "Always skip" — given automatically the next time that same prompt comes back. Its identity is a **Yield**'s _(card, which ability)_ plus which prompt within that ability's resolution, so two "you may" prompts of one ability never share an answer. "Always yes" exists only for a prompt that needs no further input: nothing with a cost is ever paid unattended. The client submits the answer through the same move the button makes, re-validated by the server. Per seat, lives only inside one **Game** beside the **Yields**, listed and removable in "Manage yields", cleared with them.
_Avoid_: Auto-pay, always-yes rule, auto-accept, remembered choice

### Manual Play

**Manual Game**:
A game played without the **GRE** — no rule is enforced and no action is automated. Players move cards, tap, adjust life and counters by hand, and agree between themselves on legality. Hidden information is still server-enforced (projected per viewer). Every printed card is playable because no **CardDefinition** is ever hydrated — the card image alone is all the client needs.
_Avoid_: Tabletop game, free-form game, cockatrice (as a domain term — the user-facing label of a **Manual Game** IS **Cockatrice Mode**, see Surfaces)

**Manual Stack**:
The sixth zone of a **Manual Game** (`ManualZone` = library · hand · battlefield · graveyard · exile · **stack**): ONE game-wide list of cards on `ManualGameState.stack`, last entry on top (CR 405), not one per seat — two per-seat stacks would lose the LIFO order across players. Only cards go on it; an ability is announced with an arrow or out loud. Like every zone it is moved into and out of by menu (`Move to stack`) or drag, and nothing infers where a card goes when it leaves: the player picks, every time. Rendered by the shared stack column. Not the GRE's **Stack** (`GameState.stack`, engine-resolved). Issue #2351.
_Avoid_: Resolve (there is no Resolve verb), per-player stack

**Manual Deck**:
A deck built for **Manual Mode**, carrying `format: "manual"`. It is REJECTED by the real engine (fail-closed in `createGame`/`joinGame`/`createSoloGame`) but a real-format deck IS playable in a **Manual Game** — both address cards by the same Scryfall print UUID.
_Avoid_: Cockatrice deck, free deck

### Surfaces

**Feedback Event**:
One thing an action did that a player should see happen — damage dealt, a permanent leaving the battlefield, a counter placed, a spell countered — declared by the engine as part of the action's outcome and played once by the client. The client never infers one from the difference between two snapshots. It is transient presentation data, not history: the snapshot stays the source of truth.
_Avoid_: Game event (the engine's internal trigger input), event log (there is none), animation (what the client does with one), notification

**Attachment Peek**:
How the board shows the **Attachments** of a **Host** at rest: their corners behind it, and in front of them the count badge with every **Attachment**'s counters. It is art, not a control of the attachments: pointing at it or tapping it opens the **Attachment Spread**.
_Avoid_: cluster (the cards a permanent holds in exile), stack (a zone), pile (the scrolling dialog)

**Attachment Spread**:
A **Host**'s **Attachments** laid out in full beside it, over the dimmed board, opened from the **Attachment Peek** (issue #15124). Each card is the real one: it opens its **Card Menu** and can be chosen as a target. When the screen cannot hold them all the scrolling pile opens instead.
_Avoid_: fan (identical permanents sharing one footprint), pile, popover

**Card Menu**:
The form a question takes when it concerns ONE card: a menu anchored to that card, opened by a left click, listing its choices with their full text. One of the four surface forms, beside **Board Guidance**, **Focused Choice** and the ordinary dialog outside a game.
_Avoid_: Context menu (the right click is the card preview), ability picker, popover, dropdown

**Board Guidance**:
The form a question takes when the player answers it by acting ON the board (picking targets, attackers, blockers): the request is stated in the controller pod and the board highlights what can be picked. Nothing covers the board.
_Avoid_: Targeting banner, prompt, hint, toast

**Focused Choice**:
The form a question takes when it needs its own space (ordering, look-and-pick, dividing into piles): one shared central container that blocks the game, and can be collapsed into the controller pod to look at the board — which stays look-only — and reopened.
_Avoid_: Modal, choice dialog, picker (names a body, not the form), overlay

**Page Model**:
One of the five declared building blocks every page outside a game is made of: the page container with its header, tabs, the choice group, the card and deck tiles, and the empty / loading / error states. Each has a specimen on the design-system page; a page built outside them is refused by the engagement guard.
_Avoid_: Layout, template, page component, pattern

**Viewport Matrix**:
The five emulated viewports every UI-affecting change is measured at: phone portrait 390×844×3 touch, phone landscape 844×390×3 touch, tablet portrait 820×1180×2 touch, tablet landscape 1180×820×2 touch, desktop 1440×900×2. Semantic breakpoints align to it; the headless probe reports occlusion / zero-size / stranded per viewport. ADR 0101.
_Avoid_: Three viewports (the retired rule), responsive check (too vague)

**Walked Surface**:
One screen state the headless browser lane can reach by a fixed click sequence and measure at every viewport of the **Viewport Matrix** — a route plus whatever the walk opens on it (a dialog, a sheet, a pile). Named by a stable id; the unit the lane reports on and the unit a diff is scoped to.
_Avoid_: Page (a surface may be an overlay on one), screen (ambiguous with the device), route (several surfaces share one)

**Specimen Row**:
A **Walked Surface** that opens ONE overlay component from fixture props on the design-system census page (`/admin/design-system` § 16–18: `dlg-*`, `pick-*`) and measures that layer. It is scoped to a diff by the closure of the module it mounts plus its section's (the page module that renders the openers and fixture props for its rows) plus the page's shared scaffolding — never by the page's whole route closure, which every row on the page shares (issue #4913, ADR 0131 amendment). The full walk of every surface (`check:ui --all`) is run by hand only, never by an automated run — batch health, `release` included (issue #6143).
_Avoid_: Specimen surface (the census page's other sections are specimens too, but static), dialog surface (a board dialog walked on the game route is not one)

**Floor**:
A count the lane holds at zero on every **Walked Surface**, at every viewport, with no per-surface exception: zero-size cards or controls, cards or controls stranded outside any scroll port, serious or critical axe violations, horizontal overflow. A nonzero reading is a regression, never carried debt — the fix is in the tree, not in a budget.
_Avoid_: Budget, ceiling, threshold (a floor has no number to record — it is zero by definition), known debt

**Shape Reading**:
A count the lane measures and prints but never gates: how many cards overlap (a fanned hand, a stacked pile), how many controls sit under an open sheet, how many tap targets fall under 44px, how many scroll ports are taller than their box. It describes the screen as designed and moves with the position on it; it is diagnostic output for the reader of a receipt.
_Avoid_: Budget cell, ceiling, `cardsOcc` as a floor (it was one before the invariant gate)

**Named Assertion**:
A promise a **Walked Surface** declares about one named element on it — that a control is reachable (visible, stable, the element that answers a pointer at its own centre, so neither covered nor stranded), that something is visible, or that a subtree passes contrast — checked at every viewport and printed on the receipt by its label. Every surface declares at least one; a surface with none is a coverage hole the offline guard refuses. The positive half of the lane, beside the **Floors**.
_Avoid_: Precondition (a walk step that decides whether the surface was reached — it fails as UNWALKED, not as a broken promise), smoke check, expectation

**Infra Verdict**:
The third outcome of a **Walked Surface** at a viewport, beside pass and fail: the walk was cut short by the machine, not by the tree — a backend function past its execution limit, a server error, a navigation that never answered, a cell attempt that outlived its deadline — recognised by its signature in the console and named on the receipt with that signature and the machine load. The lane retries the surface, waiting for the load to drop, before it stands; when it stands the surface is unproven, never failed, and never green.
_Avoid_: UNWALKED for a load red (UNWALKED is the walk's own inability to reach the surface on a quiet machine), flaky, timeout (one signature of several)

**Settled Screen**:
The state a **Walked Surface** must reach before anything on it is measured: its own ready marker is up (the component says its data has arrived), and for a short quiet window nothing animates, nothing is in flight to the backend, and no measured box has moved. A screen that never settles is an **Infra Verdict**, not a reading; a reading taken before settling is what a flap is.
_Avoid_: Fixed sleep, `networkidle` (blind to the realtime socket), loaded (the data can be in and the screen still moving)

**Verdict Block**:
The part of a browser-lane receipt the merge gate re-derives and enforces: one line per **Walked Surface** and viewport carrying its outcome (pass, fail, **Infra Verdict**, unwalked), any **Floor** it broke and every **Named Assertion** by label. Deterministic by construction, so it can be compared byte for byte against what the diff's scope owes.
_Avoid_: Receipt (the whole printout, diagnostic block included), census

**Diagnostic Block**:
The rest of the same receipt, printed for the reader and ignored by the merge gate: the **Shape Readings**, the machine load at start and end, the signature behind each **Infra Verdict**, wall time. It may differ between two runs of one tree without meaning anything.
_Avoid_: Known debt, budget notes

**Shell Mode**:
Which chrome a route wears. **Browse** (lobby, decks, limited list, profile): top bar on desktop/tablet, bottom nav on phone. **Immersive** (board, **Draft Room**, deckbuilder): no persistent nav, a contextual bar with an explicit Exit and an overflow menu. One `AppShell` decides from the route. ADR 0101.
_Avoid_: Fullscreen (that is a browser state), header-less

**Draft Room**:
The immersive surface where a **Player** picks from the current pack: own route `/limited/$eventId/draft`, a thin bar (pack n/3 · pick n/15 · direction · timer · waiting-pack dot · **Table Ring** · pool toggle), the pack grid and the pool. On phone it has exactly two **Snap Stops**. Sealed uses it in reveal mode. ADR 0101.
_Avoid_: Draft arena (the retired #2404 name), draft page, event page (that is the antechamber)

**Snap Stop**:
One of the two resting positions of the phone **Draft Room** (`scroll-snap-type: mandatory`, no intermediates): Pack 85 / Pool 15 and Pack 15 / Pool 85 in portrait; Pack 80 / **Sneak-peek Column** 20 and collapsed-pack 20 / pool-columns 80 in landscape. The visible 15–20% of the other pane is its live tab and a drop target. ADR 0101.
_Avoid_: Tab (it is not a tab switch — the other pane stays visible), page

**Sneak-peek Column**:
The 20% right column of the landscape **Draft Room** at the pack **Snap Stop**: the picks as one vertical Arena-style pile, the Sideboard count, and the actions bar under it (Pick / → SB / Inspect for the selected card). Dropping a card on it picks it. ADR 0101.
_Avoid_: Pool strip (that is the portrait form), sidebar

**Peek Panel**:
The non-modal panel a tap opens on an editing surface (**Draft Room**, deckbuilder, search): the selected card's thumb, name, type, and a 44px CTA row (`→ Side` / `→ Pool` / `Move to…` / `Inspect`, or `Pick` / `→ SB` / `Inspect`). Portrait = bottom sheet, landscape = right rail, tablet = fixed rail. The CTA row is the primary move path on touch; long-press drag is the power-user path. ADR 0101.
_Avoid_: Action Sheet (that is the board's modal list of legal actions), card menu, toolbar

**Inspect Overlay**:
The **Card Preview Overlay** as opened from a **Peek Panel** CTA (or hover on desktop) on an editing surface: ≤100dvh, art | scrolling text in landscape, the surface's own actions inside it (builder: `→ Side`, `Move to…`; draft: `Pick`, ‹ › to step). In the **Draft Room** a tap anywhere except `Pick` closes it. Same component as the board's overlay; the trigger differs (no hold-preview on editing surfaces — long-press is drag there).
_Avoid_: Zoom, preview (say which: board preview vs inspect)

**Table**:
A **Match** (Constructed) or a **Limited Event** a player is seated at, from the moment it is created or joined until it closes. A player may sit at several Tables at once; the lobby's **Your Tables** section lists them with their phase (waiting for an opponent, Game 2 of a Bo3, your turn; draft, deckbuild, Round 3).
_Avoid_: Open table (reads as "a table I can join" — joining lives in the setup flow), active game (a Table is the Match, not one Game)

**Table Ring**:
The Arena-style dialog showing the draft table: seats, names/avatars, queued packs per seat, passing direction, self at the bottom. Opened from the **Draft Room** bar or the antechamber; never a dominant page element.
_Avoid_: Seat ring, table view, lobby ring

**Arena Mode**:
The user-facing label of a **Game** run by the **GRE** — rules enforced by the engine (vs Bot, **Solo Mode**, multiplayer). A label in the Play panel's game-mode selector, not a domain term. ADR 0101.
_Avoid_: Rules enforced, engine mode, classic, real game

**Permanent Stack**:
Two or more of a player's permanents that share the same name and the same clean state (no counters, damage, attachments or other alteration), fanned into one footprint on the battlefield with a count badge — presentation only, never the spell **Stack**. A change of state pulls a permanent out of its stack.
_Avoid_: Stack (the spell stack), pile (that is a zone), group

**Engine View**:
The part of the **Card Preview Overlay** that shows how the **GRE** read the card: its keywords, targets, effects, triggered and activated abilities as a tree of nodes with parameter chips, read from the card's definition, with a badge saying whether it is Effect Script or a hand-written protocol card, and a way to report a problem. Beside the live Oracle text, never instead of it.
_Avoid_: Parse panel, debug view, AST

**Skin**:
The visual identity layer of every surface — token values, type faces, panel frame, materials, motion — as distinct from the **Layout** (the viewport matrix, shell modes, zones and affordances of ADR 0101). A skin change moves nothing and removes no affordance; it changes how the same things look. Identity v4 (2026-08) is a skin: "quiet chrome, loud world" — cold graphite ground, monochrome ivory chrome, the colour left to card art, mana and game-state signals.
_Avoid_: Theme (too small — a theme is one value set inside a skin), restyle, redesign (that word implies layout)

**Mode Tile**:
One of the large art-backed tiles on the lobby's main menu, one per way to play (Play vs Bot, Solo game, Open a table, Limited). Selecting a tile arms the **Loadout**'s primary action; it never starts anything by itself.
_Avoid_: Card (overloaded), hero, banner

**Loadout**:
The lobby panel that shows the active deck (featured art, name, colours, size, format, legality) with the match settings (Bo1/Bo3) and the single primary action for the selected **Mode Tile**. There is exactly one.
_Avoid_: Active deck panel (that is its contents), play panel, sidebar

**Deck Shelf**:
A horizontal, scrollable row of small deck tiles (featured art + name) under the **Loadout**; one shelf per source (your decks, presets). Picking a tile swaps the **Loadout**.
_Avoid_: Deck list (the tabular form), carousel, grid

**Cockatrice Mode**:
The user-facing label of a **Manual Game** — a free table, any printed card, the players call the rules. Picking it filters the deck list to **Manual Decks** and swaps the action set (Solo table · Open a table). A label, not a domain term. ADR 0101.
_Avoid_: Tabletop, manual mode (in UI copy — the domain term stays **Manual Game**), free play

## Rules Consultant

An adjacent service, not part of the engine (ADR 0142). These are the terms Tolaria uses where it meets it; the service owns their full definition.

**Rules Consultant**:
The service that answers a rules question by consulting printed sources — the vendored CR, a card's Oracle text, its **Rulings** — and never by recall. It reads no Tolaria code and holds no authority over play: it advises, and every claim it makes is traceable to text it printed.
_Avoid_: Judge (that role carries real authority), rules bot, oracle (taken — see **Oracle Compiler**), assistant

**Consultation**:
One thread of question and follow-ups between a person and the **Rules Consultant**, owned by the pair of **Issuer** and subject and bounded in length. It holds the questions and the **Advisories**, never the consultant's working steps.
_Avoid_: Conversation, session, chat, thread

**Advisory**:
One answer the **Rules Consultant** gives inside a **Consultation**: the question as it understood it, its conclusion, the **Rendered Citations** that support it, and what it could not establish. Never a **Verdict** — that word is the Bot's — and never a **Ruling**.
_Avoid_: Verdict, ruling, judgement, opinion, answer

**Ruling**:
A note about one card published by Wizards or by Scryfall, carrying its source and date. Wizards' are official; Scryfall's are that site's own commentary and are never presented as official. The **Rules Consultant** cites Rulings; it never produces one. Tolaria shows a card's Rulings in the **Card Preview Overlay** only when a player asks for them, and never holds them at rest: they are Scryfall's to serve, not part of the **Card Corpus**.
_Avoid_: Errata, FAQ, clarification, official answer

**Rendered Citation**:
A reference to a source — a CR subrule, a **Ruling**, a line of Oracle text — that the **Rules Consultant** writes as a handle and the server replaces with the printed text, stamped with the CR revision and a hash of what was printed. It is what makes an **Advisory** checkable: a handle that resolves to nothing is a claim from memory, and the stamp is why the same handle cannot come to mean something else in silence.
_Avoid_: Citation (unqualified — that is the code's CR citations and their ledger), quote, source link, reference

**Issuer**:
A registered client of the **Rules Consultant** that authenticates its own users and vouches for them with a short signed token carrying an opaque subject and a tier. Tolaria is the first. The consultant knows an Issuer's users only by that subject, never by account, nickname or email.
_Avoid_: Tenant, app, consumer, client (too vague)

## Example Dialogue

> **Dev**: "When a creature dies, we need to move it."
> **Domain**: "A **Creature** that dies moves from the **Battlefield** to its **Owner**'s **Graveyard**. That's an **SBA** — it happens automatically before any **Player** receives **Priority**. If anything triggers on death, those **Triggered Abilities** go on the **Stack**."
>
> **Dev**: "What if a card gives all creatures +1/+1?"
> **Domain**: "That's a **Static Ability** on a **Permanent**. It applies continuously via the layer system — no **Stack** involvement. Each **Card Instance** on the **Battlefield** gets modified power/toughness. The **Card Definition** stays unchanged."
>
> **Dev**: "Player wants to Lightning Bolt a creature."
> **Domain**: "The **Player** **Announces** Lightning Bolt — it goes on the **Stack** as a **Spell** with a **Target**. The opponent gets **Priority** to respond. If both pass, it **Resolves**: the **SpellContext** calls `damage(target, 3)` on the targeted **Card Instance**. Then **SBAs** check if the creature has lethal damage."
