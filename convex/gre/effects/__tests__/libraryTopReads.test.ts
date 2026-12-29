// The top card of a library as an object a later instruction reads: `reveal`
// of the top N alone (CR 701.20a), `picksMatchFilter` and `sum` looked up in
// the library the card never left (CR 701.20b), and the mana value of the
// spell a cast trigger names (CR 202.3e — X counts on the stack, and is 0 in
// any other zone).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { projectPublicState } from "../../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { applyMayPaySubmit } from "../../pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack, type GameState } from "../../state";
import { tryAutoCommitPendingCast } from "../../../game";
import { validateEffectScript, type EffectScriptHost } from "../validate";

function define(id: string, rest: Partial<CardDefinition>): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        ...rest,
    } as CardDefinition);
    return id;
}

const THREE_DROP = define("test-ltr-three", {
    manaCost: { U: 1, generic: 2 },
    types: ["Instant"],
});
const X_SPELL = define("test-ltr-x", { manaCost: { X: "X", U: 1 } });
const ONE_DROP = define("test-ltr-one", {
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
});
const LAND = define("test-ltr-land", { types: ["Land"] });

const REVEAL_TOP: EffectOp = {
    op: "reveal",
    player: "controller",
    zone: "library",
    count: 1,
    bind: "$top",
};
const LOSE_ITS_VALUE: EffectOp = {
    op: "loseLife",
    player: "controller",
    amount: {
        sum: {
            of: { ref: "$top" },
            read: "manaValue",
            zone: "library",
            player: "controller",
        },
    },
};
const IF_INSTANT: EffectOp = {
    op: "if",
    predicate: {
        picksMatchFilter: { ref: "$top" },
        player: "controller",
        zone: "library",
        filter: { type: ["Instant", "Sorcery"] },
    },
    then: [{ op: "gainLife", player: "controller", amount: 5 }],
};

const withLibrary = (cards: string[]) =>
    makeState({
        players: [
            makePlayer("p1", {
                library: cards.map((cardId, i) =>
                    makeInstance(cardId, {
                        id: `lib${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });

let n = 0;
function resolveScript(effects: EffectOp[], cards: string[]): GameState {
    const state = withLibrary(cards);
    pushSpell(state, define(`test-ltr-spell-${n++}`, { effects }), "p1");
    resolveTopOfStack(state);
    return state;
}

const life = (state: GameState) => getPlayer(state, "p1").life;
const BASE_LIFE = life(withLibrary([]));

describe("reveal of the top card alone (CR 701.20a)", () => {
    it("shows every player the top card, and only that one; it stays on top", () => {
        const state = resolveScript([REVEAL_TOP], [THREE_DROP, ONE_DROP]);
        const seen = JSON.stringify(projectPublicState(state, 1, "p2"));
        expect(seen).toContain(THREE_DROP);
        expect(seen).not.toContain(ONE_DROP);
        expect(getPlayer(state, "p1").library.map((c) => c.id)).toEqual([
            "lib0",
            "lib1",
        ]);
    });

    it("reads the card's type in the library it never left", () => {
        const gains = (top: string) =>
            life(resolveScript([REVEAL_TOP, IF_INSTANT], [top, ONE_DROP]));
        expect(gains(THREE_DROP)).toBe(BASE_LIFE + 5);
        expect(gains(ONE_DROP)).toBe(BASE_LIFE);
    });

    it("reads its mana value, X being 0 off the stack (CR 202.3e)", () => {
        const loses = (cards: string[]) =>
            life(resolveScript([REVEAL_TOP, LOSE_ITS_VALUE], cards));
        expect(loses([THREE_DROP, ONE_DROP])).toBe(BASE_LIFE - 3);
        expect(loses([X_SPELL, THREE_DROP])).toBe(BASE_LIFE - 1);
        expect(loses([])).toBe(BASE_LIFE);
    });
});

const COUNTER_IF_SAME: EffectOp[] = [
    {
        op: "mayPay",
        player: "controller",
        prompt: "Reveal the top card of your library?",
        bind: "$may",
    },
    {
        op: "if",
        predicate: { binding: "$may" },
        then: [
            REVEAL_TOP,
            {
                op: "if",
                predicate: { picksNonEmpty: { ref: "$top" } },
                then: [
                    {
                        op: "if",
                        predicate: {
                            left: {
                                manaValue: { of: { ref: "$event.spell" } },
                            },
                            op: "eq",
                            right: {
                                sum: {
                                    of: { ref: "$top" },
                                    read: "manaValue",
                                    zone: "library",
                                    player: "controller",
                                },
                            },
                        },
                        then: [
                            { op: "counter", target: { ref: "$event.spell" } },
                        ],
                    },
                ],
            },
        ],
    },
];
const WATCHER = define("test-ltr-watcher", {
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "watch",
            oracleText: "Whenever an opponent casts a spell, …",
            head: { kind: "spell-cast", scope: "opponent" },
            effects: COUNTER_IF_SAME,
        },
    ],
} as Partial<CardDefinition>);
const FREE_SPELL = define("test-ltr-free", {});

function castInto(spell: string, library: string[], chosenX?: number) {
    const state = withLibrary(library);
    getPlayer(state, "p1").battlefield = [
        makeInstance(WATCHER, {
            id: "watcher",
            controllerId: "p1",
            ownerId: "p1",
        }),
    ];
    const caster = getPlayer(state, "p2");
    caster.hand = [
        makeInstance(spell, {
            id: "cast",
            controllerId: "p2",
            ownerId: "p2",
            zone: "hand",
        }),
    ];
    caster.manaPool = { W: 0, U: 9, B: 0, R: 0, G: 9, C: 0 };
    state.activePlayerId = "p2";
    state.priorityPlayerId = "p2";
    state.pendingCast = {
        playerId: "p2",
        cardInstanceId: "cast",
        manaCost:
            chosenX === undefined ? { generic: 0 } : { U: 1, generic: chosenX },
        tappedLandIds: [],
        ...(chosenX === undefined ? {} : { chosenX }),
    };
    tryAutoCommitPendingCast(state, "p2");
    resolveTopOfStack(state);
    return state;
}

function accept(state: GameState, yes: boolean): boolean {
    const head = state.pendingChoices![0]!;
    applyMayPaySubmit(state, {
        playerId: head.playerId,
        accept: yes,
    });
    return !state.stack.some((s) => s.id === "cast");
}

describe("the mana value of the spell that triggered (CR 202.3e)", () => {
    it.each([
        ["equal", THREE_DROP, [THREE_DROP], undefined, true],
        ["different", THREE_DROP, [ONE_DROP], undefined, false],
        ["X counted on the stack", X_SPELL, [THREE_DROP], 2, true],
        ["X not dropped to 0", X_SPELL, [ONE_DROP], 2, false],
        ["a 0-cost spell and a land", FREE_SPELL, [LAND], undefined, true],
        ["a 0-cost spell and no card", FREE_SPELL, [], undefined, false],
    ])("%s", (_name, spell, library, x, countered) => {
        const state = castInto(spell, library, x);
        expect(accept(state, true)).toBe(countered);
    });

    it("declined: nothing is revealed, nothing is countered", () => {
        const state = castInto(THREE_DROP, [THREE_DROP]);
        expect(accept(state, false)).toBe(false);
        expect(getPlayer(state, "p1").library[0]?.knownTo ?? []).toEqual([]);
    });
});

describe("validator", () => {
    const errors = (effects: EffectOp[]) =>
        validateEffectScript({
            name: "Probe",
            types: ["Sorcery"],
            effects,
        } as unknown as EffectScriptHost);

    it("accepts the library reads", () => {
        expect(errors([REVEAL_TOP, IF_INSTANT, LOSE_ITS_VALUE])).toEqual([]);
    });

    it.each([
        ["a count on a hand", { zone: "hand", count: 1 }],
        ["a count of none", { zone: "library", count: 0, bind: "$t" }],
    ])("refuses %s", (_name, rest) => {
        expect(
            errors([
                { op: "reveal", player: "controller", ...rest } as EffectOp,
            ])
        ).not.toEqual([]);
    });

    it("refuses the triggering spell where only a permanent is read", () => {
        expect(
            errors([
                {
                    op: "gainLife",
                    player: "controller",
                    amount: {
                        counters: {
                            of: { ref: "$event.spell" },
                            type: "+1/+1",
                        },
                    },
                } as EffectOp,
            ])
        ).not.toEqual([]);
    });
});
