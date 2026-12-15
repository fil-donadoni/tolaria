// The combat Trigger Heads' shared filter parameters (ADR 0182 §3, issue
// #12687), through the expanded ability's answer to events.
//
// Each widened parameter is a shared field of its head, never a field wired
// for one card (issue #1917):
//
//  1. `attacks-unblocked.scope` — CR 509.1h / 508.3f: WHOSE creature attacks
//     and isn't blocked ("enchanted creature", "a creature you control").
//  2. `objectFilter` on the per-pair block heads — CR 509.3b / 509.3d: the
//     creature on the OTHER side of the pair ("becomes blocked by a GREEN
//     creature", "blocks a WHITE creature").
//  3. `attacks.attacking: "player"` — CR 508.3a: "whenever [a creature]
//     attacks [a player]" — an attacker aimed at a planeswalker or a battle
//     is not one.
//  4. `attacks.attackersAtLeast` — CR 508.1: a count of the declaration
//     ("two or more creatures you control attack", "equipped creature and at
//     least one other creature attack"), the twin of CR 506.5's `alone`.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger, type TriggerHead } from "../compiledTriggers";
import type {
    GameEvent,
    PermanentView,
    TriggeredAbility,
    TriggerStateView,
} from "../types";

function expand(head: TriggerHead): TriggeredAbility {
    return resolveCompiledTrigger({
        id: "probe",
        oracleText: "probe",
        head,
        effects: [],
    });
}

/** The source: S controlled by A, optionally attached to `attachedTo`. */
function source(attachedTo?: string): PermanentView {
    return {
        id: "S",
        controllerId: "A",
        ownerId: "A",
        types: ["Creature"],
        subtypes: [],
        isTapped: false,
        card: {},
        ...(attachedTo !== undefined ? { attachedTo } : {}),
    };
}

function unblocked(attackerId: string, controller: string): GameEvent {
    return {
        type: "ATTACKER_UNBLOCKED",
        attackerId,
        attackerControllerId: controller,
        attackerTypes: ["Creature"],
        attackerSubtypes: [],
    };
}

function pair(
    attackerId: string,
    blockerId: string,
    colors: {
        attacker?: ("W" | "U" | "B" | "R" | "G")[];
        blocker?: ("W" | "U" | "B" | "R" | "G")[];
    },
    snapshot: {
        attackerToughness?: number;
        blockerToughness?: number;
        blockerSubtypes?: string[];
    } = {}
): GameEvent {
    return {
        type: "BLOCKERS_CONFIRMED",
        attackerId,
        attackerControllerId: attackerId === "S" ? "A" : "B",
        attackerTypes: ["Creature"],
        attackerSubtypes: [],
        ...(colors.attacker ? { attackerColors: colors.attacker } : {}),
        blockerId,
        blockerControllerId: blockerId === "S" ? "A" : "B",
        blockerTypes: ["Creature"],
        blockerSubtypes: snapshot.blockerSubtypes ?? [],
        ...(colors.blocker ? { blockerColors: colors.blocker } : {}),
        ...(snapshot.attackerToughness !== undefined
            ? { attackerToughness: snapshot.attackerToughness }
            : {}),
        ...(snapshot.blockerToughness !== undefined
            ? { blockerToughness: snapshot.blockerToughness }
            : {}),
    } as GameEvent;
}

function declared(attackerIds: string[], attackingPlayerId = "A"): GameEvent {
    return { type: "ATTACKERS_DECLARED", attackingPlayerId, attackerIds };
}

/** A state view whose combat aims the listed attackers at a planeswalker. */
function aimedAt(planeswalkerAttackers: string[]): TriggerStateView {
    return {
        players: [],
        activePlayerId: "A",
        combat: {
            attackerIds: [],
            blockerAssignments: {},
            attackTargets: Object.fromEntries(
                planeswalkerAttackers.map((id) => [id, "PW"])
            ),
        },
    } as unknown as TriggerStateView;
}

describe("attacks-unblocked scope (CR 509.1h, CR 508.3f)", () => {
    it("host: fires for the enchanted creature only", () => {
        const ability = expand({ kind: "attacks-unblocked", scope: "host" });
        const aura = source("H");
        expect(ability.matches(unblocked("H", "A"), aura)).toBe(true);
        expect(ability.matches(unblocked("Y", "A"), aura)).toBe(false);
        expect(ability.matches(unblocked("S", "A"), aura)).toBe(false);
        // CR 303.4b — an Aura attached to nothing has no host.
        expect(ability.matches(unblocked("H", "A"), source())).toBe(false);
    });

    it("yours: fires for any creature the source's controller controls", () => {
        const ability = expand({ kind: "attacks-unblocked", scope: "yours" });
        expect(ability.matches(unblocked("Y", "A"), source())).toBe(true);
        expect(ability.matches(unblocked("O", "B"), source())).toBe(false);
    });

    it("absent: the source itself, as before", () => {
        const ability = expand({ kind: "attacks-unblocked" });
        expect(ability.matches(unblocked("S", "A"), source())).toBe(true);
        expect(ability.matches(unblocked("Y", "A"), source())).toBe(false);
    });
});

describe("per-pair block heads' objectFilter (CR 509.3b, CR 509.3d)", () => {
    it("becomes blocked by a green creature: the blocker's colour decides", () => {
        const ability = expand({
            kind: "becomes-blocked",
            perPair: true,
            objectFilter: { colors: ["G"] },
        });
        const self = source();
        expect(ability.matches(pair("S", "O", { blocker: ["G"] }), self)).toBe(
            true
        );
        expect(ability.matches(pair("S", "O", { blocker: ["W"] }), self)).toBe(
            false
        );
        // The ATTACKER's colour is the subject's, never the object's.
        expect(
            ability.matches(
                pair("S", "O", { attacker: ["G"], blocker: ["B"] }),
                self
            )
        ).toBe(false);
        // Not the subject: another creature became blocked by a green one.
        expect(ability.matches(pair("Y", "O", { blocker: ["G"] }), self)).toBe(
            false
        );
    });

    it("blocks a white creature: the attacker's colour decides", () => {
        const ability = expand({
            kind: "blocks",
            perPair: true,
            objectFilter: { colors: ["W"] },
        });
        const self = source();
        expect(ability.matches(pair("O", "S", { attacker: ["W"] }), self)).toBe(
            true
        );
        expect(ability.matches(pair("O", "S", { attacker: ["R"] }), self)).toBe(
            false
        );
    });
});

describe("per-pair block heads' objectFilter: toughness (CR 509.3b, CR 509.3d)", () => {
    it("blocks or becomes blocked by a creature with toughness 3 or less: the OTHER side's toughness decides", () => {
        const ability = expand({
            kind: "blocks-or-becomes-blocked",
            perPair: true,
            objectFilter: { toughnessAtMost: 3 },
        });
        const self = source();
        // Self attacking: the blocker is the object.
        expect(
            ability.matches(pair("S", "O", {}, { blockerToughness: 3 }), self)
        ).toBe(true);
        expect(
            ability.matches(pair("S", "O", {}, { blockerToughness: 4 }), self)
        ).toBe(false);
        // Self blocking: the attacker is the object.
        expect(
            ability.matches(pair("O", "S", {}, { attackerToughness: 2 }), self)
        ).toBe(true);
        expect(
            ability.matches(
                pair(
                    "O",
                    "S",
                    {},
                    { attackerToughness: 5, blockerToughness: 1 }
                ),
                self
            )
        ).toBe(false);
        // No snapshot: fail closed, never a guess.
        expect(ability.matches(pair("S", "O", {}), self)).toBe(false);
    });
});

describe("attacks: attacking a player (CR 508.3a)", () => {
    it("an attacker aimed at a planeswalker is not one attacking a player", () => {
        const ability = expand({
            kind: "attacks",
            attacking: "player",
        });
        const self = source();
        expect(ability.matches(declared(["S"]), self, aimedAt([]))).toBe(true);
        expect(ability.matches(declared(["S"]), self, aimedAt(["S"]))).toBe(
            false
        );
    });
});

describe("attacks: attackersAtLeast (CR 508.1)", () => {
    it("host: equipped creature and at least one other creature attack", () => {
        const ability = expand({
            kind: "attacks",
            scope: "host",
            attackersAtLeast: 2,
        });
        const equipment = source("H");
        expect(ability.matches(declared(["H", "Y"]), equipment)).toBe(true);
        expect(ability.matches(declared(["H"]), equipment)).toBe(false);
        expect(ability.matches(declared(["Y", "S"]), equipment)).toBe(false);
        // One firing for the declaration, not one per attacker.
        expect(ability.perAttacker).toBeUndefined();
    });

    it("yours, attacking a player: two or more creatures you control attack a player", () => {
        const ability = expand({
            kind: "attacks",
            scope: "yours",
            attacking: "player",
            attackersAtLeast: 2,
        });
        const self = source();
        expect(ability.matches(declared(["Y", "H"]), self, aimedAt([]))).toBe(
            true
        );
        // One of the two attacks a planeswalker: only one attacks a player.
        expect(
            ability.matches(declared(["Y", "H"]), self, aimedAt(["H"]))
        ).toBe(false);
        expect(ability.matches(declared(["Y"]), self, aimedAt([]))).toBe(false);
        // An opponent's declaration is not yours.
        expect(
            ability.matches(declared(["O", "K"], "B"), self, aimedAt([]))
        ).toBe(false);
        expect(ability.perAttacker).toBeUndefined();
    });
});
