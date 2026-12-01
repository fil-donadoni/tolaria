// ori — colorless cards (ADR 0043 colour split).
//
// Modern Scryfall oracle text is authoritative (ADR 0004); canonical
// name/cost/types/P-T are from Scryfall (id = ORI paper printing).

import { defineCard, type GameEvent, type PermanentView } from "../../types";

// Hangarback Walker — {X}{X} Artifact Creature — Construct 0/0 (issue #10584).
//
// Three Oracle lines, three already-exercised shapes — no new Op:
//   1. "This creature enters with X +1/+1 counters on it." — a CR 614.1c
//      replacement, the `entersWith.counters` channel Walking Ballista
//      (sets/aer/colorless.cards.ts) shares; {X}{X} is `X: "X"` + `xFactor: 2`.
//   2. The dies trigger counts +1/+1 counters on a source that has left the
//      battlefield: a leaves-the-battlefield ability looks back in time
//      (CR 603.10a) and the count is last-known information (CR 608.2h), read
//      by the `counters` EffectValue on `$source` and fed to `createToken`'s
//      `count`.
//   3. "{1}, {T}: Put a +1/+1 counter on this creature." — `counters` add.
// hand-tail: When this creature dies, create a 1/1 colorless Thopter artifact creature token with flying for each +1/+1 counter on this creature. (#10584)
export const hangarbackWalker = defineCard(() => ({
    id: "791c21fb-fc78-4106-9a42-abc73f41ab8b",
    rarity: "rare",
    name: "Hangarback Walker",
    oracleText:
        "This creature enters with X +1/+1 counters on it.\nWhen this creature dies, create a 1/1 colorless Thopter artifact creature token with flying for each +1/+1 counter on this creature.\n{1}, {T}: Put a +1/+1 counter on this creature.",
    manaCost: { X: "X", xFactor: 2 },
    types: ["Artifact", "Creature"],
    subtypes: ["Construct"],
    power: 0,
    toughness: 0,
    entersWith: { counters: [{ type: "+1/+1", count: "X" }] },
    triggeredAbilities: [
        {
            id: "hangarback-walker-dies-thopters",
            oracleText:
                "When this creature dies, create a 1/1 colorless Thopter artifact creature token with flying for each +1/+1 counter on this creature.",
            event: "CREATURE_DIED",
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "CREATURE_DIED" &&
                event.creatureInstanceId === self.id,
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Thopter",
                        types: ["Artifact", "Creature"],
                        subtypes: ["Thopter"],
                        power: 1,
                        toughness: 1,
                        staticAbilities: ["flying"],
                        colors: [],
                    },
                    controller: "controller",
                    count: {
                        counters: { of: { ref: "$source" }, type: "+1/+1" },
                    },
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "hangarback-walker-grow",
            oracleText: "{1}, {T}: Put a +1/+1 counter on this creature.",
            cost: { mana: { X: 1 }, tap: true },
            useStack: true,
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
}));
