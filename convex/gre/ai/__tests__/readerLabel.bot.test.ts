// The labels a reader is shown (issue #11967): a modal cast names its chosen
// modes in words, each with its own targets, and the seats by role — the
// Judge model and the owner must be able to tell two casts of Kozilek's
// Command apart by what they DO, which `describeMove` alone cannot say.

import { describe, expect, it } from "vitest";
import {
    buildSetupFreeVerdictState,
    buildVerdictPosition,
} from "../verdicts/candidates";
import { verdictPositionView } from "../../../verdictPositionView";
import {
    homonymPermanentIds,
    readerMoveDetails,
    readerMoveLabel,
    withSeatsNamedForReader,
} from "../verdicts/readerLabel";
import { describeMove } from "../../describeMove";
import { enumerateMoves, type Move } from "../../moves";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

const COMMAND = "Kozilek's Command";

/** Kozilek's Command over three Wastes (X up to 1) facing one Savannah Lions,
 *  a creature the exile mode can take at X = 1. */
const BOARD: ScenarioSpec = {
    cards: [
        { name: COMMAND, owner: "me", zone: "hand" },
        { name: "Wastes", owner: "me", zone: "battlefield", count: 3 },
        { name: "Savannah Lions", owner: "opp", zone: "battlefield" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 3,
    landCount: 0,
    libraryCount: 20,
};

function commandBoard() {
    const state = buildSetupFreeVerdictState(BOARD);
    const me = state.players[0].id;
    const lions = state.players[1].battlefield[0].id;
    const casts = enumerateMoves(state, me).filter(
        (m): m is Extract<Move, { kind: "cast-spell" }> =>
            m.kind === "cast-spell" && m.chosenModeIds !== undefined
    );
    return { state, me, lions, casts };
}

/** The X = 1 cast of `modes` aiming its player mode at `me` and its exile
 *  mode at the Lions. */
function castOf(board: ReturnType<typeof commandBoard>, modes: string[]): Move {
    const found = board.casts.find(
        (m) =>
            m.chosenX === 1 &&
            m.chosenModeIds?.join() === modes.join() &&
            m.targets.map((t) => t.id).join() === [board.me, board.lions].join()
    );
    if (!found) throw new Error(`no X=1 cast of ${modes.join("+")}`);
    return found;
}

describe("readerMoveLabel — a modal cast in words (issue #11967)", () => {
    it("two casts with the same targets and different modes read differently, each naming its modes in words", () => {
        const board = commandBoard();
        const spawn = castOf(board, ["spawn", "exile-creature"]);
        const scry = castOf(board, ["scry-draw", "exile-creature"]);
        // The premise: the shared describer reads them as one move.
        expect(describeMove(spawn, board.state)).toBe(
            describeMove(scry, board.state)
        );

        const reader = withSeatsNamedForReader(board.state, board.me);
        const spawnLabel = readerMoveLabel(spawn, reader);
        const scryLabel = readerMoveLabel(scry, reader);

        expect(spawnLabel).not.toBe(scryLabel);
        expect(scryLabel).toBe(
            `cast ${COMMAND} (X=1): Target player scries 1, then draws a card → you; Exile target creature with mana value 1 or less → Savannah Lions`
        );
        expect(spawnLabel).toBe(
            `cast ${COMMAND} (X=1): Target player creates 1 Eldrazi Spawn tokens → you; Exile target creature with mana value 1 or less → Savannah Lions`
        );
        for (const label of [spawnLabel, scryLabel]) {
            expect(label).not.toContain("{");
            expect(label).not.toMatch(/spawn,|scry-draw|exile-creature/);
        }
    });

    it("names the deciding seat 'you' and the other 'the opponent', never the harness's names", () => {
        const board = commandBoard();
        const opp = board.state.players[1].id;
        const aimedAtOpp = board.casts.find(
            (m) =>
                m.chosenModeIds?.join() === "scry-draw,exile-creature" &&
                m.targets[0]?.id === opp
        );
        if (!aimedAtOpp) throw new Error("no scry cast at the opponent");
        const label = readerMoveLabel(
            aimedAtOpp,
            withSeatsNamedForReader(board.state, board.me)
        );
        expect(label).toContain("draws a card → the opponent");
        expect(label).not.toMatch(/Blade P[12]/);
        // The board itself keeps its names: the reader's copy is a copy.
        expect(board.state.players.map((p) => p.name)).not.toContain("you");
    });

    it("lists the permanents a cast taps as a fact a reader can tell apart", () => {
        const board = commandBoard();
        const cast = castOf(board, ["scry-draw", "exile-creature"]);
        expect(readerMoveDetails(cast, board.state)).toContain(
            "tapping Wastes, Wastes, Wastes"
        );
    });

    it("says a cost pick by its own verb, and a plain choice the label leaves out in words", () => {
        const board = commandBoard();
        const cast = castOf(board, ["scry-draw", "exile-creature"]);
        const details = readerMoveDetails(
            {
                ...cast,
                castCostPicks: { sacrificeIds: [board.lions] },
                additionalCostLegId: "life",
                declineManaCostReplacement: true,
            } as Move,
            board.state
        );
        expect(details).toContain("sacrifice Savannah Lions");
        expect(details).toContain("additional cost leg life");
        expect(details).toContain("decline mana cost replacement");
        expect(details.join(" ")).not.toContain("{");
    });
});

describe("readerMoveLabel — same-named permanents and attack targets (issue #11967)", () => {
    /** Lightning Bolt facing two Savannah Lions: two casts that differ only
     *  by which copy they kill. */
    const TWO_LIONS: ScenarioSpec = {
        cards: [
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            { name: "Mountain", owner: "me", zone: "battlefield" },
            {
                name: "Savannah Lions",
                owner: "opp",
                zone: "battlefield",
                count: 2,
            },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 20,
    };

    it("names each copy by its id, and the owner's board shows exactly those ids", () => {
        const state = buildVerdictPosition(TWO_LIONS, undefined);
        const me = state.players[0].id;
        const lions = state.players[1].battlefield.map((c) => c.id);
        const reader = withSeatsNamedForReader(state, me);
        const labels = enumerateMoves(state, me)
            .filter(
                (m) =>
                    m.kind === "cast-spell" &&
                    m.targets.some((t) => lions.includes(t.id))
            )
            .map((m) => readerMoveLabel(m, reader))
            .sort();
        expect(labels).toEqual(
            lions
                .map((id) => `cast Lightning Bolt → Savannah Lions [${id}]`)
                .sort()
        );
        // A name with no twin stays bare.
        expect(readerMoveLabel({ kind: "pass" }, reader)).toBe("pass");
        const view = verdictPositionView(TWO_LIONS, undefined, "me");
        if (!view.ok) throw new Error(view.reason);
        expect([...view.badgedIds].sort()).toEqual([...lions].sort());
        expect([...homonymPermanentIds(state)].sort()).toEqual(
            [...lions].sort()
        );
    });

    it("names what an attacker attacks, a planeswalker by name, never by id", () => {
        const state = buildVerdictPosition(
            {
                cards: [
                    { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                    {
                        name: "Wrenn and Six",
                        owner: "opp",
                        zone: "battlefield",
                    },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 3,
                landCount: 0,
                libraryCount: 20,
            },
            undefined
        );
        const me = state.players[0].id;
        const bears = state.players[0].battlefield[0].id;
        const walker = state.players[1].battlefield[0].id;
        const reader = withSeatsNamedForReader(state, me);
        const atWalker: Move = {
            kind: "declare-attackers",
            attackerIds: [bears],
            attackTargets: { [bears]: walker },
        };
        const atPlayer: Move = {
            kind: "declare-attackers",
            attackerIds: [bears],
        };
        expect(readerMoveLabel(atWalker, reader)).toBe(
            "attack: Grizzly Bears → Wrenn and Six"
        );
        expect(readerMoveLabel(atPlayer, reader)).toBe(
            "attack: Grizzly Bears → the opponent"
        );
        expect(readerMoveDetails(atWalker, reader).join(" ")).not.toContain(
            walker
        );
    });
});

describe("readerMoveLabel — a resolution choice names what it picks (issue #11967)", () => {
    /** A pending choice on the Command board: `options` set → an abstract
     *  pick (an amount, a colour), else the cards it may take. */
    function choiceBoard(
        optionsOf?: (card: string) => { id: string; label: string }[]
    ) {
        const board = commandBoard();
        const card = board.state.players[0].battlefield[0].id;
        const options = optionsOf?.(card);
        const state = {
            ...board.state,
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "c1",
                    playerId: board.me,
                    kind: options ? "option-pick" : "choose-hand-card",
                    prompt: "pick",
                    count: 1,
                    ...(options ? { options } : { candidateIds: [card] }),
                },
            ],
        } as typeof board.state;
        const pick = (id: string): Move => ({
            kind: "resolution-choice",
            stackItemId: "s1",
            step: 0,
            choiceId: "c1",
            cardInstanceIds: [id],
        });
        return { state, card, pick };
    }

    it("an option pick reads as the option's words, never as the card its id happens to name", () => {
        const { state, card, pick } = choiceBoard((id) => [
            { id: "0", label: "Pay no energy (deal no damage)" },
            { id, label: "Pay 3 {E} — deal 3 damage" },
        ]);
        expect(readerMoveLabel(pick(card), state)).toBe(
            "choose: Pay 3 {E} — deal 3 damage"
        );
        expect(readerMoveLabel(pick("0"), state)).toBe(
            "choose: Pay no energy (deal no damage)"
        );
    });

    it("a split look names the zone each pile goes to, never '2nd zone' (issue #12086)", () => {
        const board = commandBoard();
        const [a, b] = board.state.players[0].battlefield.map((c) => c.id);
        const lookAt = (
            kind: string,
            extra: Record<string, unknown>
        ): typeof board.state =>
            ({
                ...board.state,
                pendingChoices: [
                    {
                        stackItemId: "s1",
                        step: 0,
                        choiceId: "c1",
                        playerId: board.me,
                        kind,
                        prompt: "look",
                        count: 2,
                        candidateIds: [a, b],
                        ...extra,
                    },
                ],
            }) as typeof board.state;
        const split = (kept: string[], second: string[]): Move => ({
            kind: "resolution-choice",
            stackItemId: "s1",
            step: 0,
            choiceId: "c1",
            cardInstanceIds: kept,
            secondZoneIds: second,
        });
        const surveil = lookAt("order-top", { destination: "graveyard" });
        expect(readerMoveLabel(split([a], [b]), surveil)).toBe(
            `on top of your library: Wastes [${a}]; into your graveyard: Wastes [${b}]`
        );
        expect(readerMoveLabel(split([], [a, b]), surveil)).toBe(
            `on top of your library: nothing; into your graveyard: Wastes [${a}], Wastes [${b}]`
        );
        const scry = lookAt("order-top", { destination: "library-bottom" });
        expect(readerMoveLabel(split([b], [a]), scry)).toBe(
            `on top of your library: Wastes [${b}]; on the bottom of your library: Wastes [${a}]`
        );
        // CR 701.29a fateseal: the library looked into is the opponent's.
        const fateseal = lookAt("order-top", {
            destination: "library-bottom",
            zoneOwnerId: "someone-else",
        });
        expect(readerMoveLabel(split([a], [b]), fateseal)).toBe(
            `on top of their library: Wastes [${a}]; on the bottom of their library: Wastes [${b}]`
        );
        const impulse = lookAt("look-distribute", {
            keepTo: "hand",
            destination: "library-bottom",
        });
        // The rest of the look goes to the bottom whether or not the answer
        // orders it.
        expect(readerMoveLabel(split([a], []), impulse)).toBe(
            `into your hand: Wastes [${a}]; on the bottom of your library: Wastes [${b}]`
        );
        // Hideaway names no keepTo: its pick is exiled face down, not drawn.
        const hideaway = lookAt("look-distribute", {
            destination: "library-bottom",
        });
        expect(readerMoveLabel(split([b], []), hideaway)).toBe(
            `pick: Wastes [${b}]; on the bottom of your library: Wastes [${a}]`
        );
    });

    it("a card pick names the card it keeps", () => {
        const { state, card, pick } = choiceBoard();
        expect(readerMoveLabel(pick(card), state)).toBe(
            "resolve choice (1 card): Wastes [" + card + "]"
        );
    });
});
