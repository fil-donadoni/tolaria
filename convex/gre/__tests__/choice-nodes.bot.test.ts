// The choice-node contract (PRD #1423, issue #1425): a live `PendingChoice` is
// an in-tree ISMCTS decision node. This file unit-tests the reusable contract
// every choice kind plugs into — the per-kind `candidates()` generator, the
// pluggable `priorFor` seam, top-K + first-play-urgency opening, and stable
// identity keys — plus the three traversal seams (`decidingPlayer`,
// `enumerateMoves`, `applyMoveInSearch`) for the yes/no family and the
// modal `option-pick` generator (issue #1428) and the `search-library`
// fetch/tutor generator (CR 701.23, issue #1429).

import { describe, it, expect, afterEach, vi } from "vitest";
import type {
    CardInstanceState,
    GameState,
    PendingChoice,
    StackItem,
} from "../state";
import { resolveTopOfStack } from "../state";
import type { CardDefinition, EffectOp, MayPayCost } from "../../cards/types";
import { registerTokenDefinition } from "../../cards";
import { projectPublicState } from "../../gameProjections";

/** A fixed-cardinal sacrifice leg (CR 701.21a) over creatures. */
const SAC_ONE_CREATURE: MayPayCost = {
    permanent: {
        action: "sacrifice",
        count: 1,
        filter: { types: ["Creature"] },
    },
};
import {
    decidingPlayer,
    applyMoveInSearch,
    searchWithTrace,
    selectRootMove,
    type Edge,
    type Node,
} from "../search";
import { enumerateMoves, type Move } from "../moves";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import {
    CHOICE_CANDIDATE_GENERATORS,
    CHOICE_TOP_K,
    OPTION_PICK_COMBO_CAP,
    choiceCandidates,
    hasChoiceCandidateGenerator,
    isSearchableChoiceNode,
    selectOpeningCandidate,
    stableCardIdentity,
    stableSetIdentity,
    topKByPrior,
    type ChoiceCandidate,
} from "../ai/choiceCandidates";
import {
    heuristicChoicePrior,
    NEUTRAL_PRIOR,
    priorFor,
    resetChoicePriorFn,
    setChoicePriorFn,
} from "../ai/choicePriors";
import * as choicePriorsModule from "../ai/choicePriors";
import { noScriptFloor } from "../ai/candidateValue";
import {
    makeState,
    makePlayer,
    makeInstance,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { illusionaryTerrain } from "../../cards/sets/ice/blue.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";

import { kavuChameleon } from "../../cards/sets/inv/green.cards";
import { motherOfRunes } from "../../cards/sets/ulg/white.cards";
import { getDefinition } from "../../cards";

// Registry seam (ADR 0114): the hand-written module is retired.
const crawWurm = () => getDefinition("bfed1a95-bd67-4e16-a781-81866028af2f");
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const forest = () => getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const mindStone = () => getDefinition("162e81d3-6cd4-4cb8-8ed8-cfbd8d34ca71");
const blackLotus = getDefinition("b0faa7f2-b547-42c4-a810-839da50dadfe");

// Index — a one-shot `scryReorder` sorcery (compiled catalogue, state `ready`),
// the scry-only seat of the issue #1513 ordering test since issue #5151.
const INDEX = "637ebd57-ba92-48ff-9ad4-d40dad2ff418";

afterEach(() => resetChoicePriorFn());

/** Registers a synthetic DSL-only sorcery under a stable test id (mirrors
 *  `interpreter.test.ts`'s `registerScript` helper). Test-only ids never enter
 *  `getAllCards()`, so the catalogue sweep stays clean. */
function registerSpellScript(id: string, effects: EffectOp[]): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
    } as CardDefinition);
    return id;
}

/** A board with `bearIds` Grizzly Bears for p1, and a head pending choice. */
function stateWithChoice(
    choice: Partial<PendingChoice> & Pick<PendingChoice, "kind">,
    bearIds: string[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: bearIds.map((id) =>
                    makeInstance(grizzlyBears().id, {
                        id,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "battlefield",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
        priorityPlayerId: "p1",
        activePlayerId: "p1",
    });
    state.pendingChoices = [
        {
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            playerId: "p1",
            count: 1,
            prompt: "test choice",
            ...choice,
        } as PendingChoice,
    ];
    return state;
}

/** p1 owns a library of `libraryDefIds` (instance ids `<prefix>-<i>`) and
 *  `landsInPlay` Forests on the battlefield, with a head `search-library`
 *  pending choice (CR 701.23). */
function stateWithLibrarySearch(
    libraryDefIds: string[],
    choice: Partial<PendingChoice> = {},
    opts: { landsInPlay?: number; idPrefix?: string } = {}
): GameState {
    const prefix = opts.idPrefix ?? "lib";
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: libraryDefIds.map((defId, i) =>
                    makeInstance(defId, {
                        id: `${prefix}-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
                battlefield: Array.from(
                    { length: opts.landsInPlay ?? 0 },
                    (_, i) =>
                        makeInstance(forest().id, {
                            id: `${prefix}-land-${i}`,
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "battlefield",
                        })
                ),
            }),
            makePlayer("p2"),
        ],
        priorityPlayerId: "p1",
        activePlayerId: "p1",
    });
    state.pendingChoices = [
        {
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            playerId: "p1",
            kind: "search-library",
            zone: "library",
            count: 1,
            prompt: "Search your library for a card.",
            ...choice,
        } as PendingChoice,
    ];
    return state;
}

describe("choice-node candidate contract (CR 608.2 / ADR 0016, issue #1425)", () => {
    it("registers tranche 1 (yes/no family, option-pick, search-library) + random-reveal (issue #1511)", () => {
        expect(hasChoiceCandidateGenerator("may-pay")).toBe(true);
        expect(hasChoiceCandidateGenerator("land-entry-tapped")).toBe(true);
        expect(hasChoiceCandidateGenerator("draw-replacement")).toBe(true);
        expect(hasChoiceCandidateGenerator("option-pick")).toBe(true);
        expect(hasChoiceCandidateGenerator("search-library")).toBe(true);
        // CR 705.2 / ADR 0023 (issue #1511) — a degenerate single-candidate
        // acknowledge, not a real decision; registering it is the fix for the
        // playout halting mid-resolution on every coin-flip/reveal line.
        expect(hasChoiceCandidateGenerator("random-reveal")).toBe(true);
        // CR 608.2b (issue #1888) — OPTIONAL hand picks only. The generator
        // itself returns `[]` for a mandatory (`min > 0`) pick, so a
        // Brainstorm-style putback stays off the tree; what it puts ON the
        // tree is the "you MAY exile a card" branch whose degenerate answer
        // (Chrome Mox imprinting nothing) used to be the silent default.
        expect(hasChoiceCandidateGenerator("choose-hand-card")).toBe(true);
        // A kind outside these tranches is NOT an in-tree node yet — additive
        // by design: no generator means the historical no-decision behavior.
        expect(hasChoiceCandidateGenerator("discard-hand")).toBe(false);
        // CR 701.21a (issue #3377) — registered for a reason that is only
        // partly about picking better victims: with NO generator,
        // `settleStackForBreakdown` cannot get past the suspended choice, so
        // every probe resolving a spell or ability that leads to one scored the
        // entering BODY and never the sacrifice paying for it.
        expect(hasChoiceCandidateGenerator("sacrifice-permanents")).toBe(true);
        // CR 603.3c (issue #2461) — announcing a modal TRIGGER's mode is a real
        // decision (which arm the trigger becomes), so it is an in-tree node,
        // sharing `option-pick`'s options-shaped generator.
        expect(hasChoiceCandidateGenerator("trigger-mode")).toBe(true);
        // CR 702.35a / 702.88a (issue #2983) — the two reflexive CAST WINDOWS.
        // Accepting one is literally casting the exiled card, so their shared
        // generator emits `cast-spell` candidates beside the dedicated decline;
        // before this both were answered by a hardcoded decline in `brain.ts`
        // and the enumerator surfaced NOTHING while either was the head choice.
        expect(hasChoiceCandidateGenerator("madness-cast")).toBe(true);
        expect(hasChoiceCandidateGenerator("rebound-cast")).toBe(true);
        // CR 701.22 / 701.25 / 701.44a (issue #2996) — the ordered-top family.
        // Its answer is a PARTITION of the looked-at window, which is why it
        // came last: the `Move` union had to carry a second ordered list
        // (`secondZoneIds`) before the choice could be answered in-tree at all,
        // and until then the bot never sent a card to the bottom or the
        // graveyard.
        expect(hasChoiceCandidateGenerator("order-top")).toBe(true);
        // CR 603.3b (ADR 0058, issue #3222) — a simultaneous-trigger batch.
        // The generator emits the ONE canonical ordering, so this is not a new
        // decision the search has to weigh; it is the difference between a
        // node the playout descends past and a wall it leaf-scores at, which
        // is what an unregistered kind actually is.
        expect(hasChoiceCandidateGenerator("trigger-order")).toBe(true);
        // CR 608.2 (issue #3545) — a mid-resolution "choose [up to] N
        // permanents". Same settle gap as `sacrifice-permanents`, plus the
        // minimal-legal default answering every "up to N" with nothing.
        expect(hasChoiceCandidateGenerator("choose-permanents")).toBe(true);
        // CR 107.1b / 107.3f (issue #1701) — the numeric nomination ("pay any
        // amount of mana", "you may pay {X}"). Registered because the
        // minimal-legal default is to nominate the floor, which for every
        // shipped shape is ZERO: unregistered, the bot would decline every one
        // of these and the card would simply not happen.
        expect(hasChoiceCandidateGenerator("number-pick")).toBe(true);
        // CR 401.4 (issue #4899) — the keep-and-distribute look. Unregistered,
        // the settle stopped at the keep and never scored the Ops after it
        // (Thassa's Oracle's win check).
        expect(hasChoiceCandidateGenerator("look-distribute")).toBe(true);
        // CR 608.2d (issue #5559) — "choose N to keep" (Balance, Pox).
        // Unregistered, the search stopped at the keep and a cast of Balance
        // scored nothing it does.
        expect(hasChoiceCandidateGenerator("keep-permanents")).toBe(true);
        expect(hasChoiceCandidateGenerator("keep-hand")).toBe(true);
        // CR 609.7a (issue #5601) — "a source of your choice". Unregistered,
        // the settle stopped at the pick and never scored the shield the
        // Circle of Protection buys.
        expect(hasChoiceCandidateGenerator("pick-source")).toBe(true);
        // CR 614.12a (issue #6671) — the as-enters "exile a card from a
        // graveyard" prompt. Unregistered, a probe of the cast stopped at the
        // suspended prompt and scored the mana spent for a body still staged.
        expect(hasChoiceCandidateGenerator("choose-graveyard-card")).toBe(true);
        // CR 400.11b (issue #6523) — the Wish pick. An optional pick whose
        // minimal-legal answer is the empty one: unregistered, the bot paid
        // for the wish and brought nothing in.
        expect(hasChoiceCandidateGenerator("choose-outside-game-card")).toBe(
            true
        );
        // Miracle reveal window (issue #1267). Unregistered, the bot took the
        // minimal-legal decline on every first-draw miracle card.
        expect(hasChoiceCandidateGenerator("miracle-reveal")).toBe(true);
        // CR 201.4 (issue #8709) — a name sought in the chooser's own library
        // (Demonic Consultation). Only that shape applies; see
        // `librarySoughtName.bot.test.ts`.
        expect(hasChoiceCandidateGenerator("name-card")).toBe(true);
        // CR 601.2c (issue #9148) — "any target", the free cast's target step.
        // Unregistered, the bot answered worst-first from a battlefield-only
        // pool and froze on a graveyard or stack target.
        expect(hasChoiceCandidateGenerator("choose-damage-target")).toBe(true);
        // CR 404.3 (issue #9555) — a graveyard batch's arrangement, a node only
        // under a graveyard-position reader; see
        // `graveyard-order-choice-node.bot.test.ts`.
        expect(hasChoiceCandidateGenerator("graveyard-order")).toBe(true);
        // CR 616.1 (ADR 0190, issue #3350) — which replacement/prevention
        // effect applies first. Unregistered, the Bot could never answer the
        // choice and the game would wait on it.
        expect(hasChoiceCandidateGenerator("replacement-order")).toBe(true);
        // CR 733.2b — the non-proposing seat's answer to a shortcut.
        expect(hasChoiceCandidateGenerator("shortcut-response")).toBe(true);
        // CR 704.5j (issue #14198) — the legend rule's keep-one. Unregistered,
        // the search scored the board with every copy of the legend alive.
        expect(hasChoiceCandidateGenerator("legend-keep")).toBe(true);
        // CR 701.20e (issue #14640) — a pick from the chooser's own looked-at
        // library window. Unregistered, every "you may" pick took nothing.
        expect(hasChoiceCandidateGenerator("choose-library-card")).toBe(true);
        // Issue #14452 — the ordering of a library the chooser just remade
        // (Doomsday). Unregistered, the pile kept its one forced best-first
        // order whether or not that order wins.
        expect(hasChoiceCandidateGenerator("reorder-library")).toBe(true);
        // ADR 0053 (issue #15567) — the divider's split and the chooser's
        // pick. Unregistered, the settle stopped at the split and a pile
        // spell read as a card spent for nothing.
        expect(hasChoiceCandidateGenerator("divide-piles")).toBe(true);
        expect(hasChoiceCandidateGenerator("pick-pile")).toBe(true);
        expect(Object.keys(CHOICE_CANDIDATE_GENERATORS).length).toBe(32);
    });

    it("searchable is per-CHOICE, not per-kind: a mandatory hand pick is not a node (PR #1914 review finding 2)", () => {
        // The bug this pins: `searchable` (`buildOwedChoice`,
        // `src/lib/ai/bot-view.ts`) gated on bare registry MEMBERSHIP, which
        // `choose-hand-card` now has for every count shape — while
        // `handPickCandidates` emits nothing for a mandatory pick. Every
        // Brainstorm putback / discard-cost pick therefore became
        // `{kind:"search-choice"}`: a Worker round-trip plus `THINK_DELAY_MS`,
        // enumerating zero moves, landing on the driver's emergency fallback.
        const optional = stateWithChoice({
            kind: "choose-hand-card",
            zone: "hand",
            count: { min: 0, max: 1 },
        });
        const mandatory = stateWithChoice({
            kind: "choose-hand-card",
            zone: "hand",
            count: 2,
        });
        expect(isSearchableChoiceNode(optional.pendingChoices![0])).toBe(true);
        expect(isSearchableChoiceNode(mandatory.pendingChoices![0])).toBe(
            false
        );

        // The invariant itself: the gate and the ENUMERATOR must agree, choice
        // by choice. Registry membership alone provably does not.
        for (const state of [optional, mandatory]) {
            const choice = state.pendingChoices![0];
            expect(isSearchableChoiceNode(choice)).toBe(
                choiceCandidates(state, choice).length > 0
            );
        }
        expect(hasChoiceCandidateGenerator(mandatory.pendingChoices![0].kind))
            // …and this is exactly the condition that used to be read as
            // "searchable", which is why it can't be.
            .toBe(true);
    });

    it("may-pay (CR 117.3a): a cost-less choice offers both answers", () => {
        const state = stateWithChoice({ kind: "may-pay" });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key).sort()).toEqual([
            "may-pay:no",
            "may-pay:yes",
        ]);
    });

    it("may-pay (CR 119.4): an UNAFFORDABLE cost self-prunes to the decline", () => {
        const state = stateWithChoice({ kind: "may-pay", cost: { life: 99 } });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key)).toEqual(["may-pay:no"]);
    });

    it("may-pay (CR 701.21a): a fixed sacrifice leg offers a worst-first victim set", () => {
        const state = stateWithChoice(
            {
                kind: "may-pay",
                cost: SAC_ONE_CREATURE,
            },
            ["bear-a", "bear-b"]
        );
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const accept = cands.find((c) => c.key.startsWith("may-pay:yes"));
        expect(accept).toBeDefined();
        // Keyed by CARD IDENTITY, never the instance id.
        expect(accept!.key).toBe("may-pay:yes|sac=Grizzly Bears");
        expect(accept!.key).not.toContain("bear-");
        expect(accept!.move).toMatchObject({ kind: "may-pay", accept: true });
        // Giving up material is reported to the prior seam.
        expect(accept!.hint?.materialGivenUp).toBeGreaterThan(0);
    });

    it("candidate keys are STABLE across determinizations (not per-world ids)", () => {
        const cost = SAC_ONE_CREATURE;
        const worldA = stateWithChoice({ kind: "may-pay", cost }, [
            "bear-a",
            "bear-b",
        ]);
        const worldB = stateWithChoice({ kind: "may-pay", cost }, [
            "utterly-different-instance-id",
            "another-world-id",
        ]);
        const keysA = choiceCandidates(worldA, worldA.pendingChoices![0]).map(
            (c) => c.key
        );
        const keysB = choiceCandidates(worldB, worldB.pendingChoices![0]).map(
            (c) => c.key
        );
        expect(keysA).toEqual(keysB);
        // …while the MOVE still names this world's instance.
        const acceptB = choiceCandidates(
            worldB,
            worldB.pendingChoices![0]
        ).find((c) => c.key.includes("sac="))!;
        expect(acceptB.move).toMatchObject({
            sacrificeIds: ["utterly-different-instance-id"],
        });
    });

    it("stable identity: definition name, and a count-aware multiset for a set", () => {
        const bear = makeInstance(grizzlyBears().id, {
            id: "x",
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
        });
        expect(stableCardIdentity(bear)).toBe("Grizzly Bears");
        expect(stableSetIdentity([bear, { ...bear, id: "y" }])).toBe(
            "Grizzly Bears x2"
        );
    });

    it("land-entry-tapped (CR 614.12 / ADR 0051): both answers when the life is payable", () => {
        const payable = stateWithChoice({
            kind: "land-entry-tapped",
            cost: { life: 2 },
            landInstanceId: "land-1",
        });
        expect(
            choiceCandidates(payable, payable.pendingChoices![0]).map(
                (c) => c.key
            )
        ).toEqual(["land-entry:yes", "land-entry:no"]);

        const unpayable = stateWithChoice({
            kind: "land-entry-tapped",
            cost: { life: 999 },
            landInstanceId: "land-1",
        });
        expect(
            choiceCandidates(unpayable, unpayable.pendingChoices![0]).map(
                (c) => c.key
            )
        ).toEqual(["land-entry:no"]);
    });

    it("draw-replacement (CR 614 / ADR 0061): declining outranks paying life for an unknown card", () => {
        const state = stateWithChoice({
            kind: "draw-replacement",
            cost: { life: 2 },
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        // Top-K ordering IS the prior ordering — brain.ts's policy is to decline.
        expect(cands[0].key).toBe("draw-replacement:no");
        expect(cands.map((c) => c.key)).toContain("draw-replacement:yes");
    });

    it("option-pick (CR 700.2 / 601.2b): one candidate per legal mode, top-K", () => {
        const state = stateWithChoice({
            kind: "option-pick",
            options: [
                { id: "kill", label: "Target opponent loses 5 life" },
                { id: "gain", label: "You gain 5 life" },
            ],
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key).sort()).toEqual([
            "option-pick:gain",
            "option-pick:kill",
        ]);
        const kill = cands.find((c) => c.key === "option-pick:kill")!;
        expect(kill.move).toMatchObject({
            kind: "resolution-choice",
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            cardInstanceIds: ["kill"],
        });
    });

    it("option-pick: a SINGLE surviving option still yields one candidate (top-K never over-prunes)", () => {
        const state = stateWithChoice({
            kind: "option-pick",
            options: [{ id: "only", label: "The only mode" }],
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key)).toEqual(["option-pick:only"]);
    });

    it("option-pick keys are STABLE across determinizations (mode id is definition-level, not per-world)", () => {
        // A modal spell's option list is author-supplied per the card
        // DEFINITION, so it never varies by world in the first place — but the
        // key must still be the semantic mode id, never anything instance-ish.
        const state = stateWithChoice({
            kind: "option-pick",
            options: [
                { id: "kill", label: "Target opponent loses 5 life" },
                { id: "gain", label: "You gain 5 life" },
            ],
        });
        const keys = choiceCandidates(state, state.pendingChoices![0]).map(
            (c) => c.key
        );
        expect(keys.sort()).toEqual(["option-pick:gain", "option-pick:kill"]);
        expect(keys.every((k) => !/\d{2,}/.test(k))).toBe(true); // no instance-id-shaped key
    });

    it("option-pick (issue #2306): a genuine PROTECTION colour-mode option threads `option.protectionColor` onto the candidate's `hint.colorMode`", () => {
        // The root-cause drop this issue fixes: `toCandidate` used to build
        // `{ key, move }` with no hint at all, so the colour tag on
        // `PendingChoice.options[]` never reached the candidate the prior
        // seam reads.
        const state = stateWithChoice({
            kind: "option-pick",
            options: [
                {
                    id: "protection-blue",
                    label: "Protection from blue",
                    color: "U",
                    protectionColor: "U",
                },
                {
                    id: "protection-red",
                    label: "Protection from red",
                    color: "R",
                    protectionColor: "R",
                },
                { id: "primal-clay-3-3", label: "3/3 body" }, // no colour tag at all
            ],
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const blue = cands.find(
            (c) => c.key === "option-pick:protection-blue"
        )!;
        const red = cands.find((c) => c.key === "option-pick:protection-red")!;
        const body = cands.find(
            (c) => c.key === "option-pick:primal-clay-3-3"
        )!;
        expect(blue.hint?.colorMode).toBe("U");
        expect(red.hint?.colorMode).toBe("R");
        expect(body.hint?.colorMode).toBeUndefined();
    });

    it("option-pick (issue #2306 review finding 1): a `colorChoiceModes`-shaped option — `color` set, no `protectionColor` — does NOT thread `hint.colorMode`", () => {
        // `EffectMode.color` is a UI RENDERING tag set by BOTH
        // `protectionColorModes` (protection — dodge a colour) AND
        // `colorChoiceModes`/`COLOR_OPTIONS` ("become a colour" — a
        // different, sometimes opposite, intent, out of scope per the
        // issue). Only `protectionColor` (set structurally by
        // `gre/effects/interpreter.ts`'s `modeProtectionColor`, never for a
        // `colorChoiceModes` mode's `setColor` body) may reach the prior
        // seam's `hint.colorMode` — reading the bare `color` tag here is
        // exactly the bug review finding 1 caught: it steered Kavu
        // Chameleon and siblings by the opponent's colours too, backwards
        // for a "become a colour" effect.
        const state = stateWithChoice({
            kind: "option-pick",
            options: (["W", "U", "B", "R", "G"] as const).map((color) => ({
                id: color,
                label: color,
                color, // colorChoiceModes shape — no protectionColor
            })),
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        for (const cand of cands) {
            expect(cand.hint?.colorMode).toBeUndefined();
        }
    });

    it("random-reveal (CR 705.2 / ADR 0023, issue #1511): a degenerate single-candidate ack", () => {
        // Unlike every other family the chooser makes NO real decision — the
        // outcome was already drawn from the seeded PRNG and persisted on the
        // choice when it was raised. The generator's only job is to surface
        // the one legal "resume" answer so the kind becomes an in-tree node.
        const state = stateWithChoice({ kind: "random-reveal" });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key)).toEqual(["random-reveal:ack"]);
        expect(cands[0].move).toEqual({
            kind: "random-reveal-ack",
            stackItemId: "stack-1",
            choiceId: "c1",
        });
    });
});

describe("priorFor seam (issue #1425)", () => {
    const choice = (kind: PendingChoice["kind"]) =>
        stateWithChoice({ kind, cost: { life: 2 } });

    it("the v1 heuristic mirrors brain.ts's choice policy", () => {
        const mayPay = choice("may-pay");
        const head = mayPay.pendingChoices![0];
        const free = heuristicChoicePrior(mayPay, head, {
            key: "k",
            move: { kind: "may-pay", accept: true },
            hint: {},
        });
        const costly = heuristicChoicePrior(mayPay, head, {
            key: "k",
            move: { kind: "may-pay", accept: true },
            hint: { materialGivenUp: 500 },
        });
        // Accepting a cheap cost outranks accepting one that gives up a board.
        expect(free).toBeGreaterThan(costly);
    });

    it("is pluggable: an installed provider drives candidate ordering", () => {
        const state = choice("draw-replacement");
        const head = state.pendingChoices![0];
        // Default provider: decline first.
        expect(choiceCandidates(state, head)[0].key).toBe(
            "draw-replacement:no"
        );

        const previous = setChoicePriorFn((_s, _c, cand) =>
            cand.key.endsWith(":yes") ? 1 : 0
        );
        expect(choiceCandidates(state, head)[0].key).toBe(
            "draw-replacement:yes"
        );
        expect(
            priorFor(state, head, {
                key: "anything:yes",
                move: { kind: "draw-replacement", accept: true },
            })
        ).toBe(1);

        setChoicePriorFn(previous);
        expect(choiceCandidates(state, head)[0].key).toBe(
            "draw-replacement:no"
        );
    });
});

describe("colorModePrior (issue #2306) — protection-colour choice scored against observed opponent colour", () => {
    const PROTECTION_MODES = [
        {
            id: "protection-white",
            label: "Protection from white",
            color: "W" as const,
        },
        {
            id: "protection-blue",
            label: "Protection from blue",
            color: "U" as const,
        },
        {
            id: "protection-black",
            label: "Protection from black",
            color: "B" as const,
        },
        {
            id: "protection-red",
            label: "Protection from red",
            color: "R" as const,
        },
        {
            id: "protection-green",
            label: "Protection from green",
            color: "G" as const,
        },
    ];

    /** p1 is the chooser (Mother of Runes' controller); p2 is the opponent
     *  whose board the evidence is read from. */
    function colorChoiceState(opponentBattlefield: string[] = []): GameState {
        return makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    battlefield: opponentBattlefield.map((cardId, i) =>
                        makeInstance(cardId, {
                            id: `opp-perm-${i}`,
                            controllerId: "p2",
                            ownerId: "p2",
                        })
                    ),
                }),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
            pendingChoices: [
                {
                    stackItemId: "stack-1",
                    step: 0,
                    choiceId: "optionChoiceMode",
                    playerId: "p1",
                    kind: "option-pick",
                    count: 1,
                    options: PROTECTION_MODES,
                    prompt: "Choose a color",
                },
            ],
        });
    }

    const candidateFor = (id: string, color: string) => ({
        key: `option-pick:${id}`,
        move: {
            kind: "resolution-choice" as const,
            stackItemId: "stack-1",
            step: 0,
            choiceId: "optionChoiceMode",
            cardInstanceIds: [id],
        },
        hint: { colorMode: color as never },
    });

    it("a colour the opponent's board shows scores ABOVE one it doesn't", () => {
        const state = colorChoiceState([grizzlyBears().id]); // green permanent
        const head = state.pendingChoices![0];
        const green = heuristicChoicePrior(
            state,
            head,
            candidateFor("protection-green", "G")
        );
        const red = heuristicChoicePrior(
            state,
            head,
            candidateFor("protection-red", "R")
        );
        expect(green).toBeGreaterThan(red);
    });

    it("no colour evidence at all: every colour stays at the neutral baseline (acceptance criteria — never stalls, any pick legal)", () => {
        const state = colorChoiceState([]);
        const head = state.pendingChoices![0];
        for (const mode of PROTECTION_MODES) {
            expect(
                heuristicChoicePrior(
                    state,
                    head,
                    candidateFor(mode.id, mode.color)
                )
            ).toBe(NEUTRAL_PRIOR);
        }
    });

    it("colourless (`C`, Giver of Runes' extra mode) is scored neutral, never penalised for carrying no colour evidence", () => {
        const state = colorChoiceState([grizzlyBears().id]);
        const head = state.pendingChoices![0];
        const colorless = heuristicChoicePrior(
            state,
            head,
            candidateFor("protection-colorless", "C")
        );
        expect(colorless).toBe(NEUTRAL_PRIOR);
    });

    it("a non-colour option-pick (Primal Clay body modes) is untouched — no `hint.colorMode` stays neutral", () => {
        const state = colorChoiceState([grizzlyBears().id]);
        const head = state.pendingChoices![0];
        const noColor = heuristicChoicePrior(state, head, {
            key: "option-pick:3-3-body",
            move: {
                kind: "resolution-choice",
                stackItemId: "stack-1",
                step: 0,
                choiceId: "optionChoiceMode",
                cardInstanceIds: ["3-3-body"],
            },
        });
        expect(noColor).toBe(NEUTRAL_PRIOR);
    });

    it("issue #2306 review finding 1 — end-to-end: a `colorChoiceModes` pick (Kavu Chameleon's real mode shape) stays NEUTRAL_PRIOR through the REAL candidate pipeline, even with strong opponent evidence", () => {
        // Unlike the tests above (which hand-build `hint.colorMode`), this
        // one runs the full chain the bug actually lived in:
        // `PendingChoice.options[]` → `choiceCandidates` → `heuristicChoicePrior`.
        // A `colorChoiceModes`-shaped option-pick (`color` set, no
        // `protectionColor` — Kavu Chameleon's own modes) against a board
        // that shows ONLY green must NOT score green above the rest: this
        // family's decision is an out-of-scope "become a colour" pick, not
        // a "dodge the opponent's colour" one.
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(grizzlyBears().id, {
                            id: "opp-bear",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
            pendingChoices: [
                {
                    stackItemId: "stack-1",
                    step: 0,
                    choiceId: "optionChoiceMode",
                    playerId: "p1",
                    kind: "option-pick",
                    count: 1,
                    options: (["W", "U", "B", "R", "G"] as const).map(
                        (color) => ({
                            id: color,
                            label: color,
                            color, // colorChoiceModes shape: no protectionColor
                        })
                    ),
                    prompt: "Choose a color.",
                },
            ],
        });
        const head = state.pendingChoices![0];
        const cands = choiceCandidates(state, head);
        expect(cands).toHaveLength(5);
        for (const cand of cands) {
            expect(heuristicChoicePrior(state, head, cand)).toBe(NEUTRAL_PRIOR);
        }
    });
});

// issue #2306 review round 2 (PR #2774) — every test above hand-builds
// `PendingChoice.options[]`, so none of them ever reach `modeProtectionColor`
// (`gre/effects/interpreter.ts:311`), the seam that actually DECIDES whether
// `protectionColor` gets set. Mutating that helper back to round 1's bug
// (`return mode.color` — tag every colour-tagged mode as protection intent)
// left the WHOLE suite green, including every test above. These two push the
// cards' REAL activated abilities onto the stack and resolve them through the
// real interpreter, so the seam itself is under test.
describe("modeProtectionColor through the REAL interpreter (issue #2306 review round 2)", () => {
    function stateWithGreenOpponent(
        controllerBattlefield: CardInstanceState[]
    ) {
        return makeState({
            players: [
                makePlayer("p1", { battlefield: controllerBattlefield }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(grizzlyBears().id, {
                            id: "opp-bear",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }),
            ],
        });
    }

    it("Kavu Chameleon's real `colorChoiceModes` ability raises options with NO protectionColor — every candidate stays NEUTRAL_PRIOR even against strong opponent evidence", () => {
        const kavu = makeInstance(kavuChameleon().id, {
            id: "kavu",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = stateWithGreenOpponent([kavu]);
        state.stack.push({
            ...kavu,
            zone: "stack",
            castById: "p1",
            abilityId: "kavu-chameleon-color",
            targets: [],
        } as StackItem);
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the color pick

        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        expect(head.options!.length).toBeGreaterThan(0);
        for (const option of head.options!) {
            expect(option.color).toBeDefined(); // the rendering tag IS set…
            expect(option.protectionColor).toBeUndefined(); // …but never protection intent
        }

        const cands = choiceCandidates(state, head);
        expect(cands.length).toBeGreaterThan(0);
        for (const cand of cands) {
            expect(heuristicChoicePrior(state, head, cand)).toBe(NEUTRAL_PRIOR);
        }
    });

    it("Mother of Runes' real protection ability raises options WITH protectionColor set, scored against opponent evidence, and the field survives the wire projection", () => {
        const mother = makeInstance(motherOfRunes().id, {
            id: "mother",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = stateWithGreenOpponent([mother]);
        state.stack.push({
            ...mother,
            zone: "stack",
            castById: "p1",
            abilityId: "mother-of-runes-protect",
            targets: [{ type: "permanent", id: "mother" }],
        } as StackItem);
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the color pick

        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        const greenOption = head.options!.find((o) => o.color === "G")!;
        expect(greenOption).toBeDefined();
        expect(greenOption.protectionColor).toBe("G");

        // Scored against the opponent's board, which shows ONLY green: a 100%
        // evidence share clamps to PRIOR_MAX (0.95, `choicePriors.ts`).
        const cands = choiceCandidates(state, head);
        const green = cands.find(
            (c) => c.key === `option-pick:${greenOption.id}`
        )!;
        expect(heuristicChoicePrior(state, head, green)).toBe(0.95);

        // Wire format: `projectPublicState` spreads `...state` for
        // `pendingChoices` (gameProjections.ts) rather than rebuilding it
        // field-by-field, but that is exactly the shape a future refactor
        // could break — assert the newly-projected field survives for real.
        const projected = projectPublicState(state, 1, "p1");
        const projectedHead = projected.pendingChoices![0];
        const projectedGreen = projectedHead.options!.find(
            (o) => o.id === greenOption.id
        )!;
        expect(projectedGreen.protectionColor).toBe("G");
    });
});

describe("bounded opening: top-K + first-play urgency (issue #1425)", () => {
    const cand = (key: string, prior: number): ChoiceCandidate => ({
        key,
        prior,
        move: { kind: "may-pay", accept: true },
    });

    it("topKByPrior keeps the highest priors, ties in generator order", () => {
        const picked = topKByPrior(
            [cand("a", 0.1), cand("b", 0.9), cand("c", 0.9), cand("d", 0.5)],
            3
        );
        expect(picked.map((c) => c.key)).toEqual(["b", "c", "d"]);
    });

    it("a choice node never opens more than CHOICE_TOP_K branches", () => {
        const many = Array.from({ length: 40 }, (_, i) =>
            cand(`k${i}`, i / 40)
        );
        expect(topKByPrior(many).length).toBe(CHOICE_TOP_K);
    });

    it("first-play urgency opens the highest-prior unopened candidate", () => {
        const pick = selectOpeningCandidate(
            [cand("low", 0.2), cand("high", 0.8), cand("mid", 0.5)],
            () => 0
        );
        expect(pick!.key).toBe("high");
    });

    it("falls back to uniform-random opening when no candidate carries a prior", () => {
        const pool = [cand("a", 0), cand("b", 0), cand("c", 0)];
        expect(selectOpeningCandidate(pool, () => 0.99)!.key).toBe("c");
        expect(selectOpeningCandidate(pool, () => 0)!.key).toBe("a");
        expect(selectOpeningCandidate([], () => 0)).toBeNull();
    });
});

describe("choice-node traversal seams (issue #1425)", () => {
    it("decidingPlayer returns the queue head's chooser (CR 101.4 APNAP at enqueue)", () => {
        const state = stateWithChoice({ kind: "may-pay", playerId: "p2" });
        expect(decidingPlayer(state)).toBe("p2");
    });

    it("decidingPlayer stays null for a choice kind with no generator", () => {
        const state = stateWithChoice({ kind: "discard-hand", zone: "hand" });
        expect(decidingPlayer(state)).toBeNull();
        expect(enumerateMoves(state, "p1")).toEqual([]);
    });

    it("enumerateMoves offers the choice's answers to the chooser ONLY", () => {
        const state = stateWithChoice({ kind: "may-pay" });
        expect(enumerateMoves(state, "p1").map((m) => m.kind)).toEqual([
            "may-pay",
            "may-pay",
        ]);
        expect(enumerateMoves(state, "p2")).toEqual([]);
    });

    it("applyMoveInSearch resolves a land-entry answer through the real resolver", () => {
        // CR 614.12 / ADR 0051 — the stackless shock-land choice: applying the
        // decline must clear the queue and resume the game (past the node).
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(grizzlyBears().id, {
                            id: "land-1",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        state.pendingChoices = [
            {
                stackItemId: "",
                step: 0,
                choiceId: "land-entry-1",
                playerId: "p1",
                kind: "land-entry-tapped",
                landInstanceId: "land-1",
                cost: { life: 2 },
                count: 1,
                prompt: "Pay 2 life?",
            },
        ];
        expect(decidingPlayer(state)).toBe("p1");
        applyMoveInSearch(state, "p1", { kind: "land-entry", accept: false });
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("applyMoveInSearch resolves an option-pick (modal) answer through the real resolver (issue #1428)", () => {
        // A live modal spell mid-resolution: the `optionChoice` Op suspended on
        // an `option-pick` choice. Applying a `resolution-choice` candidate move
        // must run the CHOSEN mode's effects only, and resume past the node —
        // mirroring the yes/no family's `land-entry` traversal test above.
        const id = registerSpellScript("test-1428-option-pick-traversal", [
            {
                op: "optionChoice",
                prompt: "Choose one.",
                modes: [
                    {
                        id: "gain",
                        label: "You gain 5 life",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 5 },
                        ],
                    },
                    {
                        id: "kill",
                        label: "Target opponent loses 5 life",
                        effects: [
                            { op: "loseLife", player: "opponent", amount: 5 },
                        ],
                    },
                ],
            },
        ]);
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the pick
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        expect(decidingPlayer(state)).toBe("p1");

        applyMoveInSearch(state, "p1", {
            kind: "resolution-choice",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["kill"],
        });

        expect(state.players[1].life).toBe(15); // the "kill" mode ran
        expect(state.players[0].life).toBe(20); // the "gain" mode did NOT run
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.stack).toHaveLength(0);
    });

    it("applyMoveInSearch resolves a random-reveal-ack through the real resolver (issue #1511)", () => {
        // CR 705.2 / ADR 0023 — the coin-flip choice: applying the ack must
        // clear the queue, run the ALREADY-DETERMINIZED branch's effects, and
        // resume the game (past the node) — mirroring the land-entry /
        // option-pick traversal tests above. Before this seam existed,
        // `applyMoveInSearch` had no case for `random-reveal-ack`, so the
        // move applied as a no-op and the tree never advanced past the node.
        const id = registerSpellScript("test-1511-random-reveal-traversal", [
            {
                op: "coinFlip",
                win: {
                    consequence: "Gain 5 life",
                    effects: [
                        { op: "gainLife", player: "controller", amount: 5 },
                    ],
                },
                loss: {
                    consequence: "Lose 5 life",
                    effects: [
                        { op: "loseLife", player: "controller", amount: 5 },
                    ],
                },
            },
        ]);
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the reveal
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("random-reveal");
        expect(decidingPlayer(state)).toBe("p1");
        expect(enumerateMoves(state, "p1")).toEqual([
            {
                kind: "random-reveal-ack",
                stackItemId: head.stackItemId,
                choiceId: head.choiceId,
            },
        ]);
        const won = head.result === 1;

        applyMoveInSearch(state, "p1", {
            kind: "random-reveal-ack",
            stackItemId: head.stackItemId,
            choiceId: head.choiceId,
        });

        expect(state.players[0].life).toBe(won ? 25 : 15); // the landed branch ran
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.stack).toHaveLength(0);
    });
});

describe("random-reveal playout: a coin-flip line descends past the node instead of halting (issue #1511)", () => {
    it("a manual rollout-style ply loop reaches the post-reveal stable state, not a mid-resolution leaf", () => {
        // Reproduces the exact shape `rollout`/`iterate` drive: repeatedly ask
        // `decidingPlayer` for who owes a decision, `enumerateMoves` for the
        // legal answers, and apply the chosen one. Before the fix,
        // `decidingPlayer` returned null the instant the coin-flip choice
        // went live (no registered generator), so this loop broke on ply 0
        // with the reveal still pending — the exact "halts and leaf-scores
        // mid-resolution" pathology the issue describes. After the fix the
        // loop descends past the node within a couple of plies and lands on
        // the stable, fully-resolved state.
        const id = registerSpellScript("test-1511-random-reveal-rollout", [
            {
                op: "coinFlip",
                win: {
                    consequence: "Gain 5 life",
                    effects: [
                        { op: "gainLife", player: "controller", amount: 5 },
                    ],
                },
                loss: {
                    consequence: "Lose 5 life",
                    effects: [
                        { op: "loseLife", player: "controller", amount: 5 },
                    ],
                },
            },
        ]);
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the reveal
        expect(state.pendingChoices?.[0]?.kind).toBe("random-reveal");

        let plies = 0;
        for (; plies < 5; plies++) {
            const pid = decidingPlayer(state);
            if (!pid) break;
            const moves = enumerateMoves(state, pid);
            if (moves.length === 0) break;
            applyMoveInSearch(state, pid, moves[0]);
        }

        // Descended past the reveal — reached a stable leaf, not a stall on
        // ply 0 with the choice still pending.
        expect(plies).toBeGreaterThan(0);
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.stack).toHaveLength(0);
        expect([15, 25]).toContain(state.players[0].life);
    });
});

describe("option-pick playout: searchWithTrace picks a sensible mode (issue #1428)", () => {
    it("picks the LETHAL mode over the useless one on a targeted position", () => {
        // p2 is at 3 life: the "kill" mode (lose 5) wins the game outright, the
        // "gain" mode does nothing relevant. Search must find and prefer the
        // lethal mode once the choice node is live — mirroring `search.test.ts`'s
        // "burns the opponent's face for the kill" shape, but for a MODE pick
        // instead of a target pick.
        const id = registerSpellScript("test-1428-option-pick-playout", [
            {
                op: "optionChoice",
                prompt: "Choose one.",
                modes: [
                    {
                        id: "gain",
                        label: "You gain 1 life",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                    {
                        id: "kill",
                        label: "Target opponent loses 5 life",
                        effects: [
                            { op: "loseLife", player: "opponent", amount: 5 },
                        ],
                    },
                ],
            },
        ]);
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2", { life: 3 })],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the pick
        expect(decidingPlayer(state)).toBe("p1");

        const { move } = searchWithTrace(state, "p1", { iterations: 200 }, 7);
        expect(move?.kind).toBe("resolution-choice");
        if (move?.kind !== "resolution-choice") throw new Error("kind");
        expect(move.cardInstanceIds).toEqual(["kill"]);
    });
});

describe("search-library generator (CR 701.23 — fetchlands / tutors, issue #1429)", () => {
    it("collapses the pool to DISTINCT card identities, keyed by name", () => {
        // Four Forests are ONE decision ("fetch a Forest"), not four.
        const state = stateWithLibrarySearch([
            forest().id,
            forest().id,
            forest().id,
            forest().id,
            grizzlyBears().id,
        ]);
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key).sort()).toEqual([
            "search-library:Forest",
            "search-library:Grizzly Bears",
        ]);
        // …and no key leaks a per-world instance id.
        expect(cands.every((c) => !c.key.includes("lib-"))).toBe(true);
    });

    it("ranks targets by worth: the bigger body opens before the smaller one", () => {
        const state = stateWithLibrarySearch(
            [grizzlyBears().id, crawWurm().id],
            {},
            { landsInPlay: 5 }
        );
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands[0].key).toBe("search-library:Craw Wurm");
        expect(cands.map((c) => c.key)).toContain(
            "search-library:Grizzly Bears"
        );
        expect(cands[0].hint?.materialGained).toBeGreaterThan(
            cands[1].hint?.materialGained ?? 0
        );
    });

    it("prices a fetched LAND against the searcher's mana development", () => {
        // Land-light (the fetchland's real window): the land outranks a body.
        const early = stateWithLibrarySearch(
            [crawWurm().id, forest().id],
            {},
            { landsInPlay: 0 }
        );
        expect(choiceCandidates(early, early.pendingChoices![0])[0].key).toBe(
            "search-library:Forest"
        );
        // Flooded: another land is nearly worthless, the body wins.
        const flooded = stateWithLibrarySearch(
            [crawWurm().id, forest().id],
            {},
            { landsInPlay: 5 }
        );
        expect(
            choiceCandidates(flooded, flooded.pendingChoices![0])[0].key
        ).toBe("search-library:Craw Wurm");
    });

    it("honors the precomputed candidateIds allow-list (a FILTERED tutor)", () => {
        // A fetchland's "search for a basic land card" is precomputed into
        // `candidateIds` when the choice is raised (hidden zone, CR 400.2).
        const state = stateWithLibrarySearch(
            [grizzlyBears().id, forest().id, crawWurm().id],
            { candidateIds: ["lib-1"] }
        );
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key)).toEqual(["search-library:Forest"]);
        expect(cands[0].move).toMatchObject({
            kind: "resolution-choice",
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            cardInstanceIds: ["lib-1"],
        });
    });

    it("CR 701.23b: 'fail to find' is a branch only when the count admits it", () => {
        const may = stateWithLibrarySearch([forest().id], {
            count: { min: 0, max: 1 },
        });
        expect(
            choiceCandidates(may, may.pendingChoices![0]).map((c) => c.key)
        ).toContain("search-library:none");

        const mustFind = stateWithLibrarySearch([forest().id], { count: 1 });
        expect(
            choiceCandidates(mustFind, mustFind.pendingChoices![0]).map(
                (c) => c.key
            )
        ).toEqual(["search-library:Forest"]);
    });

    it("finding outranks failing to find, but failing stays reachable", () => {
        const state = stateWithLibrarySearch([crawWurm().id], {
            count: { min: 0, max: 1 },
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands[0].key).toBe("search-library:Craw Wurm");
        expect(cands[cands.length - 1].key).toBe("search-library:none");
        expect(cands[cands.length - 1].prior).toBeGreaterThan(0);
    });

    it("an EMPTY eligible pool with a mandatory count is no decision node", () => {
        const state = stateWithLibrarySearch([], { count: 1 });
        expect(choiceCandidates(state, state.pendingChoices![0])).toEqual([]);
        expect(decidingPlayer(state)).toBeNull();
    });

    it("branching is BOUNDED at top-K, never the whole matching library", () => {
        const bulk = Array.from({ length: 20 }, (_, i) => {
            const id = `test-1429-bulk-${i}`;
            registerTokenDefinition({
                id,
                name: `Bulk Creature ${i}`,
                rarity: "common",
                manaCost: { G: 1 },
                types: ["Creature"],
                power: i + 1,
                toughness: 1,
            } as CardDefinition);
            return id;
        });
        const state = stateWithLibrarySearch(bulk);
        // Assert against the GENERATOR, not `choiceCandidates`: the latter
        // `slice(0, k)`s ANY generator's output, so a length assertion on it
        // holds even when the generator enumerates the whole library. Only the
        // raw generator output can fail — this is the assertion that pins the
        // "bounded, never the full matching library" AC (issue #1429).
        const raw = CHOICE_CANDIDATE_GENERATORS["search-library"]!(
            state,
            state.pendingChoices![0]
        );
        expect(raw.length).toBeLessThanOrEqual(CHOICE_TOP_K);
        expect(raw.length).toBeLessThan(bulk.length);

        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.length).toBeLessThanOrEqual(CHOICE_TOP_K);
        // The pruning is POLICY-driven, not arbitrary: the best body survives.
        expect(cands[0].key).toBe("search-library:Bulk Creature 19");
    });

    it("a multi-card search fills greedily and keys the whole multiset", () => {
        // "Search for up to two cards": the answer space is the subset lattice;
        // the generator emits one candidate per LEAD identity, greedily filled.
        const state = stateWithLibrarySearch(
            [grizzlyBears().id, crawWurm().id],
            {
                count: 2,
            }
        );
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.map((c) => c.key)).toEqual([
            "search-library:Craw Wurm | Grizzly Bears",
        ]);
        expect(cands[0].move).toMatchObject({
            cardInstanceIds: ["lib-1", "lib-0"],
        });
    });

    it("keys are STABLE across determinizations; the MOVE names this world's ids", () => {
        // ISMCTS reshuffles the searcher's library every iteration: same cards,
        // different order and (for a fabricated world) different ids.
        const worldA = stateWithLibrarySearch(
            [grizzlyBears().id, crawWurm().id],
            {},
            { idPrefix: "worldA" }
        );
        const worldB = stateWithLibrarySearch(
            [crawWurm().id, grizzlyBears().id],
            {},
            { idPrefix: "worldB" }
        );
        const keysA = choiceCandidates(worldA, worldA.pendingChoices![0]).map(
            (c) => c.key
        );
        const keysB = choiceCandidates(worldB, worldB.pendingChoices![0]).map(
            (c) => c.key
        );
        expect(keysA).toEqual(keysB);

        const wurmA = choiceCandidates(worldA, worldA.pendingChoices![0])[0];
        const wurmB = choiceCandidates(worldB, worldB.pendingChoices![0])[0];
        expect(wurmA.key).toBe("search-library:Craw Wurm");
        expect(wurmA.move).toMatchObject({ cardInstanceIds: ["worldA-1"] });
        expect(wurmB.move).toMatchObject({ cardInstanceIds: ["worldB-0"] });
    });

    it("enumerateMoves / decidingPlayer expose the node to the search", () => {
        const state = stateWithLibrarySearch([
            grizzlyBears().id,
            crawWurm().id,
        ]);
        expect(decidingPlayer(state)).toBe("p1");
        const moves = enumerateMoves(state, "p1");
        expect(moves).toHaveLength(2);
        expect(moves.every((m) => m.kind === "resolution-choice")).toBe(true);
    });

    it("applyMoveInSearch fetches through the real resolver (fetchland pattern)", () => {
        const id = registerSpellScript("test-1429-search-library-traversal", [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Search your library for a creature card.",
                bind: "$picked",
            },
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "library",
                to: "battlefield",
            },
            { op: "libraryLook", action: "shuffle", player: "controller" },
        ]);
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(grizzlyBears().id, {
                            id: "lib-bear",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                        makeInstance(crawWurm().id, {
                            id: "lib-wurm",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the search
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("search-library");
        expect(decidingPlayer(state)).toBe("p1");

        const cands = choiceCandidates(state, head);
        const wurm = cands.find((c) => c.key === "search-library:Craw Wurm")!;
        applyMoveInSearch(state, "p1", wurm.move);

        expect(state.players[0].battlefield.map((c) => c.id)).toContain(
            "lib-wurm"
        );
        expect(state.players[0].library.map((c) => c.id)).not.toContain(
            "lib-wurm"
        );
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.stack).toHaveLength(0);
    });
});

describe("search-library playout: searchWithTrace fetches a sensible target (issue #1429)", () => {
    it("puts the 6/4 onto the battlefield instead of the 2/2", () => {
        const id = registerSpellScript("test-1429-search-library-playout", [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Search your library for a creature card.",
                bind: "$picked",
            },
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "library",
                to: "battlefield",
            },
            { op: "libraryLook", action: "shuffle", player: "controller" },
        ]);
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(grizzlyBears().id, {
                            id: "lib-bear",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                        makeInstance(crawWurm().id, {
                            id: "lib-wurm",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the search
        expect(decidingPlayer(state)).toBe("p1");

        const { move } = searchWithTrace(state, "p1", { iterations: 200 }, 7);
        expect(move?.kind).toBe("resolution-choice");
        if (move?.kind !== "resolution-choice") throw new Error("kind");
        expect(move.cardInstanceIds).toEqual(["lib-wurm"]);
    });
});

// Two determinization-safety guards on the `search-library` node. Both concern
// the SAME structural fact: an edge is keyed by stable identity, but the cards
// behind that identity live in a HIDDEN zone that `determinize` re-deals every
// iteration — so neither the pool size nor the instance ids captured when the
// edge was opened may be trusted in another world (PRD #1423, issue #1429).
describe("search-library determinization safety (issue #1429)", () => {
    it("emits NO pick when this world's pool is smaller than the choice minimum", () => {
        // "Search target opponent's library for two cards": `determinize`
        // re-deals the opponent's hand↔library, so a world can show fewer than
        // `min` eligible cards. A short submission is ILLEGAL, and the throw
        // would escape `iterate` and kill the whole search — so the generator
        // must offer nothing rather than an under-count pick.
        const state = stateWithLibrarySearch([grizzlyBears().id], {
            count: { min: 2, max: 2 },
        });
        const head = state.pendingChoices![0];
        expect(
            CHOICE_CANDIDATE_GENERATORS["search-library"]!(state, head)
        ).toEqual([]);
        expect(choiceCandidates(state, head)).toEqual([]);
    });

    it("pins WHY: the real resolver rejects an under-count submission", () => {
        const state = stateWithLibrarySearch([grizzlyBears().id], {
            count: { min: 2, max: 2 },
        });
        expect(() =>
            applyPendingChoiceSubmit(state, {
                stackItemId: "stack-1",
                step: 0,
                choiceId: "c1",
                playerId: "p1",
                cardInstanceIds: ["lib-0"],
            })
        ).toThrow(/Select at least 2 cards/);
    });

    it("selectRootMove re-resolves the winning edge against the ROOT world", () => {
        // The root world (the REAL state the move is submitted against).
        const rootState = stateWithLibrarySearch(
            [grizzlyBears().id, crawWurm().id],
            {},
            { idPrefix: "root" }
        );
        // The edge as it was OPENED, in a different determinization: same stable
        // key, instance ids that do not exist in the root world at all (for an
        // opponent-zone search those cards sit in the opponent's HAND there).
        const staleMove: Move = {
            kind: "resolution-choice",
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            cardInstanceIds: ["ghost-7"],
        };
        const edge: Edge = {
            move: staleMove,
            key: "search-library:Craw Wurm",
            mover: "p1",
            node: { children: new Map() },
            visits: 100,
            totalReward: 60,
            totalMargin: 0,
            avail: 100,
        };
        const root: Node = { children: new Map([[edge.key, edge]]) };

        const chosen = selectRootMove(
            root,
            enumerateMoves(rootState, "p1"),
            rootState,
            "p1"
        );
        // The ROOT world's Craw Wurm, not the stale id.
        expect(chosen).toMatchObject({ cardInstanceIds: ["root-1"] });
        // …and every id it names really is in the root world's searched zone,
        // which is what makes the submission legal.
        if (chosen.kind !== "resolution-choice") throw new Error("kind");
        const libraryIds = rootState.players[0].library.map((c) => c.id);
        for (const id of chosen.cardInstanceIds ?? []) {
            expect(libraryIds).toContain(id);
        }
    });
});

describe("dslChoicePrior: OP_VALUERS context-aware (issue #1433)", () => {
    /** Registers a synthetic noncreature Artifact under a stable test id,
     *  optionally carrying a real Effect Script — mirrors `registerSpellScript`
     *  but for a PERMANENT (a search-library / discard target) rather than a
     *  cast sorcery. */
    function registerArtifact(
        id: string,
        name: string,
        effects?: EffectOp[]
    ): string {
        registerTokenDefinition({
            id,
            name,
            rarity: "common",
            manaCost: { C: 1 },
            types: ["Artifact"],
            ...(effects ? { effects } : {}),
        } as CardDefinition);
        return id;
    }

    /** Registers a synthetic noncreature Artifact whose ONLY script lives on
     *  an ACTIVATED ABILITY — no top-level `effects[]` of its own (the
     *  Nevinyrral's Disk / Icy Manipulator / Royal Assassin shape, issue
     *  #1433 review finding 1). */
    function registerAbilityOnlyArtifact(
        id: string,
        name: string,
        abilityEffects: EffectOp[]
    ): string {
        registerTokenDefinition({
            id,
            name,
            rarity: "common",
            manaCost: { C: 3 },
            types: ["Artifact"],
            activatedAbilities: [
                {
                    id: `${id}-ability`,
                    cost: { tap: true, sacrifice: true },
                    useStack: true,
                    effects: abilityEffects,
                },
            ],
        } as CardDefinition);
        return id;
    }

    it("search-library: candidateValue's OP_VALUERS worth (not the flat v1 constant) ranks a noncreature's own script — the SHARED refactor, exercised through priorFor", () => {
        // NOTE (issue #1433 review finding 4): this pins the `candidateValue.ts`
        // refactor (`noncreatureCardWorth` reading a real script instead of the
        // v1 flat 30) — it does NOT discriminate `dslChoicePrior` from
        // `heuristicChoicePrior` specifically. Both providers read this exact
        // worth: `dslSearchLibraryPrior` via `libraryTargetWorth`, and
        // `heuristicChoicePrior` via the candidate generator's `hint.materialGained`
        // (`searchLibraryCandidates`, `choiceCandidates.ts`), which is computed
        // through the SAME `libraryTargetWorth`. Swapping the default provider
        // back to `heuristicChoicePrior` leaves this test green — see the
        // "priorFor's default provider genuinely differs..." test below for the
        // assertion that actually pins the provider swap itself.
        //
        // Alphabetically "AAA" precedes "ZZZ" — under the old flat-30 prior
        // both candidates tie, and the stable top-K sort's tie-break
        // (ascending identity) would put "AAA Do Nothing" first. The real fix
        // must win on ACTUAL worth despite that adverse tie-break.
        const doNothingId = registerArtifact(
            "test-1433-aaa-do-nothing",
            "AAA Do Nothing"
        );
        const shockRodId = registerArtifact(
            "test-1433-zzz-shock-rod",
            "ZZZ Shock Rod",
            [{ op: "dealDamage", amount: 15, to: { player: "opponent" } }]
        );
        const state = stateWithLibrarySearch([doNothingId, shockRodId]);
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const shockCand = cands.find((c) => c.key.includes("Shock Rod"))!;
        const nothingCand = cands.find((c) => c.key.includes("Do Nothing"))!;
        expect(shockCand).toBeDefined();
        expect(nothingCand).toBeDefined();

        // The real burn script outranks the do-nothing artifact...
        expect(cands[0].key).toBe("search-library:ZZZ Shock Rod");
        expect(shockCand.hint?.materialGained).toBeGreaterThan(
            nothingCand.hint?.materialGained ?? 0
        );
        // ...and the PRIOR itself carries the distinction — `priorFor` reads
        // the real library, not a per-kind flat guess.
        expect(shockCand.prior).toBeGreaterThan(nothingCand.prior);
    });

    it("search-library: an ABILITY-only noncreature (no spell effects[] of its own) ranks above a body whose worth clears the noncreature floor, and above a flooded land (issue #1433 review finding 1)", () => {
        // Nevinyrral's Disk / Icy Manipulator / Royal Assassin shape: the
        // card's worth lives ENTIRELY on an activated ability's script — the
        // card itself has no `effects[]`. Before this fix,
        // `noncreatureCardWorth` only read the SPELL site
        // (`dslSpellScriptOpValue`), so this card fell through to the v1 flat
        // floor (`NONCREATURE_FLOOR` = 30, `candidateValue.ts`) and a tutor
        // would rank a body ABOVE it despite the ability being real removal.
        //
        // DISCRIMINATION NOTE (issue #1433 review finding 1, dead-test fix):
        // the comparison body MUST clear the no-script floor itself
        // (`noScriptFloor()`: 30 at the prior vector, at most 45 under any
        // fitted one) — a 1/1
        // (`permanentWorth` = 1*1+1*1+10 = 12) or the flooded land
        // (`LAND_SEARCH_FLOODED` = 20) both sit BELOW the floor, so the disk
        // would win this comparison EVEN AT THE FLAT FLOOR (30 > 12, 30 >
        // 20) — the assertions below would stay green with the ability-site
        // fold reverted entirely. A 4/4 (`permanentWorth` =
        // 4*4+4*4+10 = 42) sits ABOVE the prior floor, so the disk only wins if its
        // ability-derived worth (real dealDamage script, ~77) genuinely beats
        // a 42 — reverting the fold collapses the disk to the flat 30 and
        // flips this comparison, redding the test.
        const diskId = registerAbilityOnlyArtifact(
            "test-1433-finding1-disk",
            "Finding1 Disk",
            [{ op: "dealDamage", amount: 60, to: { player: "opponent" } }]
        );
        const aboveFloorCreatureId = "test-1433-finding1-above-floor-creature";
        registerTokenDefinition({
            id: aboveFloorCreatureId,
            name: "Finding1 Above-Floor Creature",
            rarity: "common",
            manaCost: { G: 4 },
            types: ["Creature"],
            power: 4,
            toughness: 4,
        } as CardDefinition);

        const state = stateWithLibrarySearch(
            [diskId, aboveFloorCreatureId, forest().id],
            {},
            { landsInPlay: 5 } // flooded — a fetched land is near-worthless too
        );
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const diskCand = cands.find((c) => c.key.includes("Finding1 Disk"))!;
        const creatureCand = cands.find((c) =>
            c.key.includes("Finding1 Above-Floor Creature")
        )!;
        expect(diskCand).toBeDefined();
        expect(creatureCand).toBeDefined();

        // The comparison body itself clears the flat floor (permanentWorth
        // 42 > 30) — see DISCRIMINATION NOTE above.
        expect(creatureCand.hint?.materialGained).toBeGreaterThan(30);
        // The ability-only card's real (script-derived, NOT the flat-30
        // fallback) worth clears the floor too, and outranks BOTH the
        // above-floor body and the (flooded) land.
        expect(diskCand.hint?.materialGained).toBeGreaterThan(30);
        expect(cands[0].key).toBe("search-library:Finding1 Disk");
        expect(diskCand.hint?.materialGained).toBeGreaterThan(
            creatureCand.hint?.materialGained ?? 0
        );
        expect(diskCand.prior).toBeGreaterThan(creatureCand.prior);
    });

    it("search-library: three REAL sub-90-point scripts (burn / scry-only / draw-1) stay strictly ordered by script value — the flat floor no longer collapses them (issue #1513)", () => {
        // Before the fix, `noncreatureCardWorth` clamped EVERY scripted
        // noncreature UP to `NONCREATURE_FLOOR` (30) whenever its rescaled
        // value fell below it — i.e. whenever its raw OP_VALUERS points fell
        // below 90. All three cards below score under that line (Lightning
        // Bolt's own 3-damage script is 66 raw points, Index's one-shot
        // scry 5 is 50, Mind Stone's ability-discounted draw is 22.5), so
        // under the old flat floor they were ALL priced at 30 —
        // indistinguishable from a do-nothing card, and from each other.
        // Real, low-cost, already-shipped cards (not synthetic test
        // fixtures) so the assertion pins the actual catalogue, not a
        // hand-tuned stand-in.
        //
        // The scry-only seat was Mirri's Guile until issue #5151: its scry is
        // an UPKEEP trigger, and a per-turn standing trigger is now priced
        // at its expected firings (`latent.recurrence`), which takes it to
        // 90 raw — the very line this test is about. Index is the same
        // script as a one-shot sorcery.
        const state = stateWithLibrarySearch([
            lightningBolt().id, // burn: dealDamage 3 (own spell script)
            INDEX, // scry-only: one-shot sorcery, look at five and reorder
            mindStone().id, // draw-1: sacrifice ability draws a card
        ]);
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const boltCand = cands.find((c) => c.key.includes("Lightning Bolt"))!;
        const indexCand = cands.find((c) => c.key.includes("Index"))!;
        const stoneCand = cands.find((c) => c.key.includes("Mind Stone"))!;
        expect(boltCand).toBeDefined();
        expect(indexCand).toBeDefined();
        expect(stoneCand).toBeDefined();

        // Strict ordering by script value: burn > scry-only > draw-1 cantrip.
        expect(boltCand.hint?.materialGained ?? 0).toBeGreaterThan(
            indexCand.hint?.materialGained ?? 0
        );
        expect(indexCand.hint?.materialGained ?? 0).toBeGreaterThan(
            stoneCand.hint?.materialGained ?? 0
        );
        // And every one of them is strictly ABOVE zero — a real script,
        // however small, is never a "do-nothing" card.
        expect(stoneCand.hint?.materialGained ?? 0).toBeGreaterThan(0);

        // The prior itself carries the same distinction, and Lightning Bolt
        // — the strongest real script — leads the ranked candidate set.
        expect(cands[0].key).toBe("search-library:Lightning Bolt");
        expect(boltCand.prior).toBeGreaterThan(indexCand.prior);
        expect(indexCand.prior).toBeGreaterThan(stoneCand.prior);
    });

    it("search-library: a card with NO script anywhere (Black Lotus's `effect:`-shorthand mana ability) keeps a non-zero fallback worth (issue #1513)", () => {
        // The floor still exists — it just applies ONLY to the honest
        // "no Op maps" fallback, never to a real script. Black Lotus's mana
        // ability is an imperative `effect:` closure (no `effects[]`/
        // `aiEffects` DSL script), the documented no-script case
        // `noncreatureCardWorth` falls back to — it must still price at the
        // no-script floor, not zero — losing the fallback entirely would be its
        // own bug.
        const state = stateWithLibrarySearch([blackLotus.id]);
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        const lotusCand = cands.find((c) => c.key.includes("Black Lotus"))!;
        expect(lotusCand).toBeDefined();
        expect(noScriptFloor()).toBeGreaterThan(0);
        expect(lotusCand.hint?.materialGained).toBe(noScriptFloor());
    });

    it("search-library: a targeted removal script's prior scales with the REAL biggest threat on the opponent's board", () => {
        const terrorId = registerArtifact(
            "test-1433-terror-artifact",
            "Terror Artifact",
            [{ op: "destroy", target: { target: 0 } }]
        );

        function stateWithOpponentThreat(hasThreat: boolean): GameState {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        library: [
                            makeInstance(terrorId, {
                                id: "threat-lib-0",
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "library",
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: hasThreat
                            ? [
                                  makeInstance(crawWurm().id, {
                                      id: "opp-wurm",
                                      controllerId: "p2",
                                      ownerId: "p2",
                                      zone: "battlefield",
                                  }),
                              ]
                            : [],
                    }),
                ],
                priorityPlayerId: "p1",
                activePlayerId: "p1",
            });
            state.pendingChoices = [
                {
                    stackItemId: "stack-1",
                    step: 0,
                    choiceId: "c1",
                    playerId: "p1",
                    kind: "search-library",
                    zone: "library",
                    count: 1,
                    prompt: "Search your library for a card.",
                },
            ];
            return state;
        }

        const emptyBoard = stateWithOpponentThreat(false);
        const threatenedBoard = stateWithOpponentThreat(true);
        const priorEmpty = choiceCandidates(
            emptyBoard,
            emptyBoard.pendingChoices![0]
        )[0].prior;
        const priorThreatened = choiceCandidates(
            threatenedBoard,
            threatenedBoard.pendingChoices![0]
        )[0].prior;

        // The SAME removal spell is a more urgent find when a real target
        // (the Craw Wurm) sits on the opponent's board right now — the
        // context-aware read `cardValue`'s context-free scoring can't make.
        expect(priorThreatened).toBeGreaterThan(priorEmpty);
    });

    it("priorFor's default provider genuinely differs from heuristicChoicePrior (issue #1433 review finding 4)", () => {
        // Reuses the biggest-threat shape, but pins the PROVIDER SWAP itself:
        // `heuristicChoicePrior` only ever reads the candidate generator's
        // CONTEXT-FREE `hint.materialGained` — it has no opinion on the real
        // opposing board — while `dslChoicePrior`'s search-library leg adds
        // `contextAwareRemovalBonus` on top. Calling BOTH providers on the
        // IDENTICAL candidate/state proves they diverge; the earlier tests in
        // this describe block only pin the shared `candidateValue` refactor,
        // which lifts both providers equally and is silent on the swap.
        const terrorId = registerArtifact(
            "test-1433-finding4-terror",
            "Finding4 Terror",
            [{ op: "destroy", target: { target: 0 } }]
        );
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(terrorId, {
                            id: "f4-lib-0",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(crawWurm().id, {
                            id: "f4-opp-wurm",
                            controllerId: "p2",
                            ownerId: "p2",
                            zone: "battlefield",
                        }),
                    ],
                }),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        state.pendingChoices = [
            {
                stackItemId: "stack-1",
                step: 0,
                choiceId: "c1",
                playerId: "p1",
                kind: "search-library",
                zone: "library",
                count: 1,
                prompt: "Search your library for a card.",
            },
        ];
        const head = state.pendingChoices[0];
        const raw = CHOICE_CANDIDATE_GENERATORS["search-library"]!(state, head);
        const candidate = raw.find((c) => c.key.includes("Terror"))!;
        expect(candidate).toBeDefined();

        // The exact SAME (state, choice, candidate) triple, scored by each
        // provider directly — no ordering indirection.
        expect(priorFor(state, head, candidate)).toBeGreaterThan(
            heuristicChoicePrior(state, head, candidate)
        );
    });

    it("search-library: contextAwareGroundingForChoice prices a count-scaled script off the REAL board, not the context-free representative floor (issue #1433 review finding 2)", () => {
        // A script whose amount is `{ count: { zone: "battlefield", ... } }`
        // (CR 122 counting — "damage equal to the number of creatures you
        // control") is the shape `contextAwareGrounding` exists FOR: at a
        // choice node the card hasn't been cast yet, so `contextFreeGrounding`
        // can only assume a representative count of 1, identically regardless
        // of the real board. `contextAwareGroundingForChoice`
        // (`candidateValue.ts`) is the first production caller of
        // `contextAwareGrounding` — this asserts it actually runs.
        const countBurnId = registerArtifact(
            "test-1433-count-burn",
            "Count Burn",
            [
                {
                    op: "dealDamage",
                    amount: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Creature" },
                        },
                    },
                    to: { player: "opponent" },
                },
            ]
        );

        function stateWithSearcherCreatures(n: number): GameState {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        library: [
                            makeInstance(countBurnId, {
                                id: "cb-lib-0",
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "library",
                            }),
                        ],
                        battlefield: Array.from({ length: n }, (_, i) =>
                            makeInstance(grizzlyBears().id, {
                                id: `cb-bear-${i}`,
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "battlefield",
                            })
                        ),
                    }),
                    makePlayer("p2"),
                ],
                priorityPlayerId: "p1",
                activePlayerId: "p1",
            });
            state.pendingChoices = [
                {
                    stackItemId: "stack-1",
                    step: 0,
                    choiceId: "c1",
                    playerId: "p1",
                    kind: "search-library",
                    zone: "library",
                    count: 1,
                    prompt: "Search your library for a card.",
                },
            ];
            return state;
        }

        // Comfortably above (5 creatures) / at (0 creatures) the noncreature
        // floor's rescale threshold, so the two don't tie at the floor.
        const empty = stateWithSearcherCreatures(0);
        const crowded = stateWithSearcherCreatures(5);

        const emptyPrior = choiceCandidates(empty, empty.pendingChoices![0])[0]
            .prior;
        const crowdedPrior = choiceCandidates(
            crowded,
            crowded.pendingChoices![0]
        )[0].prior;
        expect(crowdedPrior).toBeGreaterThan(emptyPrior);

        // And this IS `dslChoicePrior`-specific, not the shared hint refactor:
        // the candidate generator's hint stays CONTEXT-FREE (a representative
        // count of 1) regardless of board, so `heuristicChoicePrior` sees the
        // IDENTICAL hint on both boards and can never tell them apart.
        const rawEmpty = CHOICE_CANDIDATE_GENERATORS["search-library"]!(
            empty,
            empty.pendingChoices![0]
        );
        const rawCrowded = CHOICE_CANDIDATE_GENERATORS["search-library"]!(
            crowded,
            crowded.pendingChoices![0]
        );
        const candEmpty = rawEmpty.find((c) => c.key.includes("Count Burn"))!;
        const candCrowded = rawCrowded.find((c) =>
            c.key.includes("Count Burn")
        )!;
        expect(
            heuristicChoicePrior(empty, empty.pendingChoices![0], candEmpty)
        ).toBe(
            heuristicChoicePrior(
                crowded,
                crowded.pendingChoices![0],
                candCrowded
            )
        );
    });

    it("may-pay: candidateValue's OP_VALUERS worth (not the flat v1 constant) ranks a discard candidate's own script — the SHARED refactor, not a dslChoicePrior-specific leg", () => {
        // NOTE (issue #1433 review findings 3 & 4): `may-pay` has NO separate
        // DSL prior leg — `dslChoicePrior` falls straight through to
        // `heuristicChoicePrior` for this kind (finding 3: a standalone
        // `dslMayPayPrior` was deleted as a strictly-less-robust duplicate of
        // the heuristic's own `hint.materialGivenUp`-driven band). This test
        // pins the SHARED `candidateValue.ts` refactor instead —
        // `prospectiveCardWorth`/`noncreatureCardWorth` reading a real script —
        // which the may-pay candidate generator (`mayPayCandidates`,
        // `choiceCandidates.ts`) already fed into BOTH the pre-#1433 and
        // post-#1433 world via `hint.materialGivenUp`. Reverting the provider
        // swap entirely leaves this test green.
        const doNothingId = registerArtifact(
            "test-1433-mp-do-nothing",
            "MP Do Nothing"
        );
        const midBurnId = registerArtifact(
            "test-1433-mp-mid-burn",
            "MP Mid Burn",
            [{ op: "dealDamage", amount: 24, to: { player: "opponent" } }]
        );
        const bigBurnId = registerArtifact(
            "test-1433-mp-big-burn",
            "MP Big Burn",
            [{ op: "dealDamage", amount: 60, to: { player: "opponent" } }]
        );
        const cost: MayPayCost = {
            hand: {
                action: "discard",
                requirements: [{ filter: {}, count: 1 }],
            },
        };

        function stateWithHand(cardIds: string[]): GameState {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        hand: cardIds.map((id, i) =>
                            makeInstance(id, {
                                id: `hand-${i}`,
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "hand",
                            })
                        ),
                    }),
                    makePlayer("p2"),
                ],
                priorityPlayerId: "p1",
                activePlayerId: "p1",
            });
            state.pendingChoices = [
                {
                    stackItemId: "stack-1",
                    step: 0,
                    choiceId: "c1",
                    playerId: "p1",
                    kind: "may-pay",
                    cost,
                    count: 1,
                    prompt: "Discard a card?",
                },
            ];
            return state;
        }

        // "Cheap" hand: worst-first discards the SCRIPTLESS artifact (worth
        // the v1 flat floor) — the big burn spell is kept.
        const cheap = stateWithHand([doNothingId, bigBurnId]);
        // "Expensive" hand: no scriptless card to hide behind — worst-first
        // is FORCED to discard a real (if smaller) burn script.
        const expensive = stateWithHand([midBurnId, bigBurnId]);

        const acceptOf = (state: GameState) =>
            choiceCandidates(state, state.pendingChoices![0]).find((c) =>
                c.key.startsWith("may-pay:yes")
            )!;
        const cheapAccept = acceptOf(cheap);
        const expensiveAccept = acceptOf(expensive);

        expect(cheapAccept.move).toMatchObject({
            discardIds: ["hand-0"], // the scriptless "MP Do Nothing"
        });
        expect(expensiveAccept.move).toMatchObject({
            discardIds: ["hand-0"], // the smaller "MP Mid Burn" script
        });
        expect(expensiveAccept.hint?.materialGivenUp).toBeGreaterThan(
            cheapAccept.hint?.materialGivenUp ?? 0
        );
        // Giving up REAL material (even second-worst) costs more than giving
        // up a do-nothing card — the prior, not just the hint, says so.
        expect(cheapAccept.prior).toBeGreaterThan(expensiveAccept.prior);
    });
});

describe("decidingPlayer / enumerateMoves mirror (issue #1520)", () => {
    it("decidingPlayer is non-null exactly when enumerateMoves is non-empty for a pendingCompanionPay", () => {
        // CR 116.2 / 702.139a — a live companion payment is a continuation
        // the executor drives atomically, not a fresh macro-move (mirrors
        // pendingCast/pendingTarget/pendingActivation). Before the fix,
        // `decidingPlayer` didn't gate on `pendingCompanionPay`, so it named
        // `priorityPlayerId` as the decider while `enumerateMoves` — which DID
        // gate on it — returned []: a decider with an empty move list,
        // contradicting the documented invariant and stalling the playout.
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        state.pendingCompanionPay = {
            playerId: "p1",
            manaCost: { X: 3 },
            tappedLandIds: [],
        };

        const pid = decidingPlayer(state);
        const moves = pid ? enumerateMoves(state, pid) : [];
        expect(pid === null || moves.length > 0).toBe(true);
        // Pinned to the actual desired shape, not just the invariant: a
        // pending companion payment is a non-decision window.
        expect(pid).toBeNull();
    });

    it("decidingPlayer stays non-null with a non-empty move list once pendingCompanionPay clears", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        const pid = decidingPlayer(state);
        expect(pid).toBe("p1");
        expect(enumerateMoves(state, pid!).length).toBeGreaterThan(0);
    });

    it("mirror holds at a headChoice node too: pendingCompanionPay alongside a live choice yields no decider", () => {
        const state = stateWithChoice({ kind: "may-pay" });
        state.pendingCompanionPay = {
            playerId: "p1",
            manaCost: { X: 3 },
            tappedLandIds: [],
        };
        const pid = decidingPlayer(state);
        const moves = pid ? enumerateMoves(state, pid) : [];
        expect(pid === null || moves.length > 0).toBe(true);
        expect(pid).toBeNull();
    });
});

describe("choice-node candidate generation computed once per node visit (issue #1520)", () => {
    afterEach(() => vi.restoreAllMocks());

    it("decidingPlayer followed by enumerateMoves runs the generator+priorFor pass exactly once, not twice", () => {
        const spy = vi.spyOn(choicePriorsModule, "priorFor");
        const state = stateWithChoice({ kind: "may-pay" });

        const pid = decidingPlayer(state);
        expect(pid).toBe("p1");
        const moves = enumerateMoves(state, pid!);
        expect(moves.length).toBeGreaterThan(0);

        // may-pay with no cost yields exactly the yes/no pair — one full
        // generate+score pass costs 2 `priorFor` calls. Before the fix,
        // `decidingPlayer`'s non-emptiness check and `enumerateMoves`' actual
        // list each ran the generator independently: 4 calls for the same
        // node visit.
        expect(spy).toHaveBeenCalledTimes(moves.length);
    });

    it("repeated choiceCandidates calls for the SAME (state, choice) reuse the memoized result", () => {
        const spy = vi.spyOn(choicePriorsModule, "priorFor");
        const state = stateWithChoice({ kind: "may-pay" });
        const choice = state.pendingChoices![0];

        const first = choiceCandidates(state, choice);
        const second = choiceCandidates(state, choice);

        expect(second).toBe(first); // same array reference — cache hit
        expect(spy).toHaveBeenCalledTimes(first.length);
    });
});

// ---------------------------------------------------------------------------
// Multi-pick option-pick (issue #2467)
// ---------------------------------------------------------------------------

describe("multi-pick `option-pick` choice nodes (CR 614.12a as-enters `subtypes`, issue #2467)", () => {
    /** Illusionary Terrain parked on its as-enters pair pick — the FIRST
     *  `option-pick` in the engine with `count > 1` (every other site, the
     *  `optionChoice` Op included, hardcodes `count: 1`). */
    function stateWithTerrainPairPick(): GameState {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, illusionaryTerrain().id, "p1");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        expect(head.count).toBe(2);
        return state;
    }

    it("the generator emits SUBMITTABLE answers: every move carries `min` distinct ids", () => {
        const state = stateWithTerrainPairPick();
        const moves = enumerateMoves(state, "p1");
        expect(moves.length).toBeGreaterThan(0);
        for (const move of moves) {
            expect(move.kind).toBe("resolution-choice");
            const ids = (move as Extract<Move, { kind: "resolution-choice" }>)
                .cardInstanceIds;
            expect(ids).toHaveLength(2);
            expect(new Set(ids).size).toBe(2); // no duplicate-id rejection
        }
    });

    it("EVERY enumerated move is legal at the real submit boundary (no illegal-only node)", () => {
        // The bug this guards: one-id-per-option made `applyMoveInSearch`
        // throw "Select at least 2" on every move the search enumerated, and
        // `applyMoveInSearch` is called with NO try/catch in either rollout or
        // tree descent (`search.ts`) — a hard throw out of the search.
        const moves = enumerateMoves(stateWithTerrainPairPick(), "p1");
        for (const move of moves) {
            const fresh = stateWithTerrainPairPick();
            const head = fresh.pendingChoices![0];
            applyMoveInSearch(fresh, "p1", {
                ...(move as Extract<Move, { kind: "resolution-choice" }>),
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
            });
            const terrain = fresh.players[0].battlefield.find(
                (c) => c.card.id === illusionaryTerrain().id
            )!;
            expect(terrain.chosenSubtypes).toHaveLength(2);
            expect(fresh.pendingChoices?.length ?? 0).toBe(0);
        }
    });

    it("the node is a real decision node the search can descend", () => {
        const state = stateWithTerrainPairPick();
        expect(isSearchableChoiceNode(state.pendingChoices![0])).toBe(true);
        expect(decidingPlayer(state)).toBe("p1");
    });

    it("combination enumeration stays bounded (generator cap + top-K)", () => {
        const state = stateWithTerrainPairPick();
        const choice = state.pendingChoices![0];
        // Assert against the GENERATOR, not `choiceCandidates`: the latter
        // slices ANY output to K, so only the raw generator can fail.
        const raw = CHOICE_CANDIDATE_GENERATORS["option-pick"]!(state, choice);
        expect(raw.length).toBeLessThanOrEqual(OPTION_PICK_COMBO_CAP);
        expect(choiceCandidates(state, choice).length).toBeLessThanOrEqual(
            CHOICE_TOP_K
        );
    });

    it("a single-pick option-pick is UNCHANGED: one candidate per option", () => {
        // The regression risk of the cardinality fix — every modal spell and
        // every as-enters `body`/`mode`/`payLife` is `count: 1`.
        const id = registerSpellScript("test-2467-single-pick-unchanged", [
            {
                op: "optionChoice",
                prompt: "Choose one.",
                modes: [
                    {
                        id: "gain",
                        label: "You gain 5 life",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 5 },
                        ],
                    },
                    {
                        id: "kill",
                        label: "Target opponent loses 5 life",
                        effects: [
                            { op: "loseLife", player: "opponent", amount: 5 },
                        ],
                    },
                ],
            },
        ]);
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
        pushSpell(state, id, "p1");
        resolveTopOfStack(state);
        const raw = CHOICE_CANDIDATE_GENERATORS["option-pick"]!(
            state,
            state.pendingChoices![0]
        );
        expect(raw.map((c) => c.key)).toEqual([
            "option-pick:gain",
            "option-pick:kill",
        ]);
        for (const c of raw) {
            expect(
                (c.move as Extract<Move, { kind: "resolution-choice" }>)
                    .cardInstanceIds
            ).toHaveLength(1);
        }
    });
});
