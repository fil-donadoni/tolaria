// A capped modal window, lowered (issue #10981).
//
// A "choose two" card shares its per-card `MAX_COMBINATIONS` window between
// its mode combinations (`modeCombinationBudget`), and a combination past its
// share is cut. The cut used to keep whichever moves the board walk reached
// first, and that walk follows absolute `players[]` index and zone position,
// which differ between a live game and that game rebuilt from its
// `ScenarioSpec`: the lowering rebuilds the Bot as `players[0]`, while live it
// can sit second. Both boards offered the same legal moves and kept different
// subsets of them, so `different-decision` refused a board captured perfectly.
//
// The fixture is the reported shape: Kozilek's Command (choose two of four
// modes) with X ≤ 1, a player target and a graveyard-card target, the Bot
// seated second on the live board.

import { describe, expect, it } from "vitest";
import {
    buildSetupFreeVerdictState,
    candidateMoves,
} from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import {
    enumerateMoves,
    type ModeCombinationTruncation,
    type Move,
} from "../../moves";
import type { GameState } from "../../state";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { getCardByName } from "../../../cards";

const COMMAND = "Kozilek's Command";

/** Kozilek's Command in hand over `wastes` Wastes, with enough players,
 *  one-drops and graveyard cards that a combination can overflow its share. */
function commandBoard(wastes: number, graveyard: number): ScenarioSpec {
    const cards: ScenarioSpec["cards"] = [
        { name: COMMAND, owner: "me", zone: "hand" },
        { name: "Wastes", owner: "me", zone: "battlefield", count: wastes },
        {
            name: "Savannah Lions",
            owner: "opp",
            zone: "battlefield",
            count: 2,
        },
        { name: "Tide Shaper", owner: "me", zone: "battlefield" },
        { name: "Hill Giant", owner: "me", zone: "battlefield" },
    ];
    const graveyardCards: ScenarioSpec["cards"] = [
        { name: "Lightning Bolt", owner: "opp", zone: "graveyard" },
        { name: "Giant Growth", owner: "me", zone: "graveyard" },
        { name: "Dark Ritual", owner: "me", zone: "graveyard" },
        { name: "Shock", owner: "opp", zone: "graveyard" },
    ];
    return {
        cards: cards.concat(graveyardCards.slice(0, graveyard)),
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 20,
    };
}

/** The live board as the Bot met it: seated SECOND, every zone in the
 *  opposite order from the one the rebuild lays out. */
function seatedSecond(spec: ScenarioSpec): { live: GameState; botId: string } {
    const live = buildSetupFreeVerdictState(spec);
    const botId = live.players[0].id;
    live.players.reverse();
    for (const player of live.players) {
        player.battlefield.reverse();
        player.graveyard.reverse();
        player.hand.reverse();
    }
    return { live, botId };
}

function commandCasts(
    state: GameState,
    botId: string,
    onTruncated?: (t: ModeCombinationTruncation) => void
): Move[] {
    return enumerateMoves(state, botId, { onTruncated }).filter(
        (move) => move.kind === "cast-spell" && move.chosenModeIds !== undefined
    );
}

const canonicalKeys = (moves: Move[], state: GameState, botId: string) =>
    moves.map((move) => canonicalMoveKey(move, state, botId)).sort();

describe("a capped mode-combination window keeps the same moves on two builds (issue #10981)", () => {
    it("the board overflows the choose-two share — the premise of every test below", () => {
        const state = buildSetupFreeVerdictState(commandBoard(3, 4));
        const cuts: ModeCombinationTruncation[] = [];
        commandCasts(state, state.players[0].id, (t) => cuts.push(t));
        expect(cuts.length).toBeGreaterThan(0);
        expect(cuts.every((cut) => cut.cardName === COMMAND)).toBe(true);
    });

    it("a seat-swapped, zone-reversed board keeps the same capped set under canonicalMoveKey", () => {
        const spec = commandBoard(3, 4);
        const first = buildSetupFreeVerdictState(spec);
        const firstBot = first.players[0].id;
        const { live, botId } = seatedSecond(spec);

        expect(canonicalKeys(commandCasts(live, botId), live, botId)).toEqual(
            canonicalKeys(commandCasts(first, firstBot), first, firstBot)
        );
    });

    it("lowers the Bot's decision on that board, and every pick resolves to a rebuilt candidate", () => {
        const { live, botId } = seatedSecond(commandBoard(3, 4));
        const casts = candidateMoves(live, botId).filter(
            (move) => move.kind === "cast-spell"
        );
        expect(casts.length).toBeGreaterThan(10);

        for (const cast of casts) {
            const chosen = describeMove(cast, live);
            const outcome = lowerDecision(live, botId, chosen);
            if (!outcome.ok) throw new Error(`${chosen}: ${outcome.error}`);
            const { candidates, botPickIndex } = outcome.lowered;
            expect(candidates[botPickIndex]).toBeDefined();
        }
    });

    it("a window within its share is not cut and keeps every move", () => {
        // X is 0 with two Wastes: spawn + scry-draw is 2 × 2 player pairs, and
        // each "exile up to 0 cards" pair is one empty target set per player.
        const spec = commandBoard(2, 4);
        const state = buildSetupFreeVerdictState(spec);
        const cuts: ModeCombinationTruncation[] = [];
        const casts = commandCasts(state, state.players[0].id, (t) =>
            cuts.push(t)
        );
        expect(cuts).toEqual([]);
        const perCombination = new Map<string, number>();
        for (const move of casts) {
            if (move.kind !== "cast-spell") continue;
            const key = (move.chosenModeIds ?? []).join("+");
            perCombination.set(key, (perCombination.get(key) ?? 0) + 1);
        }
        expect(Object.fromEntries(perCombination)).toEqual({
            "spawn+scry-draw": 4,
            "spawn+exile-graveyards": 2,
            "scry-draw+exile-graveyards": 2,
        });

        const { live, botId } = seatedSecond(spec);
        expect(canonicalKeys(commandCasts(live, botId), live, botId)).toEqual(
            canonicalKeys(casts, state, state.players[0].id)
        );
    });
});

/** The issue #10981 refusal board: Kozilek's Command over four Wastes, two
 *  Bears (mana value 2, so exile-creature is legal only at X = 2), and one
 *  graveyard card per seat — so "exile up to two target cards from
 *  graveyards" at X = 2 picks a SET spanning both seats. `extra` rides along. */
function setAcrossSeatsBoard(extra: ScenarioSpec["cards"] = []): ScenarioSpec {
    return {
        cards: [
            { name: COMMAND, owner: "me", zone: "hand" },
            { name: "Wastes", owner: "me", zone: "battlefield", count: 4 },
            {
                name: "Grizzly Bears",
                owner: "opp",
                zone: "battlefield",
                count: 2,
            },
            { name: "Lightning Bolt", owner: "opp", zone: "graveyard" },
            { name: "Giant Growth", owner: "me", zone: "graveyard" },
            ...extra,
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 20,
    };
}

/** The Command casts whose graveyard-exile group took two or more cards. */
function multiCardExiles(moves: Move[]): Move[] {
    return moves.filter(
        (move) =>
            move.kind === "cast-spell" &&
            move.targets.filter((t) => t.type === "graveyard-card").length >= 2
    );
}

describe("a symmetric target set keys alike on two builds (issue #11151)", () => {
    it("announces a cross-seat graveyard SET in the same order whichever seat the Bot holds", () => {
        // CR 601.2c — "up to X target cards from graveyards" is one group whose
        // picks are a set. Its tuple used to follow the board walk (absolute
        // seat, then zone position), so the Bot seated second announced
        // [Lightning Bolt, Giant Growth] where the rebuild announced
        // [Giant Growth, Lightning Bolt], and the canonical keys differed.
        const spec = setAcrossSeatsBoard();
        const first = buildSetupFreeVerdictState(spec);
        const firstBot = first.players[0].id;
        const { live, botId } = seatedSecond(spec);

        const liveSets = multiCardExiles(commandCasts(live, botId));
        expect(liveSets.length).toBeGreaterThan(0);
        expect(canonicalKeys(liveSets, live, botId)).toEqual(
            canonicalKeys(
                multiCardExiles(commandCasts(first, firstBot)),
                first,
                firstBot
            )
        );
    });

    it("lowers the Bot's decision on that board — the issue #10981 refusal was the set order, not the cut", () => {
        const { live, botId } = seatedSecond(setAcrossSeatsBoard());
        const pass = candidateMoves(live, botId).find(
            (move) => move.kind === "pass"
        );
        expect(pass).toBeDefined();

        const outcome = lowerDecision(live, botId, describeMove(pass!, live));

        if (!outcome.ok) throw new Error(outcome.error);
        const { candidates, botPickIndex } = outcome.lowered;
        expect(candidates[botPickIndex]).toBeDefined();
    });

    it("still keys two different SETS apart", () => {
        // Three graveyard cards make three two-card sets at X = 2. Arranging a
        // set's picks must not merge sets: one key, one set.
        const state = buildSetupFreeVerdictState(
            setAcrossSeatsBoard([
                { name: "Dark Ritual", owner: "me", zone: "graveyard" },
            ])
        );
        const botId = state.players[0].id;
        const nameOf = (id: string) =>
            state.players
                .flatMap((p) => p.graveyard)
                .find((card) => card.id === id)?.card.id ?? id;
        const setsByKey = new Map<string, Set<string>>();
        for (const move of multiCardExiles(commandCasts(state, botId))) {
            if (move.kind !== "cast-spell") continue;
            const set = move.targets
                .filter((t) => t.type === "graveyard-card")
                .map((t) => nameOf(t.id))
                .sort()
                .join("+");
            const key = canonicalMoveKey(move, state, botId);
            const sets = setsByKey.get(key) ?? new Set<string>();
            sets.add(set);
            setsByKey.set(key, sets);
        }
        const everySet = new Set(
            [...setsByKey.values()].flatMap((sets) => [...sets])
        );
        expect(everySet.size).toBe(3);
        for (const sets of setsByKey.values()) expect(sets.size).toBe(1);
    });
});

describe("a cut window whose lists still differ names the cut (issue #10981)", () => {
    it("refuses as truncated-window, naming the card and its mode combination", () => {
        // spawn + scry-draw (three X values × four player pairs) is cut. Beside
        // that cut the lists genuinely differ: the Bot's Hill Giant carries a
        // one-shot "until end of turn" Prodigal Sorcerer ping, which no spec can
        // express (`dropped`), so the live board offers pings the rebuild does
        // not. Lists that differ beside a cut window are refused with the cut
        // named, not as a lowering that lost a fact. (Before issue #11151 this
        // board needed no grant: the cross-seat exile SET alone differed.)
        const { live, botId } = seatedSecond(
            setAcrossSeatsBoard([
                { name: "Hill Giant", owner: "me", zone: "battlefield" },
            ])
        );
        const giant = live.players
            .find((p) => p.id === botId)!
            .battlefield.find(
                (card) => card.card.id === getCardByName("Hill Giant").id
            )!;
        giant.grantedActivatedAbilities = [
            {
                sourceCardId: getCardByName("Prodigal Sorcerer").id,
                abilityId: "prodigal-sorcerer-ability",
                origin: "card-abilities",
                duration: { phase: "end-of-turn" },
                seq: 1,
            },
        ];
        const pass = candidateMoves(live, botId).find(
            (move) => move.kind === "pass"
        );
        expect(pass).toBeDefined();

        const outcome = lowerDecision(live, botId, describeMove(pass!, live));

        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("truncated-window");
        expect(outcome.error).toContain(`${COMMAND} [`);
        expect(outcome.error).toMatch(/kept 10, cut \d+ in play/);
        expect(outcome.error).not.toContain("offers a different decision");
        expect(outcome.dropped.join("\n")).toContain("until-end-of-turn");
        // The position is still carried, so the refusal can be rebuilt.
        expect(outcome.spec?.cards.some((c) => c.name === COMMAND)).toBe(true);
    });
});
