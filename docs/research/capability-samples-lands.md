# Capability Samples of the Lands cluster (ADR 0192, first wave)

> **Measured at `7af0cd0c5` (2026-12-16)**

Read on 2026-12-16. Samples drawn at 7af0cd0c5 with seed 7 (PR #12989), judged
by the owner in the Card Profile editor.

## The question

Which of the four Lands rows may enter the Generated Vector? A row passes with
at most 3 wrong of 30 tagged cards (precision) and at most 6 missed of 30
untagged ones (recall); a smaller half is held to the same rate, rounded down.

## Result

131 questions on 127 cards, all answered.

| row                           | precision (wrong / drawn) | recall (missed / drawn) | outcome |
| ----------------------------- | ------------------------- | ----------------------- | ------- |
| `land-enters` provides        | 0 / 30                    | 1 / 4                   | miss    |
| `land-enters` requires        | 1 / 30                    | 0 / 2                   | pass    |
| `lands-in-graveyard` provides | 0 / 30                    | 3 / 3                   | miss    |
| `lands-in-graveyard` requires | 1 / 30                    | 0 / 2                   | pass    |

- **`land-enters` provides** missed Nadu, Winged Wisdom: the rule did not read
  a triggered ability the card grants to other permanents.
- **`lands-in-graveyard` provides** missed Mana Vortex (each player sacrifices
  a land), Safe Haven (its optional sacrifice was a closure) and Demonic Hordes.
- **Wrong tags**: Fastbond (its trigger is the price of the land plays it
  gives) and Sacred Ground (it answers only an opponent's effect).

## A judgement the owner changed after the reading

Demonic Hordes was first judged a provider. Asked whether a land lost as a
penalty counts, the owner ruled that only a land its controller can choose to
put there does, and the judgement became NO. The outcome of the row is the same
either way: 2 missed of 3 is still a miss.

## How far the recall halves can be trusted

They are small because few cards were nominated, and the nominations were read
from Oracle texts cut at about 200 characters. A second scan over the full text
of every untagged card found:

- nothing more for the two requires rows;
- nothing more than Nadu for `land-enters` provides;
- for `lands-in-graveyard` provides, a whole family the sample had not shown:
  cards that make every player sacrifice a land.

## What changed after it

The two provides rules now read:

- a trigger the card grants to permanents (Nadu);
- a sacrifice asked of every player, or of whoever controlled a creature that
  died (Tremble, Mana Vortex, Earthlink);
- a static price paid in lands (Drought, Flooded Woodlands, Reclamation);
- the retrace a card grants (Six).

Bodies that were closures now carry a script: Earthlink and Gaea's Touch as
their real body, Safe Haven, Pox, Worms of the Earth, Psychic Allergy and
Infernal Denizen as a sketch beside it. Gaea's Touch was missed by the second
scan too, and found by a third.

`land-enters` provides went from 198 tagged cards to 200, `lands-in-graveyard`
provides from 314 to 336.

## The second ruling, and the second draw (2026-12-16)

The owner ruled that a card destroying every land, or every land its controller
has, provides `lands-in-graveyard`: they pick the moment (Armageddon, Ravages of
War, Jokulhaups, Obliterate, Devastation, Desolation Angel, Soulscour,
Worldslayer). One land type (Boil) or a target land (Stone Rain) does not. The
rule also reads "keep some lands, sacrifice the rest" (Global Ruin, Cataclysm),
and `land-enters` a land token (Temporal Anomaly). Tags: 346 and 201.

Both provides rows are drawn again, seed 8, over those tags:

| Row                           | Precision | Nominees | Already answered |
| ----------------------------- | --------- | -------- | ---------------- |
| `land-enters` provides        | 30        | 22       | 6                |
| `lands-in-graveyard` provides | 30        | 16       | 3                |

Nominees come from the Oracle text of the untagged cards. Left out, because they
would only widen the allowance:

- cards already answered NO: Atraxa, Mole Man, Show and Tell; Demonic Hordes;
- cards a ruling or the registry refuses: one land type or a target land
  destroyed, an opponent's pick (Bend or Break) or an opponent's land, a land
  played from another zone (Crucible of Worlds), cards milled, or any card
  discarded, whatever its type.

Most nominees ask one question on each side: does a card that says "a
permanent" count, when a land is one (Sun Titan and Flicker for `land-enters`,
Claws of Gix for `lands-in-graveyard`)? The rules say no today.

## One answer per question

A judged card used to count as judged on every row: fifteen of these cards carry
a Lands tag nobody asked about, and a later sample would have read its absence as
a NO. A row now lists the questions answered on it (`judged`), and the reader,
the editor's queue and the regression guard read only those. A sample drawn
again keeps the earlier answers.

## The second reading, and the change of principle (2026-12-16)

Read against the owner's export of the seed-8 samples, with three answers given
in session (Witherbloom Charm yes; Drought, Flooded Woodlands and Reclamation
no; Cycle of Renewal and Roiling Regrowth yes):

| row                           | precision (wrong / drawn) | recall (missed / drawn) | outcome |
| ----------------------------- | ------------------------- | ----------------------- | ------- |
| `land-enters` provides        | 0 / 30                    | 1 / 22                  | pass    |
| `lands-in-graveyard` provides | 1 / 30                    | 14 / 16                 | miss    |

The miss was one form: "sacrifice a permanent", which the owner answered yes on
thirteen cards. Reading it raised the wider question, and the owner ruled it
(ADR 0192 Amendment I): a Capability is a goal, as wide as the check of the
card that reads it, and any means that can make it true enables it. So neither
row is admitted on this reading.

The two provides rules now read:

- `lands-in-graveyard`: besides a sacrifice a land can answer, a discard (a
  card its controller chooses, their whole hand, one at random; as an effect or
  as a cost, its own or one it grants), a search into the graveyard, and cards
  off the top of their own library, a look whose rest goes there among them.
  Not a tax paid in lands, by the owner's answer on Drought.
- `land-enters`: "a permanent card" put onto the battlefield from a graveyard,
  a library or each player's hand, and a permanent exiled and returned.

Tags, at efe9b9ff6: `lands-in-graveyard` provides 346 to 885, `land-enters`
provides 201 to 217.

**How far the wider row dilutes**, on the 20 lists of
`data/modern-metagame-decks.json` and `data/modern-preset-decks.json`: copies
that enable `lands-in-graveyard`, before and after.

| List                    | Before | After | Payoff copies |
| ----------------------- | ------ | ----- | ------------- |
| Mono-Green Amulet Titan | 10     | 11    | 2             |
| Titan Shift             | 15     | 17    | 5             |
| Esper Goryo             | 11     | 19    | 0             |
| Rakdos Aggro            | 9      | 17    | 0             |
| Izzet Affinity          | 4      | 10    | 0             |
| Indomitable Creativity  | 13     | 13    | 4             |
| the other 14            | 1–15   | 1–17  | 0             |

No list goes past 19 copies of 60, and most of each count is fetch lands, as it
was before. `land-enters` moves on two lists only (Esper Blink 9 to 12, Eldrazi
Tron 3 to 7).

**Answers that turn.** Fourteen cards the owner answered no for `land-enters`
provides are yes under the ruling, each a permanent that can be a land:
Balance of Terror, Felidar Guardian, Flicker, Flickerwisp, Glimmerpoint Stag,
Obzedat's Aid, Planar Bridge, Profound Journey, Shepherd of the Cosmos, Show
and Tell, Skybind, Squall, SeeD Mercenary, Sun Titan, Wargate. The seed carries
them as yes; the owner re-reads this list. No answer turns on
`lands-in-graveyard`.

**Third draw, seed 9**, 30 tagged and 30 nominees on each provides row.
Nominees come from the Oracle text of the untagged cards. Known to be unread
before the draw: a closure body (Lich, Recall, Mind Bomb, Occult Epiphany), the
pile sent to the graveyard (Fact or Fiction), a target player who draws and
discards (Dack Fayden).

## The third reading: all four rows pass (2026-12-16)

The seed-9 samples, judged by the owner in the production editor, read at
b034e407f:

| row                           | precision (wrong / drawn) | recall (missed / drawn) | outcome |
| ----------------------------- | ------------------------- | ----------------------- | ------- |
| `land-enters` provides        | 1 / 30                    | 2 / 30                  | pass    |
| `land-enters` requires        | 1 / 30                    | 0 / 2                   | pass    |
| `lands-in-graveyard` provides | 0 / 30                    | 5 / 30                  | pass    |
| `lands-in-graveyard` requires | 1 / 30                    | 0 / 2                   | pass    |

The two requires rows are the first reading's, unchanged.

- **Wrong tag**: Winds of Abandon (the land goes to an opponent).
- **Missed, `land-enters`**: Season of the Burrow (a mode's target) and
  Sevinne's Reclamation (a closure).
- **Missed, `lands-in-graveyard`**: Dack Fayden (a target player loots),
  Evanescent Intellect (a mill an ability it grants does), Fast // Furious (a
  split half), Recall (a closure), Tamiyo, Collector of Tales.

Each was a line of `reviewedDisagreements.ts` with its reason. The second wave
(2026-12-17, issue #12726) taught the rules all of them but Recall, which keeps
its line.

**Three answers the owner settled in session.** Magus of the Will and Serra
Paragon were answered yes for `land-enters`: they let lands be played from the
graveyard, which spends the turn's land drop, and the ruling of 2026-12-15
stands, so both are no. Divining Duelist was answered no for
`lands-in-graveyard` by mistake: one mode draws and discards, so it is yes.

**Thirteen answers the export carried stale.** The production database still
held the morning's no on twelve of the fourteen turned `land-enters` answers,
and on Witherbloom Charm: none is in a seed-9 sample, so the editor never
showed them again. The owner's answers on the same shapes in this sample are
yes (Sevinne's Reclamation, Season of the Burrow), so the seed keeps yes.

**Admission waited for one change** (done since, see § Admission below). `lands-in-graveyard` is met today by an
enabler lying in the graveyard, not by a land card there (issue #13071). The
four rows are admitted together once it lands, with one rebuild.

**No row was admitted at this reading.** Admitting one changes the shape of every stored
vector, so the rows are admitted together, with one rebuild.

## Admission, the rebuild and the candidates (2026-12-16)

Measured at ba4dcdefa with the four sides admitted (this PR). Since issue
#13108 the registry names goals by family and variant: `lands-in-graveyard`
is read as `in-graveyard.land`, and its columns carry that name.

**Admitted.** `land-enters` and `in-graveyard.land`, enabler and payoff, in
`convex/gre/ai/capabilities/admitted.ts`, after issue #13071 made a graveyard
goal met by the land cards there. The Generated Vector gains the `cap` family
for them: 40 columns, each side per zone and per seat.

**The stored vectors, rebuilt once** (`playbook:rebuild` over the store loaded
on 2026-12-11, 3,380 entries):

| step                                  | count  |
| ------------------------------------- | ------ |
| entries read                          | 3,380  |
| rebuilt                               | 3,375  |
| refused: a candidate no longer listed | 5      |
| with a `cap.*` column                 | 2,016  |
| different outside `cap.*` as well     | 985    |

The 985 are the catalogue moving since 2026-12-11. The five refused entries
are recorded Verdict moves the engine no longer offers (Grim Lavamancer,
Zombie Infestation, Psychic Frog twice, Kozilek's Command), not this change.
The entries with a `cap.*` column are 52 owner, 285 `must`-tier and 1,679
synthetic.

`playbook:export --store` over the rebuilt file, `--variants none`: 3,538
entries offered, the separability gate at ε = 14 kept 3,390 and refused 148
judgements. The curve was fitted again on 1,972 game questions:
p = σ(1.711 + 0.205·ln(confidence) − 0.886·ln(candidates)), 920 right. The
local service loaded it: 3,390 entries, 1,601 columns (1,561 before), curve
held. ε and the curve are not tuned here (ADR 0192, Consequences).

**Deck fingerprints, exported again**: 70 decks, 285 columns, four of them
`deck.cap.*`. Enabler and payoff copies:

| list                    | `land-enters` | `in-graveyard.land` |
| ----------------------- | ------------- | -------------------- |
| Mono-Green Amulet Titan | 22 / 1        | 11 / 2               |
| Titan Shift             | 24 / 6        | 17 / 5               |
| Indomitable Creativity  | 13 / 0        | 16 / 4               |

**What Amulet Titan asks that no row names.** Two candidates, read against
the promotion bar (two enablers, two payoffs, an example per side) on the
catalogue's 12,619 cards. The owner ruled in session that both are left to the
Playbook (ADR 0192 Amendment I point 8). Neither is filed.

- _A land returned to hand._ 27 enablers (the bounce lands, Meloku the Clouded
  Mirror, the Soratami), no payoff: no card watches a land come back. What the
  deck gets from a bounce land is a land drop used again, the `ramp` family
  (issue #13075).
- _A permanent that enters tapped, untapped._ Two payoffs, Amulet of Vigor and
  Spelunking, but both are in this one list (four copies each), and the enabler
  side is every permanent that enters tapped: 426 cards, in nearly every list.
  It meets the letter of the bar and not its purpose.

**What this wave closes.** Every row of the Lands cluster is judged, read and
admitted, or (the candidates) left to the Playbook with its cause. The second
wave, the graveyard cluster with Living End, is issue #12726
(`capability-samples-graveyard.md`).
