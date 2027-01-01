// Issue #9592 — the option a self-consuming ability gives its permanent.
//
// A Clue's "{2}, sacrifice this token: draw a card" sacrifices its own source
// as its cost (CR 602.1a), so the standing reading skips it (issue #5145: the
// permanent and the effect it buys are ONE asset). Before this issue that left
// the Clue at a blank artifact's `base + MV` floor. `dslSelfConsumingOption`
// prices the option it holds, and `withSelfConsumingOption` lifts the
// permanent by it, never past what the activation yields.
//
// Every board is built through the REAL blade builder; the activation is
// walked forward with the engine's own `applyMoveInSearch`, so the draw on
// the board is the one a live activation produces.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { seatPlayerId } from "../blade/matcher";
import { applyMoveInSearch, decidingPlayer } from "../../search";
import { enumerateMoves } from "../../moves";
import {
    cardValue,
    evaluate,
    handLatentLens,
    permanentRealisedValue,
} from "../../evaluate";
import { cardValueById, withSelfConsumingOption } from "../../cardValue";
import { dslSelfConsumingOption } from "../cardScriptValue";
import { contextFreeGrounding } from "../grounding";
import {
    tokenDefinitionId,
    tryGetDefinition,
    withTemporaryDefinition,
} from "../../../cards/registry";
import { nonCreatureBodyRaw } from "../../creatureBody";
import type { CardDefinition } from "../../../cards/types";
import { findTokenSpec } from "../../../cards/tokenCatalogue";
import { getCardByName } from "../../../cards";
import type { BladeScenario } from "../blade/types";
import type { ScenarioCard } from "../../../debugScenarioSpec";
import type { CardInstanceState, GameState } from "../../state";

/** A blank artifact token: no ability, no body, the floor a Clue used to
 *  read at. Placed through the token codec's own `token:` id. */
const BLANK = tokenDefinitionId({ name: "Artifact", types: ["Artifact"] });

function token(name: string): ScenarioCard {
    return { name, owner: "me", zone: "battlefield", token: true };
}

/** `library` names the card both libraries are made of; omitted, each holds
 *  the builder's twenty filler cards. */
function board(
    cards: ScenarioCard[],
    landCount = 0,
    library?: string
): BladeScenario {
    const libraries: ScenarioCard[] = library
        ? (["me", "opp"] as const).flatMap((owner) =>
              Array.from({ length: 20 }, () => ({
                  name: library,
                  owner,
                  zone: "library" as const,
              }))
          )
        : [];
    return {
        label: "self-consuming-option",
        spec: {
            cards: [...cards, ...libraries],
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount,
            libraryCount: library ? 0 : 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        seeds: [1],
        tier: "must",
        expect: { mustNot: [] },
    };
}

/** The bot's score on a board holding the one token `name`. */
function scoreWith(name: string): number {
    const state = buildBladeState(board([token(name)]));
    return evaluate(state, seatPlayerId(state, "me"));
}

/** The registry definition of the catalogue token `name`. */
function tokenDef(name: string) {
    const spec = findTokenSpec(name);
    expect(spec, `token "${name}" must be in the catalogue`).toBeDefined();
    const def = tryGetDefinition(tokenDefinitionId(spec!));
    expect(def, `token "${name}" must be registered`).toBeDefined();
    return def!;
}

describe("a self-consuming ability is option worth on its permanent (issue #9592)", () => {
    it.each(["Clue", "Map"])(
        "a %s in play scores above a blank artifact token (CR 602.1a)",
        (name) => {
            expect(scoreWith(name)).toBeGreaterThan(scoreWith(BLANK));
        }
    );

    // A Food's only clause is its option, so it is a Complete Script
    // (ADR 0151): it reads the option's lift over nothing, which may sit
    // below the `base` a blank token keeps as a card with no Op. The option
    // is still worth having on the board.
    it("a Food in play scores above an empty board: its option, read over nothing (CR 602.1a)", () => {
        const empty = buildBladeState(board([]));
        expect(scoreWith("Food")).toBeGreaterThan(
            evaluate(empty, seatPlayerId(empty, "me"))
        );
    });

    it("activating a Clue never reads as a loss: sacrifice + draw scores at least what holding it did (issue #5145's invariant)", () => {
        // The card drawn is a real one (Lightning Bolt: of the cards probed,
        // the one that reads lowest in hand), never the builder's filler: a
        // filler card reads 8 in hand, which is what that library holds, not
        // what a draw is worth.
        const state = buildBladeState(
            board([token("Clue")], 2, "Lightning Bolt")
        );
        const me = seatPlayerId(state, "me");
        const before = evaluate(state, me);
        const activation = enumerateMoves(state, me).find(
            (m) => m.kind === "activate-ability"
        );
        expect(
            activation,
            "the Clue's ability must be enumerable"
        ).toBeDefined();
        const handBefore = handSize(state, me);
        applyMoveInSearch(state, me, activation!);
        for (let i = 0; i < 4 && state.stack.length > 0; i++) {
            const owed = decidingPlayer(state);
            if (!owed) break;
            applyMoveInSearch(state, owed, { kind: "pass" });
        }
        // The activation really happened: the card was drawn, the Clue is gone.
        expect(handSize(state, me)).toBe(handBefore + 1);
        expect(
            state.players
                .find((p) => p.id === me)!
                .battlefield.some(
                    (c) => tryGetDefinition(String(c.card.id))?.name === "Clue"
                )
        ).toBe(false);
        expect(evaluate(state, me)).toBeGreaterThanOrEqual(before);
    });

    it("a mana ability reads no option: Treasure's sacrifice is the `mana` term's (CR 605.1a)", () => {
        expect(dslSelfConsumingOption(tokenDef("Treasure"))).toBeUndefined();
        expect(cardValueById(tokenDef("Treasure").id)).toBe(
            cardValueById(BLANK)
        );
    });

    it.each(["Seal of Cleansing", "Aeolipile", "Strip Mine", "Bear Trap"])(
        "%s, whose target can be a permanent it does not control, reads no option context-free (its yield is a board question)",
        (name) => {
            expect(dslSelfConsumingOption(getCardByName(name))).toBeUndefined();
        }
    );

    it.each(["Pernicious Deed", "Powder Keg", "Ratchet Bomb"])(
        "%s, whose untargeted sweep board-scales, reads no option (the same board question, review)",
        (name) => {
            expect(dslSelfConsumingOption(getCardByName(name))).toBeUndefined();
        }
    );

    it("prices the activation cost: the option nets the effect against the mana it costs", () => {
        const clue = dslSelfConsumingOption(tokenDef("Clue"))!;
        const food = dslSelfConsumingOption(tokenDef("Food"))!;
        expect(clue.ceiling).toBeGreaterThan(0);
        expect(food.ceiling).toBeGreaterThan(0);
        // A card drawn is worth more than three life for the same {2}.
        expect(clue.ceiling).toBeGreaterThan(food.ceiling);
        expect(clue.uplift).toBeLessThan(clue.ceiling);
    });

    it("a cost the reader cannot price reads no option (Blood's discard is priced; the rummage nets nothing)", () => {
        expect(dslSelfConsumingOption(tokenDef("Blood"))).toBeUndefined();
    });

    it("lifts by the uplift, never past the ceiling, never below the worth it was given", () => {
        expect(withSelfConsumingOption(8, { uplift: 10, ceiling: 30 })).toBe(
            18
        );
        expect(withSelfConsumingOption(8, { uplift: 10, ceiling: 12 })).toBe(
            12
        );
        expect(withSelfConsumingOption(40, { uplift: 10, ceiling: 12 })).toBe(
            40
        );
        expect(withSelfConsumingOption(8, undefined)).toBe(8);
    });
});

// A non-creature whose only clause is a self-consuming ability the option
// reader prices is a Complete Script (ADR 0151): it reads its own number —
// nothing from other scripts, lifted by the option — never the Latent Floor.
describe("a priced self-consuming ability completes its card's script", () => {
    const VAULT = {
        id: "self-consuming-vault-probe",
        name: "Self-Consuming Vault Probe",
        rarity: "common",
        types: ["Artifact"],
        manaCost: { generic: 4 },
        activatedAbilities: [
            {
                id: "self-consuming-vault-probe-draw",
                cost: { mana: { generic: 2 }, sacrifice: true },
                effects: [{ op: "draw", player: "controller", count: 2 }],
            },
        ],
    } as unknown as CardDefinition;

    it("reads the option's lift over nothing, not over the `base + MV` floor", () => {
        const option = dslSelfConsumingOption(VAULT);
        expect(option).toBeDefined();
        const worth = withTemporaryDefinition(VAULT, () =>
            cardValueById(VAULT.id)
        );
        expect(worth).toBe(withSelfConsumingOption(0, option));
        expect(worth).toBeLessThan(nonCreatureBodyRaw(4));
    });

    it("a cost the reader cannot price keeps the floor", () => {
        const unpriced = {
            ...VAULT,
            activatedAbilities: [
                {
                    ...VAULT.activatedAbilities![0],
                    cost: {
                        sacrifice: true,
                        addCounter: { type: "charge", count: 1 },
                    },
                },
            ],
        } as unknown as CardDefinition;
        expect(
            withTemporaryDefinition(unpriced, () => cardValueById(unpriced.id))
        ).toBe(nonCreatureBodyRaw(4));
    });
});

function handSize(state: GameState, playerId: string): number {
    return state.players.find((p) => p.id === playerId)!.hand.length;
}

// Issue #9597 — the same option when its target can be a permanent its
// controller does not control: read against the board, at its best legal
// victim there (CR 115.1c — the target is chosen on the board at activation).

function on(name: string, owner: "me" | "opp", zone = "battlefield") {
    return { name, owner, zone } as ScenarioCard;
}

/** The permanent named `name` that `owner` controls on `state`. */
function permanent(
    state: GameState,
    name: string,
    owner: "me" | "opp"
): CardInstanceState {
    const me = seatPlayerId(state, "me");
    const player = state.players.find((p) =>
        owner === "me" ? p.id === me : p.id !== me
    )!;
    const found = [...player.battlefield, ...player.hand].find(
        (c) => tryGetDefinition(String(c.card.id))?.name === name
    );
    expect(found, `${owner} must have a ${name}`).toBeDefined();
    return found!;
}

/** `name`'s realised worth on a board of `cards` (no lands). */
function realised(cards: ScenarioCard[], name: string): number {
    const state = buildBladeState(board(cards));
    return permanentRealisedValue(state, permanent(state, name, "me"));
}

describe("a self-consuming ability's foreign target is read on the board (issue #9597)", () => {
    const SEAL = "Seal of Cleansing";
    const floor = () => realised([on(SEAL, "me")], SEAL);

    // The Disk, not the tighter Jitte below: on the Jitte the option sits at
    // the floor or a hair above it, as the fitted weights move.
    it.each(["Ornithopter", "Nevinyrral's Disk"])(
        "the Seal in play reads above its floor beside the opponent's %s, and below the artifact it would destroy",
        (artifact) => {
            const state = buildBladeState(
                board([on(SEAL, "me"), on(artifact, "opp")])
            );
            const seal = permanentRealisedValue(
                state,
                permanent(state, SEAL, "me")
            );
            const victim = permanentRealisedValue(
                state,
                permanent(state, artifact, "opp")
            );
            expect(seal).toBeGreaterThan(floor());
            expect(seal).toBeLessThan(victim);
        }
    );

    it("trading the Seal for the opponent's artifact never reads as a loss (issue #5145's invariant)", () => {
        // Umezawa's Jitte is the tight board: the smallest victim the Seal
        // still reads an option against, where the Seal's own presence is
        // what would tip the trade into a loss.
        const state = buildBladeState(
            board([on(SEAL, "me"), on("Umezawa's Jitte", "opp")])
        );
        const me = seatPlayerId(state, "me");
        const jitte = permanent(state, "Umezawa's Jitte", "opp");
        const before = evaluate(state, me);
        const activation = enumerateMoves(state, me).find(
            (m) =>
                m.kind === "activate-ability" &&
                m.targets.some((t) => t.id === jitte.id)
        );
        expect(
            activation,
            "the Seal must be able to aim at the Jitte"
        ).toBeDefined();
        applyMoveInSearch(state, me, activation!);
        for (let i = 0; i < 4 && state.stack.length > 0; i++) {
            const owed = decidingPlayer(state);
            if (!owed) break;
            applyMoveInSearch(state, owed, { kind: "pass" });
        }
        // The trade really happened: both artifacts are gone.
        expect(
            state.players.flatMap((p) => p.battlefield).map((c) => c.id)
        ).not.toContain(jitte.id);
        expect(evaluate(state, me)).toBeGreaterThanOrEqual(before);
    });

    it("with no opposing permanent its target could name, the option reads nothing (the bot's own artifact is no victim)", () => {
        const optionBeside = (owner: "me" | "opp") => {
            const state = buildBladeState(
                board([on(SEAL, "me"), on("Umezawa's Jitte", owner)])
            );
            const lens = handLatentLens(
                state,
                seatPlayerId(state, "me"),
                permanent(state, SEAL, "me")
            );
            expect(lens, "the board must lend a lens").toBeDefined();
            return dslSelfConsumingOption(
                getCardByName(SEAL),
                contextFreeGrounding(),
                lens
            );
        };
        expect(optionBeside("me")).toBeUndefined();
        // The same board with the Jitte across the table reads one.
        expect(optionBeside("opp")).toBeDefined();
    });

    it.each([
        ["Bear Trap", "Grizzly Bears"],
        ["Aeolipile", "Grizzly Bears"],
    ])(
        "%s's damage, priced flat whatever it hits, reads no board option beside the opponent's %s (fail-closed)",
        (source, creature) => {
            expect(
                realised([on(source, "me"), on(creature, "opp")], source)
            ).toBe(realised([on(source, "me")], source));
        }
    );

    it("a land's option reads the board too: Strip Mine beside the opponent's Library of Alexandria", () => {
        const state = buildBladeState(
            board([on("Strip Mine", "me"), on("Library of Alexandria", "opp")])
        );
        const strip = permanentRealisedValue(
            state,
            permanent(state, "Strip Mine", "me")
        );
        expect(strip).toBeGreaterThan(
            realised([on("Strip Mine", "me")], "Strip Mine")
        );
        expect(strip).toBeLessThan(
            permanentRealisedValue(
                state,
                permanent(state, "Library of Alexandria", "opp")
            )
        );
    });

    it("the Seal in hand reads the same board: above its context-free worth beside the opponent's Ornithopter", () => {
        const state = buildBladeState(
            board([on(SEAL, "me", "hand"), on("Ornithopter", "opp")])
        );
        const seal = permanent(state, SEAL, "me");
        const lens = handLatentLens(state, seatPlayerId(state, "me"), seal);
        expect(cardValue(state, seal, lens)).toBeGreaterThan(
            cardValue(state, seal)
        );
    });
});
