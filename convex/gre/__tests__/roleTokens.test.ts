// Role tokens (issue #14008): Aura tokens an effect creates attached to an
// object, and the uniqueness of Roles.
//
//  - CR 111.10k — the Monster Role: enchant creature, "Enchanted creature gets
//    +1/+1 and has trample."
//  - CR 303.4i — a token Aura that can't legally enchant the named object
//    isn't created.
//  - CR 303.7a / CR 704.5z — one Role per controller per permanent, the most
//    recent timestamp stays.
//
// The spell is Monstrous Rage as the oracle compiler emits it, resolved
// through the real funnel (`pushSpell` → `resolveTopOfStack`).

import { describe, expect, it } from "vitest";
import { compileCard } from "../../oracle/compile";
import {
    getCardByName,
    getDefinition,
    registerTokenDefinition,
    tokenDefinitionId,
    tokenSpecFromDefinitionId,
} from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import { MONSTER_ROLE_TOKEN } from "../../cards/sharedTokens";
import type { EffectOp, TokenSpec } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { checkRoleUniquenessSBA, checkStateBasedActions } from "../sba";
import {
    createTokenPermanents,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const BEARS = getCardByName("Grizzly Bears").id;
const MONSTER = MONSTER_ROLE_TOKEN as TokenSpec;

const RAGE_ID = "test-monstrous-rage";
const compiled = compileCard({
    oracleId: "roles-monstrous-rage",
    name: "Monstrous Rage",
    manaCost: "{R}",
    typeLine: "Instant",
    oracleText:
        "Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has trample.)",
    layout: "normal",
});
if (compiled.state !== "unparsed")
    registerTokenDefinition({
        ...compiled.definition,
        id: RAGE_ID,
        rarity: "uncommon",
    });

function board(overrides: Partial<CardInstanceState> = {}): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS, { id: "bear", ...overrides }),
                    makeInstance(BEARS, { id: "other" }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function roles(state: GameState): CardInstanceState[] {
    return state.players.flatMap((p) =>
        p.battlefield.filter((c) => c.subtypes.includes("Role"))
    );
}

function bear(state: GameState): CardInstanceState {
    return state.players[0].battlefield.find((c) => c.id === "bear")!;
}

function castRage(state: GameState, casterId = "p1"): void {
    pushSpell(state, RAGE_ID, casterId, [{ type: "permanent", id: "bear" }]);
    resolveTopOfStack(state);
    checkStateBasedActions(state);
}

describe("Monster Role token (CR 111.10k)", () => {
    it("is created attached to the target, which gets +1/+1 and trample", () => {
        const state = board();
        castRage(state);
        const [role, ...rest] = roles(state);
        expect(rest).toEqual([]);
        expect(role).toMatchObject({
            isToken: true,
            attachedTo: "bear",
            controllerId: "p1",
            types: ["Enchantment"],
            subtypes: ["Aura", "Role"],
        });
        // 2/2, +2/+0 from the spell, +1/+1 from the Role.
        expect(getEffectivePower(state, bear(state))).toBe(5);
        expect(getEffectiveToughness(state, bear(state))).toBe(3);
        const wire = projectPublicState(state, 1, "p2");
        const seen = wire.players
            .flatMap((p) => p.battlefield)
            .filter((c) => c.id === "bear" || c.id === role.id);
        expect(seen.find((c) => c.id === role.id)?.attachedTo).toBe("bear");
        expect(seen.find((c) => c.id === "bear")?.staticAbilities).toContain(
            "trample"
        );
    });

    it("announces the attachment as the token enters (CR 701.3a)", () => {
        const state = board();
        createTokenPermanents(state, MONSTER, "p1", 1, undefined, {
            attachTo: "bear",
        });
        const kinds = (state.pendingEvents ?? []).map((e) => e.type);
        expect(kinds).toContain("PERMANENT_ENTERED");
        expect(kinds).toContain("PERMANENT_ATTACHED");
    });

    it("isn't created when it can't enchant the object (CR 303.4i)", () => {
        const state = board({ types: ["Artifact"] });
        const ids = createTokenPermanents(state, MONSTER, "p1", 1, undefined, {
            attachTo: "bear",
        });
        expect(ids).toEqual([]);
        expect(roles(state)).toEqual([]);
        expect((state.pendingEvents ?? []).map((e) => e.type)).not.toContain(
            "TOKENS_CREATED"
        );
    });

    it("isn't created when the object left before resolution (CR 303.4i)", () => {
        const sourceId = "test-role-maker";
        registerTokenDefinition({
            id: sourceId,
            name: sourceId,
            rarity: "common",
            types: ["Creature"],
            power: 2,
            toughness: 2,
            activatedAbilities: [
                {
                    id: "make-role",
                    oracleText:
                        "Create a Monster Role token attached to this creature.",
                    cost: {},
                    useStack: true,
                    effects: [
                        {
                            op: "createToken",
                            token: MONSTER_ROLE_TOKEN,
                            controller: "controller",
                            attachTo: { ref: "$source" },
                        },
                    ],
                },
            ],
        });
        const state = board();
        const maker = makeInstance(sourceId, { id: "maker" });
        state.players[0].battlefield.push(maker);
        resolveActivated(state, maker, "make-role");
        expect(roles(state).map((c) => c.attachedTo)).toEqual(["maker"]);

        removePermanentTo(state, "maker", "graveyard");
        checkStateBasedActions(state);
        state.pendingEvents = [];
        resolveActivated(state, maker, "make-role");
        expect(roles(state)).toEqual([]);
        expect((state.pendingEvents ?? []).map((e) => e.type)).not.toContain(
            "TOKENS_CREATED"
        );
    });

    it("goes to the graveyard and ceases to exist when its host leaves (CR 704.5m)", () => {
        const state = board();
        castRage(state);
        expect(roles(state)).toHaveLength(1);
        removePermanentTo(state, "bear", "hand");
        checkStateBasedActions(state);
        expect(roles(state)).toEqual([]);
        expect(state.players[0].graveyard.some((c) => c.isToken)).toBe(false);
    });

    it("its id decodes to the same token, enchant ability included (CR 111.3)", () => {
        const id = tokenDefinitionId(MONSTER);
        expect(getDefinition(id).targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
        expect(tokenSpecFromDefinitionId(id)).toEqual(MONSTER);
    });
});

describe("Role uniqueness (CR 303.7a, CR 704.5z)", () => {
    it("keeps only the newest Role one player controls on a permanent", () => {
        const state = board();
        castRage(state);
        const [first] = roles(state);
        castRage(state);
        const left = roles(state);
        expect(left).toHaveLength(1);
        expect(left[0].id).not.toBe(first.id);
        // +2/+0 twice, ONE Role.
        expect(getEffectivePower(state, bear(state))).toBe(7);
    });

    it("goes by timestamp, not by battlefield order", () => {
        const state = board();
        castRage(state);
        createTokenPermanents(state, MONSTER, "p1", 1, undefined, {
            attachTo: "bear",
        });
        const [older, newer] = roles(state);
        state.players[0].battlefield.reverse();
        expect(checkRoleUniquenessSBA(state)).toBe(true);
        expect(roles(state).map((c) => c.id)).toEqual([newer.id]);
        expect(older.id).not.toBe(newer.id);
    });

    it("leaves Roles controlled by different players, or on different permanents", () => {
        const state = board();
        castRage(state, "p1");
        castRage(state, "p2");
        createTokenPermanents(state, MONSTER, "p1", 1, undefined, {
            attachTo: "other",
        });
        checkStateBasedActions(state);
        expect(roles(state)).toHaveLength(3);
        expect(checkRoleUniquenessSBA(state)).toBe(false);
    });
});

describe("createToken's attachTo and enchant travel together (CR 303.4i)", () => {
    const attached = {
        op: "createToken" as const,
        token: MONSTER_ROLE_TOKEN,
        controller: "controller" as const,
        attachTo: { target: 0 },
    };

    const errorsOf = (effect: EffectOp) =>
        validateEffectScript({
            id: "role",
            name: "Role",
            targetRequirement: { type: "Creature", count: 1 },
            effects: JSON.parse(JSON.stringify([effect])) as EffectOp[],
        });

    it("accepts the pair and refuses either alone", () => {
        expect(errorsOf(attached)).toEqual([]);
        expect(errorsOf({ ...attached, attachTo: undefined })).not.toEqual([]);
        expect(
            errorsOf({
                ...attached,
                token: { ...MONSTER_ROLE_TOKEN, enchant: undefined },
            })
        ).not.toEqual([]);
    });
});
