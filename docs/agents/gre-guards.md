# GRE catalogue guards — derivation and incident history

Companion to `.claude/rules/gre-development.md` § DSL-first authoring, which
carries the **norms** (Guard A, Guard B, the identity-only-test ban). This
file carries the **reasoning, the measured numbers and the incident
narratives** — read on demand, not resident in every session (see
`context-residency-audit.md`'s split, which this follows).

## Guard A — keyword-must-be-implemented (#962)

Named for the shape that motivated it: a shipped card carried `deathtouch`/
`hexproof` in `staticAbilities[]` while the Mechanics Registry still listed
the keyword `status: "planned"` — the ability rendered on the card face and
did nothing in the engine, silently (#957/#958). `mechanicsRegistry.test.ts`
now fails CI catalogue-wide on any shipped keyword that isn't `implemented`.

### Keyword enforcement (issue #12102)

`implemented` is not enough when the `staticAbilities` string is only a label
and the behaviour lives in a `CardDefinition` field: 8 compiled Sunburst cards
carried `"sunburst"` with no `entersWith` / `noteManaSpent` and entered with
zero counters, and Guard A passed (issue #12091). So every `implemented`
keyword-ability row declares `enforcement` — `reads-string` (the engine reads
the string), `expanded` (a `getDefinition` expansion, named by `by`, builds the
fields) or `requires-fields` (the author writes them) — and the same suite reds
any resolved catalogue definition, hand-written or compiled, that carries an
`expanded` / `requires-fields` keyword without its `fields`. Exemptions go
through the same `KEYWORD_ALLOWLIST`, which now also reds a row whose card is
no longer an offender. The check is structural (field present, non-empty);
whether the field behaves is the mechanic's own tests' job.

## Guard B — documented-divergence-needs-issue (#962, widened #1900)

### Vocabulary widening (#1900)

The original `MARKER` regex caught four words (`Deferred`/`divergence`/
`not implemented`/`TODO`), anchored as the comment's FIRST word. A corpus
sweep — dumping every `//` line matching a wide net of divergence-adjacent
English and reading the results by hand, never guessing off the issue's own
examples — found card authors overwhelmingly confess divergences with other
words (`SIMPLIFICATION`, `approximated by`, `not modelled`, `not enforced`,
`deviation`, `unimplemented`, `unbuilt`), and almost never as the comment's
first word: most per-card divergence prose opens with the card's own name,
not a marker word. Candidates REJECTED after the same read, for hitting
sanctioned non-confession shapes far more than real ones: `no-op` (78 hits,
almost all ordinary CR 608.2b/107.3 no-op explanations, not divergences),
`stub`/`placeholder` (219/12 hits, `check-stub-coverage.ts`'s domain —
commented-out cards, not a shipped card's partial behaviour), `best effort`/
`capability gap`/`engine gap` (mostly fallback-caller or provenance prose).

### Window tightening (#1900)

Guard B (#962) originally scanned the marker's whole comment PARAGRAPH for a
disposition, closing two absorption leaks (a provenance ADR citation
swallowing a deferral note below it; an untracked list vouched by an
unrelated "out of scope" note lower in the same block). #1900 found a THIRD
leak one level down: an unrelated ref sitting in a DIFFERENT SENTENCE of the
SAME paragraph as the marker — the `eld/colorless.cards.ts` Fabled Passage shape, a
`moveZone` provenance ref for one clause wrongly vouching for a separate,
untracked divergence a few lines later in the same paragraph. Tightened to:
the marker's own line, the line immediately following it, or an earlier
same-paragraph line that is itself a dispositioned marker (the shared
section-footer shape — one ref, one header, vouching for every marker-word
bullet listed under it — still works under the tighter window).

### Sites dispositioned (#1900)

The widening surfaced 114 new sites: 101 via `tracked-by:` refs to the new
triage umbrella #2785, 11 as self-declared out-of-scope (explicit
"acceptable"/"faithful"/"no observable difference" language), 2 by reusing an
existing same-topic ref that sat just outside the tightened window. No
confession comment was deleted or watered down to make the guard pass.

## Trigger Descriptor escapes (`convex/cards/__tests__/triggerEscapes.test.ts`, ADR 0182 §5)

A Trigger Descriptor may hold a closure in two declared places: a narrowing
predicate (`narrow`) on a truthful head, and a headless descriptor's
`matches`. Each carries Guard C's marker, `// compiler-gap: <fragment>
(#issue)`, on the `//` comment run directly above the property. Guard C skips
such a marker: it vouches for the closure, not for the card. No baseline.

The census joins two halves. The source scan
(`scripts/lib/trigger-escape-markers.ts`) finds each escape property and its
marker. The expansion of each card's own descriptors (`headNarrow` /
`headless` on a `TriggeredAbility`) says which escapes really exist: the source
alone cannot tell a headless `matches` from a raw one. A keyword expander
declares an escape through `keywordHeadlessTrigger(...)`; that call is ONE
site however many cards print the keyword, and its marker sits on the comment
run directly above the call. The guard reds on an escape with no marker, and
on a marker naming an issue missing from `TRIGGER_ESCAPE_OPEN_ISSUES`. It also
reds when the count of sites differs from `TRIGGER_ESCAPE_COUNT`
(`triggerEscapes.census.ts`), so a raise is a diff. The lane is offline, so
the open-issue list is the record it reads: the change that closes a Grammar
Gap issue removes its row along with the escapes it retires.

The perimeter half (ADR 0182 §7, issue #9776) walks every trigger of the
expanded catalogue — own, triggered grant templates, Class sections, Case
sections, station striations, back face, and the ones a keyword expander builds
into them. Each
exposes a head or is a declared escape; a trigger with neither reds, so the
escape count is every function that decides when a card's trigger fires. A
keyword builds through `expandKeywordTrigger` (`compiledTriggers.ts`), the
head dispatch a card's descriptor goes through.

A card file cannot go round the census (ADR 0182 §8, issue #9789).
`defineCard` takes an `AuthoredCardDefinition`, whose `triggeredAbilities` and
`triggeredGrantTemplates` are `never`, so a card that writes one does not
type-check. `cardFilesImportNoTriggerFactory.test.ts` reds a card file that
imports a function returning a `TriggeredAbility`.

## No card name in an engine identifier (`convex/cards/__tests__/engineIdentifierNames.test.ts`, #1918)

Derivation for the norm `.claude/rules/gre-development.md` § Naming states in
six lines. It is NOT in `convex/CLAUDE.md`: the on-demand tier had 98 bytes of
headroom against `ON_DEMAND_CEILING_BYTES` when this landed, and a guard's
reasoning is exactly what this file is for.

**The rule** (issue #1917). An engine identifier is named after the MECHANIC,
never after the card that introduced it. `islandSanctuaryProtection` is a
`GameState` key the next "can only be attacked by creatures with flying" card
cannot use without a sweep; `playerAttackRequirements` is one it can. Two
halves, and only one is a rule:

- **Generic NAME from card #1 — always.** Costs nothing, it is a mechanical
  rename, and it is what the second card hooks onto.
- **Generic SHAPE from card #1 — no.** Generalizing before the second case is
  guessing the axis of variation. `landManaRidersThisTurn` generalized well
  precisely because it came after Deep Water + High Tide + Chaos Moon; on High
  Tide alone it would have been `islandManaBonus: number`, wrong axis. Rename
  now, keep the narrow shape until card #2 shows the axis.

**Why a guard rather than a convention.** The rule is mechanically verifiable —
card names are enumerable, engine identifiers are enumerable, and the check is
containment. The hand audit of 2026-07-29 that produced #1917's rename list was
true for 2026-07-29 only, and the guard found two identifiers it had missed
(below).

**Surfaces.** Every top-level `interface`/`type` declaration in
`convex/gre/state.ts` and `convex/cards/types.ts`, members read through the
TypeScript AST, plus the Op names in `EFFECT_OP_REGISTRY`. Issue #1918 specified
four declarations — `GameState`, `PlayerState`, `CardInstanceState`,
`SpellContext` — and review found that a hand-listed set is a blind spot with no
tell: `PlayerPreferences` (reached through `GameState.playerPreferences`, which
is in `PERSISTED_OPTIONAL_KEYS`, so persisted state shape) carries
`libraryOfLengRouting`, and `TriggerStateView` carries the
`gazeOfPainActiveThisTurn` mirror that #1917 explicitly listed for rename. Both
were live violations, invisible to the four-name sweep (both renamed by the
#1917 sweep, to `discardRouting` and `turnScopedTriggerGrants`). Sweeping the
two files is the same work and closes the class. The AST is used rather than a runtime key
list because a type has no runtime keys, and because it sees the REQUIRED
members too — `PERSISTED_OPTIONAL_KEYS` is exhaustive over the OPTIONAL ones
only.

**Detection.** Normalise the card name (lowercase, non-alphanumerics dropped:
"Gaze of Pain" → `gazeofpain`); flag when an identifier contains it. Containment
runs **identifier ⊃ card name, never the reverse** — that is what keeps the Op
`animate` from being flagged by the card "Animate Wall" while still flagging a
hypothetical `animateWallCounter`.

**`MIN_NAME_LENGTH = 5` is a floor, not a free choice.** Measured against the
catalogue: at 6 the real offender `GameState.meleeCombat` ← the card "Melee" is
lost; at 4 the six extra pairs are all English substrings ("Bind" inside
`captureBinding` / `recallCapturedBinding` / `capturedBindings`, "Rout" inside
`revealTopAndRoute`) with no true positive among them.

**Two lists, asymmetric on purpose.**

- `ALLOWLIST` — (surface, identifier, card) rows that ARE card-named and not
  renamed yet, each with its tracking issue. Pre-populated with the #1917 sweep
  deliberately: landing the guard BEFORE the sweep is what made it impossible
  for the sweep to stop halfway. After it, only the two High Tide rows remain,
  deleted rather than renamed by issue #1916. A row matching nothing reds, so it
  only shrinks.
- `RULES_VOCABULARY_NAMES` — a card name that is also ordinary rules vocabulary
  (`Island`, `Flash`, `Overload`, `Regeneration`, `Sacrifice`, `Blessing`,
  `Exclude`, `Recall`), dropped from the corpus across all surfaces. This is the
  FAIL-OPEN list, so it is held to the stricter test: the name must be a real
  card AND the row must suppress something today. `Forest`/`Mountain`/`Plains`/
  `Swamp` were in the first draft and suppressed nothing — the assertion deleted
  them. Add a row the day the collision fires, with the identifier that fired it.

**Anti-vacuity.** "Scanned nothing" and "found nothing" look identical, so two
checks stand behind the sweep: `GameState`'s extracted members are cross-checked
against `PERSISTED_OPTIONAL_KEYS` + `TRANSIENT_KEYS`, and each file must yield a
floor of scanned members (`MEMBER_FLOORS`), so a reshape the AST walk cannot
read — a mapped type, an intersection, a namespace, a split interface — reds
instead of silently shrinking the surface.

**Stated scope limit.** An anonymous inline shape is not a declaration and is not
swept: `types.ts`'s `preferences?: { discardRouting?: … }` is invisible
while the `PlayerPreferences` member it mirrors is caught. A rename sweep greps
the old name, so the mirror travels with the original; what the guard promises is
that the original cannot be missed.

## Identity-only per-card tests (`scripts/__tests__/identity-only-card-tests.test.ts`)

916 blocks that read a card's own definition fields and asserted them straight
back — no engine entry point, no fixture builder, no reducer between the read
and the `expect` — were deleted in #2363. Each was the card's definition
written twice: green on a card that was inert in the engine, red only on an
unrelated edit touching the same field, and counted as coverage while proving
nothing. Before this, the keyword-test convention was a "snapshot the
definition" row that only proved the definition equalled itself; Guard A
(above) replaced it with a strictly stronger catalogue-wide check. The
identity-only guard now fails CI on any new such block; its allowlist is
empty and is meant to stay empty.

## CR citation linting (`bun run cr:lint`, #2429)

Derivation for the norm CLAUDE.md states in four lines. Moved here from
CLAUDE.md by the Lever 4 pass (`context-residency-audit.md`): it is the
reasoning behind the rule, not the rule, and it was being re-read on every
request of every agent.

**Where it runs.** The gate runs no `cr:lint`: a missing ledger line is no
Blocking Break (ADR 0191 §1). `land:ready` runs `cr:lint --mine` — only what
the branch introduces — and refuses the hand-off; the full run is Scheduled
Health's. Without the hand-off check the family went red on the base again and
again (issue #13680).

**Why the guard exists.** 44 of the 850 distinct CR ids cited in this repo
resolved to nothing, and nearly all of them never existed in any revision.
All 44 were corrected in #2429, and `cr:lint` joined `check:guards` so a new
one cannot land. Before ADR 0098 vendored the document, the sourcing habit was
an ad-hoc `curl` of a remembered `MagicCompRules YYYYMMDD.txt` URL — twelve
distinct versions, back to 2022, appear in past session transcripts — plus two
third-party mirrors (yawgatog; ancestral.vision, frozen at 2022-10-07).

**What the first scan sees.** It resolves every bare `NNN.Nx` token on any
line that mentions `CR `, which is why a bare id in a slash-list is covered:
two of the 44 ids, at 10 sites, hid in exactly that shape and survived the
first correction pass.

**What it reads is a logical line** (`scripts/lib/cr-lines.ts`, issue
#2514): a comment line that ends mid-citation — its last token a bare `CR`,
or a rule id — is joined with the continuation that completes it, for every
scan under `cr:lint`. A citation **wrapped across two comment lines** was a
blind spot until then: ~379 prefix/id wraps were invisible to both passes and
~394 id/keyword wraps to the keyword scan. The first joined run made ~750
citations visible and surfaced 23 keyword-title hits: 18 wrong ids (`701.5a`
for counter, `701.13` for reveal, `701.19` for search, `701.20a` for tap,
`702.15b` for landwalk, …) and 5 correct ids whose keyword the joined line
did not name; printing the rules for those lines also caught co-citations the
scans cannot see (`202.3` for name-a-card, `117.3a` for unless-pays). The
join fires ONLY on a line ending on the citation, so the objection that kept
the scans single-line — a prose number on the line after any `CR ` mention —
never applies. Hits are reported at the physical line the id is on, and the
ledger keys on that line (so for a wrapped citation the "editing reopens it"
guarantee covers the id's line only — `scripts/lib/cr-ledger.ts` header).

**Its one remaining blind spot**: an id on a line mentioning `CR ` **nowhere**
(and not continuing a citation-ending line): 1,795 today, 597 of them in
`mechanicsRegistry.ts` alone. Deliberate boundary — reaching them reds the
gate on 16 ids that are mostly not citations at all.

A second — a **resolvable but wrong** id, since the scan only asks whether an
id exists — stood as a standing hole until the citation ledger (below,
ADR 0133) bounded it.

**The second scan (`scripts/cr-keyword-citations.ts`)** closes blind spot 3
for keywords. For every `CR 701.N`/`702.N` citation it reads the section TITLE
out of the vendored document and reds when the line names a different keyword
— "701.19 search" is Regenerate, "701.16 sacrifice" is Investigate, "702.13
landwalk" is Intimidate. Wizards inserts keyword actions alphabetically, so
the 701 block renumbers every few revisions; keying the check on titles rather
than numbers means the NEXT renumbering reds the gate instead of going
unnoticed. **793 sites stood wrong when it was added**, plus ~200 more (bare
ids on keyword-less lines) found by hand in the same pass. It sees only lines
that name a keyword.

**The targeted scans** close blind spot 3 for one recurring shape at a time,
outside 701/702: one id (or a small set), one claim vocabulary, one printed
rule that plainly contradicts it. `scripts/cr-118-4-life-payment.ts` (issue
#2559) reds on the {X}-cost rule cited for a life payment;
`scripts/cr-616-1-subrule-citations.ts` (issue #3014) reds on the copy and
back-face priority tiers of the replacement-ordering procedure cited for the
once-per-event rule or the choose-the-order rule. Each fires on the claim
words, never on the id alone, and passes a line that names what the id is
really about. They share one skeleton (`scripts/lib/cr-misattribution.ts`:
file walk, needle prefilter, line scan, `cr-cite-ok`), so the next shape is a
rule row, an `EXEMPT` list, a CLI report and a regression test. A general
claim-vs-text checker is out of scope — the gate is offline and deterministic.

**The citation ledger (`data/cr/citations-ledger.json`, ADR 0133, issue
#3674)** closes blind spot 3 for every citation made after it and bounds it
for every one before. One entry per citation — id, the normalized text of the
citing line (never a position), how many sites make it, a status — with two
statuses that mean exactly one thing each: `confirmed` (a reader printed the
rule and the line says what it says; carries the hash of the printed text)
and `baseline` (predates the ledger, never checked). The fourth scan under
`cr:lint` reds on a citation with no entry (a new line, an edited line, or a
new site of a recorded line — copying a comment is not free), a confirmed
entry whose rule text changed (a `cr:sync` reopens every confirmed citation
of a rule it rewrites), a `baseline` entry the merge-base's ledger does not
have (the set shrinks by default — `confirm` never writes it — and grows only
through a recorded tokenizer widening whose cause is in the same diff, issue
#3697: `bun run cr:ledger widen` enters as `baseline` exactly the citations
the changed tokenizer makes of the merge-base tree that the merge-base ledger
lacks, and the gate re-derives that set from git's copies of the tokenizer and
the tree; an edited line, an already-recorded citation and a `confirmed` entry
turned back are never in it), and a
stale entry. The report prints the rule under the line and names the one
command that records a check, `bun run cr:ledger confirm <file>:<line>` — one
line per call, no bulk form. After a `cr:sync`, `bun run cr:ledger migrate`
(before any other edit) renumbers the citations of every rule that only moved
and carries their entries; a cited rule whose text changed is listed old/new
and answered once with `cr:ledger judge <id> carry|reconfirm --reason "…"`
(`data/cr/migration.json`, ADR 0133 § Amendment, issue #14188). `cr-cite-ok` does NOT exempt a line from the
ledger (ADR 0133 §6: the ledger asks whether the line was read, not whether
it is wrong); the exempt files are listed one by one. The tokenizer is the
existence scan's own (`scanCitations`), the hashed text is what
`bun run cr <id>` prints (`scripts/lib/cr-rules.ts`), and the regression test
(`scripts/__tests__/cr-citation-ledger.test.ts`) drives the same pure report
over a fixture document. **41,276 baseline entries** were recorded on
2026-09-15, after issue #3013 corrected the ten 616.1c/d sites; burning them
down is issue #3675.

**The prose sweep (`bun run cr:lint --all-prose`, issue #8724)** is the
offline, model-free companion to the audit, and like it NEVER a gate (exit 0
whatever it finds; the diff-scoped lint stays the gate). The gate reads a
citation when its line is touched, so ADR prose written against an older CR
keeps citing ids the CR has since renumbered (the untap step cited as
502.1/502.2, a keyword action as 701.39, player control as 720). The sweep reads
every `CR <id>` in `docs/**/*.md` once and reports (a) ids that resolve to
nothing, (b) `701.N`/`702.N` ids whose section title is not the keyword the line
names, (c) `confirmed` ledger entries whose printed rule text moved, and
(d) **suspects**: ids whose printed rule shares no content word with the citing
line (`scripts/lib/cr-prose-sweep.ts`). (d) is a heuristic — the only signal that
sees a renumbering landing on a real rule under a line naming no keyword — so it
is a reading list (`bun run cr <id>`, `--files` for all of it), not a verdict;
prose in another language lists wholesale. Fix an ADR hit in place
(`docs-follow-the-change.md` § 4): re-point the id, add a dated note at the
citation, `bun run cr:ledger confirm <file>:<line>` per line; the decision text
stays.

**The audit (`bun run cr:audit`, issue #3675)** is how that baseline burns
down, and it is the one CR tool that is NEVER a gate: it calls the model, and
the gate is offline by contract (ADR 0098). Three resumable stages, each
writing an artifact the next reads (`.cr-audit/` in the primary checkout,
gitignored, so the paid-for cache outlives any worktree):

- `collect [--path <prefix>]… [--issues]` — the citations through
  `scanCitations` itself (the audit never tokenizes, so it, the ledger and
  `cr:lint` agree on the set), deduplicated by the ledger key, each with its
  claim: the comment block around it in code, the paragraph or table row in
  markdown and in OPEN issues (bodies and comments; closed issues are never
  read, reported or written).
- `assess [--budget <ids>]` — one request per cited id carrying the rule's
  own text, its parent, its siblings and its direct subrules; the model answers
  `correct` / `wrong` (+ proposed id + a quoted reason) / `unclear`. A proposal
  that resolves to no rule is discarded to `unclear`. Cached under the ledger
  key plus the printed rule's hash: a re-run pays nothing for an unchanged
  citation, and a `cr:sync` reopens exactly the citations of rules it rewrote.
  The key is `CONVEX_ANTHROPIC_API_KEY`, passed explicitly — a bare
  `ANTHROPIC_API_KEY` in the local env would shadow every `claude` child's login.
- `report` / `apply [--confirm-issues <n,…>]` — `report.md` lists every
  `wrong` and `unclear` beside the cited and proposed rule texts, grouped by
  directory and by issue; `review.json` has one entry per assessed citation
  with `decision: null`. `apply` acts ONLY on entries a reviewer set to `fix`
  (optionally with their own `newId`), `correct` or `skip`: it refuses a line
  that changed since review, rewrites the id, and promotes the line through
  `cr:ledger confirm` — the ledger's one writer — only when every citation on
  that line was reviewed. An open-issue edit is printed as a diff and written
  only for the issue numbers passed to `--confirm-issues`.

**Why review comes before apply.** The model's `correct` confirms nothing, and
its `wrong` is a lead, not a fix. The first real batch
(`convex/cards/abilities/tokens/`, 51 citations: 35 correct, 15 wrong, 1
unclear) had all 15 `wrong` verdicts right about the cited id, but three of
its proposals were themselves wrong or imprecise: it proposed CR 111.2 (token
ownership) while quoting the text of 111.3, 307.5 where the activation
restriction is 602.5d, and the section 111.10 where the subrule letter was
available. Printing both rules side by side is what caught all three. Tree
fixes land one directory batch per PR through the normal gate.

Wizards republishes roughly per set at <https://magic.wizards.com/en/rules>.

## Pending-choice wire safety (CR 406.3, issue #1982)

`pendingChoices` crosses the wire to BOTH viewers UNREDACTED —
`projectPublicState` (`convex/gameProjections.ts`) forwards it via the
`...state` spread, and `<PendingChoicePrompt>` renders `prompt` verbatim into
the non-chooser's "Waiting for X — …" banner. **There is no
projection-level scrub to fall back on.** A blanket one (strip
`prompt`/`options`/`subjectCardId` for any viewer who isn't the chooser) was
tried for issue #1982 and reverted: it broke 7 pre-existing, individually
justified UX/behaviour assertions the catalogue has accumulated since —
`modalTriggers.test.ts`'s "visible to both" case (CR 603.3c: a modal
triggered ability's CHOSEN mode is announced publicly; the test covers the
still-pending offer itself, a UX call this codebase has made, not a rule the
CR states), `chooseNumber`/`payVariableMana`'s `prompt` (a card-authoring-time
literal that never varies by hidden runtime state — nothing TO leak), Wan Shi
Tong's position-choice labels (name nothing hidden), and a cascade hit whose
`subjectCardId` the opponent is already entitled to (the hit sits face up in
a public exile pile, CR 406.3's own opening line — hiding the id there would
have been a NEW correctness bug, an opponent-side regression, not a fix).
Safety is per-site instead:

- **Wording must not vary by hidden state.** A choice whose branch depends on
  a face-down/hidden object (Shelldock Isle's Hideaway Cast/Decline offer,
  `gre/effects/interpreter.ts`'s `OFFER_PROMPT`) uses ONE prompt string and
  ONE option list for every branch — differing wording is itself the leak
  (CR 116.1's "play" covers casting, so "Play it or decline." is accurate
  whichever branch was taken). Reference: `colorless.test.ts`'s
  `"CR 406.3 — the offer is BYTE-IDENTICAL…"` test.
- **`subjectCardId` only from a derivation that already gates on
  visibility** — `SpellContext.getPublicCardIdentity`
  (`gre/effects/interpreter.ts`), never authored by hand. Two
  SpellContext-less producers (`gre/madness.ts`, `gre/rebound.ts`) set it
  unconditionally and are correct in substance (the card was already made
  public by an earlier step in the same turn); a third site in `gre/state.ts`
  forwards a caller-supplied value (the generic `requestChoice` plumbing —
  the CALLER already did the visibility check) or derives it for an
  as-enters staged choice (`presentedDefId`, always a public zone
  transition, CR 303.4f). The `mayPay` Op pins the permanent its gated
  branch acts on through an `$event` ref (`subjectInstanceId` to light it on
  the board, `subjectCardId` for the name and image); a face-down permanent
  yields no `subjectCardId` (`getPublicCardIdentity`, zone `"battlefield"`).
  The stack row reads the same derivation (`gre/eventObjectSubject.ts`,
  `SlimStackItem.eventSubject`).
- **Guard, mechanical, Guard-B-shaped**:
  `convex/gre/__tests__/subjectCardIdProducers.test.ts` fails CI the moment
  an unaudited SITE assigns `subjectCardId` — scans every non-test file under
  `convex/` (not only `gre/`, since `SpellContext.requestOptionChoice`'s
  `subjectCardId?` parameter, `cards/types.ts`, means a future `resolve()`
  body anywhere under `cards/sets/**` could originate one by hand), and pins
  a per-FILE occurrence COUNT rather than a bare allowlist, so a second,
  unaudited site inside an already-allowlisted file (`state.ts`,
  `interpreter.ts`) still reds. Presence only, exactly like Guard B above: it
  does not re-verify each allowlisted site derives the id correctly (that is
  each site's own reference test's job), only that a new one can't land
  unnoticed.
- **The one projection-level drop: a Private Choice.** A choice whose mere
  EXISTENCE is the leak (the Miracle reveal window, CR 702.94a — raised only
  when a miracle card was drawn) carries `privateToChooser`, and
  `projectPublicState` drops the whole entry for a viewer who cannot act for
  its chooser (`viewerMayActForChooser`). Such an entry may name or pin a
  hidden card — `gre/miracle.ts` is the audited producer — because no other
  viewer receives it. It is a per-site opt-in, never the blanket scrub above.
- **The one kind-specific scrub: `replacement-order`** (CR 616.1, ADR 0190).
  The non-chooser receives the entry without its `options` and its ledger key
  (`replacementOrder`): the pause and the event (`prompt`) are all its board
  shows (`redactReplacementOrderFor`, `convex/gameProjections.ts`). The
  producers (`buildReplacementOrderRequest` and
  `buildDrawReplacementOrderRequest`, `gre/replacements.ts`) never name a
  face-down permanent in a label or the prompt, so the chooser's copy hides
  nothing either.
- **An answer already given is scrubbed too** (CR 101.4a, issue #14412). The
  resolving stack item keeps each pick by instance id (`collectedChoices`),
  and ids are minted in decklist order. `redactHiddenPicks`
  (`gre/hiddenPicks.ts`) replaces the id of a hand or library card the viewer
  may not see with `HIDDEN_PICK`, for the picks a `choice` Op declares. The
  picks of an imperative `resolve()` body, or of an Op that asks under a fixed
  id, still ship.

**What this does NOT close.** Issue #1982 also names the PRESENCE channel — a
hidden LAND raises no prompt at all on the opponent's turn (CR 305.3 silent
pass), while a hidden nonland raises the Play/Decline offer, so the opponent
can infer land-ness from whether a prompt exists at all, independent of its
wording. The issue's own scope defers this half explicitly ("which can then
be addressed separately — e.g. a decoy offer, or accepting it as an
out-of-scope tell"); this section is the wording half only. **Issue #1982
stays open** for the presence channel — do not close it off this guard/docs
change alone.
