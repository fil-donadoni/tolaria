// "Becomes attached" (CR 701.3) — the `PERMANENT_ATTACHED` event and the
// compiled "Whenever this Equipment becomes attached to a creature" head.
//   - Event: every attach path queues it exactly once — Equip (the `attach` Op
//     on `$source`), the `attach` Op moving another attachment, an Aura spell
//     resolving onto its target, an Aura returned attached by `moveZone` —
//     and attaching to the host it is already on queues nothing (CR 701.3b),
//     while a move to a DIFFERENT host queues it again (CR 701.3c).
//   - Trigger: the real Enormous Energy Blade row is compiled, registered and
//     equipped; its trigger fires on the attach and taps the host
//     ("that creature" = `$event.hostPermanent`), and does not fire again on
//     an equip onto the creature it already equips.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { becameAttachedTrigger } from "../../cards/abilities/triggers/becameAttachedTrigger";
import type {
    CardDefinition,
    EffectOp,
    GameEvent,
    PermanentAttachedEvent,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { runEffectScript } from "../effects/interpreter";
import {
    buildSpellContext,
    processPendingActionTriggers,
    resolveTopOfStack,
    returnExiledForSource,
    type GameState,
} from "../state";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const unholyStrength = () =>
    getDefinition("90563f90-0127-4164-b43b-f0321dc63a1d");

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const savannahLions = () =>
    getDefinition("d05b92bd-797e-413f-a8b0-32e0937a1ee0");

const BLADE_ID = "test-permanent-attached-energy-blade";
const EQUIP = "enormous-energy-blade-equip";

const outcome = compileCard(
    oracleCard({
        name: "Enormous Energy Blade",
        manaCost: "{2}{B}",
        typeLine: "Artifact — Equipment",
        oracleText:
            "Equipped creature gets +4/+0.\nWhenever this Equipment becomes attached to a creature, tap that creature.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)",
        power: undefined,
        toughness: undefined,
    })
);
if (outcome.state === "unparsed")
    throw new Error(
        `Enormous Energy Blade unparsed: ${JSON.stringify(outcome.gaps)}`
    );
registerTokenDefinition({
    ...outcome.definition,
    id: BLADE_ID,
    rarity: "uncommon",
} as CardDefinition);

/** "Attach target Equipment to target creature." — the `attach` Op moving an
 *  attachment that is not the resolving source (issue #3248's shape). */
const ATTACH_SPELL_ID = "test-permanent-attached-attach-spell";
const ATTACH_EFFECTS: EffectOp[] = [
    { op: "attach", attachment: { target: 0 }, target: { target: 1 } },
];
registerTokenDefinition({
    id: ATTACH_SPELL_ID,
    name: "Test Attach Spell",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: ATTACH_EFFECTS,
} satisfies CardDefinition);

/** "Return target Aura card from your graveyard to the battlefield attached
 *  to target creature." — an entry already attached (CR 303.4f). */
const RETURN_SPELL_ID = "test-permanent-attached-return-aura";
const RETURN_EFFECTS: EffectOp[] = [
    {
        op: "moveZone",
        target: { target: 0 },
        to: "battlefield",
        attachTo: { target: 1 },
    },
];
registerTokenDefinition({
    id: RETURN_SPELL_ID,
    name: "Test Return Aura",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    effects: RETURN_EFFECTS,
} satisfies CardDefinition);

/** Unholy Strength with a bare "whenever this Aura becomes attached" probe:
 *  its firings are the Aura's PERMANENT_ATTACHED events, read off the stack
 *  (resolution drains `pendingEvents` into the trigger scan). */
const PROBE_AURA_ID = "test-permanent-attached-probe-aura";
registerTokenDefinition({
    ...unholyStrength(),
    id: PROBE_AURA_ID,
    triggeredAbilities: [
        becameAttachedTrigger({
            id: "probe-aura-attached",
            oracleText: "Whenever this Aura becomes attached, probe.",
            effects: [],
        }),
    ],
} as CardDefinition);

/** p1: the Blade (attached to `attachedTo`, if any), Grizzly Bears and
 *  Savannah Lions; extras go to p1's battlefield / graveyard. */
function board(opts: {
    attachedTo?: string;
    graveyard?: ReturnType<typeof makeInstance>[];
}): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BLADE_ID, {
                        id: "blade",
                        ...(opts.attachedTo !== undefined
                            ? { attachedTo: opts.attachedTo }
                            : {}),
                    }),
                    makeInstance(grizzlyBears().id, { id: "bears" }),
                    makeInstance(savannahLions().id, { id: "lions" }),
                ],
                graveyard: opts.graveyard ?? [],
            }),
            makePlayer("p2"),
        ],
    });
}

/** The PERMANENT_ATTACHED events the board's attach triggers fired on —
 *  the Blade's own head and the probe Aura's — after a trigger scan. */
function attachedEvents(state: GameState): PermanentAttachedEvent[] {
    processPendingActionTriggers(state);
    return state.stack
        .map((item) => item.triggerEvent)
        .filter(
            (e: GameEvent | undefined): e is PermanentAttachedEvent =>
                e?.type === "PERMANENT_ATTACHED"
        );
}

const blade = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "blade")!;
const bears = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "bears")!;

describe("PERMANENT_ATTACHED — every attach path queues it once (CR 701.3a)", () => {
    it("Equip: the attach Op on $source onto a creature", () => {
        const state = board({});
        resolveActivated(state, blade(state), EQUIP, [
            { type: "permanent", id: "bears" },
        ]);
        expect(blade(state).attachedTo).toBe("bears");
        expect(attachedEvents(state)).toEqual([
            {
                type: "PERMANENT_ATTACHED",
                attachmentId: "blade",
                controllerId: "p1",
                host: { type: "permanent", id: "bears" },
                hostTypes: ["Creature"],
            },
        ]);
    });

    it("the attach Op moving another attachment onto a creature", () => {
        const state = board({});
        const item = pushSpell(state, ATTACH_SPELL_ID, "p1", [
            { type: "permanent", id: "blade" },
            { type: "permanent", id: "lions" },
        ]);
        runEffectScript(buildSpellContext(state, item), ATTACH_EFFECTS);
        expect(blade(state).attachedTo).toBe("lions");
        expect(
            attachedEvents(state).map((e) => [e.attachmentId, e.host.id])
        ).toEqual([["blade", "lions"]]);
    });

    it("an Aura spell resolving enters attached to its target", () => {
        const state = board({});
        pushSpell(state, PROBE_AURA_ID, "p1", [
            { type: "permanent", id: "bears" },
        ]);
        state.stack[state.stack.length - 1]!.id = "aura";
        resolveTopOfStack(state);
        const aura = state.players[0].battlefield.find((c) => c.id === "aura");
        expect(aura?.attachedTo).toBe("bears");
        expect(
            attachedEvents(state).map((e) => [e.attachmentId, e.host.id])
        ).toEqual([["aura", "bears"]]);
    });

    it("an Aura returned from the graveyard attached to a named creature", () => {
        const state = board({
            graveyard: [
                makeInstance(PROBE_AURA_ID, {
                    id: "aura",
                    zone: "graveyard",
                }),
            ],
        });
        const item = pushSpell(state, RETURN_SPELL_ID, "p1", [
            { type: "graveyard-card", id: "aura", playerId: "p1" },
            { type: "permanent", id: "lions" },
        ]);
        runEffectScript(buildSpellContext(state, item), RETURN_EFFECTS);
        expect(
            attachedEvents(state).map((e) => [e.attachmentId, e.host.id])
        ).toEqual([["aura", "lions"]]);
    });

    it("an exile-and-return bundle brings the Aura back attached to its returned host (CR 303.4)", () => {
        const state = board({});
        state.players[0].exile.push(
            makeInstance(grizzlyBears().id, { id: "held", zone: "exile" }),
            makeInstance(PROBE_AURA_ID, { id: "aura", zone: "exile" })
        );
        state.exileHeld = [
            {
                id: "bundle",
                sourceId: "coffin",
                hostId: "held",
                hostOwnerId: "p1",
                attached: [{ id: "aura", ownerId: "p1" }],
                counters: {},
                returnTapped: true,
            },
        ];
        returnExiledForSource(state, "coffin");
        const aura = state.players[0].battlefield.find((c) => c.id === "aura");
        expect(aura?.attachedTo).toBe("held");
        expect(
            attachedEvents(state).map((e) => [e.attachmentId, e.host.id])
        ).toEqual([["aura", "held"]]);
    });

    it("CR 701.3b: attaching to the creature it already equips queues nothing", () => {
        const state = board({ attachedTo: "bears" });
        resolveActivated(state, blade(state), EQUIP, [
            { type: "permanent", id: "bears" },
        ]);
        expect(blade(state).attachedTo).toBe("bears");
        expect(attachedEvents(state)).toEqual([]);
    });

    it("CR 701.3c: moving to a different creature queues it again", () => {
        const state = board({ attachedTo: "bears" });
        resolveActivated(state, blade(state), EQUIP, [
            { type: "permanent", id: "lions" },
        ]);
        expect(blade(state).attachedTo).toBe("lions");
        expect(attachedEvents(state).map((e) => e.host.id)).toEqual(["lions"]);
    });
});

describe("compiled 'Whenever this Equipment becomes attached to a creature' (CR 701.3a + CR 608.2h)", () => {
    it("Equip fires the trigger, which taps the creature it became attached to", () => {
        const state = board({});
        resolveActivated(state, blade(state), EQUIP, [
            { type: "permanent", id: "bears" },
        ]);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        expect(bears(state).isTapped).toBeFalsy();
        resolveTopOfStack(state);
        expect(bears(state).isTapped).toBe(true);
        const lions = state.players[0].battlefield.find(
            (c) => c.id === "lions"
        )!;
        expect(lions.isTapped).toBeFalsy();
    });

    it("an equip onto the creature it already equips does not fire it (CR 701.3b)", () => {
        const state = board({ attachedTo: "bears" });
        resolveActivated(state, blade(state), EQUIP, [
            { type: "permanent", id: "bears" },
        ]);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });

    it("another attachment becoming attached does not fire it (the head is self only)", () => {
        const state = board({});
        pushSpell(state, unholyStrength().id, "p1", [
            { type: "permanent", id: "bears" },
        ]);
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
        expect(bears(state).isTapped).toBeFalsy();
    });
});
