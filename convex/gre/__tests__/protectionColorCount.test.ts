// CR 702.16a — protection from a COLOUR-COUNT quality: "protection from
// multicolored" (CR 105.2b, two or more of the five colours) and its twin
// "protection from monocolored" (CR 105.2a, exactly one). Parsed by the one
// `parseProtectionQuality`, matched by the one `isProtectedFrom` predicate,
// so each CR 702.16b–f consult site below reads the same verdict.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateBlockerEligibility } from "../combat";
import {
    isProtectedFrom,
    isProtectedFromSource,
    parseProtectionQualities,
    parseProtectionQuality,
    type ProtectionSourceView,
} from "../protection";
import { getLegalTargets, pendingTargetingSource } from "../rules";
import { applyAllCombatDamage } from "../phases";
import { checkAuraAttachmentSBA } from "../sba";
import type { Color } from "../../cards/types";
import type { CardInstanceState, GameState } from "../state";

const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // {1}{G} Creature
const BLESSING = "f131fd27-18da-47ca-b59f-135bcac83abd"; // {W}{W} Aura — enchant creature

const MULTI = "protection from multicolored";
const MONO = "protection from monocolored";

function bears(
    id: string,
    colors: readonly Color[],
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(GRIZZLY_BEARS, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        colorOverride: [...colors],
        ...overrides,
    });
}

function warded(ability: string, controllerId = "p1"): CardInstanceState {
    return makeInstance(GRIZZLY_BEARS, {
        id: "warded",
        controllerId,
        ownerId: controllerId,
        staticAbilities: [ability],
    });
}

function view(colors: readonly Color[]): ProtectionSourceView {
    return {
        colors,
        types: ["Creature"],
        supertypes: [],
        subtypes: [],
        controllerId: "p2",
        isSpell: false,
    };
}

describe("parseProtectionQuality — colour-count qualities (CR 105.2a/b)", () => {
    it("names multicolored and monocolored, any case", () => {
        expect(parseProtectionQuality(MULTI)).toEqual({
            kind: "color-count",
            count: "multicolored",
        });
        expect(parseProtectionQuality("Protection from Monocolored")).toEqual({
            kind: "color-count",
            count: "monocolored",
        });
    });

    it("joins other qualities under CR 702.16g", () => {
        expect(
            parseProtectionQualities(
                "protection from monocolored and from colorless"
            )
        ).toEqual([
            { kind: "color-count", count: "monocolored" },
            { kind: "color", color: "C" },
        ]);
    });

    it("fails closed on a near-miss word", () => {
        expect(parseProtectionQuality("protection from multicolor")).toBeNull();
        expect(parseProtectionQuality("protection from bicolored")).toBeNull();
    });
});

describe("isProtectedFrom — colour count of the source (CR 105.2)", () => {
    it("multicolored bars two or more colours, never one or none", () => {
        const target = warded(MULTI);
        expect(isProtectedFrom(target, view(["W", "U"]))).toBe(true);
        expect(isProtectedFrom(target, view(["W", "U", "B", "R", "G"]))).toBe(
            true
        );
        expect(isProtectedFrom(target, view(["R"]))).toBe(false);
        expect(isProtectedFrom(target, view([]))).toBe(false);
    });

    it("monocolored bars exactly one colour, never two or none", () => {
        const target = warded(MONO);
        expect(isProtectedFrom(target, view(["G"]))).toBe(true);
        expect(isProtectedFrom(target, view(["G", "W"]))).toBe(false);
        expect(isProtectedFrom(target, view([]))).toBe(false);
    });

    it("reads colours LIVE — a colour-changed permanent is judged by what it is now", () => {
        const target = warded(MULTI);
        expect(
            isProtectedFromSource(target, bears("gold", ["R", "G"]), false)
        ).toBe(true);
        expect(isProtectedFromSource(target, bears("mono", ["G"]), false)).toBe(
            false
        );
    });

    it("has NO controller exception — the controller's own gold source is barred", () => {
        const target = warded(MULTI, "p1");
        const own = bears("own", ["W", "B"], {
            controllerId: "p1",
            ownerId: "p1",
        });
        expect(isProtectedFromSource(target, own, false)).toBe(true);
    });
});

describe("CR 702.16b — the offered set honours the colour count", () => {
    function offeredTo(sourceId: string): string[] {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [warded(MULTI)] }),
                makePlayer("p2", {
                    battlefield: [
                        bears("gold", ["U", "R"]),
                        bears("mono", ["R"]),
                    ],
                }),
            ],
        });
        const source = pendingTargetingSource(state, sourceId, "ability");
        return getLegalTargets(
            state,
            { type: "Creature", count: 1 },
            source,
            "p2",
            undefined,
            [],
            undefined
        ).map((t) => t.id);
    }

    it("a gold source is not offered the creature; a mono source is", () => {
        expect(offeredTo("gold")).not.toContain("warded");
        expect(offeredTo("mono")).toContain("warded");
    });
});

describe("CR 702.16c — can't be enchanted by a multicolored Aura", () => {
    it("a gold Aura falls off (CR 704.5m); a mono Aura stays", () => {
        const host = warded(MULTI);
        const gold = makeInstance(BLESSING, {
            id: "gold-aura",
            controllerId: "p2",
            ownerId: "p2",
            attachedTo: host.id,
            colorOverride: ["W", "U"],
        });
        const mono = makeInstance(BLESSING, {
            id: "mono-aura",
            controllerId: "p2",
            ownerId: "p2",
            attachedTo: host.id,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [host] }),
                makePlayer("p2", { battlefield: [gold, mono] }),
            ],
        });
        checkAuraAttachmentSBA(state);
        const ids = state.players[1].battlefield.map((c) => c.id);
        expect(ids).not.toContain("gold-aura");
        expect(ids).toContain("mono-aura");
    });
});

describe("CR 702.16e — combat damage from a multicolored source is prevented", () => {
    /** p2 attacks with `attacker`; the warded creature (p1) blocks it. */
    function combatDamage(colors: readonly Color[]): number {
        const attacker = bears("attacker", colors, { isAttacking: true });
        const blocker = warded(MULTI);
        blocker.isBlocking = true;
        const state = makeState({
            phase: "COMBAT_DAMAGE",
            activePlayerId: "p2",
            players: [
                makePlayer("p1", { battlefield: [blocker] }),
                makePlayer("p2", { battlefield: [attacker] }),
            ],
            combat: {
                confirmed: true,
                attackerIds: ["attacker"],
                blockerAssignments: { warded: ["attacker"] },
                blockedAttackerIds: ["attacker"],
                blockersConfirmed: true,
                damageConfirmed: false,
            } as GameState["combat"],
        });
        applyAllCombatDamage(state, { attacker: { warded: 1 } });
        return (
            state.players[0].battlefield.find((c) => c.id === "warded")
                ?.damageMarked ?? 0
        );
    }

    it("a gold attacker deals no damage; a mono attacker does", () => {
        expect(combatDamage(["B", "G"])).toBe(0);
        expect(combatDamage(["G"])).toBe(1);
    });
});

describe("CR 702.16f — a multicolored creature can't block it", () => {
    it("a gold blocker is ineligible; a mono blocker blocks", () => {
        const attacker = warded(MULTI);
        const gold = bears("gold", ["W", "G"]);
        const mono = bears("mono", ["W"]);
        const battlefield = [gold, mono];
        expect(
            validateBlockerEligibility(attacker, gold, battlefield).eligible
        ).toBe(false);
        expect(
            validateBlockerEligibility(attacker, mono, battlefield).eligible
        ).toBe(true);
    });
});

describe("wire format — the verdict survives projectPublicState", () => {
    it("the client sees the same answer on the projected objects", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [warded(MULTI)] }),
                makePlayer("p2", { battlefield: [bears("gold", ["U", "B"])] }),
            ],
        });
        const projected = projectPublicState(state, 1, "p2");
        expect(
            isProtectedFromSource(
                projected.players[0]
                    .battlefield[0] as unknown as CardInstanceState,
                projected.players[1]
                    .battlefield[0] as unknown as CardInstanceState,
                false
            )
        ).toBe(true);
    });
});
