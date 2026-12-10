// CR 712.8e / 707.2 / 707.8 — the Lowering names a permanent whose PRESENTED
// identity is a synthesized token definition, and the rebuild restores it.
//
// A nonmodal back face has no printed name the catalogue resolves:
// `transform.ts` synthesizes it through the token codec, so a Fable of the
// Mirror-Breaker returned transformed by its chapter III presents
// `token:Reflection of Kiki-Jiki|…` while it is NOT a token. The name funnel
// sent that definition down its printed-card branch and threw — the verdict
// quiz's prod `lowering-threw` (issue #11514). A copy of such a face, or of a
// token, presents the same kind of definition.
//
// Each case is a live position put through `lowerDecision`, the seam the quiz
// refuses on: it lowers, rebuilds, and compares the rebuilt candidate list
// against the live one by canonical key.

import { describe, expect, it } from "vitest";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { lowerDecision } from "../ai/verdicts/lowering";
import { candidateMoves } from "../ai/verdicts/candidates";
import { describeMove } from "../describeMove";
import { transformPermanent } from "../transform";
import { applyCopy } from "../copy";
import { resolveTopOfStack } from "../state";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { makeState, pushSpell } from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { findTokenSpec, listTokenCatalogue } from "../../cards/tokenCatalogue";
import type { CardInstanceState, GameState } from "../state";
import {
    collectUnresolvedCardNames,
    type ScenarioCard,
    type ScenarioSpec,
} from "../../debugScenarioSpec";
import { tryGetPlaceableCardByName } from "../../cards/catalogue";

const FABLE = "Fable of the Mirror-Breaker";
const COPY_ABILITY = "reflection-of-kiki-jiki-copy";

/** "Create a token that's a copy of target creature" — the shape of the token
 *  copy the Reflection's own ability makes, castable at instant speed so the
 *  test can drive it through `resolveTopOfStack`. */
const TOKEN_COPY = "test-11514-token-copy";
registerTokenDefinition({
    id: TOKEN_COPY,
    name: TOKEN_COPY,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Instant"],
    targetRequirement: { type: ["Creature"], count: 1 },
    effects: [
        {
            op: "createTokenCopy",
            source: { target: 0 },
            controller: "controller",
        },
    ],
});

/** The same token copy WITH Reflection of Kiki-Jiki's CR 707.9 "except it
 *  has haste" clause. */
const HASTY_TOKEN_COPY = "test-12032-hasty-token-copy";
registerTokenDefinition({
    id: HASTY_TOKEN_COPY,
    name: HASTY_TOKEN_COPY,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Instant"],
    targetRequirement: { type: ["Creature"], count: 1 },
    effects: [
        {
            op: "createTokenCopy",
            source: { target: 0 },
            controller: "controller",
            except: { additionalStaticAbilities: ["haste"] },
        },
    ],
});

/** A creature token the catalogue names, for the non-token-copies-a-token
 *  shape. */
const CREATURE_TOKEN_KEY = listTokenCatalogue().find((e) =>
    findTokenSpec(e.key)?.types.includes("Creature")
)!.key;

/** My precombat main, priority mine, two untapped lands for the {1} copy
 *  activation, and Grizzly Bears as the nonlegendary creature it targets. */
function board(extra: ScenarioCard[]): GameState {
    return buildStateFromScenario(makeState(), {
        cards: [
            { name: FABLE, owner: "me" },
            { name: "Grizzly Bears", owner: "me" },
            ...extra,
        ],
        landCount: 2,
        phase: "PRECOMBAT_MAIN",
    });
}

function mine(state: GameState, name: string): CardInstanceState[] {
    const id = getCardByName(name).id;
    return state.players[0].battlefield.filter(
        (c) => (c.card as { id?: string }).id === id
    );
}

/** Resolve the token-copy spell at `target`, leaving no card behind that a
 *  spec cannot name (the test spell is registered by id only). */
function tokenCopyOf(
    state: GameState,
    target: CardInstanceState,
    spell: string = TOKEN_COPY
): void {
    pushSpell(state, spell, state.players[0].id, [
        { type: "permanent", id: target.id },
    ]);
    resolveTopOfStack(state);
    for (const p of state.players) {
        p.graveyard = p.graveyard.filter(
            (c) => (c.card as { id?: string }).id !== spell
        );
    }
}

/** The characteristics a permanent PRESENTS, and the transform markers that
 *  make the flip reversible (CR 712.8a). Sorted: rebuild order is not live
 *  order, and instance ids differ by construction. */
/** A created token's `createdBy` is `inexpressible` (ADR 0189,
 *  `gre/loweringDispositions.ts`): the rebuild reassigns the creator's
 *  instance id, so the position refuses `state-not-captured` on it alone.
 *  These tests pin the token's IDENTITY, a different cause, so the link is
 *  removed before lowering. */
function withoutCreatorLink(state: GameState): void {
    const cards = state.players[0].battlefield;
    for (let i = 0; i < cards.length; i++) delete cards[i].createdBy;
}

function presented(state: GameState): string[] {
    return state.players[0].battlefield
        .map((c) =>
            JSON.stringify({
                id: (c.card as { id?: string }).id,
                isToken: c.isToken === true,
                types: c.types,
                subtypes: c.subtypes,
                power: c.power,
                toughness: c.toughness,
                staticAbilities: c.staticAbilities,
                activatedAbilities: getEffectiveActivatedAbilities(c).map(
                    (a) => a.ability.id
                ),
                transformed: c.transformed === true,
                transformedFrom: c.transformedFrom,
                copiedFrom: c.copiedFrom,
            })
        )
        .sort();
}

/** The names `saveVerdict` would refuse, with its own two resolvers. */
function savePathUnresolved(spec: ScenarioSpec): string[] {
    return collectUnresolvedCardNames(
        spec,
        (name) => tryGetPlaceableCardByName(name) !== null,
        (name) => findTokenSpec(name) !== undefined
    );
}

/** The sentence of one live candidate that activates the copy ability — the
 *  move the Bot is judged on. */
function copyActivation(state: GameState): string {
    const botId = state.players[0].id;
    const move = candidateMoves(state, botId).find(
        (m) =>
            m.kind === "activate-ability" &&
            (m as { abilityId?: string }).abilityId === COPY_ABILITY
    );
    expect(move).toBeDefined();
    return describeMove(move!, state);
}

/** Each shape acts on the live board: the Fable, and two Clones. References
 *  are taken before any flip — a transformed Fable no longer presents its own
 *  id. */
type Board = { fable: CardInstanceState; clones: CardInstanceState[] };
const SHAPES: [string, (state: GameState, b: Board) => void][] = [
    [
        "a non-token Fable returned transformed (the prod shape)",
        (state, { fable }) => transformPermanent(state, fable),
    ],
    [
        "a non-token Clone copying the transformed Reflection",
        (state, { fable, clones }) => {
            transformPermanent(state, fable);
            applyCopy(state, clones[0], fable);
        },
    ],
    [
        "a Clone copying a Clone of the Reflection (a copy of a copy)",
        (state, { fable, clones }) => {
            transformPermanent(state, fable);
            applyCopy(state, clones[0], fable);
            applyCopy(state, clones[1], clones[0]);
        },
    ],
    [
        "a token copy of the Reflection",
        (state, { fable }) => {
            transformPermanent(state, fable);
            tokenCopyOf(state, fable);
        },
    ],
    [
        "a Clone copying the front face, then transformed (CR 707.8)",
        (state, { fable, clones }) => {
            applyCopy(state, clones[0], fable);
            transformPermanent(state, clones[0]);
            transformPermanent(state, fable);
        },
    ],
];

describe("Lowering — a presented identity that is a synthesized token definition (CR 712.8e / 707.2, issue #11514)", () => {
    for (const [label, act] of SHAPES) {
        it(`${label}: lowers, rebuilds the same permanents and offers the same candidates`, () => {
            const live = board([
                { name: "Clone", owner: "me" },
                { name: "Clone", owner: "me" },
            ]);
            act(live, {
                fable: mine(live, FABLE)[0],
                clones: mine(live, "Clone"),
            });
            withoutCreatorLink(live);

            const outcome = lowerDecision(
                live,
                live.players[0].id,
                copyActivation(live)
            );

            expect(outcome.ok ? "ok" : outcome.error).toBe("ok");
            if (!outcome.ok) return;
            expect(outcome.lowered.dropped).toEqual([]);
            // The verdict save path's name check (`convex/verdicts.ts`)
            // accepts what the Lowering wrote — a token key as `copyOf`.
            expect(savePathUnresolved(outcome.lowered.spec)).toEqual([]);
            const rebuilt = buildStateFromScenario(
                makeState(),
                outcome.lowered.spec
            );
            expect(presented(rebuilt)).toEqual(presented(live));
        });
    }

    it("a transformed Fable lowers to its FRONT face with `transformed`, and the rebuild can transform it back (CR 712.8a)", () => {
        const live = board([]);
        const fable = mine(live, FABLE)[0];
        transformPermanent(live, fable);

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(dropped).toEqual([]);
        expect(spec.cards).toContainEqual(
            expect.objectContaining({ name: FABLE, transformed: true })
        );
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const reflection = rebuilt.players[0].battlefield.find(
            (c) => c.transformed
        );
        expect(reflection?.transformedFrom).toBe(getCardByName(FABLE).id);
        transformPermanent(rebuilt, reflection!);
        expect((reflection!.card as { id?: string }).id).toBe(
            getCardByName(FABLE).id
        );
    });

    it("a non-token Clone copying a creature TOKEN names the token key as `copyOf` (CR 707.2)", () => {
        const live = buildStateFromScenario(makeState(), {
            cards: [
                { name: CREATURE_TOKEN_KEY, owner: "me", token: true },
                { name: "Clone", owner: "me" },
            ],
        });
        const token = live.players[0].battlefield.find((c) => c.isToken)!;
        applyCopy(live, mine(live, "Clone")[0], token);

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(dropped).toEqual([]);
        const clone = spec.cards.find((c) => c.name === "Clone");
        expect(findTokenSpec(clone?.copyOf ?? "")).toBeDefined();
        expect(savePathUnresolved(spec)).toEqual([]);
        expect(presented(buildStateFromScenario(makeState(), spec))).toEqual(
            presented(live)
        );
    });

    it("refuses `transformed` on a card with no nonmodal back face", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    { name: "Grizzly Bears", owner: "me", transformed: true },
                ],
            })
        ).toThrow(/no nonmodal back face/);
    });
});

// CR 707.2 / 111.1 / 707.9 — a TOKEN created as a copy of a PRINTED card
// (issue #12032). The token presents the printed definition and carries no
// `copiedFrom` (`createTokenPermanents` clears the placeholder's), so the name
// funnel's token branch threw on it. The spec places it as a `token` entry
// with `copyOf`, created through the engine's own copy-on-entry option, and
// the copy effect's "except" clause rides as `copyExcept`.
describe("Lowering — a token created as a copy of a printed card (CR 707.2 / 111.1, issue #12032)", () => {
    const CASES: [string, string, string[]][] = [
        ["a plain token copy of Grizzly Bears", TOKEN_COPY, []],
        [
            'a token copy of Grizzly Bears with an "except it has haste" clause (CR 707.9)',
            HASTY_TOKEN_COPY,
            ["haste"],
        ],
    ];
    for (const [label, spell, keywords] of CASES) {
        it(`${label}: lowers, rebuilds a TOKEN presenting the copied card and offers the same candidates`, () => {
            const live = board([]);
            // The Reflection's copy activation is the judged move, and the
            // token copy is one of its legal targets.
            transformPermanent(live, mine(live, FABLE)[0]);
            tokenCopyOf(live, mine(live, "Grizzly Bears")[0], spell);
            const liveToken = live.players[0].battlefield.find(
                (c) => c.isToken
            )!;
            expect(liveToken.staticAbilities).toEqual(keywords);
            withoutCreatorLink(live);

            const outcome = lowerDecision(
                live,
                live.players[0].id,
                copyActivation(live)
            );

            expect(outcome.ok ? "ok" : outcome.error).toBe("ok");
            if (!outcome.ok) return;
            expect(outcome.lowered.dropped).toEqual([]);
            expect(savePathUnresolved(outcome.lowered.spec)).toEqual([]);
            const rebuilt = buildStateFromScenario(
                makeState(),
                outcome.lowered.spec
            );
            const token = rebuilt.players[0].battlefield.find((c) => c.isToken);
            expect(token).toBeDefined();
            expect((token!.card as { id?: string }).id).toBe(
                getCardByName("Grizzly Bears").id
            );
            expect(token!.copiedFrom).toBeUndefined();
            expect(presented(rebuilt)).toEqual(presented(live));
        });
    }
});
