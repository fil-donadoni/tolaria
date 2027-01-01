import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { avatarValidator } from "./lib/avatar";
import { matchClockConfigValidator, tickClockValidator } from "./matchClock";
import {
    classificationValidator,
    decompositionReadingValidator,
    decompositionStateValidator,
    pairOfValidator,
    readingFields,
} from "./verdictClassificationValidators";
// One Pool Arrangement entry (ADR 0060, issue #1247; Card Pins, ADR 0075
// §3/§5, issue #1621). NOT re-declared here: the validator is exported from
// `convex/limited/eventTypes.ts` alongside the `PoolArrangementEntry` type it
// describes, and is imported by BOTH storage sites below (the legacy inline
// `limitedEvents.seats[].poolArrangement` and the live
// `limitedSeats.poolArrangement`) AND by the returns validator in
// `convex/limitedEvents.ts` — one authority, so a new Pin namespace can't be
// added to one site and silently missed at another. That module is types +
// `convex/values` only (its `CardPins` import is type-only), so importing it
// here adds no runtime weight to the schema.
import {
    poolArrangementEntryValidator,
    seatSignalStateValidator,
} from "./limited/eventTypes";
import { storedDifficultyValidator } from "./limited/botDifficulty";
import {
    matchEndingValidator,
    matchOpponentKindValidator,
    matchResultValidator,
    matchTallyValidator,
} from "./lib/userActivityTypes";
// The persisted Column Layout of a deck row (ADR 0075 §4, issue #1626). Same
// arrangement, same reason: declared once in the leaf module
// `convex/deckLayoutStorage.ts` (types + `convex/values` only — the Column
// Layout ENGINE it mirrors carries a card-registry edge this schema must not
// pull in) and imported by both the storage site below and `userDecks.ts`'s
// mutation args.
import { storedDeckColumnLayoutValidator } from "./deckLayoutStorage";
import { definitionManifestEntryValidator } from "./definitionManifestEntry";
import { botFaultValidator } from "./botFaultReport";
import { consultFailureRecordFields } from "./botConsultFailureStore";
import { driverExitFields } from "./botDriverExitStore";
import { botSideboardingFields } from "./botSideboardingRecord";
import {
    botReachTraceValidator,
    compileSourceValidator,
    draftContextValidator,
    findingBlameValidator,
    findingOutcomeValidator,
    measurementValidator,
    storedClassValidator,
} from "./botFindingsCore";

// Typed, immutable deck Format (PRD #509, ADR 0036). `userDecks` and
// `presetDecks` store one of these literals — a non-conforming string is
// rejected at the DB boundary. Kept in sync with `FormatId` in
// `convex/formats.ts` (the single source of truth for format policy).
// `"limited"` (ADR 0054/0055, issue #1109) is pool-scoped rather than
// catalogue-scoped — see `userDecks.limitedEventId`/`limitedSeatId` below.
const formatValidator = v.union(
    v.literal("freeform"),
    v.literal("alpha-40"),
    v.literal("old-school"),
    v.literal("premodern"),
    v.literal("modern"),
    v.literal("pioneer"),
    v.literal("standard"),
    v.literal("legacy"),
    v.literal("vintage"),
    v.literal("pauper"),
    v.literal("limited"),
    v.literal("manual")
);

export default defineSchema({
    ...authTables,
    users: defineTable({
        name: v.optional(v.string()),
        image: v.optional(v.string()),
        email: v.optional(v.string()),
        emailVerificationTime: v.optional(v.number()),
        phone: v.optional(v.string()),
        phoneVerificationTime: v.optional(v.number()),
        isAnonymous: v.optional(v.boolean()),
        nickname: v.string(),
        // Admin flag (PRD #466, ADR 0033). A trusted user flagged `isAdmin`
        // may curate the built-in Preset Decks from the deck editor. Optional
        // so existing rows load unchanged (absent === not an admin).
        isAdmin: v.optional(v.boolean()),
        // Tester flag (issue #3402, PRD #3397, ADR 0124 §1). A tester may
        // submit a Verdict — "the Bot should have played X here" — from a real
        // game, through `verdicts.submit`. SEPARATE from `isAdmin` because the
        // two answer different questions: admin is "may curate the shared
        // surfaces", tester is "this person's judgement about a Bot decision
        // is worth fitting the evaluation to". Every admin IS a tester
        // (`isTesterUser`) — the admin area is where the flag is granted, so an
        // admin who could not judge would have to grant it to themselves — but
        // a tester is not an admin. Optional, so existing rows load unchanged
        // (absent === not a tester).
        isTester: v.optional(v.boolean()),
        // Bug-report disclosure consent (issue #3255). Recorded HERE and not in
        // browser storage on purpose: browser storage is per-browser and is
        // cleared by the very class of problem a reporter is most likely to be
        // reporting, so a consent kept there silently resets and is a record of
        // nothing. Both optional — absent means never asked, which is exactly
        // what an existing account is, so no migration is owed.
        bugReportConsentAt: v.optional(v.number()),
        // The `BUG_REPORT_CONSENT_VERSION` this account accepted. Behind the
        // current constant === the payload widened since; the gate is shown
        // again before diagnostics travel.
        bugReportConsentVersion: v.optional(v.number()),
        // Profile avatar (PRD #11670, issue #11678): the art of one card print
        // plus the crop inside the circle — a reference, never an upload.
        // Validated by `normalizeAvatar` (`lib/avatar.ts`) on write. Optional:
        // absent === the nickname's initial is shown.
        avatar: v.optional(avatarValidator),
    })
        .index("email", ["email"])
        .index("by_isAdmin", ["isAdmin"]),
    gameStates: defineTable({
        gameId: v.id("games"),
        seq: v.number(),
        state: v.any(),
        // Game-mode flags MIRRORED from the owning `games` row, stamped once
        // when this row is inserted (`saveGameState`, `convex/gameStateStore.ts`).
        // Immutable thereafter with ONE exception: `debugLoadBladeScenario`
        // (admin-only, issue #3443) converts a solo game to vs-AI permanently
        // and re-stamps both flags here, because a row that already exists is
        // never revisited by the insert-time mirror above.
        //
        // They live here purely as a read-bandwidth fix (PRD #1776 follow-up).
        // `getPublicState` needs exactly these two booleans off the `games`
        // row to pick the solo viewer seat, and nothing else — but a document
        // read is billed by the WHOLE document, and the prod `games` row
        // measures 8.3 KB of which 7.33 KB is the two decklists the query does
        // not project. That read re-executed on every subscription re-run
        // (~22K/month) and was 54% of `getPublicState`'s database I/O, the
        // single largest line on the deployment's bill.
        //
        // ABSENCE means "written before this field existed", NOT "false":
        // both are written together, explicitly, including the `false` case,
        // so `solo === undefined` is an unambiguous legacy marker and the
        // reader falls back to the `games` row. `backfillGameStateMode`
        // (`convex/gameReads.ts`) stamps the rows that predate this.
        solo: v.optional(v.boolean()),
        vsAi: v.optional(v.boolean()),
        // ADR 0179 — written with every save of a SPLIT document (libraries in
        // `gameLibraries`): `false` is the writer's proof that no seat's public
        // projection reads library contents, so `getPublicState` may skip the
        // companion row. Absent on a single-row document, which carries its
        // libraries inline and has nothing to skip.
        publicViewNeedsLibrary: v.optional(v.boolean()),
        // Issue #10897 — the same proof for the outside-the-game companion
        // (`gameOutsideZones`): written with every save of a `v: 3` document,
        // `false` lets `getPublicState` skip that row. Absent on older
        // documents, which carry the holders inline.
        publicViewNeedsOutsideGame: v.optional(v.boolean()),
        // The same proof for the end-of-game life series companion
        // (`gameLifeSeries`): `false` lets `getPublicState` skip that row,
        // which the projection reads only once the game is over. Absent on
        // documents written before the companion existed.
        publicViewNeedsLifeSeries: v.optional(v.boolean()),
        updatedAt: v.number(),
    }).index("by_gameId", ["gameId", "seq"]),
    // The Game's cardId string table (issue #10897): ONE per game, shared by
    // the `v: 3` hot row and every companion, which index into it. Append-only
    // — an id keeps its index for the life of the Game, and a save that meets
    // no new id writes nothing here. `convex/gameStateStore.ts` is the only
    // module that reads or writes it.
    gameCardIds: defineTable({
        gameId: v.id("games"),
        ids: v.array(v.string()),
    }).index("by_gameId", ["gameId"]),
    // Outside-the-game companion of a `v: 3` `gameStates` row (issue #10897,
    // CR 400.11): every seat's holder (`CompactOutsideGame`,
    // `convex/gre/serialize.ts`), written only on a save that changed one.
    // `convex/gameStateStore.ts` is the only module that reads or writes it.
    gameOutsideZones: defineTable({
        gameId: v.id("games"),
        payload: v.any(),
    }).index("by_gameId", ["gameId"]),
    // End-of-game life series companion of a `v: 3` `gameStates` row
    // (`GameState.lifeSeries`, `convex/gre/gameRecord.ts`): both life totals
    // per turn, at most ~3.3 KB. Written only on a save that changed it (once
    // per turn) and read by public views only once the game is over
    // (`docs/research/end-of-game-data-io-2026-12-04.md`).
    // `convex/gameStateStore.ts` is the only module that reads or writes it.
    gameLifeSeries: defineTable({
        gameId: v.id("games"),
        series: v.array(v.number()),
    }).index("by_gameId", ["gameId"]),
    // Library companion of `gameStates` (ADR 0179): one row per game holding
    // every seat's library in compact form (`CompactLibraries`,
    // `convex/gre/serialize.ts`). Libraries are a third or more of a position
    // and change only on a draw or a shuffle, so they stay out of the row
    // every save rewrites and every public-view subscriber re-reads.
    // `convex/gameStateStore.ts` is the only module that reads or writes it.
    gameLibraries: defineTable({
        gameId: v.id("games"),
        payload: v.any(),
    }).index("by_gameId", ["gameId"]),
    // Phase Stop preferences per seat of one Game (ADR 0077): what the server
    // drain reads to pass a run of skipped steps in one mutation. Outside
    // `gameStates` on purpose — the hot row does not grow, and a toggle
    // bumps no `seq`. `skipPrefs` is a `PhaseSkipPrefs`
    // (`convex/phaseStopPrefs.ts`), sanitised on both write and read.
    // `convex/gamePrefs.ts` is the only module that reads or writes it.
    gamePrefs: defineTable({
        gameId: v.id("games"),
        playerId: v.string(),
        skipPrefs: v.any(),
    }).index("by_game_player", ["gameId", "playerId"]),
    // Tick row (PRD #1776 T3, issue #1778): a ~150-byte cheap wake-up signal
    // written alongside every `gameStates` write from `saveGameState`
    // (`convex/gameStateStore.ts`) so a subscriber that only needs to know "did
    // something change, and does it need to act" doesn't have to hold a full
    // 3-9 KB `gameStates` subscription just to find out. One row per game
    // (patch in place, mirroring `gameStates`' single-row-per-game model),
    // carrying exactly the fields `useVsAiDriver` needs to decide whether the
    // bot seat owes input WITHOUT mounting `getPublicState`:
    // `priorityPlayerId`/`phase`/`expectedInputKind`/`owedPlayerIds`/`gameOver`.
    // `seq` is the authoritative "did this actually change" signature — the
    // driver's in-flight guard keys off THIS `seq`, not the (unsubscribed)
    // full state's, so the same tick never drives the bot twice.
    gameTicks: defineTable({
        gameId: v.id("games"),
        seq: v.number(),
        priorityPlayerId: v.optional(v.string()),
        phase: v.string(),
        // Mirrors `ExpectedInput["kind"]` (`convex/gre/expectedInput.ts`,
        // ADR 0047) minus the rest of the union's payload — the driver only
        // needs to know WHICH kind of input is expected, not the full target
        // list/choice shape (that still requires the fat state).
        expectedInputKind: v.optional(v.string()),
        // The player id(s) actually owed to act this tick (issue #1778 review
        // finding 1 — `computeOwedPlayerIds`, `convex/gre/expectedInput.ts`).
        // NOT simply `expectedInput.playerId`: the CR 510.1c/702.22j-k combat
        // damage-assignment sub-flow folds into a plain `{kind:"priority"}`
        // window gated `anyPlayer: true` (`setDamageAssignment`/
        // `confirmDamage`, `convex/game.ts`) while the real actor(s) live in
        // `combat.damageAssignerIds` and can differ from `priorityPlayerId` —
        // banding shifts assignment to the non-active player. A subscriber
        // MUST gate on membership in this array, never on equality with a
        // single player id, or a non-active damage assigner is never named
        // and the game deadlocks waiting for input that never arrives.
        //
        // The players who must ANSWER (ADR 0181, `computeOwedActingPlayerIds`):
        // under Turn Control (CR 724.5) the controller is named for the
        // controlled seat's windows, the controlled player for none.
        owedPlayerIds: v.optional(v.array(v.string())),
        gameOver: v.optional(v.boolean()),
        // The Game's live Match Clock (issue #2308, `convex/matchClock.ts`):
        // present only when the owning Match was started with a clock.
        // Carried HERE because this row is already read and rewritten on
        // every stable save (`saveGameTick`) — the clock costs no extra read
        // per action, and the board reads it from this ~200-byte row instead
        // of re-running the Match query (which hydrates decklists) per save.
        clock: v.optional(tickClockValidator),
        // Epoch ms the pending Bot server-deadline check fires at (issue
        // #9004, `convex/botDeadline.ts`): present exactly while ONE
        // `botLiveness.checkDeadline` is scheduled for this vs-AI game. A save
        // never schedules while it stands; only the check clears or moves it.
        botDeadlineAt: v.optional(v.number()),
        // The ACTIVE Turn Controls of the position (CR 724, ADR 0181;
        // `activeTurnControls`, `convex/gre/turnControl.ts`): present only
        // while a player's turn is being controlled. Mirrored HERE because
        // the seat-authority check (`convex/seatAuthority.ts`) runs before
        // the state load on every gameplay action.
        turnControls: v.optional(
            v.array(
                v.object({
                    controlledId: v.string(),
                    controllerId: v.string(),
                    active: v.optional(v.literal(true)),
                })
            )
        ),
        updatedAt: v.number(),
    }).index("by_gameId", ["gameId"]),
    // Failed Bot Brain consults of a vs-AI game (issue #9502,
    // `convex/botConsultFailureStore.ts`): per-outcome counters plus a capped
    // ring of recent samples, ONE row per game, written only when a consult
    // ends in `search-error` / `worker-error` / `timeout` — a healthy game
    // writes none. No consent-gated payload (the store's header). Kept apart
    // from `gameStates` / `gameTicks`, whose size budgets are load-bearing.
    // Deleted with its game by `deleteGameCascade` (`matches.ts`).
    botConsultFailures: defineTable(consultFailureRecordFields).index(
        "by_gameId",
        ["gameId"]
    ),
    // The last state version at which the human's vs-AI driver LEFT the game
    // with the Bot owed (issue #10006, `convex/botDriverExitStore.ts`): ONE
    // row per game, patched in place. The server deadline reads it to tell a
    // player who left from a dead driver. Deleted with its game by
    // `deleteGameCascade` (`matches.ts`).
    botDriverExits: defineTable(driverExitFields).index("by_gameId", [
        "gameId",
    ]),
    // The Bot's Sideboarding steps of a vs-AI Bo3 (PRD issue #12020,
    // `convex/botSideboarding.ts`): ONE row per step, inserted once, never
    // patched — the deck the Bot recognised, the plan it applied or why none,
    // and the cards it had seen. Read only by the next step of the same Match
    // (its evidence, by `by_match`) and by the owner. Outlives its Match.
    botSideboardings: defineTable(botSideboardingFields).index("by_match", [
        "matchId",
    ]),
    // Manual Mode state (ADR 0080) — mirrors gameStates, one row per game,
    // patched in place. State is opaque JSON (no compile-time shape); the
    // import-graph boundary guard ensures nothing here imports from convex/gre/.
    manualStates: defineTable({
        gameId: v.id("games"),
        seq: v.number(),
        state: v.any(),
        updatedAt: v.number(),
    }).index("by_gameId", ["gameId", "seq"]),
    // Manual Mode action log (ADR 0080) — one row per action, retained for
    // the normal retention window after game end (the only artefact worth
    // reading afterwards; the state row is deleted like gameStates).
    manualLog: defineTable({
        gameId: v.id("games"),
        action: v.any(),
        createdAt: v.number(),
    }).index("by_gameId", ["gameId"]),
    decks: defineTable({
        presetId: v.string(),
        name: v.string(),
        format: v.string(),
        description: v.optional(v.string()),
        colors: v.array(v.string()),
        cards: v.array(
            v.object({
                cardId: v.string(),
                cardName: v.string(),
            })
        ),
    }).index("by_presetId", ["presetId"]),
    userDecks: defineTable({
        userId: v.id("users"),
        name: v.string(),
        // Typed, immutable deck Format (ADR 0036). Chosen at creation; edit is
        // read-only. Existing `"Freeform"` rows are migrated to `"freeform"`.
        format: formatValidator,
        description: v.optional(v.string()),
        colors: v.array(v.string()),
        // Maindeck: the cards that build the starting Library. `cardId` is
        // the chosen PRINTING (Card Prints, ADR 0140 — it long
        // predates the split and is kept, unrenamed, to avoid rippling the
        // ~100 downstream readers of this shape). `definitionId` is the card's canonical Card Definition id, filled
        // server-side by `withDefinitionId` on every write whether or not
        // the caller sent one.
        //
        // REQUIRED on the stored row (the NARROW after the widen +
        // `migrateDefinitionIds` backfills): every write goes
        // through `withDefinitionId`, so a caller that sends none is still
        // served and the row never lacks one. Only the mutation ARGS
        // validators stay optional.
        //
        // `printChosen` (issue #15196): this printing was picked FOR THIS
        // DECK. Without it the printing is a default, and the owner's own
        // printing of the card (`userCardPrints`) is shown in its place
        // (`src/lib/deckPrints.ts`).
        cards: v.array(
            v.object({
                cardId: v.string(),
                cardName: v.string(),
                definitionId: v.string(),
                printChosen: v.optional(v.boolean()),
            })
        ),
        // Sideboard: 0–15 cards held aside (PRD #387, issue #391). Optional so
        // decks saved before sideboarding load unchanged (absent === empty).
        sideboard: v.optional(
            v.array(
                v.object({
                    cardId: v.string(),
                    cardName: v.string(),
                    definitionId: v.string(),
                    printChosen: v.optional(v.boolean()),
                })
            )
        ),
        // Featured Card override (PRD #589, issue #593). A Card ID picked to
        // represent the deck's art in the lobby. Optional: absent ⇒ the
        // resolver defaults to the first card inserted into the Maindeck. Stored
        // as a Card ID only — art uses the default printing (no migration: an
        // absent value resolves to the default). Not part of legality (ADR
        // 0036). Resolved via the pure `resolveFeaturedCardId`.
        featuredCardId: v.optional(v.string()),
        // Limited Event + Seat reference (ADR 0054/0055, issue #1109). Set
        // once at creation for a `format: "limited"` deck — its whole Pool
        // was generated (Sealed) or drafted at this Seat. Opaque string
        // handles (like `players[].id`), NOT `v.id()`: the event/seat tables
        // land in a later slice (issue #1110), so this is forward-compatible
        // storage, not yet a foreign key. PROVENANCE only (ADR 0106 §5): the
        // in-event surfaces use them to find a Seat's deck, the save path to
        // copy the Seat's Pool into `limitedDeckPools`, but they gate no
        // legality and may dangle harmlessly. Absent on every non-limited
        // deck.
        limitedEventId: v.optional(v.string()),
        limitedSeatId: v.optional(v.string()),
        // Limited Origin (ADR 0106 §6, issue #5393): the canonical key of what
        // the deck was built from (`draft:cube:vintage`, `sealed:lea`,
        // `draft:inv+pls+apc`, `convex/limited/limitedOrigin.ts`). COPIED from
        // the event by `userDecks.create`, never resolved through it, so it
        // outlives the event. Classifies, never constrains (ADR 0153). Absent
        // on every non-limited deck, and on a legacy limited deck whose event
        // was gone before `migrateLimitedOrigins` ran (unclassified).
        limitedOrigin: v.optional(v.string()),
        // Column Layout (ADR 0075 §4, PRD #1617, issue #1626) — the DECK half
        // of the deckbuilder workspace: the manual Columns the player added,
        // the Columns they deleted, and their Card Pins. Deck data, so it
        // follows the deck across devices, exactly as the Pool Arrangement
        // follows a Limited seat. Grouping, Ordering, zoom and split are NOT
        // here: those are per-USER view preferences and live in
        // `localStorage` (`src/lib/deckViewPrefs.ts`); the Zone filter is
        // never persisted at all.
        //
        // Optional, with every field inside it optional too, so a deck saved
        // before this slice loads with no layout and behaves exactly as it
        // did — no migration, the same tolerant-read rule ADR 0075 §5 applies
        // to `poolArrangement`. A Limited deck row leaves `pins` absent: its
        // Pins are keyed by `poolIndex` on the seat's Pool Arrangement so two
        // physical copies stay individually placeable.
        layout: v.optional(storedDeckColumnLayoutValidator),
    })
        .index("by_user", ["userId"])
        // Every `limited`-format deck tied to one event, across ALL users
        // (issue #1116: event completion needs "does every SEAT have a
        // deck", not "does this ONE user have a deck" — `by_user` can't
        // answer that without a full table scan). Bounded query: at most
        // `seatCount` (<=8) rows ever match one eventId.
        .index("by_limitedEvent", ["limitedEventId"])
        // The admin Limited Deck Archive (PRD #8407, issue #8410): limited
        // decks only (`format` first), grouped by Limited Origin — one origin's
        // decks, and the unclassified group (`limitedOrigin` absent), without
        // a table scan.
        .index("by_format_limitedOrigin", ["format", "limitedOrigin"]),
    // Deck Pool (ADR 0106): a `limited` deck's own copy of its Seat's Pool,
    // and the ONLY Pool its legality reads — so the deck outlives its event.
    // Written by every save of the deck, skipped when identical
    // (`convex/limitedDeckPoolStore.ts`, its sole reader and writer). A
    // companion row, never inlined on `userDecks`: the lobby keeps
    // `listMine` subscribed and a read is billed by the whole document.
    // Stored expanded (`cardId`/`cardName` as the producer resolved them),
    // so a catalogue change cannot re-key a saved deck's Pool.
    limitedDeckPools: defineTable({
        deckId: v.id("userDecks"),
        pool: v.array(
            v.object({
                scryfallId: v.string(),
                cardId: v.string(),
                cardName: v.string(),
            })
        ),
    }).index("by_deck", ["deckId"]),
    // Preset Decks (PRD #466, ADR 0033). The built-in decklists, moved out of
    // the in-code `PRESET_DECKS` constant into the DB so a trusted Admin can
    // curate them live from the deck editor. Mirrors `userDecks` minus
    // ownership: no `userId`. The `slug` is a stable, human-readable identity
    // (e.g. `mono-red-burn`) derived from the name at creation and immutable
    // thereafter — external references (lobby selection, wire payloads, debug
    // scenarios) key off the slug, NOT the random Convex `_id`.
    presetDecks: defineTable({
        slug: v.string(),
        name: v.string(),
        // Typed deck Format (ADR 0036). An Admin chooses it when authoring a
        // preset. Existing rows are wiped (not migrated) and recreated.
        format: formatValidator,
        description: v.optional(v.string()),
        colors: v.array(v.string()),
        // Maindeck: the cards that build the starting Library. See
        // `userDecks.cards` above for `definitionId` (issues #4117, #4386).
        cards: v.array(
            v.object({
                cardId: v.string(),
                cardName: v.string(),
                definitionId: v.string(),
            })
        ),
        // Sideboard: 0–15 cards held aside (PRD #387). Optional; absent ===
        // empty for presets that ship without one.
        sideboard: v.optional(
            v.array(
                v.object({
                    cardId: v.string(),
                    cardName: v.string(),
                    definitionId: v.string(),
                })
            )
        ),
        // Featured Card override (PRD #589, issue #593). Mirrors `userDecks`:
        // a Card ID representing the preset's art in the lobby. Absent ⇒ the
        // resolver defaults to the first Maindeck card. Card ID only (default
        // printing); not part of legality (ADR 0036).
        featuredCardId: v.optional(v.string()),
    }).index("by_slug", ["slug"]),
    // The digest of the Preset Deck set the last deploy-time sweep wrote
    // (issue #12432, ADR 0191 § 4): `seed:preset --if-changed` compares it with
    // the set the build's checkout yields and skips the sweep when they match.
    // One row, patched in place by `decks:recordPresetSeed` only, after a
    // sweep with no failed write.
    presetSeedState: defineTable({
        digest: v.string(),
        seededAt: v.number(),
    }),
    // A Match (ADR 0029 / PRD #387) is a best-of-N set of Games. The single
    // create/join/solo paths build a `bestOf: 1` Match whose first Game is the
    // existing init path. The Match owns the cross-game state: running score,
    // the mutable per-player deck copy (maindeck + sideboard) snapshotted at
    // creation, the sideboarding ready flags, and the play/draw chooser.
    //
    // The deck COPY itself no longer lives here — see the `matchDecks` comment
    // below (issue #2506). `players[].deck` keeps only the identity a reader
    // needs off the row (`id`/`name`/`format`); `maindeck`/`sideboard` are
    // optional purely so rows written before the split keep working.
    matches: defineTable({
        bestOf: v.union(v.literal(1), v.literal(3)),
        // The Match Format (ADR 0153): the Format every seated Deck is
        // admitted against, chosen at creation. Optional only for Matches
        // created before it existed — read it through `resolveMatchFormat`
        // (`convex/formats.ts`), which derives a missing one from the host's
        // Deck Format.
        matchFormat: v.optional(formatValidator),
        status: v.union(
            // Mirrors the game lifecycle: a 2-player Match opens "waiting" for
            // an opponent; "pregame" is the G1 coin-toss + play/draw gate (CR
            // 103.2-103.4) before the first Game builds; then "playing";
            // "sideboarding" is the Bo3 between-games gate; "finished" is
            // terminal.
            v.literal("waiting"),
            v.literal("pregame"),
            v.literal("playing"),
            v.literal("sideboarding"),
            v.literal("finished")
        ),
        // Per-player Match-scoped state. `id` is the same opaque GRE handle the
        // `games` row uses. `deck` is the MUTABLE Match copy (sideboarding edits
        // it; `userDecks` is read-only for the Match's duration). Each Game's
        // library is built from `deck.maindeck` as of that Game's start.
        players: v.array(
            v.object({
                id: v.string(),
                name: v.string(),
                bgColor: v.string(),
                deck: v.object({
                    id: v.string(),
                    name: v.string(),
                    format: v.string(),
                    // LEGACY ONLY (issue #2506) — the live copy is a
                    // `matchDecks` row. Present on rows written before the
                    // split; `convex/deckStore.ts` folds it in when no child
                    // row exists.
                    maindeck: v.optional(
                        v.array(
                            v.object({
                                cardId: v.string(),
                                cardName: v.string(),
                            })
                        )
                    ),
                    sideboard: v.optional(
                        v.array(
                            v.object({
                                cardId: v.string(),
                                cardName: v.string(),
                            })
                        )
                    ),
                }),
                /** Games won so far in this Match. */
                score: v.number(),
                /** Sideboarding ready flag; reset between Games (Bo3). */
                ready: v.boolean(),
            })
        ),
        currentGameNumber: v.number(),
        currentGameId: v.optional(v.id("games")),
        /** Loser of the previous Game who chooses play/draw for the next one. */
        playDrawChooserId: v.optional(v.string()),
        /** Player id of the Match winner (set when status → "finished"). */
        winner: v.optional(v.string()),
        solo: v.optional(v.boolean()),
        vsAi: v.optional(v.boolean()),
        /** Limited Event this Match is a challenge within (issue #1577) — set
         *  only for a human-vs-human event challenge (`challengeLimitedSeat`),
         *  absent for every other Match. Binds the pairing to one event so the
         *  two seats' decks are validated to share it. */
        limitedEventId: v.optional(v.string()),
        /** Pending challenge metadata (issue #1577) — who challenged whom, by
         *  seat, within `limitedEventId`. Present alongside `limitedEventId`. */
        limitedChallenge: v.optional(
            v.object({
                challengerSeatIndex: v.number(),
                challengedUserId: v.string(),
                challengedSeatIndex: v.number(),
            })
        ),
        /** Round pairing this Match IS (PRD #1628, issue #1640) — set only for
         *  a Match created by the event's play phase, alongside
         *  `limitedEventId`. Absent for a free challenge (which carries
         *  `limitedChallenge` instead) and for every non-event Match. Present
         *  so a FINISHED Match can find the pairing to record its result
         *  against without scanning the event's rounds. */
        /** Bot difficulty this vs-AI Match was started with (issue #6916) —
         *  stamped from the Limited Event's setup for a round pairing vs a Bot
         *  seat and for "Play vs the Table". The vs-AI driver reads it instead
         *  of browser-local storage; absent (lobby Matches, legacy rows) ⇒ the
         *  driver falls back to the lobby's stored choice. */
        botDifficulty: v.optional(storedDifficultyValidator),
        /** The difficulty the lobby started this vs-AI Match with (issue
         *  #15571). For the Match Record only: the driver of a lobby Match
         *  keeps reading browser-local storage, so this never binds it. */
        lobbyBotDifficulty: v.optional(storedDifficultyValidator),
        limitedPairing: v.optional(
            v.object({
                round: v.number(),
                seatA: v.number(),
                seatB: v.number(),
            })
        ),
        /** Round deadline of the pairing this Match IS (issue #2308): a copy
         *  of the round's `deadlineAt` (`limitedEvents.rounds[].deadlineAt`),
         *  stamped at `startPairingMatch` so the board reads it without the
         *  fat event view. Safe to mirror: a round's deadline is stamped once
         *  when it opens and never mutated. Absent for every non-pairing
         *  Match and for an event with no round deadline. */
        limitedRoundDeadlineAt: v.optional(v.number()),
        /** Per-player Match Clock configuration (issue #2308,
         *  `convex/matchClock.ts`): the budget, plus each player's remainder
         *  once a Game has ended. Absent = the Match is unclocked. The live
         *  clock of the current Game rides its `gameTicks` row. */
        clock: v.optional(matchClockConfigValidator),
        /** Epoch ms the between-Games sideboarding window of a clocked Bo3
         *  closes (issue #2308): at it, every seat not yet ready is readied
         *  with its deck unchanged. Absent outside that window. */
        sideboardDeadlineAt: v.optional(v.number()),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_status", ["status"]),
    games: defineTable({
        name: v.string(),
        /** Owning Match (ADR 0029). Every Game belongs to exactly one Match. */
        matchId: v.optional(v.id("matches")),
        /** 1-based position of this Game within its Match. */
        gameNumber: v.optional(v.number()),
        status: v.union(
            v.literal("waiting"),
            // "pregame": the owning Match is resolving the G1 coin toss +
            // play/draw choice; no gameStates row exists yet (CR 103.2-103.4).
            v.literal("pregame"),
            v.literal("playing"),
            v.literal("finished")
        ),
        // `players[].id` is an opaque player handle used by the GRE as
        // controllerId/ownerId. For 2-player games it equals the user's
        // `Id<"users">`; for solo games it is `${userId}-p1` / `${userId}-p2`.
        // Keep as v.string() to accommodate both shapes.
        players: v.array(
            v.object({
                id: v.string(),
                name: v.string(),
                bgColor: v.string(),
                deck: v.object({
                    id: v.string(),
                    name: v.string(),
                    format: v.string(),
                    // LEGACY ONLY (issue #2506) — the live snapshot is a
                    // `gameDecks` row. See the `gameDecks` comment below.
                    cards: v.optional(
                        v.array(
                            v.object({
                                cardId: v.string(),
                                cardName: v.string(),
                            })
                        )
                    ),
                }),
            })
        ),
        /** Every DISTINCT print id in this Game's two decklists, in first-seen
         *  order (issue #2506). The art-preload manifest `<Board>` used to
         *  derive by walking `players[].deck.cards` — the one thing the client
         *  actually wanted off the fat decklists. Deduped across both seats
         *  (~30 ids ≈ 1.1 KB) so it costs a fraction of the ~7.1 KB of card
         *  entries it replaces on the hot row, and no reader needs a second
         *  read to render the board. Absent on rows written before the split;
         *  `<Board>` falls back to the inline copy. */
        cardIds: v.optional(v.array(v.string())),
        /** ID of the winning player (set when status transitions to "finished"). */
        winner: v.optional(v.string()),
        /** Solo (single-user) game: both players belong to the same user. The client
         * auto-switches its viewer to the player who currently has priority. */
        solo: v.optional(v.boolean()),
        /** vs-AI game (ADR 0000): structurally a solo game where the SECOND seat
         *  (`${userId}-p2`) is driven by the client-side AI brain rather than by
         *  the human. The viewer stays pinned to the human's seat. */
        vsAi: v.optional(v.boolean()),
        /** Manual Mode (ADR 0080): when set, this game is a Manual Game — the
         *  client mounts the manual board instead of the GRE board. Read ONLY by
         *  the route that chooses which board, never by the engine. */
        mode: v.optional(v.literal("manual")),
        /** Limited Event this Game is a challenge within (issue #1577) — mirror
         *  of the owning Match's `limitedEventId`. Indexed (`by_limited_event`)
         *  so the event page can surface a seat's pending challenges. */
        limitedEventId: v.optional(v.string()),
        /** Pending challenge metadata (issue #1577) — mirror of the Match's
         *  `limitedChallenge`; `joinGame` reads it to gate the accept. */
        limitedChallenge: v.optional(
            v.object({
                challengerSeatIndex: v.number(),
                challengedUserId: v.string(),
                challengedSeatIndex: v.number(),
            })
        ),
        /** Round pairing this Game belongs to (PRD #1628, issue #1640) —
         *  mirror of the owning Match's `limitedPairing`, so a Game row alone
         *  identifies the pairing it counts towards. */
        limitedPairing: v.optional(
            v.object({
                round: v.number(),
                seatA: v.number(),
                seatB: v.number(),
            })
        ),
        /** Round deadline of the pairing this Game belongs to (issue #2308) —
         *  mirror of the owning Match's `limitedRoundDeadlineAt`, read by the
         *  board from the `getGame` subscription it already holds. */
        limitedRoundDeadlineAt: v.optional(v.number()),
        /** Short human-typeable code for "Join by code" (issue #2649). Minted
         *  by `createGame` for a public Arena table and CLEARED the moment the
         *  table leaves `waiting` — so the field's presence IS the code's
         *  lifetime, and a stale code cannot resolve to anything.
         *
         *  Not a secret, and deliberately not described as one: `listOpenGames`
         *  strips it, but `getGame` is an unauthenticated public query that
         *  returns the raw row, so any client holding a game id can read that
         *  table's code (`docs/findings/2649-getgame-returns-any-games-row-
         *  unauthenticated-by-membership.md`). That leaks nothing a code buys —
         *  reading it takes the table's id, which already reaches the table
         *  (`/join/<gameId>`) — but the next author must not build a secrecy
         *  assumption on this field. What the code IS: a way to reach a table
         *  without the list, or without the link. */
        joinCode: v.optional(v.string()),
        /** An UNLISTED table (issue #4670): an ordinary open table that
         *  `listOpenGames` never broadcasts, reachable only by its invite link
         *  (`/join/<gameId>`) or its join code. `createGame` stamps it when
         *  the host asks; absent means listed. Its first user is the
         *  `check:ui` lane's join-table fixture, which must not appear in any
         *  other lane's (or any player's) lobby. */
        unlisted: v.optional(v.literal(true)),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_status", ["status"])
        .index("by_match", ["matchId"])
        .index("by_limited_event", ["limitedEventId"])
        .index("by_join_code", ["joinCode"]),
    // One seat's decklist, split out of `games.players[].deck.cards` (issue
    // #2506) — the same move `limitedSeats` made out of `limitedEvents.seats[]`
    // (see that table's comment for the general shape of the argument).
    //
    // Why it pays here: Convex bills a read by the bytes of the WHOLE document,
    // and the two decklists measured 7.33 KB of an 8.3 KB prod `games` row —
    // 88% of it. Almost nothing reads them. `findActiveGameForUser`
    // (`gameLifecycle.ts`) `.collect()`s EVERY waiting/playing row on every
    // create, every join and every `myActiveGame` subscription execution, and
    // uses exactly one field off each: `players[].id`. `getGame` is a live
    // board subscription that re-executes on every patch of the row. Neither
    // needs a card. The seats that DO need the list — game setup, a Tabletop
    // deck snapshot, a debug reset — read it once, by point lookup.
    //
    // The `games` row stays the authority on seat IDENTITY (`id`/`name`/
    // `bgColor`) and deck identity (`deck.id`/`name`/`format`), so a `gameDecks`
    // row is pure payload: it is never consulted to decide who sits where. It
    // is also IMMUTABLE for the Game's life (PRD #387 — sideboarding edits the
    // MATCH copy and the next Game gets a fresh row). `convex/deckStore.ts` is
    // the ONLY module that reads or writes this table.
    gameDecks: defineTable({
        gameId: v.id("games"),
        /** The opaque GRE seat handle — `games.players[].id`, NOT a user id. */
        playerId: v.string(),
        cards: v.array(v.object({ cardId: v.string(), cardName: v.string() })),
    })
        // Both seats of one game (the hydration read); doubles as the point
        // lookup for a single seat with `eq` on both components.
        .index("by_game", ["gameId", "playerId"]),
    // One seat's MUTABLE Match deck copy, split out of
    // `matches.players[].deck` (issue #2506). The `matches` twin of
    // `gameDecks`, and the bigger of the two: the same decklists PLUS the
    // sideboard measured 9.49 KB of a 10.6 KB prod `matches` row — 90%.
    //
    // `findActiveMatchForUser` (`matches.ts`) is the `games` scan's twin and
    // has the identical shape: it `.collect()`s every waiting/pregame/playing/
    // sideboarding row and reads only `players[].id`. On top of that EVERY
    // Match write rewrote the whole 10.6 KB document — a score bump, a ready
    // flag, a status flip — and re-fired every open `getMatch` subscription.
    //
    // Unlike `gameDecks` this row is MUTABLE: sideboarding re-partitions the
    // pool between `maindeck` and `sideboard` (PRD #387 / #395), which is
    // exactly why it must not be re-derived from anywhere. `convex/
    // deckStore.ts` is the ONLY module that reads or writes it.
    matchDecks: defineTable({
        matchId: v.id("matches"),
        /** The opaque GRE seat handle — `matches.players[].id`. */
        playerId: v.string(),
        maindeck: v.array(
            v.object({ cardId: v.string(), cardName: v.string() })
        ),
        sideboard: v.array(
            v.object({ cardId: v.string(), cardName: v.string() })
        ),
    }).index("by_match", ["matchId", "playerId"]),
    // One seat's DEFINITION MANIFEST (issue #5614, PRD #5602): the Card
    // Definitions that seat's client can need in this Game — both maindecks,
    // both companions, and THIS seat's sideboard (the opponent's is hidden
    // information, so it is never on the other seat's row) — each with the Set
    // code that keys the client shard holding it. Written by
    // `convex/definitionManifest.ts` when a Game's state is built, widened by
    // a debug load that places a card from outside it; read by
    // `gameReads.getDefinitionManifest`, one point read, no definition.
    //
    // Its own table rather than a `games` field: the `games` row is the hot
    // board subscription (`getGame` returns it whole, to anyone holding the
    // id), so a per-seat sideboard there would leak, and ~120 entries would
    // ride every patch of the row.
    gameDefinitionManifests: defineTable({
        gameId: v.id("games"),
        /** The opaque GRE seat handle — `games.players[].id`. */
        playerId: v.string(),
        entries: v.array(definitionManifestEntryValidator),
        /** THIS seat's maindeck as Card Definition ids, in decklist order,
         *  one per copy (issue #5617): the Bot's deck knowledge, resolved
         *  print → definition by the game build (`withSeatDefinitionIds`) —
         *  a stored deck entry keeps only its print id, which the client
         *  cannot resolve. Absent on a row written before the field. */
        deck: v.optional(v.array(v.string())),
    })
        // `gameDecks`' shape and name: both seats of one game, or one seat's
        // point lookup with `eq` on both components.
        .index("by_game", ["gameId", "playerId"]),
    // Format banlists (PRD #1138, ADR 0057, issue #1141) — the full OFFICIAL
    // banlist by oracle name, including cards not yet implemented in the
    // engine (e.g. Parallax Tide for Premodern). Names only — NO cardId is
    // stored; enforcement resolves name → `CardDefinition.id` LIVE at read
    // time via the `nameRegistry` (`resolveBanlistEnforcement` in
    // `convex/formats.ts`), so a card built after a sync is banned instantly.
    // Populated by the (future) admin "Sync from Scryfall" action; until then,
    // `convex/banlists.ts` falls back to a code-side seed when a format has no
    // rows, so the display list is never empty pre-sync.
    formatBanlists: defineTable({
        format: v.union(
            v.literal("premodern"),
            v.literal("old-school"),
            v.literal("modern"),
            v.literal("pioneer"),
            v.literal("standard"),
            v.literal("legacy"),
            v.literal("vintage"),
            v.literal("pauper")
        ),
        cardName: v.string(),
        status: v.union(v.literal("banned"), v.literal("restricted")),
        source: v.string(),
        syncedAt: v.number(),
        // Scryfall card id (PRD #1138 follow-up) — captured at sync so the
        // admin dialog can render a card's image even when it has no
        // CardDefinition in our engine. Optional: code-seed rows and rows
        // synced before this field existed carry no id.
        scryfallId: v.optional(v.string()),
    }).index("by_format", ["format"]),
    // Cube lists (deck-builder discovery filter). A named, curated card list
    // (e.g. the Vintage Cube) that narrows the builder's card pool to its
    // members — a card *list*, not a set list, so it does not fit a Format's
    // `allowedSets`. Stored by oracle NAME (not cardId), resolved to the built
    // pool at read time via `tryGetCardByName` (same pattern as `formatBanlists`
    // + `ResolveCardByName`): a name with no built `CardDefinition` is dropped
    // from the filter, and a card ships straight into every cube it's named in
    // with no cube edit. Purely a discovery filter — it never gates deck
    // legality (`validateDeck`/`assertDeckLegal`). Write path is `assertIsAdmin`
    // -gated (`convex/cubes.ts`).
    cubeLists: defineTable({
        slug: v.string(),
        name: v.string(),
        cardNames: v.array(v.string()),
        updatedAt: v.number(),
    }).index("by_slug", ["slug"]),
    // Debug scenarios (issue #769, ADR 0044). A preset board state — the
    // *argument* to the unchanged `debugSetupScenario` builder — relocated out
    // of the `PRESET_SCENARIOS` code literal into the DB, scoped per user. The
    // panel lists a user's rows and, on click, passes the stored `spec` straight
    // to `debugSetupScenario`. The write path is `assertIsAdmin`-gated
    // (`convex/debugScenarios.ts`), inheriting the same gate as the builder.
    // Limited Event skeleton + Sealed flow (PRD #1107, ADR 0054/0055, issue
    // #1110). A single row per event carries every Seat inline (array, like
    // `matches.players` — at most 8 seats, so an atomic single-row patch is
    // simpler than a child table and keeps join/start race-free under Convex
    // OCC). `createLimitedEvent` is `assertIsAdmin`-gated; `joinEvent` fills a
    // free seat for any authenticated user; `startEvent` (the event's
    // `createdBy`) fills every still-empty seat with a Bot Drafter placeholder
    // and — for a Sealed event — deals each seat's Pool via the pure seeded
    // Booster generator (`convex/limited/boosterGenerator.ts`). Draft's
    // synchronous pick/pass flow is a later slice; this table already carries
    // `type: "draft"` so the event/lobby skeleton doesn't need a second
    // migration when that lands.
    limitedEvents: defineTable({
        createdBy: v.id("users"),
        // FIXTURE handle (issue #2822) — the only way anything addresses ONE
        // specific event without knowing its id. Absent on every event a
        // player creates: it is written exclusively by
        // `convex/limitedFixtures.ts`'s seeder, which the `check:ui` lane's
        // Limited/Draft walks navigate to by label instead of taking "the
        // first row of whatever this account can see". Same shape and same
        // deployment-local tradeoff as a `debugScenarios` label
        // (`seedScenarioDirect`): not captured in git, seeded per deployment,
        // upserted by label.
        label: v.optional(v.string()),
        type: v.union(v.literal("sealed"), v.literal("draft")),
        // Event lifecycle (PRD #1628, ADR 0076 — which reverses ADR 0055
        // decision 1's "the event ends at the built Deck"):
        //   "open"     joining seats, not yet started; no Pools exist.
        //   "started"  every seat is filled (human or bot), Pools are
        //              generated/being drafted, seats build their decks.
        //   "playing"  the play phase: Swiss rounds are running.
        //   "finished" the last round is decided; standings are final.
        // NEVER compare these literals outside `convex/limited/eventStatus.ts`
        // — that module's exhaustive fact table is the single authority on what
        // each phase permits (a raw `!== "started"` silently breaks the moment
        // an event reaches the play phase).
        status: v.union(
            v.literal("open"),
            v.literal("started"),
            v.literal("playing"),
            v.literal("finished")
        ),
        // Games Format of every ROUND match (PRD #1628 stories 1-2), chosen at
        // creation. OPTIONAL only for backward compatibility — events created
        // before the play phase existed carry no value; every reader resolves
        // it through `resolveGamesFormat` (`convex/limited/gamesFormat.ts`),
        // which defaults to "bo3", so nothing downstream ever sees `undefined`.
        gamesFormat: v.optional(v.union(v.literal("bo1"), v.literal("bo3"))),
        // Bot difficulty of every vs-AI Match the event starts (issue #6916),
        // chosen at setup. OPTIONAL for backward compatibility: readers resolve
        // it through `resolveEventBotDifficulty` (`convex/limited/
        // botDifficulty.ts`), which defaults to "expert".
        botDifficulty: v.optional(storedDifficultyValidator),
        // Pre-rename key of `gamesFormat` (issue #5337). Never written any
        // more; kept so events created earlier keep validating and keep their
        // value — `resolveEventGamesFormat` reads `gamesFormat ?? matchFormat`.
        matchFormat: v.optional(v.union(v.literal("bo1"), v.literal("bo3"))),
        // Optional round deadline in MINUTES (PRD #1628 stories 3-4/32-35).
        // Absent = no deadline: a relaxed table is never cut short by a timer.
        // Stored as the creator's configured duration, not an epoch — each
        // round stamps its own `deadlineAt` from it when it opens.
        roundDeadlineMinutes: v.optional(v.number()),
        // Play phase (PRD #1628, ADR 0076: EMBEDDED in the event document, not
        // in separate `limitedRounds`/`limitedPairings` tables — at most 8
        // seats x 3 rounds = 12 pairings, and the symmetry with the already-
        // embedded `seats` beats the isolation a join would buy). Absent on
        // every event that hasn't reached the play phase.
        //
        // 1-based number of the round currently being played.
        currentRound: v.optional(v.number()),
        // Every round opened so far, including the current one. Pairings are
        // PERSISTED, never derived: Swiss chooses randomly among equal-score
        // seats, so a re-derivation could disagree with what was played.
        // Standings are the opposite — always derived from these results at
        // read time, never stored (PRD #1628 story 47).
        rounds: v.optional(
            v.array(
                v.object({
                    roundNumber: v.number(),
                    startedAt: v.number(),
                    // Epoch ms this round's undecided human pairings are closed
                    // as losses. Absent when the event has no round deadline.
                    deadlineAt: v.optional(v.number()),
                    pairings: v.array(
                        v.object({
                            seatA: v.number(),
                            // Absent = BYE for `seatA`.
                            seatB: v.optional(v.number()),
                            // Only for a pairing involving a human — a
                            // bot-vs-bot pairing is evaluated, not played
                            // (ADR 0076), and a bye has no Match at all.
                            matchId: v.optional(v.id("matches")),
                            // Absent = undecided.
                            result: v.optional(
                                v.object({
                                    winsA: v.number(),
                                    winsB: v.number(),
                                    source: v.union(
                                        v.literal("played"),
                                        v.literal("simulated"),
                                        v.literal("bye"),
                                        v.literal("timeout"),
                                        v.literal("concession")
                                    ),
                                })
                            ),
                        })
                    ),
                })
            )
        ),
        seatCount: v.number(),
        // Pack Source per pack slot (Draftable Set codes, e.g. ["lea"] or
        // ["lea","lea","lea"] for a 3-round Draft). A Sealed event cycles this
        // list across `sealedBoosterCount` boosters per seat.
        packSlots: v.array(v.string()),
        // Sealed boosters per seat (default 6). Optional so a Draft-typed
        // event (whose pack count is `packSlots.length`, not this field) can
        // omit it; `startEvent` defaults it when generating a Sealed Pool.
        sealedBoosterCount: v.optional(v.number()),
        // Event RNG seed (ADR 0055), set once at `startEvent` so the seat
        // Pools it produced are reproducible/replayable given the same seed.
        seed: v.optional(v.number()),
        // Vintage Cube only (ADR 0062): the FROZEN card pool this draft deals
        // from, as canonical Card IDs, snapshotted once at `startEvent` from
        // `buildCubePool()`. Persisted rather than re-derived because the cube
        // is dealt as disjoint slices of ONE seeded shuffle, and only round 0
        // is dealt in `startEvent` — rounds 1+ are dealt in later `submitPick`
        // invocations. Rebuilding the pool from the live card registry per
        // round means implementing a single cube card mid-draft changes
        // `pool.length`, reshuffles the whole permutation, and makes the later
        // rounds' slices overlap the earlier ones (a card already picked
        // reappearing in a later pack). Absent for every non-cube event, and
        // for cube events dealt before this field existed.
        // LEGACY (see the `limitedCubePools` table below, which now holds
        // this): still DECLARED so events started before the split keep
        // validating, and `convex/limitedCubePoolStore.ts` folds an inline
        // copy in when no child row exists. Nothing writes it any more.
        cubePool: v.optional(v.array(v.string())),
        // Bot Drafter scorer version (issue #1613, ADR 0074 replay mode) —
        // `convex/limited/scorerVersion.ts`'s `SCORER_VERSION`, stamped once
        // at `startEvent` alongside `seed`. Lets the Draft Lab replay surface
        // show "drafted under vN, current scorer is vM" beside the
        // historical-vs-recomputed pick diff. Optional so an event created
        // before this field existed still validates; absent === unknown, not
        // "version 0".
        scorerVersion: v.optional(v.number()),
        // Per-pick timer on/off (issue #1114, PRD #1107 story 5/14; ADR 0060
        // / issue #1243 replaced the fixed `timerSeconds` value with this
        // boolean). Configured once at `createLimitedEvent`; absent/false ===
        // disabled (no countdown, no Auto-Pick ever scheduled). When true,
        // each pick's actual countdown length comes from the official
        // descending schedule indexed by cards remaining
        // (`convex/limited/pickTimerSchedule.ts`), never a fixed value. Draft
        // only — a Sealed event has no picks to time.
        timerEnabled: v.optional(v.boolean()),
        // Open Decklists (issue #5386, PRD #5383; `GLOSSARY.md`): chosen at
        // `createLimitedEvent`, never changed after. When true, every seat's
        // Pool, pick order and built Deck are revealed to every viewer from
        // the Play Phase on (never during the Draft) — `eventProjection.ts`'s
        // `areOtherSeatsRevealed` is the one enforcement point. Absent ===
        // false (every event created before the setting existed).
        openDecklists: v.optional(v.boolean()),
        // Legacy pre-#1243 field: fixed per-pick countdown, superseded by
        // `timerEnabled` + the descending schedule. Kept only so documents
        // written before the switch still validate; never read.
        timerSeconds: v.optional(v.number()),
        // Draft only (issue #1112): 0-indexed current booster round —
        // `packSlots[draftRound]` is the Pack Source of the boosters in play.
        // Absent for Sealed / before a Draft starts.
        draftRound: v.optional(v.number()),
        // Draft only: packs of the CURRENT round not yet fully picked through
        // (`draftEngine.ts`'s `applyPick`). Reaching 0 either deals the next
        // round or — on the last round — completes the draft.
        draftPacksRemaining: v.optional(v.number()),
        // Draft only: set once, the instant the last pack of the last round
        // empties — every seat's Pool is final and deckbuilding can start.
        // Absent while the draft is still in progress (or for Sealed).
        draftCompletedAt: v.optional(v.number()),
        // Epoch ms the auto-driven seats' decks were first requested, stamped
        // once by the write that makes the Pool final (or by a later Drop).
        // Present = a deck missing from `limitedAutoBuiltDecks` is still being
        // built; absent = a legacy event, whose readers build on demand.
        autoBuildRequestedAt: v.optional(v.number()),
        // Draft only: epoch ms the table-intro countdown ends and round 0 is
        // dealt (Bots pick, pick deadlines stamp from here). "Start now" moves
        // it to the click; set with no `draftRound` = the intro is running.
        draftStartsAt: v.optional(v.number()),
        // Per-seat identity + SMALL mutable state. The heavy card payload
        // (`pool`/`currentPack`/`packQueue`/`poolArrangement`) lives in the
        // `limitedSeats` child table below — see its comment for why. The
        // legacy inline copies of those four fields are still DECLARED here so
        // documents written before the split keep validating; nothing writes
        // them any more, and `convex/limitedSeatStore.ts` is the only reader
        // (it treats an inline copy as an un-migrated row and folds it in).
        seats: v.array(
            v.object({
                seatIndex: v.number(),
                userId: v.optional(v.id("users")),
                nickname: v.optional(v.string()),
                // Bot Drafter placeholder (PRD #1107 story 8), set at
                // `startEvent` for every seat still unclaimed by a human.
                isBot: v.optional(v.boolean()),
                // Epoch ms the occupant dropped from the started event
                // (`convex/limited/droppedSeat.ts`). Absent = still playing.
                droppedAt: v.optional(v.number()),
                // How many cards are in this seat's Pool — the ONLY pool fact
                // the list queries need (`poolCount` on the wire). Denormalised
                // onto the slim row precisely so listing events never has to
                // read a single `limitedSeats` document. Absent before the
                // event starts (no Pool yet), 0 for a Draft seat that hasn't
                // picked. Written by `limitedSeatStore.ts` alongside every
                // pool write — never by hand.
                poolCount: v.optional(v.number()),
                // LEGACY (pre-split, see the `seats` comment above). Absent on
                // every row written since; kept only so old documents validate.
                pool: v.optional(
                    v.array(
                        v.object({
                            scryfallId: v.string(),
                            cardId: v.string(),
                            cardName: v.string(),
                        })
                    )
                ),
                // LEGACY (pre-split, see the `seats` comment above).
                currentPack: v.optional(
                    v.array(
                        v.object({
                            scryfallId: v.string(),
                            cardId: v.string(),
                            cardName: v.string(),
                            pickId: v.string(),
                        })
                    )
                ),
                // LEGACY (pre-split, see the `seats` comment above).
                packQueue: v.optional(
                    v.array(
                        v.array(
                            v.object({
                                scryfallId: v.string(),
                                cardId: v.string(),
                                cardName: v.string(),
                                pickId: v.string(),
                            })
                        )
                    )
                ),
                // Draft only, timer-on events (issue #1114): epoch ms when
                // this seat's CURRENT pack's pick timer expires. Absent when
                // the event has `timerEnabled` unset/false, this is a Bot
                // Drafter seat (bots pick instantly, never idly holding a
                // pack), nothing is currently in front of the seat, or the
                // seat's current pack has only 1 card left ("auto" — see
                // `pickTimerSchedule.ts`). Server-written
                // only (`draftEngine.ts`'s pure stamping helpers) — never
                // client-settable, so a client can't extend its own timer.
                pickDeadline: v.optional(v.number()),
                // Draft only, timer-on events: monotonic counter bumped every
                // time this seat's `currentPack` is freshly assigned (dealt
                // or passed in) — NOT bumped when a pick merely clears it to
                // empty. `startLimitedEvent`/`submitPick` schedule the
                // Auto-Pick timeout with the value captured at scheduling
                // time; `autoPickSeatTimeout` re-checks it against the LIVE
                // value when it fires — a mismatch means a human pick (or a
                // later pack) already superseded this schedule, so the
                // timeout is a no-op. This is the seq-based cancellation
                // CLAUDE.md's priority-timeout pattern uses, adapted here
                // since Convex has no cheap "cancel a scheduled job" call.
                pickSeq: v.optional(v.number()),
                // LEGACY (pre-split, see the `seats` comment above).
                poolArrangement: v.optional(
                    v.array(poolArrangementEntryValidator)
                ),
                // Selected Card (ADR 0060, issue #1248): the seat's tentative
                // single-click selection within its OWN `currentPack` — never
                // a commit (that's `submitPick`). `pickId`-keyed, mirroring
                // `DraftPackCard.pickId`, so it always identifies an exact
                // physical booster card, never ambiguous across duplicate
                // prints. Absent = no selection. Server-persisted (not
                // client-local state) so it survives a refresh/device switch
                // and so a future Auto-Pick resolver (issue #1249) can honour
                // it on timer expiry — see `selectDraftPick`
                // (`convex/limitedEvents.ts`).
                // LEGACY (see the `limitedSelections` table below, which now
                // holds this): still DECLARED so seats written before the
                // split keep validating, and `convex/limitedSeatStore.ts`
                // folds an inline copy in when no selection row exists.
                // Nothing writes it any more.
                selectedPickId: v.optional(v.string()),
                // Default Pick (ADR 0095, issue #2271): see
                // `LimitedEventSeat.defaultPickId` (`convex/limited/
                // eventTypes.ts`) for the full doc. Small mutable state, same
                // tier as `pickDeadline`/`pickSeq` above — server-written only.
                defaultPickId: v.optional(v.string()),
                // Unattended Pick indices (ADR 0095, issue #2271): see
                // `LimitedEventSeat.unattendedPickIndices`. Transient —
                // cleared by the next `submitPick`, never a per-Pool-card
                // field.
                unattendedPickIndices: v.optional(v.array(v.number())),
            })
        ),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_status", ["status"])
        .index("by_createdBy", ["createdBy"])
        // Upsert-by-label for the `check:ui` fixtures (issue #2822). Sparse in
        // practice — only fixture rows carry a `label` at all.
        .index("by_label", ["label"]),
    // One seat's HEAVY card payload, split out of `limitedEvents.seats[]`.
    //
    // Why a child table when ADR 0076 deliberately EMBEDDED `rounds` in the
    // event row: `rounds` is at most 12 tiny pairings, this is up to 8 seats x
    // (a ~45-card Pool + a 15-card pack + a queue of packs) — the seats payload
    // measured 99% of a started event's document, up to 48 KB. Convex bills a
    // read by the bytes of the WHOLE document, so every event row a query
    // touched was billed for card data it did not project: `myLimitedEvents`
    // scans every event the viewer is seated in and needs only seat identity,
    // yet re-read ~315 KB per execution — and it re-runs on EVERY write to any
    // event, i.e. once per draft pick. That single amplification dominated the
    // deployment's database read bytes. Splitting the payload out leaves the
    // event row small enough that listing events is nearly free, and a pick
    // rewrites only the one or two seats it actually touched instead of all 8.
    //
    // The event row stays the authority on seat IDENTITY and small mutable
    // state (`userId`/`isBot`/`selectedPickId`/`pickDeadline`/`pickSeq`), so a
    // `limitedSeats` row is pure payload: it is never consulted to decide who
    // owns a seat. `convex/limitedSeatStore.ts` is the ONLY module that reads
    // or writes this table — every consumer keeps working against the
    // reassembled `LimitedEventSeat[]` the pure `convex/limited/**` modules
    // already expect.
    limitedSeats: defineTable({
        eventId: v.id("limitedEvents"),
        seatIndex: v.number(),
        // Same shapes as the legacy inline fields they replace — see
        // `convex/limited/eventTypes.ts` for the domain doc comments — with
        // the card payload INTERNED (issue #2507): `scryfallId` is the only
        // card identity stored, and `cardId`/`cardName` are resolved back at
        // the seam (`convex/limitedSeatStore.ts`) by the same
        // `convex/limitedCardMeta.ts` lookup that produced them. They were
        // ~3.8 KB of a 6.3 KB average row, on the table `submitPick` reads all
        // 8 seats of per pick.
        //
        // Both derived fields stay DECLARED and optional so rows written
        // before the intern keep validating and keep their own values (the
        // seam prefers a stored one over a fresh resolve). Nothing writes
        // them any more; `limitedEvents:migrateSeatCardPayload` drains the
        // legacy rows, after which a cleanup can drop the fields.
        pool: v.optional(
            v.array(
                v.object({
                    scryfallId: v.string(),
                    cardId: v.optional(v.string()),
                    cardName: v.optional(v.string()),
                })
            )
        ),
        currentPack: v.optional(
            v.array(
                v.object({
                    scryfallId: v.string(),
                    cardId: v.optional(v.string()),
                    cardName: v.optional(v.string()),
                    pickId: v.string(),
                })
            )
        ),
        packQueue: v.optional(
            v.array(
                v.array(
                    v.object({
                        scryfallId: v.string(),
                        cardId: v.optional(v.string()),
                        cardName: v.optional(v.string()),
                        pickId: v.string(),
                    })
                )
            )
        ),
        poolArrangement: v.optional(v.array(poolArrangementEntryValidator)),
        // The seat's Draft Signal state (issue #3737): accumulators, numbers
        // only. Bot-internal — never projected to a client.
        draftSignal: v.optional(seatSignalStateValidator),
    })
        // Every seat of one event, in seat order — the hydration read.
        // Doubles as the point lookup for a single seat (`eq` on both
        // components), which is what the draft/deckbuild write path uses.
        .index("by_event", ["eventId", "seatIndex"]),
    // One seat's Selected Card (ADR 0060, issue #1248) — the tentative,
    // never-committed single click inside its own booster — split out of
    // `limitedEvents.seats[].selectedPickId`.
    //
    // It was the smallest field on the event row and the most expensive one to
    // keep there: a click fired `selectDraftPick`, which rewrote the WHOLE
    // event document, which in turn re-executed EVERY open `getLimitedEvent`
    // subscription on the table — and a selection is the one piece of draft
    // state that is strictly private to its own seat (`projectLimitedEvent`
    // nulls it for every non-viewer). Eight seats clicking around a booster
    // were invalidating each other's board for state none of them could see.
    // It also put every click in write contention with every pick on one
    // document, which is what the deployment's OCC-retry warnings were.
    //
    // Absent row = no selection; clearing one deletes it. Written ONLY by
    // `selectDraftPick`; never cleared on a pick, because the engine
    // re-validates a selection against the LIVE `currentPack` and treats a
    // stale one as no selection at all (`resolveAutoPickTimeout`,
    // `convex/limited/draftEngine.ts`). `convex/limitedSeatStore.ts` is the
    // only module that reads it, folding it back into the reassembled
    // `LimitedEventSeat[]` every consumer already expects.
    limitedSelections: defineTable({
        eventId: v.id("limitedEvents"),
        seatIndex: v.number(),
        // `pickId`-keyed, mirroring `DraftPackCard.pickId`, so it always names
        // an exact physical booster card and never a duplicate print.
        pickId: v.string(),
    })
        // Point lookup on both components — the narrowed read path (the
        // viewer's own seat) MUST stay a single-key read, or every seat's
        // subscription would depend on every other seat's selection row and
        // the split would buy nothing.
        .index("by_event", ["eventId", "seatIndex"]),
    // A cube Draft's FROZEN card pool (ADR 0062), split out of
    // `limitedEvents.cubePool` for the same reason `limitedSeats` was split
    // out of `limitedEvents.seats[]`: Convex bills a read by the bytes of the
    // WHOLE document, and this array measured 11.71 KB of a 16.0 KB prod event
    // row — 73% of it.
    //
    // The asymmetry that makes the split pay: the pool is consumed ONLY when a
    // booster round is dealt (`generateCubeRoundPacks`, `draftEngine.ts`),
    // which happens `packSlots.length` times in a whole draft — while the
    // event row is re-read by every pick, every card click, every arrangement
    // drag, and by every open `getLimitedEvent` subscription each time any of
    // those writes it. Seven prod functions were paying for the pool; three
    // deals per draft actually needed it.
    //
    // One row per cube event, written once at `startLimitedEvent` and never
    // mutated — the freeze is the whole point (a pool re-derived per round
    // from the live registry re-deals cards an earlier round already dealt the
    // moment a cube card is implemented mid-draft). `convex/
    // limitedCubePoolStore.ts` is the ONLY module that reads or writes it.
    limitedCubePools: defineTable({
        eventId: v.id("limitedEvents"),
        // Canonical Card IDs, in `buildCubePool()` order — the exact array
        // that used to live on the event row.
        pool: v.array(v.string()),
    }).index("by_event", ["eventId"]),
    // The frozen DATABASE layer of one Draft's pick lookups (issue #10902):
    // the event's `cardRatings` / `cardCapabilities` / `cardArchetypes` rows,
    // kept to the cards it can deal, written once at the round-0 deal. Every
    // Bot pick reads this ONE row instead of collecting the scope tables
    // (`cardCapabilities` is scope-free, so that collect read the whole
    // table). The seed layer stays the checked-in files. An Admin edit after
    // start never reaches the event's picks. `convex/
    // limitedPickSnapshotStore.ts` is the ONLY module that reads or writes it.
    limitedPickSnapshots: defineTable({
        eventId: v.id("limitedEvents"),
        ratings: v.array(
            v.object({
                scope: v.string(),
                cardId: v.string(),
                rating: v.number(),
            })
        ),
        capabilities: v.array(
            v.object({
                cardId: v.string(),
                // Optional until `migratePickSnapshotSides` has run on every
                // deployment; a snapshot frozen before ADR 0192 Amendment I
                // carries the legacy pair instead, read through
                // `storedCapabilitySides`.
                enabler: v.optional(v.array(v.string())),
                payoff: v.optional(v.array(v.string())),
                provides: v.optional(v.array(v.string())),
                requires: v.optional(v.array(v.string())),
                comboEdges: v.optional(
                    v.array(
                        v.object({ cardId: v.string(), weight: v.number() })
                    )
                ),
                reviewed: v.boolean(),
            })
        ),
        archetypes: v.array(
            v.object({
                scope: v.string(),
                cardId: v.string(),
                archetypes: v.array(v.string()),
                reviewed: v.boolean(),
            })
        ),
    }).index("by_event", ["eventId"]),
    // Who is seated at which event: one row per (User, event) pair, the
    // indexable mirror of `limitedEvents.seats[].userId`.
    //
    // "Which events am I seated in?" is asked by the app shell on every page
    // (`myCurrentLimitedEvents`) and by `/limited/events` (`myLimitedEvents`).
    // Convex cannot index the elements of an embedded array, so before this
    // table both queries scanned the newest 500 event rows and filtered
    // `seats` in memory: every viewer paid for every event in the table, and
    // every pick anywhere re-ran the scan for every subscriber (issue #6076).
    // With the index the read is O(events the viewer sits at), and a write to
    // an event the viewer is not seated in no longer touches their read set.
    //
    // A row exists while the User holds a Seat — a Dropped Seat keeps its
    // User, so it keeps its row. `convex/limitedEventMemberStore.ts` is the
    // ONLY module that reads or writes it; `syncEventMembers` is called by
    // every mutation that changes which Users hold a Seat, and
    // `deleteSeats` removes an event's rows with the event.
    limitedEventMembers: defineTable({
        userId: v.id("users"),
        eventId: v.id("limitedEvents"),
        // False once the event has concluded (`limitedEventMemberStore`'s
        // `concludeEventMembers`), so "this User's live events" is an index
        // read that never touches a concluded event. Absent on rows written
        // before the field: read as unknown until `backfillEventMemberActive`.
        active: v.optional(v.boolean()),
    })
        .index("by_user", ["userId"])
        .index("by_user_active", ["userId", "active"])
        .index("by_event", ["eventId"]),
    // An auto-driven Seat's Auto-Built deck, DECIDED once (issue #8896): when
    // the seat's Pool is final, or when a seat with no submitted deck drops
    // after that. Owner rule: a review never changes a choice already made —
    // so a Card Profile or Pick Rating edit after Pool-final must never reach
    // a Bot's deck, and every reader (pairing strength, the pairing Match, the
    // event view, the archive) reads this row instead of re-building.
    // Written once, never overwritten. A missing row is a deck still being
    // built when the event carries `autoBuildRequestedAt`, else a legacy
    // event's — readers fall back to on-demand computation. `convex/limitedAutoBuiltDeckStore.ts` is the ONLY module
    // that reads or writes it.
    limitedAutoBuiltDecks: defineTable({
        eventId: v.id("limitedEvents"),
        seatIndex: v.number(),
        cards: v.array(v.object({ cardId: v.string(), cardName: v.string() })),
        sideboard: v.array(
            v.object({ cardId: v.string(), cardName: v.string() })
        ),
        colors: v.array(
            v.union(
                v.literal("W"),
                v.literal("U"),
                v.literal("B"),
                v.literal("R"),
                v.literal("G")
            )
        ),
    }).index("by_event", ["eventId", "seatIndex"]),
    // Bot Drafter Pick Ratings (PRD #1296, ADR 0065, issue #1297). Evolves
    // the checked-in `data/pick-ratings/*.json` seed layer
    // (`convex/limited/pickRatings.ts`, issue #1117) into an Admin-editable
    // DATABASE override — mirrors ADR 0033's "Preset Decks → DB,
    // Admin-editable" move. One row per `(scope, cardId)`: `scope` is a
    // lowercased pack-source identity — a Draftable Set code (e.g. `"lea"`)
    // or the reserved Vintage Cube key (`convex/limited/cube.ts`'s
    // `CUBE_SOURCE_KEY`, `"vintage-cube"`) — the SAME string space as
    // `limitedEvents.packSlots`, so the layered read path
    // (`convex/limited/cardRatings.ts`'s `resolveEventPickRating`) never
    // needs a cube-specific branch. `cardId` is the canonical
    // `CardDefinition.id` (NOT a printing's `scryfallId`), matching
    // `PickRatingFile.ratings`'s key discipline. `rating` is
    // `PICK_RATING_MIN`..`PICK_RATING_MAX` (0-5, fractional allowed,
    // `pickRatings.ts`'s `isValidRating`). A database row for `(scope,
    // cardId)` OVERRIDES that pair's seed-file value; an empty table drafts
    // byte-identically to the seed-only path (this issue's regression
    // acceptance). Admin write mutations (`setCardRating`/`clearCardRating`,
    // PRD #1296 Slice B, issue #1298) live in
    // `convex/limited/cardRatings.ts` alongside the read-path core.
    cardRatings: defineTable({
        scope: v.string(),
        cardId: v.string(),
        // Bound enforced at the WRITE boundary, not the schema type: the
        // `setCardRating` mutation (`convex/limited/cardRatings.ts`) rejects
        // a non-finite or out-of-`[PICK_RATING_MIN, PICK_RATING_MAX]` value
        // via the shared `isValidRating` (`pickRatings.ts`) before ever
        // inserting/patching a row — mirrors how `PickRatingFile.ratings`'
        // bounds are enforced by `validatePickRatingFile`, not by a
        // schema-level range on JSON.
        rating: v.number(),
    })
        // Every rating for one scope — the shape the read path loads once
        // per distinct event scope (`resolveEventPickRating`'s caller).
        .index("by_scope", ["scope"])
        // Point lookup / upsert target for the Admin write mutations
        // (`setCardRating`/`clearCardRating`) — `(scope, cardId)` is this
        // table's natural primary key.
        .index("by_scope_and_card", ["scope", "cardId"]),
    // Card Capabilities (ADR 0167 §1, issue #8890): the scope-free half of a
    // Card Profile — a property of the CARD, held in every scope. DB
    // overrides layered over `data/card-profiles/capabilities.json` by the
    // pure `limited/cardProfilesCore.ts`'s `resolveEventCardProfile`.
    // `enabler`/`payoff` are `CAPABILITY_REGISTRY` rows (checked at the
    // Admin write boundary, `capabilitiesWriteErrors`); `comboEdges` are the
    // ADR 0072 escape hatch, weighed only when the partner is in the Pool
    // (ADR 0167 §5). `reviewed` flips from the LLM census's `false` when a
    // human confirms the row; unreviewed counts half (ADR 0072).
    cardCapabilities: defineTable({
        cardId: v.string(),
        // Optional until `migrateCardCapabilitySides` has run on every
        // deployment: a row saved before ADR 0192 Amendment I carries the
        // legacy `provides`/`requires` pair instead, which named who states
        // the condition, and is read through `storedCapabilitySides`.
        enabler: v.optional(v.array(v.string())),
        payoff: v.optional(v.array(v.string())),
        provides: v.optional(v.array(v.string())),
        requires: v.optional(v.array(v.string())),
        comboEdges: v.optional(
            v.array(v.object({ cardId: v.string(), weight: v.number() }))
        ),
        reviewed: v.boolean(),
        // The Capability Sample questions answered on this card, each a
        // `<capability>.<enabler|payoff>` (ADR 0192, Decision 6).
        judged: v.optional(v.array(v.string())),
        // Of those, the questions on a whole family answered YES (ADR 0192
        // Amendment I, point 4): `enabler`/`payoff` are the draft Bot's.
        affirmed: v.optional(v.array(v.string())),
        rationale: v.optional(v.string()),
    })
        // Point lookup / upsert target — `cardId` is the natural key.
        .index("by_cardId", ["cardId"]),
    // Card Archetypes (ADR 0167 §2, issue #8890): the per-environment half
    // of a Card Profile, keyed `(scope, cardId)` in the Pack Source scope
    // string space (a Draftable Set code or `CUBE_SOURCE_KEY`), layered over
    // `data/card-profiles/archetypes/<scope>.json`. `archetypes` are
    // Archetype Catalogue row ids, normalized; own `reviewed` + `rationale`.
    cardArchetypes: defineTable({
        scope: v.string(),
        cardId: v.string(),
        archetypes: v.array(v.string()),
        reviewed: v.boolean(),
        rationale: v.optional(v.string()),
    })
        // Every row of one scope — what an event loads per distinct scope.
        .index("by_scope", ["scope"])
        // Point lookup / upsert target — the natural primary key.
        .index("by_scope_and_cardId", ["scope", "cardId"]),
    // Archetype Catalogue (ADR 0167, issue #8892): Admin-created and
    // Admin-edited rows layered over `data/archetype-catalogue.json` by the
    // pure `limited/archetypeCatalogueCore.ts` (`mergeArchetypeCatalogue`) —
    // a row whose `id` is a seed row's overrides it. No scope: a row's use in
    // a scope is emergent from that scope's `cardArchetypes`. Shape checked
    // at the write boundary (`archetypeCatalogueWriteErrors`).
    archetypeCatalogue: defineTable({
        id: v.string(),
        description: v.string(),
        gloss: v.object({ when: v.string(), not: v.string() }),
        example: v.string(),
    })
        // Point lookup / upsert target — `id` is the natural key.
        .index("by_archetype_id", ["id"]),
    // Bot Findings (ADR 0141, PRD #4174, issue #4176): every card the play
    // Bot is known to struggle with, seeded from `data/bot-reach-findings.json`
    // by `bun run seed:bot-findings` (`botFindings.seed`, the ONLY writer of a
    // measured field). Field ownership is `convex/botFindingsCore.ts`'s:
    // measured fields are rewritten by every seed, human fields never are.
    // Admin-gated on read (`botFindings.ts`).
    botFindings: defineTable({
        oracleId: v.string(),
        // `sweep` for a measured finding; a human report (issue #4182) takes
        // its own source, so the two never overwrite each other on one card.
        source: v.string(),
        // ── measured (the artifact's) ──
        name: v.string(),
        printId: v.optional(v.string()),
        targets: v.array(v.string()),
        outcome: findingOutcomeValidator,
        cause: v.optional(v.string()),
        form: v.optional(v.string()),
        gap: v.optional(v.string()),
        blame: v.optional(findingBlameValidator),
        compileSource: v.optional(compileSourceValidator),
        // Why the search passed the card over (issue #4179) — bounded.
        trace: v.optional(botReachTraceValidator),
        sha: v.string(),
        botHash: v.string(),
        measuredAt: v.string(),
        // `false` once a newer artifact no longer carries the card: the row
        // (and its human fields) is kept, never silently dropped.
        active: v.boolean(),
        // ── human (never touched by a seed) ──
        note: v.optional(v.string()),
        reproducers: v.optional(v.array(v.string())),
        linkedIssue: v.optional(v.number()),
        snoozedAt: v.optional(v.number()),
        snoozeReason: v.optional(v.string()),
        // ── Draft Lab report (issue #8900): `source: "draft-lab"` only ──
        // A deck finding has no single card: `oracleId` holds the context's
        // key (`draftFindingKey`) and this holds what reruns the draft.
        draftContext: v.optional(draftContextValidator),
    }).index("by_source_oracle", ["source", "oracleId"]),
    // One row per Bot Gap class, keyed by its Bot Gap key — every field is
    // measured (artifact + the committed `gaps:sync` claims), so a seed
    // upserts it whole; a class the artifact drops is deactivated.
    botFindingClasses: defineTable({
        ...storedClassValidator.fields,
        active: v.boolean(),
    }),
    // The measurement the rows above came from — ONE row, replaced by every
    // seed: the header's sha / bot hash / moment, and the measured-vs-total
    // numbers the page states so its count is never read as "every Bot
    // problem" (ADR 0141, Consequences).
    botFindingMeasurements: defineTable(measurementValidator),
    // Bug reports filed from the in-app button. The GitHub issue is the WORK
    // ITEM; this row is the EVIDENCE, and the two are split on exactly one
    // line: the tracker repo is PUBLIC, so anything that identifies the
    // reporter or exposes hidden game information lives here and never crosses
    // into the issue body. Email (contacting the reporter), the full game
    // state (both players' hands and libraries, often mid-game) and the
    // attachment all stay server-side; the issue carries the description, the
    // non-sensitive board context and this row's id.
    bugReports: defineTable({
        // Who filed it, resolved server-side from the caller's identity — the
        // client-supplied name/email are display values and are NOT trusted to
        // identify the account. Absent on a `source: "system"` row: the server
        // filed it, no user did (issue #9000).
        userId: v.optional(v.id("users")),
        // `"system"` — a Bot fault the server reported itself (issue #9000,
        // `convex/botFaultReport.ts`); absent === `"user"`, the in-app button.
        source: v.optional(v.union(v.literal("user"), v.literal("system"))),
        // System rows only: the fault, its dedupe fingerprint, and why the
        // GitHub call was skipped (over a cap, no token, an API error) — the
        // row is written either way, only the issue is lost.
        fault: v.optional(botFaultValidator),
        fingerprint: v.optional(v.string()),
        filingSkipped: v.optional(v.string()),
        name: v.string(),
        // Contact address. The single reason this table exists rather than the
        // report living wholly in the issue.
        email: v.string(),
        description: v.string(),
        route: v.optional(v.string()),
        userAgent: v.optional(v.string()),
        attachmentId: v.optional(v.id("_storage")),
        attachmentName: v.optional(v.string()),
        // Board context, present only for a report filed from a game the
        // reporter is actually seated in. `state` is the EXPANDED `GameState`
        // (`v.any()`, mirroring `gameStates.state`): a frozen copy, not a
        // reference — the live row is patched in place on every action and
        // would no longer show what the reporter was looking at.
        gameId: v.optional(v.id("games")),
        // The Match that Game belongs to (issue #15571), kept because the Game
        // is deleted a day later and the Match Record is keyed by it.
        matchId: v.optional(v.id("matches")),
        seq: v.optional(v.number()),
        state: v.optional(v.any()),
        // Client-side AI diagnostics captured at filing time (issue #2470).
        // The play bot is client-hosted (ADR 0074), so the ONLY record of why
        // one of its decisions failed lives in the reporter's own tab and dies
        // with it: #2450 could not be root-caused because a bot that failed
        // every consult and a bot that chose to pass produce the same board.
        // `v.any()` for the same reason `state` is — a frozen diagnostic copy,
        // read by a human, must not go unwritable because its shape moved on.
        clientDiagnostics: v.optional(v.any()),
        // Back-reference to the filed issue, patched in after the GitHub POST
        // succeeds. Absent when the POST failed — the row is written FIRST so
        // a GitHub outage loses the issue, never the report.
        issueNumber: v.optional(v.number()),
        issueUrl: v.optional(v.string()),
        // Which disclosure the reporter was shown when they filed this row, and
        // whether they accepted it (issue #3255). Stamped on every row filed
        // after the gate shipped, so a maintainer reading an old row knows what
        // its reporter had been told. Absent === filed before the gate existed.
        consentVersion: v.optional(v.number()),
        // `false` means the reporter DECLINED: the description and contact
        // fields are here, the diagnostic payload deliberately is not.
        diagnosticsConsent: v.optional(v.boolean()),
        // GitHub state of the filed issue (issue #9013), kept by
        // `bugReportIssueState.ts`: `attachIssueRef` stamps `"open"`, the
        // 15-minute sync maps GitHub `open` / `closed` onto it. Absent on a row
        // never filed (the filing failed) and on a row filed before the first
        // backfill reached it.
        issueState: v.optional(v.union(v.literal("open"), v.literal("closed"))),
        // GitHub's `state_reason` on a closed issue: `completed` or
        // `not_planned` (a duplicate / reopened reason folds into those two).
        issueCloseReason: v.optional(
            v.union(v.literal("completed"), v.literal("not_planned"))
        ),
        // Epoch ms the issue was closed (GitHub `closed_at`); orders the
        // closed history, newest closed first.
        issueClosedAt: v.optional(v.number()),
        // Epoch ms of the last sync that wrote the state above.
        issueSyncedAt: v.optional(v.number()),
        // Admin notification email outcome (issue #9013): `sent`, `skipped`
        // past the per-UTC-day cap (the report and issue proceed), `failed` on
        // a Resend error. Absent on a row filed before the email existed and on
        // a system row (the Bot-fault channel sends none).
        notification: v.optional(
            v.union(
                v.literal("sent"),
                v.literal("skipped_cap"),
                v.literal("failed")
            )
        ),
        // Epoch ms of a notification ATTEMPT (`sent` / `failed`); the cap
        // counts these per UTC day. Absent when skipped.
        notifiedAt: v.optional(v.number()),
    })
        .index("by_issueNumber", ["issueNumber"])
        // Daily notification cap (issue #9013).
        .index("by_notifiedAt", ["notifiedAt"])
        // Rate limit (issue #4076): a user's reports in the last hour.
        .index("by_userId", ["userId"])
        // System channel (issue #9000): dedupe onto the fingerprint's issue,
        // the per-game cap, and the global hourly cap.
        .index("by_fingerprint", ["fingerprint"])
        .index("by_gameId", ["gameId"])
        // The reports a finishing Match takes onto its record (issue #15571).
        .index("by_matchId", ["matchId"])
        .index("by_source", ["source"]),

    // The Bot decision a report was opened from ("Report anomaly", issue
    // #15034): the whole log and the position it was taken on, as JSON text.
    // A row of its own because the admin list and the rate limit read whole
    // `bugReports` rows; only the report's detail reads this one.
    bugReportDecisions: defineTable({
        reportId: v.id("bugReports"),
        log: v.string(),
        seq: v.optional(v.number()),
        position: v.optional(v.string()),
    }).index("by_reportId", ["reportId"]),

    // Cursor of the GitHub issue-state sync for `bugReports` (issue #9013): a
    // single row. `since` is the ISO time the last FULLY successful read began;
    // absent === no sync yet, so the next run is the full backfill.
    bugReportSync: defineTable({
        since: v.string(),
        syncedAt: v.number(),
    }),

    debugScenarios: defineTable({
        // Authorship provenance for interactively-saved rows only (set by
        // `saveDebugScenario` from the current admin). OPTIONAL because scenarios
        // are a SHARED admin tool — `listDebugScenarios` shows every row to every
        // admin regardless of owner — so the golden rows are ownerless: they are
        // seeded/written directly to the DB, belonging to the pool rather than to
        // whichever admin happened to write them.
        userId: v.optional(v.id("users")),
        label: v.string(),
        // The resolved spec, same shape `debugSetupScenario` accepts (minus
        // `gameId`). Stored as `v.any()` on PURPOSE so the load path is TOLERANT
        // (ADR 0044): a row written under today's shape still loads after a
        // field is added/removed — `normalizeScenarioSpec` drops unknown fields
        // and defaults missing ones. The strict `scenarioSpecValidator`
        // (`convex/debugScenarioSpec.ts`) guards only the WRITE path.
        spec: v.any(),
        // Disposable/promotable rows (issue #772, ADR 0044). `golden` promotes a
        // row to "keep" — golden rows survive `cleanupEphemeralScenarios`,
        // ephemeral (non-golden) rows are pruned past a bound. `prompt` stores the
        // originating NL description (metadata only — the frozen `spec` is what
        // loads, never the prompt); it drives regenerate/vary. `schemaVersion`
        // stamps only golden rows so schema drift against a long-lived curated row
        // is detectable (ADR 0044: "only the few golden rows warrant a version
        // tag").
        golden: v.optional(v.boolean()),
        prompt: v.optional(v.string()),
        schemaVersion: v.optional(v.number()),
        createdAt: v.number(),
    })
        .index("by_user", ["userId"])
        // Label → id without scanning the table (issue #7702): the
        // `scenario:rm` escape hatch and the post-merge retire of a reverted
        // PR's scenario both resolve a label, and a scan of full specs blows
        // the 1 s query limit under machine load. Every write path trims the
        // label, so an exact `eq` on the trimmed label finds the row.
        .index("by_label", ["label"]),

    // Verdicts given in a real game (issue #3402, PRD #3397, ADR 0124 §1).
    //
    // A Verdict is a POSITION AND AN ANSWER — the board as a `ScenarioSpec`,
    // the candidate list the Bot's own enumerator produced, and which of them
    // the judge says was right. Never a feature vector: the evaluation's terms
    // change and a record made of numbers dies with them, while a record made
    // of a board and "the right move was X" survives every refit
    // (`convex/gre/ai/verdicts/types.ts` carries the full derivation).
    //
    // WHY THE TABLE AT ALL, given that the corpus that FEEDS the fit is the
    // Verdict Store, selected by the committed Verdict Lock (ADR 0128).
    // Judgements are given in a browser, mid-game, by whoever is playing. The
    // table is the INTAKE and the fit never reads it: a fit whose corpus lived
    // in one deployment would be non-reproducible from a checkout, which ADR
    // 0124 §3 forbids. (Until issue #3584 the corpus was `data/verdicts/**` in
    // git, fed by a `verdicts:pull` export; both are gone.)
    //
    // `spec`/`setup` are `v.any()` for exactly the reason `debugScenarios.spec`
    // is (ADR 0044): the shapes grow, and a row written under today's shape
    // must still upload after a field is added. The WRITE path is where the
    // shape is checked — `submit`'s own argument validators.
    //
    // OUTBOX (issue #3580, ADR 0128 §5). The table is now the Verdict Store's
    // outbox: a row arrives FAT and stamped, the drain (`verdictsDrain.ts`)
    // uploads and re-reads it, and `verdicts.markStored` then replaces it with
    // its hashes and provenance. That is why the judgement fields below are
    // optional — a slim row has none — and why `storedAt` is the pending flag.
    verdicts: defineTable({
        // The board, in the `ScenarioSpec` vocabulary. Absent once stored.
        spec: v.optional(v.any()),
        // `BladeSetupStep[]` walking the built board to the decision. Absent
        // for a decision on a freshly built board.
        setup: v.optional(v.any()),
        // The seat that owed the decision (`BladeSeat`). Absent once stored.
        seat: v.optional(v.union(v.literal("me"), v.literal("opp"))),
        // Decklists the search was allowed to know (`Verdict.deckKnowledge`).
        // Only the bulk door writes it; the in-play quiz does not capture it.
        deckKnowledge: v.optional(
            v.array(
                v.object({
                    seat: v.union(v.literal("me"), v.literal("opp")),
                    cards: v.array(v.string()),
                })
            )
        ),
        // The candidates in the order `enumerateMoves` produced them: the
        // structural move key plus the describer's sentence. No `Move` object
        // is ever stored — moves carry instance ids, an artefact of how a
        // state was BUILT, so a stored move rots the first time the builder
        // allocates differently.
        candidates: v.optional(
            v.array(v.object({ key: v.string(), description: v.string() }))
        ),
        // The judgement. A discriminated union rather than one optional index,
        // so no reader can take a `forbidden` record for one that names a
        // right move. Absent once stored.
        answer: v.optional(
            v.union(
                v.object({
                    kind: v.literal("right"),
                    rightIndexes: v.array(v.number()),
                }),
                v.object({
                    kind: v.literal("forbidden"),
                    forbiddenIndexes: v.array(v.number()),
                })
            )
        ),
        // Which wrong the judge meant, and the Minimal Pair link of a
        // right-hand half (ADR 0148, issue #4800). Part of the judgement, so
        // of its hash: `judgementOfRow` re-projects both, or the drain's stamp
        // check would leave the row `pending` forever. Absent once stored.
        classification: v.optional(classificationValidator),
        pairOf: v.optional(pairOfValidator),
        // The Bot's OWN pick at the time, by candidate index — the whole point
        // of an in-play verdict is that the Bot already answered and a human
        // disagreed, so this is what makes the row a counter-example rather
        // than a bare preference.
        botPickIndex: v.optional(v.number()),
        // Provenance: the game and the `seq` the decision was taken at. Kept
        // as plain strings/numbers rather than `v.id("games")` because the row
        // must survive the game's deletion — a verdict is a permanent record
        // of a position, not a child of the match it came from.
        gameId: v.optional(v.string()),
        seq: v.optional(v.number()),
        // Stamped from `ctx.auth` by `submit`, never from the client. Absent on
        // a row the bulk door wrote: that judge is not a user of this
        // deployment, and `attestationAuthor` names them instead.
        authorId: v.optional(v.id("users")),
        // The author's nickname AT THE TIME, denormalised on purpose: the
        // attestation in the Verdict Store is read years later, and resolving
        // a user id to a name then is neither possible nor interesting.
        author: v.string(),
        createdAt: v.number(),
        note: v.optional(v.string()),
        // The judge's reading — Plan in force, verbatim words, Verdict Grade,
        // accepted alternatives (`gre/ai/verdicts/reading.ts`). Attestation
        // content, outside both hashes. Absent once stored.
        ...readingFields,
        // The verdict id and position key (`gre/ai/verdicts/identity.ts`),
        // stamped server-side at insert. Optional only because rows written
        // before the outbox carry neither; the drain derives them for those.
        verdictHash: v.optional(v.string()),
        positionKey: v.optional(v.string()),
        // `${deployment}:${userId}` — the attestation's author (ADR 0128 §4).
        attestationAuthor: v.optional(v.string()),
        // The deployment the row entered the outbox on, and whether that is a
        // local backend — test traffic stays filterable.
        deployment: v.optional(v.string()),
        deploymentKind: v.optional(
            v.union(v.literal("cloud"), v.literal("local"))
        ),
        // When the drain confirmed both objects by re-reading them. Absent =
        // pending: the row still carries the only copy of its judgement.
        storedAt: v.optional(v.number()),
    }).index("by_storedAt", ["storedAt"]),

    // A designated player's answer to the Playbook notice (ADR 0187
    // Decision 5, issue #11342): one row per account, written once. Absent =
    // the notice is still owed and nothing is captured; `declined` is for good.
    playbookNotices: defineTable({
        userId: v.id("users"),
        answer: v.union(v.literal("accepted"), v.literal("declined")),
        answeredAt: v.number(),
    }).index("by_user", ["userId"]),

    // The OUTBOX of designated players' decisions (issue #11342): a row is the
    // whole record (`gre/ai/playbook/designated.ts`), inserted by
    // `playbookCapture.submitDecision` and DELETED by the drain
    // (`playbookCaptureDrain.ts`) once the Verdict Store holds it — Convex
    // keeps none of the Playbook for good. No client query reads it.
    playbookDesignatedOutbox: defineTable({
        decisionId: v.string(),
        // The `DesignatedDecision`, as stored: checked by the mutation's own
        // argument validators and `designatedDecisionProblem` before insert.
        record: v.any(),
    }).index("by_decision", ["decisionId"]),

    // The resolution outbox (issue #3582, ADR 0128 §6). An admin's decision
    // about a Contested Position — which verdict is right, and the reason each
    // other one is not — written here by `verdictResolutions.record`, uploaded
    // to the Verdict Store by the same drain as the verdicts, and marked
    // `storedAt` once read back. Small, so never slimmed; a local backend never
    // drains, and the review surface reads its rows from here.
    verdictResolutions: defineTable({
        positionKey: v.string(),
        // `v1-<sha256>` over the decision (`gre/ai/verdicts/resolution.ts`).
        resolutionId: v.string(),
        // `null`: none of the decided verdicts is right.
        acceptedVerdictId: v.union(v.string(), v.null()),
        rejected: v.array(
            v.object({ verdictId: v.string(), reason: v.string() })
        ),
        // Stamped from `ctx.auth`, never from the client.
        authorId: v.id("users"),
        // The resolver's nickname at the time, for the surface.
        author: v.string(),
        // `${deployment}:${userId}` — the store object's author.
        resolverAuthor: v.string(),
        createdAt: v.number(),
        note: v.optional(v.string()),
        deployment: v.string(),
        deploymentKind: v.union(v.literal("cloud"), v.literal("local")),
        // When the drain confirmed the object by re-reading it.
        storedAt: v.optional(v.number()),
    }).index("by_storedAt", ["storedAt"]),

    // The owner's rulings on the exam Verdicts a language model answered
    // differently (PRD issue #11330, ADR 0187), from the admin disagreement
    // review. `owner` ("I was right"): the Verdict is unchanged and the row is
    // Play Guideline material. `model` ("the model was right"): the same act
    // wrote a corrected Verdict and the Verdict Resolution accepting it — the
    // resolution, not this row, is what the exam reads. Small, never slimmed,
    // never uploaded: the Verdict Store holds the judgements themselves.
    verdictJudgeRulings: defineTable({
        // The exam Verdict ruled on.
        verdictId: v.string(),
        ruling: v.union(
            v.literal("owner"),
            v.literal("model"),
            v.literal("both")
        ),
        // `owner` / `both`: the optional note. `model`: the reason the old
        // answer is wrong, also recorded on the resolution. `both` also wrote
        // the owner's Preferred attestation accepting the model's move.
        note: v.optional(v.string()),
        // What the model said, as the loaded Judge result recorded it.
        modelMove: v.string(),
        modelReasoning: v.string(),
        model: v.string(),
        promptVersion: v.string(),
        // `model` only: the corrected Verdict and the resolution written.
        correctedVerdictId: v.optional(v.string()),
        resolutionId: v.optional(v.string()),
        // Stamped from `ctx.auth`, never from the client.
        authorId: v.id("users"),
        author: v.string(),
        createdAt: v.number(),
    }).index("by_verdictId", ["verdictId"]),

    // The decomposition queue and outbox (PRD issue #10083). A proposed
    // decomposition of one attestation's Rationale — the Factors it weighed,
    // the dominant one, the condition that would flip it — written by
    // `rationaleDecompositions.propose`, then decided by that attestation's
    // author alone (`decide`): confirmed, corrected (the proposal kept beside
    // the correction) or rejected. Only a decided row is uploaded to the
    // Verdict Store and marked `storedAt`; small, so never slimmed.
    rationaleDecompositions: defineTable({
        // The attestation decomposed: its verdict id and its author.
        verdictId: v.string(),
        attestationAuthor: v.string(),
        // Who proposed it — an author, or the proposing tool's name.
        proposer: v.string(),
        proposal: decompositionReadingValidator,
        state: decompositionStateValidator,
        // On `corrected` only: the author's own reading.
        correction: v.optional(decompositionReadingValidator),
        proposedAt: v.number(),
        decidedAt: v.optional(v.number()),
        // `v1-<sha256>` over the decided record
        // (`gre/ai/verdicts/decomposition.ts`). Absent on an open proposal.
        decompositionId: v.optional(v.string()),
        deployment: v.string(),
        deploymentKind: v.union(v.literal("cloud"), v.literal("local")),
        // When the drain confirmed the object by re-reading it.
        storedAt: v.optional(v.number()),
    })
        .index("by_attestation", ["verdictId", "attestationAuthor"])
        .index("by_state_storedAt", ["state", "storedAt"]),

    // Per-user Settings (issue #2595, PRD #2405 slice 16/16, ADR 0101). The
    // v3 tokens (density/motion) and the phase-stop store were device-local
    // (`localStorage` / CSS attribute default) until this table; unlike the
    // deck-view prefs the `userDecks` comment above deliberately keeps
    // client-side (grouping/ordering/zoom — genuinely per-DEVICE, follow
    // nothing), these are per-USER preferences meant to follow the account
    // across devices, so they get a real table rather than another
    // `localStorage` key. One row per user (`by_user` unique in practice —
    // `getUserSettings`/`updateUserSettings` upsert against it, never insert
    // a second row). Every field optional: an absent field means "no
    // preference set yet", and the client applies the same default it always
    // hard-coded (`roomy` / `system` / `computed`) — no migration, no crash,
    // no flash of the wrong density on a user who predates this table.
    userSettings: defineTable({
        userId: v.id("users"),
        density: v.optional(
            v.union(
                v.literal("compact"),
                v.literal("comfortable"),
                v.literal("roomy")
            )
        ),
        motion: v.optional(
            v.union(
                v.literal("system"),
                v.literal("reduced"),
                v.literal("fast")
            )
        ),
        // Decorative layers (card tilt, arrival glow) on/off (issue #7428).
        // Absent = "on"; never gates a state-bearing animation.
        effects: v.optional(v.union(v.literal("on"), v.literal("off"))),
        // Oracle/Printed default for `CardPreviewBody` (issue #2595). Manual
        // Game forces `"printed"` and hides the toggle regardless of this
        // value — unrelated to the user's general preference.
        previewPreference: v.optional(
            v.union(v.literal("computed"), v.literal("printed"))
        ),
        // "Order my triggers and graveyard automatically" (issue #9988): the
        // GRE answers the CR 603.3b trigger-order and CR 404.3 graveyard
        // arrangement prompts with the engine's own order instead of raising
        // them. Absent = false (the prompts stay).
        autoOrderPrompts: v.optional(v.boolean()),
        // Remapped board hotkeys (issue #7426): action id → key, ONLY the
        // actions that differ from their default. Keys are `v.string()`, not
        // a union: the client reads tolerantly (`sanitizeHotkeyOverrides`),
        // so an action or key retired later never fails validation.
        hotkeys: v.optional(v.record(v.string(), v.string())),
    }).index("by_user", ["userId"]),

    // What the admin Users page lists (issue #15571), one row per User, owned
    // by `convex/userActivityStore.ts`. NOT on `users`: that row is read by
    // nearly every function and subscribed to by every client, so a write
    // here would re-run them all. Counters move in the same mutation as what
    // they count; `userActivityBackfill.ts` recounts them from the source.
    userActivity: defineTable({
        userId: v.id("users"),
        lastSeenAt: v.optional(v.number()),
        lastMatchAt: v.optional(v.number()),
        /** Constructed User Decks that exist now; Limited ones apart. */
        decks: v.number(),
        limitedDecks: v.number(),
        /** Limited Events that exist now: seated in, and created. */
        limitedPlayed: v.number(),
        limitedCreated: v.number(),
        reports: v.number(),
        /** Finished Matches, by opponent. A solo Match has no winner. */
        human: matchTallyValidator,
        bot: matchTallyValidator,
        solo: v.number(),
        /** Matches per UTC day, the last 30 days only (`addMatchDay`). */
        matchDays: v.array(v.object({ day: v.number(), matches: v.number() })),
    }).index("by_user", ["userId"]),

    // The hours a User had the app open, one row per UTC day (issue #15571):
    // `userActivity.lastSeenAt` alone forgets each visit at the next one.
    userDays: defineTable({
        userId: v.id("users"),
        /** Days since the epoch, UTC. */
        day: v.number(),
        /** 24-bit mask of the UTC hours. */
        hours: v.number(),
        phone: v.boolean(),
        desktop: v.boolean(),
    }).index("by_user_and_day", ["userId", "day"]),

    // One finished Match as one User lived it (issue #15571). A Match and its
    // Games are deleted 24 h after they end (`crons.ts`); this small row is
    // what stays. Two per two-player Match, one per solo or vs-Bot Match.
    // `matchId` therefore dangles by design. The opponent is a reference, the
    // name resolved on read, so a deleted account leaves no name behind.
    matchRecords: defineTable({
        userId: v.id("users"),
        matchId: v.id("matches"),
        startedAt: v.number(),
        finishedAt: v.number(),
        kind: matchOpponentKindValidator,
        opponentId: v.optional(v.id("users")),
        /** The Bot's planeswalker name; never a User's. */
        botName: v.optional(v.string()),
        botDifficulty: v.optional(storedDifficultyValidator),
        format: v.string(),
        bestOf: v.union(v.literal(1), v.literal(3)),
        result: matchResultValidator,
        gamesWon: v.number(),
        gamesLost: v.number(),
        ending: matchEndingValidator,
        /** The turn the last Game ended on. Absent for a Tabletop Match. */
        lastTurn: v.optional(v.number()),
        tabletop: v.optional(v.boolean()),
        deckId: v.string(),
        deckName: v.string(),
        limitedEventId: v.optional(v.string()),
        limitedOrigin: v.optional(v.string()),
        /** Reports this User sent from the Match. */
        reportIds: v.optional(v.array(v.id("bugReports"))),
    })
        .index("by_user_and_finishedAt", ["userId", "finishedAt"])
        .index("by_user_and_kind_and_finishedAt", [
            "userId",
            "kind",
            "finishedAt",
        ])
        .index("by_user_and_deckId_and_finishedAt", [
            "userId",
            "deckId",
            "finishedAt",
        ])
        .index("by_match_and_user", ["matchId", "userId"]),

    // Preferred printing per card (issue #8755): the Print ID a user last
    // picked for a card in the deck builder's results, restored across
    // sessions and devices. One row per user + card, NOT a field on
    // `userSettings` — the set of cards is unbounded and a single row would
    // grow with it. `cardKey` is the folded card name (`foldCardName`), the
    // one key both search populations share: a Full Catalogue entry's
    // `cardId` is a Print ID, not a Card ID, and a card that later becomes
    // implemented keeps its preference. `setCode` rides along so the client
    // decides Format / Set-filter fallback without another query. A
    // preference never bypasses deck validation (ADR 0140).
    userCardPrints: defineTable({
        userId: v.id("users"),
        cardKey: v.string(),
        printId: v.string(),
        setCode: v.string(),
    }).index("by_user_and_card", ["userId", "cardKey"]),

    // Card Prints (ADR 0140, issue #4116): one row per Scryfall printing of a
    // Card Definition, filled by `bun run prints:sync`. Replaces the 1,409
    // hand-written `CardPrint` literals in `convex/cards/sets/**` — every
    // printing Scryfall has, promos/Secret Lair/digital-only included,
    // oversized cards excepted, becomes queryable without a deploy. There is
    // no committed lockfile: this table IS the source of truth, and the sync
    // is an idempotent, never-deleting upsert (a printing Scryfall stops
    // listing keeps its row). Nothing reads this table yet — the deck entry
    // migration, engine transport and selector are later slices of PRD #4115.
    cardPrints: defineTable({
        // Scryfall UUID of this printing. Never the same as `cardId` — the
        // sync skips the printing whose id IS the Card Definition's id.
        printId: v.string(),
        // The `CardDefinition.id` (also a Scryfall UUID) whose mechanics this
        // printing uses.
        cardId: v.string(),
        set: v.string(),
        // Kept in sync with `Rarity` (`convex/cards/types.ts`) — CR 206's four
        // modelled rarities. A Scryfall rarity outside these four ("special",
        // "bonus") is remapped by `scripts/lib/prints-rarity.ts` before a row
        // reaches this validator.
        rarity: v.union(
            v.literal("common"),
            v.literal("uncommon"),
            v.literal("rare"),
            v.literal("mythic")
        ),
        digital: v.boolean(),
        promo: v.boolean(),
        // Scryfall `all_parts` token links for THIS printing: the same-edition
        // token when one was printed, else the printing of the same token
        // nearest in time (`chooseTokenPrintId`, issue #15149) — Scryfall's
        // own fallback is the newest printing, not the closest.
        tokenPrints: v.array(
            v.object({
                name: v.string(),
                tokenPrintId: v.string(),
            })
        ),
    })
        .index("by_printId", ["printId"])
        .index("by_cardId", ["cardId"])
        // One Card ID's printings in ONE Set (issue #5106): the Limited
        // drafted-set basic and the decklist import's earliest-legal-printing
        // pick read it as a point range instead of scanning the ~1,000 rows a
        // basic land has.
        .index("by_cardId_set", ["cardId", "set"]),

    // The Token Prints of a Card Definition's OWN printing (ADR 0140 §4, issue
    // #4120). `cardPrints` never holds that printing (the sync skips the one
    // whose id IS the Card ID), yet an object on its default printing stamps
    // exactly that id on the tokens it creates, so the Game-load query reads
    // this table for it. Written by the same `prints:sync`, idempotent and
    // never-deleting, and only for a definition whose printing links a token.
    definitionTokenPrints: defineTable({
        cardId: v.string(),
        tokenPrints: v.array(
            v.object({
                name: v.string(),
                tokenPrintId: v.string(),
            })
        ),
    }).index("by_cardId", ["cardId"]),

    // What the last successful `prints:sync` covered (issue #7690): ONE row,
    // the digest of the definition set (Card IDs + rarity overrides) its rows
    // were built against. `prints:sync --if-stale` skips only when it equals
    // the current one, so a card added after the tables were first filled
    // still gets its Card Prints and Token Prints. Written by
    // `cardPrints:recordSync` only, after both upserts succeed.
    printsSyncState: defineTable({
        definitionSetDigest: v.string(),
        syncedAt: v.number(),
    }),

    // Per-bucket content digests of the last sync (issue #10901): the sync
    // cuts each table's rows into stable buckets (a hash of `printId`, or of
    // `cardId` for `definitionTokenPrints`) and upserts only the buckets
    // whose digest differs from the one stored here, so a one-card change
    // reads ~1/N of `cardPrints`. A few hundred tiny rows; written by
    // `cardPrints:recordBucketDigests` only, after the bucket's upsert landed.
    printsSyncBuckets: defineTable({
        table: v.union(
            v.literal("cardPrints"),
            v.literal("definitionTokenPrints")
        ),
        bucket: v.number(),
        digest: v.string(),
    }).index("by_table_bucket", ["table", "bucket"]),

    // The per-account limit on Playbook questions (ADR 0187 Decision 3, issue
    // #11341): ONE tiny row per account that has asked, its token bucket
    // (`convex/playbookLimit.ts`). Read and written by `playbook:takeQuestion`
    // only — one point lookup per real Bot decision, written only when a
    // question is allowed — and subscribed to by nothing.
    playbookQuota: defineTable({
        userId: v.id("users"),
        tokens: v.number(),
        at: v.number(),
    }).index("by_userId", ["userId"]),
});
