// The lowering sweep's own tests, plus the opt-in RUNNER (issue #3461).
//
// Two roles, the `harness.bot.test.ts` shape:
//
//  1. always-on unit tests — the message classifier, the allowlist-derived
//     residue, and DETERMINISM, which is the sweep's whole contract: a number
//     that moves between two runs of the same seeds orders nothing;
//  2. opt-in runner gated by `LOWERING_SWEEP`, invoked via
//     `bun run lowering-sweep`. Not a gate, holds no gate mutex, and
//     `test:bot` collects and skips it.

import { describe, it, expect } from "vitest";
import { makePlayer, makeState } from "@convex/cards/__tests__/setup.helper";
import {
    GAME_STATE_ALLOWLIST,
    PLAYER_STATE_ALLOWLIST,
} from "@convex/gre/scenarioBuilder";
import {
    classifyStackObject,
    droppedMessageClass,
    fieldFamily,
    formatLoweringReport,
    isTriggerBlocker,
    LoweringSweepTally,
    mergeLoweringReports,
    observeDecision,
    refusalCauses,
    roundRobinPairings,
    runLoweringSweep,
    STACK_ENTRY_KEY_FAMILY,
    type DecisionObservation,
    type LoweringSweepConfig,
    type LoweringSweepReport,
} from "./loweringSweep";
import { VERDICT_REFUSAL_KINDS } from "@convex/gre/ai/verdicts/lowering";
import {
    CARD_STATE_DISPOSITIONS,
    GAME_STATE_DISPOSITIONS,
    PLAYER_STATE_DISPOSITIONS,
} from "@convex/gre/loweringDispositions";
import { makeInstance } from "@convex/cards/__tests__/setup.helper";
import { buildBladeState } from "@convex/gre/ai/blade/runner";
import type { StackItem } from "@convex/gre";
import { deckIdToPlayerInput, modernPresetIds } from "./decks";

describe("lowering sweep: dropped-message classes (issue #3461)", () => {
    it("collapses the interpolations two decisions differ by", () => {
        // The same message class, from two different boards: a different item
        // count, a different quoted phase, a different card name. Ranking the
        // raw text would file these as four separate causes.
        expect(
            droppedMessageClass(
                `stack: 3 item(s) — the spell/ability stack isn't spec-expressible (see the blade suite's "setup" steps for a response-window position instead)`
            )
        ).toBe(
            droppedMessageClass(
                `stack: 1 item(s) — the spell/ability stack isn't spec-expressible (see the blade suite's "setup" steps for a response-window position instead)`
            )
        );
        expect(
            droppedMessageClass(
                `Grizzly Bears (me): live-only state not captured (grantedUntilEot)`
            )
        ).toBe(
            droppedMessageClass(
                `Llanowar Elves (opp, graveyard): live-only state not captured (grantedUntilEot)`
            )
        );
        // CR 611.2a (issue #3488) — two boards whose registry entry differs
        // only by which permanents it names, and by how many.
        expect(
            droppedMessageClass(
                `continuousEffects: layer 4 type-change, duration expiry, on Grizzly Bears (me) — its type-change payload names an object the rebuild has no id for; not lowered`
            )
        ).toBe(
            droppedMessageClass(
                `continuousEffects: layer 4 type-change, duration expiry, on Shivan Dragon (opp), Llanowar Elves (opp) — its type-change payload names an object the rebuild has no id for; not lowered`
            )
        );
        // …and stays DISTINCT from the same entry refused for another reason:
        // the clause after the dash is the classification.
        expect(
            droppedMessageClass(
                `continuousEffects: layer 4 type-change, duration expiry, on Grizzly Bears (me) — its type-change payload names an object the rebuild has no id for; not lowered`
            )
        ).not.toBe(
            droppedMessageClass(
                `continuousEffects: layer 4 type-change, duration expiry, on Grizzly Bears (me) — it affects a permanent in no zone this lowering captures, which no name could reach; not lowered`
            )
        );
        expect(
            droppedMessageClass(
                `me's mana pool: 2R 1G — not lowered (mana pool isn't spec-expressible)`
            )
        ).toBe(
            droppedMessageClass(
                `opp's mana pool: 1U — not lowered (mana pool isn't spec-expressible)`
            )
        );
    });

    it("masks a comma-separated list of card labels, so one cause is one row (CR 708.2)", () => {
        // The face-down-host refusal names every Equipment it lost: one cause,
        // whichever Equipment and however many — a card name with its own
        // comma included.
        const one = droppedMessageClass(
            `Bonesplitter (me) is attached to a face-down permanent the scenario spec cannot reference (CR 708.2), so the rebuilt board would lose the attachment`
        );
        expect(
            droppedMessageClass(
                `Short Sword (opp), Ashiok, Dream Render (opp), Bonesplitter (opp) is attached to a face-down permanent the scenario spec cannot reference (CR 708.2), so the rebuilt board would lose the attachment`
            )
        ).toBe(one);
        expect(one).not.toContain("Bonesplitter");
        // A sentence that opens in lower case is not a card label.
        expect(
            droppedMessageClass(
                `hidden identity: a face-down permanent (me) — this state carries only the face-down sentinel`
            )
        ).toContain("a face-down permanent");
    });

    it("keeps genuinely different causes apart", () => {
        // Masking must not be so aggressive that two distinct gaps merge —
        // a ranked table whose top row is "everything" orders nothing either.
        const classes = new Set(
            [
                `pendingCast: a spell payment is mid-flight — not lowered`,
                `pendingTarget: a target selection is mid-flight — not lowered`,
                `emblems: 2 emblem(s) whose key the emblem registry does not know (CR 114.1) — not lowered`,
                `madnessCastWindow: an open Madness cast window — not lowered`,
            ].map(droppedMessageClass)
        );
        expect(classes.size).toBe(4);
    });

    it("masks an engine constant but not an English word", () => {
        const phase = droppedMessageClass(
            `phase "DECLARE_BLOCKERS": buildStateFromScenario only re-seeds "combat" for phase "DECLARE_ATTACKERS" — loading this spec lands on DECLARE_BLOCKERS with NO combat object; use a blade "setup" step instead`
        );
        expect(phase).not.toContain("DECLARE_BLOCKERS");
        expect(phase).toContain("<CONST>");
        // `NO` and `spec` are not constants; the sentence must stay readable.
        expect(phase).toContain("with NO combat object");
    });
});

describe("lowering sweep: residue is derived, not copied (issue #3461)", () => {
    it("reports a GameState field no allowlist covers, without editing the sweep", () => {
        // The acceptance criterion in prose: a field added to `GameState`
        // tomorrow must appear here on its own. Simulated by adding one now.
        const state = makeState({
            players: [makePlayer("A"), makePlayer("B")],
            activePlayerId: "A",
            priorityPlayerId: "A",
        });
        expect(GAME_STATE_ALLOWLIST.has("someFutureField")).toBe(false);
        (state as unknown as Record<string, unknown>).someFutureField = {
            live: true,
        };

        const observation = observeDecision(state, "A", "Pass priority");
        expect(observation.residue.game).toContain("someFutureField");
        // …and an allowlisted field is NOT residue, or every decision would
        // report the whole state and the table would say nothing.
        expect(PLAYER_STATE_ALLOWLIST.has("life")).toBe(true);
        expect(observation.residue.player).not.toContain("life");
    });
});

describe("lowering sweep: stack composition (issue #3456)", () => {
    // Any real card id — the classifier reads the STACK-ITEM markers, never
    // the definition, so which card is on the stack is irrelevant to it.
    const CARD = "55fe6449-1f23-43dc-adee-d144cd505b5c";
    const item = (overrides: Partial<StackItem>): StackItem =>
        ({
            ...makeInstance(CARD, { controllerId: "p1", zone: "stack" }),
            castById: "p1",
            ...overrides,
        }) as StackItem;

    it("names the seam that could rebuild each object, not the CR type", () => {
        // The four shapes the triage of issue #3456 has to tell apart: only
        // the first is replayable by a blade `cast` step, and only the third
        // needs `activateAbilityOnState` (which the browser cannot import,
        // ADR 0074).
        expect(classifyStackObject(item({}), "p1")).toBe("spell (own)");
        expect(
            classifyStackObject(
                item({ triggeredAbilityId: "t1", triggerSourceId: "src" }),
                "p1"
            )
        ).toBe("triggered ability (own)");
        expect(classifyStackObject(item({ abilityId: "a1" }), "p1")).toBe(
            "activated ability (own)"
        );
        expect(
            classifyStackObject(item({ castFromZone: "graveyard" }), "p1")
        ).toBe("spell (cast from a graveyard) (own)");
    });

    it("reads the narrowest marker first, and the side off the controller", () => {
        // The engine's OWN shapes, not invented ones: `pushReflexiveTrigger`
        // (`gre/state.ts`) builds a reflexive trigger AS an inline delayed one,
        // so it carries `delayedTriggerId` too and only its own flag separates
        // them. Read `delayedTriggerId` first and every Madness / Warp cast
        // window files as a delayed trigger.
        expect(
            classifyStackObject(
                item({
                    delayedTriggerId: "inline",
                    delayedEffects: [],
                    reflexiveTrigger: true,
                }),
                "p1"
            )
        ).toBe("reflexive trigger (own)");
        expect(
            classifyStackObject(item({ delayedTriggerId: "d1" }), "p1")
        ).toBe("delayed trigger (own)");
        // A copy (CR 707.10) QUALIFIES the kind — it is still a spell for
        // every rebuild purpose, and it is the one object no `cast` step can
        // produce.
        expect(classifyStackObject(item({ isCopy: true }), "p1")).toBe(
            "copy of a spell (own)"
        );
        // The side is relative to the DECIDING seat, which is what makes
        // "responding to the opponent" countable.
        expect(classifyStackObject(item({}), "p2")).toBe("spell (opponent's)");
    });

    it("reports a cast-commit snapshot no card allowlist covers, without editing the sweep", () => {
        // Same acceptance criterion as the residue table one field over: a
        // snapshot added to `StackItem` tomorrow must appear on its own, or
        // the payload table under-states what a declarative `stack:` field
        // would owe. Simulated by adding one now.
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            stack: [item({ chosenX: 3 })],
        });
        (
            state.stack[0] as unknown as Record<string, unknown>
        ).someFutureSnapshot = { paid: true };

        const observation = observeDecision(state, "p1", "Pass priority");
        expect(observation.stack).toContain("spell (own)");
        expect(observation.stack).toContain("depth: 1 object(s)");
        expect(observation.stackPayload).toContain("chosenX");
        expect(observation.stackPayload).toContain("someFutureSnapshot");
        // …and a key the spec DOES express for a card is not payload, or the
        // table would claim a declarative field owes the whole instance.
        expect(observation.stackPayload).not.toContain("isTapped");
    });

    it("counts what withheld the declared stack by FIELD, and the trigger share (issue #3514)", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            stack: [
                item({
                    triggeredAbilityId: "t1",
                    triggerSourceId: "src",
                    triggerEvent: { type: "CAST" },
                } as unknown as Partial<StackItem>),
            ],
        });
        const observation = observeDecision(state, "p1", "Pass priority");
        // Since issue #3516 a trigger is DECLARABLE, so what blocks this
        // hand-built one is the two things about it no spec could carry: a
        // source id naming no permanent on any battlefield, and a `"CAST"`
        // payload that is not a `GameEvent` member at all. Both still count
        // as trigger blockers, which is what the share below measures.
        expect(observation.stackBlockers).toContain(
            "trigger-source-not-on-battlefield"
        );
        expect(observation.stackBlockers).toContain("triggerEvent:type");
        expect(observation.stackBlockers.some(isTriggerBlocker)).toBe(true);
        // A field the spec DOES declare never blocks.
        expect(observation.stackBlockers).not.toContain("castById");

        const tally = new LoweringSweepTally();
        tally.add(observation);
        tally.add({ ...observation, stackBlockers: ["isCopy"] });
        const report = tally.report({
            pairings: [{ deckA: "a", deckB: "b" }],
            gamesPerPairing: 0,
            seed: 1,
            iterations: 1,
        });
        expect(report.stackTriggerBlocked).toBe(1);
        expect(report.stackBlockers).toContainEqual({
            label: "triggerEvent:type",
            decisions: 1,
        });
        expect(report.stackBlockers).toContainEqual({
            label: "isCopy",
            decisions: 1,
        });
        expect(formatLoweringReport(report)).toContain("STACK BLOCKERS");
    });

    /** Issue #9868 — a died trigger whose script reads no `$event` field,
     *  fired by a TOKEN's death (CR 111.7): the dead creature is in no zone,
     *  and that no longer withholds the stack, so the sweep counts no trigger
     *  blocker on the decision. Engine-built, never a hand-written item: the
     *  ability is looked up from the card the trigger was sourced from. */
    it("counts no blocker for an unread event field the spec cannot name (issue #9868)", () => {
        const state = buildBladeState({
            label: "lowering sweep: unread token-death event",
            spec: {
                cards: [
                    { name: "Soul Net", owner: "me" },
                    { name: "Mountain", owner: "me", count: 3 },
                    { name: "Earthquake", owner: "me", zone: "hand" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    { name: "Goblin", owner: "opp", token: true },
                    { name: "Mountain", owner: "opp" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 1,
                libraryCount: 20,
            },
            setup: [
                { kind: "cast", card: "Earthquake", by: "me", x: 1 },
                { kind: "resolve-top" },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        expect(state.stack).toHaveLength(1);
        const observation = observeDecision(
            state,
            state.players[0].id,
            "Pass priority"
        );
        expect(observation.stackBlockers).toEqual([]);
        expect(observation.refusal).not.toBe("stack-not-lowerable");
    });

    it("says nothing at all on a quiet board", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const observation = observeDecision(state, "p1", "Pass priority");
        expect(observation.stack).toBeNull();
        expect(observation.stackPayload).toEqual([]);
        expect(observation.stackBlockers).toEqual([]);
    });
});

describe("lowering sweep: every refusal kind has a counter (issue #3514)", () => {
    it("reports a NUMBER for every kind, including the two new stack kinds", () => {
        // A kind with no seeded counter turns its cell into `NaN` the first
        // time it fires (PR review, issue #3461) — so every kind fires once.
        const quiet: DecisionObservation = {
            refusal: null,
            refusalCauses: [],
            droppedClasses: [],
            residue: { card: [], player: [], game: [] },
            stack: null,
            stackPayload: [],
            stackBlockers: [],
        };
        const tally = new LoweringSweepTally();
        for (const kind of VERDICT_REFUSAL_KINDS) {
            tally.add({ ...quiet, refusal: kind });
        }
        const report = tally.report({
            pairings: [{ deckA: "a", deckB: "b" }],
            gamesPerPairing: 0,
            seed: 1,
            iterations: 1,
        });
        expect(VERDICT_REFUSAL_KINDS).toContain("stack-not-lowerable");
        expect(VERDICT_REFUSAL_KINDS).toContain("stack-rebuild-mismatch");
        expect(VERDICT_REFUSAL_KINDS).not.toContain(
            "stack-not-journalled" as never
        );
        for (const kind of VERDICT_REFUSAL_KINDS) {
            expect(report.refusals[kind]).toBe(1);
        }
    });
});

describe("lowering sweep: modern round-robin (issue #11511)", () => {
    it("seats every modern preset by its slug, whole", () => {
        const ids = modernPresetIds();
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) {
            const seat = deckIdToPlayerInput(id, 0, "A");
            expect(seat.deck.id).toBe(id);
            expect(seat.deck.format).toBe("modern");
            // 60, or Eldrazi Tron's legal 61: a list that lost a card to the
            // name resolution would be seated short, never refused.
            expect(seat.deck.cards.length).toBeGreaterThanOrEqual(60);
        }
        expect(() => deckIdToPlayerInput("no-such-deck", 0, "A")).toThrow(
            /Unknown deck "no-such-deck"/
        );
    });

    it("pairs every unordered pair once, no mirror", () => {
        const pairings = roundRobinPairings(modernPresetIds());
        const n = modernPresetIds().length;
        expect(pairings).toHaveLength((n * (n - 1)) / 2);
        const keys = new Set(
            pairings.map((p) => [p.deckA, p.deckB].sort().join("|"))
        );
        expect(keys.size).toBe(pairings.length);
        expect(pairings.some((p) => p.deckA === p.deckB)).toBe(false);
        expect(roundRobinPairings(["a", "b", "c"])).toEqual([
            { deckA: "a", deckB: "b" },
            { deckA: "a", deckB: "c" },
            { deckA: "b", deckB: "c" },
        ]);
        expect(() => roundRobinPairings(["a", "a"])).toThrow(/twice/);
    });

    it("names the fields behind state-not-captured, by scope", () => {
        const causes = refusalCauses(
            {
                ok: false,
                kind: "state-not-captured",
                error: "this position carries state the scenario spec cannot express — …",
                dropped: [],
            },
            [
                { where: "game state", field: "preventionEffects" },
                { where: "opp", field: "grantedAbilities" },
                { where: "Grizzly Bears (me)", field: "regenerationShields" },
                { where: "Llanowar Elves (opp)", field: "regenerationShields" },
            ]
        );
        expect(causes).toEqual([
            "preventionEffects (game)",
            "grantedAbilities (player)",
            "regenerationShields (card)",
        ]);
    });

    it("classes a different decision by the verb it lost, not the card", () => {
        const differs = (difference: string) =>
            refusalCauses(
                {
                    ok: false,
                    kind: "different-decision",
                    error: `the rebuilt position offers a different decision (${difference}) — this one cannot be captured as a scenario`,
                    dropped: [],
                },
                []
            );
        const boltLost = differs(
            `the Bot had "cast Lightning Bolt → Grizzly Bears" and the rebuild does not`
        );
        expect(boltLost).toEqual(
            differs(`the Bot had "cast Counterspell" and the rebuild does not`)
        );
        expect(boltLost).not.toEqual(
            differs(
                `the Bot had "activate Mishra's Factory" and the rebuild does not`
            )
        );
        expect(boltLost[0]).toContain("<cast …>");
    });

    it("counts a stack refusal by blocker field and a combat refusal by note class", () => {
        expect(
            refusalCauses(
                {
                    ok: false,
                    kind: "stack-not-lowerable",
                    error: "the stack could not be declared in the scenario — …",
                    dropped: [],
                    blockers: [
                        { item: "opp Impulse spell", field: "isCopy" },
                        { item: "me Shock spell", field: "isCopy" },
                    ],
                },
                []
            )
        ).toEqual(["isCopy"]);
        expect(
            refusalCauses(
                {
                    ok: false,
                    kind: "combat-not-captured",
                    error: "this decision's combat did not survive the lowering (1 fact(s)) — …",
                    dropped: [
                        "combat: 2 attacker(s) — not lowered",
                        "stack: 1 item(s) — unrelated",
                    ],
                },
                []
            )
        ).toEqual(["combat: N attacker(…) — not lowered"]);
    });

    it("ranks field families, every field under one", () => {
        const tally = new LoweringSweepTally();
        const refused = (fields: string[]): DecisionObservation => ({
            refusal: "state-not-captured",
            refusalCauses: fields,
            droppedClasses: [],
            residue: { card: [], player: [], game: [] },
            stack: null,
            stackPayload: [],
            stackBlockers: [],
        });
        tally.add(
            refused(["preventionEffects (game)", "regenerationShields (card)"])
        );
        tally.add(refused(["delayedTriggers (game)"]));
        tally.add(refused(["preventionEffects (game)"]));
        const report = tally.report({
            pairings: [{ deckA: "a", deckB: "b" }],
            gamesPerPairing: 0,
            seed: 1,
            iterations: 1,
        });
        const prevention = fieldFamily("preventionEffects");
        expect(fieldFamily("regenerationShields")).toBe(prevention);
        // Two fields of one family on one decision count that decision once.
        expect(report.notCapturedFamilies[0]).toEqual({
            label: prevention,
            decisions: 2,
            fields: [
                { label: "preventionEffects (game)", decisions: 2 },
                { label: "regenerationShields (card)", decisions: 1 },
            ],
        });
        expect(report.notCapturedFamilies[1].label).toBe(
            fieldFamily("delayedTriggers")
        );
        expect(report.refusalCauses["state-not-captured"]).toHaveLength(3);
        expect(formatLoweringReport(report)).toContain("STATE NOT CAPTURED");
    });

    it("files every inexpressible field the tables declare under a named family", () => {
        // A field no rule reaches ranks under "other": allowed, but today's
        // tables should not need it, or the family table reads as one row.
        const inexpressible = [
            GAME_STATE_DISPOSITIONS,
            PLAYER_STATE_DISPOSITIONS,
            CARD_STATE_DISPOSITIONS,
        ].flatMap((table) =>
            Object.entries(table)
                .filter(([, d]) => d.kind === "inexpressible")
                .map(([field]) => field)
        );
        expect(inexpressible.length).toBeGreaterThan(0);
        expect(inexpressible.filter((f) => fieldFamily(f) === "other")).toEqual(
            []
        );
    });

    it("files a stack-entry key left off the stack under its own family, never `other` (CR 400.7)", () => {
        // `castById`, `targets`, `chosenX`, `notedManaSpent` are `StackItem`
        // keys no state type declares: a card off the stack that still holds
        // one ranks here, read off the tables rather than a name list.
        for (const key of [
            "castById",
            "targets",
            "chosenX",
            "notedManaSpent",
        ]) {
            expect(fieldFamily(key)).toBe(STACK_ENTRY_KEY_FAMILY);
        }
        // A declared field keeps its mechanic family, even one whose name a
        // stack key resembles.
        expect(fieldFamily("chosenXOnCast")).not.toBe(STACK_ENTRY_KEY_FAMILY);
        expect(fieldFamily("castSpellInGraveyard")).not.toBe(
            STACK_ENTRY_KEY_FAMILY
        );
    });
});

describe("lowering sweep: determinism (issue #3461)", () => {
    it("prints the same table for the same seeds, over a round-robin (issue #11511)", () => {
        // Three decks, one a modern preset seated by slug: three pairings, so
        // the per-pairing rows and the cause tables are inside the equality.
        const config: LoweringSweepConfig = {
            pairings: roundRobinPairings(modernPresetIds().slice(0, 3)),
            gamesPerPairing: 1,
            seed: 4242,
            iterations: 4,
        };
        // The second run is SHARDED — two slices, merged — so the one equality
        // proves both that the seeds fix the table and that a parallel run
        // adds back up to it.
        const first = runLoweringSweep(config);
        const second = mergeLoweringReports([
            runLoweringSweep(config, { index: 1, count: 2 }),
            runLoweringSweep(config, { index: 0, count: 2 }),
        ]);
        expect(formatLoweringReport(second)).toBe(formatLoweringReport(first));
        // A sweep that observed nothing would pass the equality above while
        // measuring nothing at all.
        expect(first.pairings.map((p) => p.games)).toEqual(
            config.pairings.map(() => 1)
        );
        expect(first.pairings.every((p) => p.decisions > 0)).toBe(true);
        expect(first.decisions).toBeGreaterThan(0);
        expect(first.judgeable + sumRefusals(first.refusals)).toBe(
            first.decisions
        );
    }, 600_000);
});

function sumRefusals(refusals: Record<string, number>): number {
    return Object.values(refusals).reduce((total, n) => total + n, 0);
}

// `process` isn't in the browser-typed src tsconfig; read env off globalThis.
const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};
const RUN = ENV.LOWERING_SWEEP === "1";

describe.runIf(RUN)("lowering sweep (runner)", () => {
    it("sweeps N deterministic games and prints the ranked table", async () => {
        // The src tsconfig is browser-typed, hence the non-literal dynamic
        // import — it defeats TS module resolution the way the globalThis ENV
        // read above does, and resolves fine at runtime.
        const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
            readFileSync: (p: string, e: "utf8") => string;
            writeFileSync: (p: string, d: string) => void;
            mkdirSync: (p: string, o: { recursive: boolean }) => void;
        };
        const write = (path: string, data: string) => {
            const dir = path.slice(0, path.lastIndexOf("/"));
            if (dir) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path, data);
            console.log(`lowering sweep → ${path}`);
        };
        // The table is the deliverable, and vitest's reporter does not reliably
        // surface a multi-line console log from a `bot-dom` test (the same
        // reason `decisionCorpus.bot.test.ts` writes a file): default to one,
        // next to the repo, and say where it went.
        const outPath =
            ENV.LOWERING_SWEEP_OUT ?? "ladder-runs/lowering-sweep.txt";

        // MERGE mode: `LOWERING_SWEEP_MERGE` names the shard files (comma
        // list) a parallel run wrote; their sum is the whole run's table, and
        // its wall time is the slowest shard's.
        const merge = ENV.LOWERING_SWEEP_MERGE;
        if (merge) {
            const shards = merge.split(",").map(
                (path) =>
                    JSON.parse(fs.readFileSync(path.trim(), "utf8")) as {
                        report: LoweringSweepReport;
                        wallSeconds: number;
                    }
            );
            const report = mergeLoweringReports(shards.map((s) => s.report));
            const wall = Math.max(...shards.map((s) => s.wallSeconds));
            write(
                outPath,
                `${formatLoweringReport(report)}\nwall time: ${wall} s (${shards.length} shard(s) in parallel)\n`
            );
            expect(report.decisions).toBeGreaterThan(0);
            return;
        }

        // `LOWERING_SWEEP_ROUND_ROBIN=modern` plays every unordered pairing of
        // the modern presets; a comma list plays every pairing of those ids;
        // unset, the one DECK_A / DECK_B matchup.
        const roundRobin = ENV.LOWERING_SWEEP_ROUND_ROBIN;
        const config: LoweringSweepConfig = {
            pairings: roundRobin
                ? roundRobinPairings(
                      roundRobin === "modern"
                          ? modernPresetIds()
                          : roundRobin.split(",").map((id) => id.trim())
                  )
                : [
                      {
                          deckA: ENV.LOWERING_SWEEP_DECK_A ?? "mono-red-burn",
                          deckB:
                              ENV.LOWERING_SWEEP_DECK_B ?? "channel-fireball",
                      },
                  ],
            gamesPerPairing: Number(ENV.LOWERING_SWEEP_GAMES ?? "6"),
            seed: Number(ENV.LOWERING_SWEEP_SEED ?? "1"),
            iterations: Number(ENV.LOWERING_SWEEP_ITER ?? "60"),
        };
        // `LOWERING_SWEEP_SHARD=i/n` plays pairing p only when p % n === i and
        // writes the REPORT (JSON) instead of the table, for MERGE mode.
        const shardSpec = ENV.LOWERING_SWEEP_SHARD;
        const [index, count] = (shardSpec ?? "0/1").split("/").map(Number);
        // Wall time is REPORTED beside the table, never inside it: the table is
        // the deterministic part, and the clock never steers the run (the
        // budget is `iterations`).
        const started = Date.now();
        const report = runLoweringSweep(config, { index, count });
        const wallSeconds = Math.round((Date.now() - started) / 1000);
        if (shardSpec) {
            write(outPath, JSON.stringify({ report, wallSeconds }) + "\n");
        } else {
            write(
                outPath,
                `${formatLoweringReport(report)}\nwall time: ${wallSeconds} s\n`
            );
        }
        expect(report.games).toBeGreaterThanOrEqual(0);
    }, 86_400_000);
});
