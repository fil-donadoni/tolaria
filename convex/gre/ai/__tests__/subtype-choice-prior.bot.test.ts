// The as-enters CREATURE-TYPE choice as a survivable ISMCTS decision node
// (CR 614.12a / CR 205.3m, issue #2710).
//
// Every other `option-pick` in the engine offers a handful of options: a modal
// spell's 2-5 modes, a body pick, 21 life amounts. "As this enters, choose a
// creature type" offers CR 205.3m's whole table — ~280 — which is two orders of
// magnitude past `CHOICE_TOP_K`. The generator emits one candidate per option
// and `topKByPrior` is a STABLE sort, so with every candidate at the flat
// `NEUTRAL_PRIOR` the eight branches the search actually opens were the first
// eight ALPHABETICALLY: the bot named Advisor (or Alien, or Ape) on every board
// it ever saw, and nothing went red — the move was enumerated and legal.
//
// What is pinned here is the seam, not the sign: the prior ranks the types
// REPRESENTED on the battlefield above the ones nobody has, and says nothing
// about whose they are. Which present type is best — the opponent's tribe for a
// -1/-1, its own for a lord — is the search's job (ADR 0102: no card-shaped
// assumption about an effect this seam cannot see). The end-to-end proof that
// the search gets it right lives in the blade entry "as-enters creature type".
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { getCardByName, getDefinition } from "../../../cards";
import { withChangelingSubtypes } from "../../../cards/abilities/changeling";
import { enumerateMoves } from "../../moves";
import { applyMoveInSearch } from "../../search";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { pushSpell } from "../../../cards/__tests__/setup.helper";
import { CHOICE_TOP_K, choiceCandidates } from "../choiceCandidates";
import { priorFor } from "../choicePriors";

const engineeredPlague = getDefinition("27e158d5-efb2-4f90-8898-60ede98f7d29");
const llanowarElves = getDefinition("d4f1cc9e-4f99-4c26-ac1b-8ef069fa8ceb");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** A board with the Plague resolving under `p1` and the given creatures out,
 *  stopped at its as-enters choice (CR 614.12a). */
function plagueChoiceState(
    creatures: { defId: string; controllerId: string; id: string }[]
): GameState {
    const built = creatures.map((c) =>
        makeInstance(c.defId, {
            id: c.id,
            controllerId: c.controllerId,
            ownerId: c.controllerId,
            zone: "battlefield",
        })
    );
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: built.filter((c) => c.controllerId === "p1"),
            }),
            makePlayer("p2", {
                battlefield: built.filter((c) => c.controllerId === "p2"),
            }),
        ],
    });
    pushSpell(state, engineeredPlague.id, "p1");
    resolveTopOfStack(state);
    return state;
}

describe("as-enters creature-type choice — the prior that survives CR 205.3m's table", () => {
    it("carries the creature type on each option so the seam can read it", () => {
        const state = plagueChoiceState([]);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        // The whole CR 205.3m table, not a board-derived subset: you may name a
        // type no creature has (CR 614.12a puts no restriction on the choice).
        expect(head.options!.length).toBeGreaterThan(200);
        for (const option of head.options!) {
            expect(option.subtype).toBe(option.id);
        }
    });

    it("ranks a type on the battlefield above one nobody has", () => {
        const state = plagueChoiceState([
            { defId: llanowarElves.id, controllerId: "p2", id: "elves" },
        ]);
        const head = state.pendingChoices![0];
        const priorOf = (subtype: string) =>
            priorFor(state, head, {
                key: `option-pick:${subtype}`,
                move: {
                    kind: "resolution-choice",
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: [subtype],
                },
                hint: { subtypeMode: subtype },
            });
        expect(priorOf("Elf")).toBeGreaterThan(priorOf("Advisor"));
        expect(priorOf("Druid")).toBeGreaterThan(priorOf("Advisor"));
    });

    it("opens the board's types, not the alphabet's first eight", () => {
        const state = plagueChoiceState([
            { defId: llanowarElves.id, controllerId: "p2", id: "elves-1" },
            { defId: llanowarElves.id, controllerId: "p2", id: "elves-2" },
            { defId: grizzlyBears.id, controllerId: "p1", id: "bears" },
        ]);
        const head = state.pendingChoices![0];
        const opened = choiceCandidates(state, head).map((c) =>
            c.move.kind === "resolution-choice" ? c.move.cardInstanceIds[0] : ""
        );
        expect(opened.length).toBe(CHOICE_TOP_K);
        // Llanowar Elves is an Elf Druid, Grizzly Bears a Bear: those three are
        // the board's whole type census, so they take the TOP of the ordering —
        // the remaining K slots are filled by the alphabetical tail, which is
        // the right shape (a type nobody has is never pruned, CR 614.12a puts
        // no restriction on the choice) as long as it never displaces a type
        // the board actually shows. Llanowar Elves carries two types and there
        // are two of them, so Elf and Druid outrank the single Bear.
        expect(opened.slice(0, 3)).toEqual(["Druid", "Elf", "Bear"]);
        // UNSIGNED: the bot's OWN Bear is ranked by presence like any other.
        expect(opened.indexOf("Advisor")).toBeGreaterThan(
            opened.indexOf("Bear")
        );
    });

    it("stays neutral — and never empty — on a creatureless board", () => {
        const state = plagueChoiceState([]);
        const head = state.pendingChoices![0];
        const cands = choiceCandidates(state, head);
        expect(cands.length).toBe(CHOICE_TOP_K);
        const priors = new Set(cands.map((c) => c.prior));
        expect(priors.size).toBe(1);
    });
});

// The chooser's OWN hand and library (issue #11506). A restricted mana source
// (Cavern of Souls: "spend this mana only to cast a creature spell of the
// chosen type") pays off in the chooser's own future creature spells, so on a
// creature-less board its hand and decklist are the only evidence there is. A
// battlefield-only census left every type tied, and the stable top-K handed the
// search Advisor … Archer. The opponent's hand and library stay unread.
describe("as-enters creature-type choice — the chooser's own cards count, the opponent's hidden zones do not", () => {
    const cavern = getCardByName("Cavern of Souls");
    const lordOfAtlantis = getCardByName("Lord of Atlantis");
    const masterOfThePearlTrident = getCardByName(
        "Master of the Pearl Trident"
    );
    const goblinRaiders = getCardByName("Mons's Goblin Raiders");
    const island = getCardByName("Island");
    const mountain = getCardByName("Mountain");

    type Zones = {
        hand?: CardInstanceState[];
        library?: CardInstanceState[];
    };

    function card(
        defId: string,
        id: string,
        ownerId: string,
        zone: "hand" | "library" | "battlefield"
    ): CardInstanceState {
        return makeInstance(defId, {
            id,
            controllerId: ownerId,
            ownerId,
            zone,
        });
    }

    /** `p1` plays Cavern of Souls from hand through the real move pipeline
     *  onto a board of lands only, stopped at its CR 614.12a as-enters
     *  choice. */
    function cavernChoiceState(own: Zones, opp: Zones = {}): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        card(island.id, "p1-island", "p1", "battlefield"),
                    ],
                    hand: [
                        card(cavern.id, "cavern", "p1", "hand"),
                        ...(own.hand ?? []),
                    ],
                    library: own.library ?? [],
                }),
                makePlayer("p2", {
                    battlefield: [
                        card(mountain.id, "p2-mountain", "p2", "battlefield"),
                    ],
                    hand: opp.hand ?? [],
                    library: opp.library ?? [],
                }),
            ],
        });
        const play = enumerateMoves(state, "p1").find(
            (m) => m.kind === "play-land" && m.cardInstanceId === "cavern"
        );
        if (!play) throw new Error("Cavern of Souls is not a legal land play");
        applyMoveInSearch(state, "p1", play);
        const head = state.pendingChoices?.[0];
        if (head?.kind !== "option-pick") {
            throw new Error("Cavern of Souls raised no as-enters choice");
        }
        return state;
    }

    function priorOf(state: GameState, subtype: string): number {
        const head = state.pendingChoices![0];
        return priorFor(state, head, {
            key: `option-pick:${subtype}`,
            move: {
                kind: "resolution-choice",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: [subtype],
            },
            hint: { subtypeMode: subtype },
        });
    }

    function openedTypes(state: GameState): string[] {
        return choiceCandidates(state, state.pendingChoices![0]).map((c) =>
            c.move.kind === "resolution-choice" ? c.move.cardInstanceIds[0] : ""
        );
    }

    it("ranks the tribe in the chooser's hand above the alphabet and opens it", () => {
        const state = cavernChoiceState({
            hand: [
                card(lordOfAtlantis.id, "lord", "p1", "hand"),
                card(masterOfThePearlTrident.id, "master", "p1", "hand"),
            ],
        });
        expect(priorOf(state, "Merfolk")).toBeGreaterThan(
            priorOf(state, "Advisor")
        );
        const opened = openedTypes(state);
        expect(opened.length).toBe(CHOICE_TOP_K);
        expect(opened[0]).toBe("Merfolk");
    });

    it("reads the chooser's decklist when the tribe is only in its library", () => {
        const state = cavernChoiceState({
            library: [
                card(lordOfAtlantis.id, "lib-lord", "p1", "library"),
                card(masterOfThePearlTrident.id, "lib-master", "p1", "library"),
                card(island.id, "lib-island", "p1", "library"),
            ],
        });
        expect(state.players[0].hand.length).toBe(0);
        expect(priorOf(state, "Merfolk")).toBeGreaterThan(
            priorOf(state, "Advisor")
        );
        expect(openedTypes(state)).toContain("Merfolk");
    });

    it("never reads the opponent's hand or library", () => {
        const state = cavernChoiceState(
            { hand: [card(lordOfAtlantis.id, "lord", "p1", "hand")] },
            {
                hand: [
                    card(goblinRaiders.id, "opp-gob-1", "p2", "hand"),
                    card(goblinRaiders.id, "opp-gob-2", "p2", "hand"),
                ],
                library: [card(goblinRaiders.id, "opp-gob-3", "p2", "library")],
            }
        );
        expect(priorOf(state, "Goblin")).toBe(priorOf(state, "Advisor"));
        expect(openedTypes(state)).not.toContain("Goblin");
    });

    it("skips a changeling line instead of adding it to every type", () => {
        const merfolkOnly = cavernChoiceState({
            hand: [card(lordOfAtlantis.id, "lord", "p1", "hand")],
        });
        const changeling = card(
            masterOfThePearlTrident.id,
            "shifter",
            "p1",
            "hand"
        );
        // CR 702.73a — a changeling's line is its printed subtypes followed by
        // the whole CR 205.3m table (`withChangelingSubtypes`).
        changeling.subtypes = withChangelingSubtypes(
            ["Shapeshifter"],
            ["changeling"]
        );
        const withChangeling = cavernChoiceState({
            hand: [card(lordOfAtlantis.id, "lord", "p1", "hand"), changeling],
        });
        expect(priorOf(withChangeling, "Merfolk")).toBe(
            priorOf(merfolkOnly, "Merfolk")
        );
        expect(priorOf(withChangeling, "Advisor")).toBe(
            priorOf(merfolkOnly, "Advisor")
        );
    });

    it("keeps a board tribe ahead of the same count of hidden cards", () => {
        const state = cavernChoiceState({
            hand: [card(lordOfAtlantis.id, "lord", "p1", "hand")],
        });
        state.players[1].battlefield.push(
            card(goblinRaiders.id, "opp-gob", "p2", "battlefield")
        );
        expect(priorOf(state, "Goblin")).toBeGreaterThan(
            priorOf(state, "Merfolk")
        );
    });

    it("ties every creature type — nothing stalls — when no counted zone holds a creature", () => {
        const state = cavernChoiceState({
            library: [card(island.id, "lib-island", "p1", "library")],
        });
        const cands = choiceCandidates(state, state.pendingChoices![0]);
        expect(cands.length).toBe(CHOICE_TOP_K);
        expect(new Set(cands.map((c) => c.prior)).size).toBe(1);
    });
});
