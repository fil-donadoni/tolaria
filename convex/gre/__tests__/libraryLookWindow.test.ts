// A look window that SPANS Ops + a ceiling read off an EFFECT-time sacrifice
// (issue #11071) — the permanent test of three generalizations:
//
//  - `libraryLook { action: "look", count, bind }` (CR 701.20e): the owner looks
//    at the top N privately, and the window outlives the look as a picks
//    binding;
//  - `moveZone { cards, from: "library", to: "library-bottom-random" }`
//    (CR 401.4): "put the rest on the bottom of your library in a random
//    order" over that window;
//  - `{ sacrificed: { of: { ref }, read, plus } }` (CR 608.2h): the
//    last-known mana value of a creature a `sacrifice` Op took DURING
//    resolution, with a fixed offset, as a `manaValueAtMost` ceiling.
//
// Driven through the real entry points (`resolveTopOfStack`,
// `applyPendingChoiceSubmit`) with Birthing Ritual's Oracle sequence as the
// script: look at seven, THEN may sacrifice (informed by the look), THEN may
// put a creature card with MV ≤ 1 + the victim's MV from among those cards,
// THEN the rest to the bottom at random. The wire assertions read the look
// back through `projectPublicState`.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";

const FOREST = getCardByName("Forest").id;
const ELVES = getCardByName("Llanowar Elves").id; // MV 1
const BEARS = getCardByName("Grizzly Bears").id; // MV 2
const OGRE = getCardByName("Gray Ogre").id; // MV 3
const GIANT = getCardByName("Hill Giant").id; // MV 4

/** Birthing Ritual's resolution, Oracle clause by clause. */
const SCRIPT: EffectOp[] = [
    // "look at the top seven cards of your library."
    {
        op: "libraryLook",
        action: "look",
        player: "controller",
        count: 7,
        bind: "$window",
    },
    // "Then you may sacrifice a creature."
    {
        op: "choice",
        kind: "sacrifice-permanents",
        player: "controller",
        zone: "battlefield",
        filter: { type: "Creature" },
        count: { min: 0, max: 1 },
        prompt: "You may sacrifice a creature.",
        bind: "$sacPick",
    },
    { op: "sacrifice", permanents: { ref: "$sacPick" }, bind: "$sac" },
    // "If you do, you may put a creature card with mana value X or less from
    // among those cards onto the battlefield, where X is 1 plus the
    // sacrificed creature's mana value."
    {
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: "$window" }],
        filter: {
            type: "Creature",
            manaValueAtMost: {
                sacrificed: { of: { ref: "$sac" }, read: "manaValue", plus: 1 },
            },
        },
        count: { min: 0, max: 1 },
        prompt: "You may put a creature card onto the battlefield.",
        bind: "$put",
    },
    {
        op: "moveZone",
        cards: { ref: "$put" },
        player: "controller",
        from: "library",
        to: "battlefield",
    },
    // "Put the rest on the bottom of your library in a random order."
    {
        op: "moveZone",
        cards: { ref: "$window" },
        player: "controller",
        from: "library",
        to: "library-bottom-random",
    },
];

function spellDef(effects: EffectOp[]): CardDefinition {
    return {
        id: "test-library-look-window",
        name: "Look Window Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects,
    } as CardDefinition;
}

/** p1's library, top to bottom: the seven-card window is lib0..lib6 (Ogre
 *  MV 3, Giant MV 4, Elves MV 1, four Forests); lib7..lib9 sit BELOW it and
 *  include a Bears that must never be offered. p1 controls a Bears (MV 2)
 *  to sacrifice. */
const LIBRARY = [
    OGRE,
    GIANT,
    ELVES,
    FOREST,
    FOREST,
    FOREST,
    FOREST,
    BEARS,
    FOREST,
    FOREST,
];

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                library: LIBRARY.map((cardId, i) =>
                    makeInstance(cardId, {
                        id: `lib${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
                battlefield: [
                    makeInstance(BEARS, {
                        id: "victim",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const head = (state: GameState) => (state.pendingChoices ?? [])[0];

function answer(state: GameState, ids: string[]): void {
    const h = head(state);
    applyPendingChoiceSubmit(state, {
        playerId: h.playerId,
        stackItemId: h.stackItemId,
        step: h.step,
        choiceId: h.choiceId,
        cardInstanceIds: ids,
    });
}

const p1 = (state: GameState) => state.players.find((p) => p.id === "p1")!;
const WINDOW = ["lib0", "lib1", "lib2", "lib3", "lib4", "lib5", "lib6"];

/** Runs `fn` with the probe registered for the WHOLE resolution: a resumed
 *  pass re-reads the definition's script after each submit. */
function withProbe(fn: (state: GameState) => void, effects = SCRIPT): void {
    const def = spellDef(effects);
    withTemporaryDefinition(def, () => {
        const state = board();
        pushSpell(state, def.id, "p1", []);
        resolveTopOfStack(state);
        fn(state);
    });
}

describe("libraryLook { action: 'look' } — a window that spans Ops (CR 701.20e)", () => {
    it("validates: the window feeds a choose-library-card pick and a library-bottom-random move", () => {
        expect(validateEffectScript(spellDef(SCRIPT))).toEqual([]);
    });

    it("the look happens BEFORE the sacrifice decision: the pending sacrifice sees a known window", () => {
        withProbe((state) => {
            const sac = head(state);
            expect(sac.kind).toBe("sacrifice-permanents");
            expect(sac.playerId).toBe("p1");
            // ADR 0026 — a LOOK: the owner alone knows the seven.
            for (const card of p1(state).library.slice(0, 7)) {
                expect(card.knownTo ?? []).toEqual(["p1"]);
            }
            expect(p1(state).library[7].knownTo ?? []).toEqual([]);
        });
    });

    it("WIRE: the looker's projection carries the seven face-up, the opponent's carries none", () => {
        withProbe((state) => {
            const own = projectPublicState(state, 1, "p1").players.find(
                (p) => p.id === "p1"
            )!;
            expect(own.library.count).toBe(10);
            expect(
                (own.library.known ?? []).map((k) => [k.index, k.card.id])
            ).toEqual(WINDOW.map((id, i) => [i, id]));
            const foreign = projectPublicState(state, 1, "p2").players.find(
                (p) => p.id === "p1"
            )!;
            expect(foreign.library.count).toBe(10);
            expect(foreign.library.known ?? []).toEqual([]);
        });
    });

    it("a sacrificed MV-2 creature opens a ceiling of 3 over the WINDOW only (CR 608.2h)", () => {
        withProbe((state) => {
            answer(state, ["victim"]);
            const put = head(state);
            expect(put.kind).toBe("choose-library-card");
            expect(put.playerId).toBe("p1");
            // Ogre (3) and Elves (1) qualify; Giant (4) is over the ceiling,
            // the Forests are not creatures, and the Bears BELOW the window
            // (lib7) is not "among those cards".
            expect([...(put.candidateIds ?? [])].sort()).toEqual([
                "lib0",
                "lib2",
            ]);
        });
    });

    it("puts the pick onto the battlefield and bottoms the other six at random, below the untouched cards", () => {
        withProbe((state) => {
            answer(state, ["victim"]);
            answer(state, ["lib0"]);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const player = p1(state);
            expect(player.battlefield.map((c) => c.id)).toEqual(["lib0"]);
            expect(player.graveyard.map((c) => c.id)).toContain("victim");
            const library = player.library.map((c) => c.id);
            // The three cards that were never looked at are now on top, in
            // their original order; the six-card rest sits beneath them.
            expect(library.slice(0, 3)).toEqual(["lib7", "lib8", "lib9"]);
            expect([...library.slice(3)].sort()).toEqual(
                WINDOW.filter((id) => id !== "lib0").sort()
            );
            // The random order is unwitnessed: knowledge of the rest clears.
            for (const card of player.library) {
                expect(card.knownTo ?? []).toEqual([]);
            }
        });
    });

    it("declining the PUT (the live Bot's min-0 answer) still finishes the resolution and bottoms all seven", () => {
        withProbe((state) => {
            answer(state, ["victim"]);
            expect(head(state).kind).toBe("choose-library-card");
            answer(state, []);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const player = p1(state);
            expect(player.battlefield).toHaveLength(0);
            const library = player.library.map((c) => c.id);
            expect(library.slice(0, 3)).toEqual(["lib7", "lib8", "lib9"]);
            expect([...library.slice(3)].sort()).toEqual([...WINDOW].sort());
        });
    });

    it("declining the sacrifice raises no put (the ceiling fails closed) and bottoms all seven", () => {
        withProbe((state) => {
            answer(state, []);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const player = p1(state);
            expect(player.battlefield.map((c) => c.id)).toEqual(["victim"]);
            const library = player.library.map((c) => c.id);
            expect(library.slice(0, 3)).toEqual(["lib7", "lib8", "lib9"]);
            expect([...library.slice(3)].sort()).toEqual([...WINDOW].sort());
        });
    });

    it("a library shorter than the count looks at what exists (CR 609.3)", () => {
        const def = spellDef(SCRIPT);
        withTemporaryDefinition(def, () => {
            const state = board();
            p1(state).library.splice(3);
            pushSpell(state, def.id, "p1", []);
            resolveTopOfStack(state);
            expect(p1(state).library.map((c) => c.knownTo ?? [])).toEqual([
                ["p1"],
                ["p1"],
                ["p1"],
            ]);
        });
    });
});

describe("validator — the look window's fences", () => {
    const at = (effects: EffectOp[]) =>
        validateEffectScript(spellDef(effects)).join("\n");

    it("a FOREIGN chooser may not pick from a window only the owner looked at", () => {
        const foreign = SCRIPT.map((op) =>
            op.op === "choice" && op.kind === "choose-library-card"
                ? {
                      ...op,
                      player: "opponent" as const,
                      zoneOwnerId: "controller" as const,
                  }
                : op
        );
        expect(at(foreign)).toMatch(/only its library's owner LOOKED at/);
    });

    it("an unrevealed, unlooked picks binding is still refused", () => {
        const noLook = SCRIPT.slice(1).map((op) => op);
        noLook.unshift({
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            count: 1,
            prompt: "Search.",
            bind: "$window",
        });
        expect(at(noLook)).toMatch(/was never revealed/);
    });

    it("look needs a count; shuffle refuses count and bind", () => {
        expect(
            at([
                {
                    op: "libraryLook",
                    action: "look",
                    player: "controller",
                } as EffectOp,
            ])
        ).toMatch(/needs a "count"/);
        expect(
            at([
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                    count: 3,
                    bind: "$w",
                } as EffectOp,
            ])
        ).toMatch(/"count" is valid only with action: "look"/);
    });

    it("library-bottom-random is the cards shape from the library only", () => {
        const fromHand = SCRIPT.map((op, i) =>
            i === SCRIPT.length - 1 ? ({ ...op, from: "hand" } as EffectOp) : op
        );
        expect(at(fromHand)).toMatch(/requires from: "library"/);
        expect(
            at([
                {
                    op: "moveZone",
                    player: "controller",
                    from: "hand",
                    to: "library-bottom-random",
                } as EffectOp,
            ])
        ).toMatch(/only valid with "cards"/);
    });

    it("sacrificed.of must name a binding a preceding Op declared", () => {
        const undeclared = SCRIPT.map((op) =>
            op.op === "sacrifice"
                ? ({
                      op: "sacrifice",
                      permanents: { ref: "$sacPick" },
                  } as EffectOp)
                : op
        );
        expect(at(undeclared)).toMatch(/\$sac/);
    });
});
