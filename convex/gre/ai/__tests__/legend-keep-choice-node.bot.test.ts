/**
 * `legend-keep` is an in-tree choice node (CR 704.5j, issue #14198).
 *
 * The legend rule's "choose one of them" had neither a candidate generator
 * nor a forced answer, so the tree walk, the rollout and the settle all
 * stopped there and scored the board with every copy alive: a redundant
 * legend read as a free extra body.
 */

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../../cards/types";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { cloneGameState } from "../../clone";
import { enumerateMoves } from "../../moves";
import {
    advanceToDecision,
    applyMoveInSearch,
    decidingPlayer,
    search,
    settleStackForBreakdown,
} from "../../search";
import { resolveTopOfStack, type GameState } from "../../state";
import { checkStateBasedActions } from "../../sba";
import { buildPositionFromSpec } from "../blade/build";
import { choiceCandidates, stableCardIdentity } from "../choiceCandidates";

const LEGEND = "Isamaru, Hound of Konda";

type SpecCard = ScenarioSpec["cards"][number];

const position = (cards: SpecCard[], life = 20): GameState =>
    buildPositionFromSpec({
        cards,
        phase: "POSTCOMBAT_MAIN",
        turn: 5,
        landCount: 0,
        libraryCount: 20,
        life: { me: life, opp: 20 },
    });

const inHand: SpecCard = { name: LEGEND, owner: "me", zone: "hand" };
const inPlay: SpecCard = { name: LEGEND, owner: "me", zone: "battlefield" };
const plains: SpecCard = { name: "Plains", owner: "me", zone: "battlefield" };

const active = (s: GameState) =>
    s.players.find((p) => p.id === s.activePlayerId)!;
const copiesIn = (cards: GameState["players"][number]["battlefield"]) =>
    cards.filter((c) => stableCardIdentity(c) === LEGEND);

/** Casts the copy in hand, leaving the spell on the stack. */
function castSecondCopy(s: GameState): GameState {
    const cast = enumerateMoves(s, s.activePlayerId).find(
        (m) => m.kind === "cast-spell"
    );
    if (!cast) throw new Error("no cast enumerated");
    applyMoveInSearch(s, s.activePlayerId, cast);
    return s;
}

/** The position the walk used to stop at: both copies out, the choice open. */
function atLegendChoice(cards: SpecCard[], life?: number): GameState {
    const s = castSecondCopy(position(cards, life));
    resolveTopOfStack(s);
    checkStateBasedActions(s);
    expect(s.pendingChoices?.[0]?.kind).toBe("legend-keep");
    return s;
}

const keptIds = (s: GameState): string[][] =>
    choiceCandidates(s, s.pendingChoices![0]).map((c) =>
        c.move.kind === "resolution-choice" ? c.move.cardInstanceIds : []
    );

describe("legend-keep as a search node (CR 704.5j, issue #14198)", () => {
    it("the settle plays through the legend rule: one copy out, one in the graveyard", () => {
        const s = castSecondCopy(position([inHand, inPlay, plains]));
        const settled = settleStackForBreakdown(s, s.activePlayerId);
        expect(settled.pendingChoices?.length ?? 0).toBe(0);
        expect(settled.stack).toHaveLength(0);
        expect(copiesIn(active(settled).battlefield)).toHaveLength(1);
        expect(copiesIn(active(settled).graveyard)).toHaveLength(1);
    });

    it("the walk hands the choice to its chooser, and the answer finishes it", () => {
        const s = atLegendChoice([inHand, inPlay, plains]);
        expect(advanceToDecision(s)).toBe(s.activePlayerId);
        const [best] = choiceCandidates(s, s.pendingChoices![0]);
        applyMoveInSearch(s, s.activePlayerId, best.move);
        expect(s.pendingChoices?.length ?? 0).toBe(0);
        expect(copiesIn(active(s).battlefield)).toHaveLength(1);
        expect(copiesIn(active(s).graveyard)).toHaveLength(1);
        expect(decidingPlayer(s)).toBe(s.activePlayerId);
    });

    it("offers a tapped and an untapped copy apart, the untapped one first", () => {
        const s = atLegendChoice([inHand, { ...inPlay, tapped: true }, plains]);
        const copies = copiesIn(active(s).battlefield);
        const untapped = copies.find((c) => !c.isTapped)!;
        const tapped = copies.find((c) => c.isTapped)!;
        expect(keptIds(s)).toEqual([[untapped.id], [tapped.id]]);
    });

    it("keys a copy by its public state, never by its instance id", () => {
        const s = atLegendChoice([inHand, { ...inPlay, tapped: true }, plains]);
        const keys = (state: GameState) =>
            choiceCandidates(state, state.pendingChoices![0]).map((c) => c.key);
        const other = cloneGameState(s);
        const renamed = new Map<string, string>();
        copiesIn(active(other).battlefield).forEach((c) => {
            renamed.set(c.id, `other-world-${c.id}`);
            c.id = `other-world-${c.id}`;
        });
        const head = other.pendingChoices![0];
        head.candidateIds = head.candidateIds!.map((id) => renamed.get(id)!);
        expect(keys(s)).toHaveLength(2);
        expect(keys(other)).toEqual(keys(s));
    });

    it("the searched answer keeps the untapped copy", () => {
        const s = atLegendChoice(
            [
                inHand,
                { ...inPlay, tapped: true },
                plains,
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            2
        );
        const untapped = copiesIn(active(s).battlefield).find(
            (c) => !c.isTapped
        )!;
        for (const seed of [1, 2, 3]) {
            expect(
                search(s, s.activePlayerId, { iterations: 200 }, seed)
            ).toMatchObject({ cardInstanceIds: [untapped.id] });
        }
    });

    it("an exempt legend raises no choice and is still cast", () => {
        const exempter: CardDefinition = {
            id: "test-legend-rule-exempter",
            rarity: "rare",
            name: "Test Exempter",
            types: ["Enchantment"],
            staticEffects: [
                {
                    kind: "legend-rule-exemption",
                    id: "test-exemption",
                    filter: { types: "Creature", controllerRelation: "you" },
                    oracleText:
                        'The "legend rule" doesn\'t apply to creatures you control.',
                },
            ],
        };
        withTemporaryDefinition(exempter, () => {
            const exemptPosition = () => {
                const s = position([inHand, inPlay, plains]);
                active(s).battlefield.push(
                    makeInstance(exempter.id, {
                        id: "exempter",
                        controllerId: s.activePlayerId,
                        ownerId: s.activePlayerId,
                    })
                );
                return s;
            };
            const s = exemptPosition();
            for (const seed of [1, 2, 3]) {
                expect(
                    search(s, s.activePlayerId, { iterations: 200 }, seed)?.kind
                ).toBe("cast-spell");
            }
            const cast = castSecondCopy(exemptPosition());
            const settled = settleStackForBreakdown(cast, cast.activePlayerId);
            expect(settled.pendingChoices?.length ?? 0).toBe(0);
            expect(copiesIn(active(settled).battlefield)).toHaveLength(2);
        });
    });
});
