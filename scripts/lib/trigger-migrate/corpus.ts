/**
 * The event corpus of the trigger migration's equivalence run (ADR 0182 §6).
 *
 * A CASE is one (world, event): a source permanent seen as the trigger scan
 * sees it (`self`), a state view, and one engine event. Ten worlds vary the
 * source — whose it is, whose turn it is, an Aura on a permanent of either
 * player, tapped with a counter, another object as the source, the additional
 * costs paid to cast it — and per event type a grid varies the event's own
 * fields: the PRIMARY axes in full product, each SECONDARY axis on top of
 * every primary combination (the four worlds that vary only the source take
 * the primary product alone). Where the state view itself belongs to the
 * event (the blocks of combat), `STATE_VARIANTS` adds a case per variant.
 *
 * Object ids are coherent with their world: an event naming permanent `Y`
 * names `Y`'s controller in its controller field, as the engine does. The
 * pool holds the source `S`, another creature of the source's controller
 * `Y`, an opponent's creature `O`, the Aura host `H`, a land on each side
 * `L` / `K`, and `Z`, an object no longer on the battlefield.
 *
 * Which fields the corpus varies is not declared, it is MEASURED
 * (`variedPaths`): a path varies when it holds two distinct values across the
 * cases of one event type. The read-set check refuses a closure that reads
 * any other path.
 */

import type { GameEvent, GameEventType } from "../../../convex/cards/types";
import { collectPaths, stableJson } from "./readSet";

export interface CorpusCase {
    readonly world: string;
    readonly event: GameEvent;
    readonly self: Record<string, unknown>;
    readonly state: Record<string, unknown>;
}

type Obj = Record<string, unknown>;
type Axis = readonly Obj[];

interface World {
    readonly name: string;
    /** Events from the primary axes alone: a world that varies only the
     *  source leaves the event's secondary fields to the others. */
    readonly primaryOnly?: boolean;
    readonly self: Obj;
    readonly state: Obj;
    /** Controller of each pooled object id. */
    readonly ctrl: Readonly<Record<string, string>>;
    readonly you: string;
    readonly opp: string;
}

const POOL = ["S", "Y", "O", "H", "L", "K", "Z"] as const;

const PERMANENT_TYPES: Axis = [
    { types: ["Creature"] },
    { types: ["Land"] },
    { types: ["Artifact"] },
    { types: ["Enchantment"] },
    { types: ["Artifact", "Creature"] },
    { types: ["Planeswalker"] },
];

const SPELL_TYPES: readonly string[][] = [
    ["Creature"],
    ["Instant"],
    ["Sorcery"],
    ["Artifact"],
    ["Enchantment"],
    ["Land"],
    ["Planeswalker"],
    ["Artifact", "Creature"],
];

const SUBTYPES: readonly string[][] = [[], ["Goblin"], ["Forest"], ["Aura"]];
/** Keyword snapshots (`keywords`, `creatureKeywords`): the ones a
 *  `requireAbility` / `excludeAbility` filter names, one per value. */
const KEYWORDS: readonly string[][] = [
    ["flying"],
    ["haste", "islandwalk"],
    ["cumulative-upkeep"],
];

/**
 * The four "paid" worlds: the additional costs paid to cast the source
 * (`kickerPayments`, `unkickedCostPayments`) and whether it was cast at a time
 * a sorcery could not be (`castOffSorceryTiming`).
 *
 * Every cost id the catalogue names is paid as a kicker in one world and as
 * an unkicked cost in another, so a read of either record by that id sees it
 * present and absent. Read as "paid at all" (both records summed, the
 * `additionalCostPaid` reading), each id is paid in a DIFFERENT set of worlds
 * — kicker {0,1}, kicker-w {0,2}, kicker-u {0,3}, kicker-b {1,2},
 * kicker-r {1,3}, kicker-g {2,3}, squad {1,2,3} — "kicked with anything"
 * (the kicker record alone) is {0,1,2}, and the off-sorcery cast is {3}: no
 * two of those questions answer alike on the corpus.
 */
const PAID_WORLDS: readonly {
    readonly kicked?: readonly string[];
    readonly unkicked?: readonly string[];
    readonly offSorcery?: true;
}[] = [
    { kicked: ["kicker", "kicker-w", "kicker-u"] },
    { kicked: ["kicker-b", "kicker-r", "squad"], unkicked: ["kicker"] },
    { kicked: ["kicker-g"], unkicked: ["kicker-w", "kicker-b", "squad"] },
    {
        unkicked: ["kicker-u", "kicker-r", "kicker-g", "squad"],
        offSorcery: true,
    },
];

function payments(ids: readonly string[] | undefined): Obj {
    return ids === undefined
        ? {}
        : Object.fromEntries(ids.map((id) => [id, 1]));
}
/** Colourless, each colour alone (so no two colours answer alike — a closure
 *  on green is never proven by a head on blue), and one multicolour. */
const COLORS: readonly string[][] = [
    [],
    ["W"],
    ["U"],
    ["B"],
    ["R"],
    ["G"],
    ["U", "G"],
];

const PHASES = [
    "UNTAP",
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "FIRST_STRIKE_DAMAGE",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
    "POSTCOMBAT_MAIN",
    "END_STEP",
    "CLEANUP",
] as const;

function permanent(id: string, controllerId: string, extra: Obj = {}): Obj {
    return {
        id,
        controllerId,
        ownerId: controllerId,
        types: id === "L" || id === "K" ? ["Land"] : ["Creature"],
        subtypes: id === "L" || id === "K" ? ["Forest"] : ["Goblin"],
        staticAbilities: [],
        counters: {},
        power: 2,
        toughness: 2,
        isTapped: false,
        ...extra,
    };
}

function makeWorld(
    name: string,
    you: string,
    activePlayerId: string,
    self: Obj
): World {
    const opp = you === "A" ? "B" : "A";
    const ctrl: Record<string, string> = {
        S: you,
        Y: you,
        O: opp,
        H: you,
        L: you,
        K: opp,
        Z: opp,
    };
    const selfId = self.id as string;
    // The source's own controller is the world's "you".
    ctrl[selfId] = you;
    const onField = POOL.filter((id) => id !== "Z").map((id) =>
        id === selfId
            ? { ...permanent(id, you), ...self }
            : permanent(id, ctrl[id])
    );
    const players = ["A", "B"].map((pid) => ({
        id: pid,
        life: pid === you ? 20 : 7,
        hand: { length: pid === you ? 3 : 0 },
        graveyard: [],
        battlefield: onField.filter((p) => p.controllerId === pid),
    }));
    return {
        name,
        self: { ...permanent(selfId, you), cardId: "card-S", ...self },
        state: { players, activePlayerId, turnNumber: 4 },
        ctrl,
        you,
        opp,
    };
}

/** The eleven worlds every event is generated in. */
export const WORLDS: readonly World[] = [
    makeWorld("base", "A", "A", { id: "S" }),
    makeWorld("opponent-turn", "A", "B", { id: "S" }),
    makeWorld("mirror", "B", "B", { id: "S" }),
    makeWorld("aura-on-own", "A", "A", {
        id: "S",
        types: ["Enchantment"],
        subtypes: ["Aura"],
        attachedTo: "H",
    }),
    makeWorld("aura-on-opponent", "A", "B", {
        id: "S",
        types: ["Enchantment"],
        subtypes: ["Aura"],
        attachedTo: "O",
    }),
    makeWorld("tapped-other-source", "A", "A", {
        id: "Y",
        cardId: "card-Y",
        isTapped: true,
        counters: { "+1/+1": 1 },
        power: 3,
        toughness: 3,
    }),
    // CR 108.3 — a source its owner does not control: "your graveyard" and
    // every other owner-relative reading tell owner from controller here.
    makeWorld("stolen-source", "A", "A", { id: "S", ownerId: "B" }),
    ...PAID_WORLDS.map((w, i) => ({
        ...makeWorld(`paid-${i}`, "A", i % 2 === 0 ? "A" : "B", {
            id: "S",
            ...(w.kicked !== undefined
                ? { kickerPayments: payments(w.kicked) }
                : {}),
            ...(w.unkicked !== undefined
                ? { unkickedCostPayments: payments(w.unkicked) }
                : {}),
            ...(w.offSorcery === true ? { castOffSorceryTiming: true } : {}),
        }),
        primaryOnly: true,
    })),
];

/** Every pooled object, its id and its controller under `fields`' names. */
function objects(
    w: World,
    fields: { id: string; ctrl?: string; owner?: string },
    ids: readonly string[] = POOL
): Axis {
    return ids.map((id) => ({
        [fields.id]: id,
        ...(fields.ctrl !== undefined ? { [fields.ctrl]: w.ctrl[id] } : {}),
        ...(fields.owner !== undefined ? { [fields.owner]: w.ctrl[id] } : {}),
    }));
}

function players(w: World, field: string): Axis {
    return [{ [field]: w.you }, { [field]: w.opp }];
}

function values(field: string, list: readonly unknown[]): Axis {
    return list.map((v) => ({ [field]: v }));
}

function product(axes: readonly Axis[]): Obj[] {
    let out: Obj[] = [{}];
    for (const axis of axes) {
        const next: Obj[] = [];
        for (const left of out)
            for (const right of axis) next.push({ ...left, ...right });
        out = next;
    }
    return out;
}

/** The primary axes in full product; each secondary value on top of every
 *  primary combination. */
function grid(
    w: World,
    type: GameEventType,
    base: Obj,
    primary: readonly Axis[],
    secondary: readonly Axis[] = []
): GameEvent[] {
    const out: Obj[] = [];
    for (const combo of product(primary)) {
        out.push({ type, ...base, ...combo });
        if (w.primaryOnly === true) continue;
        for (const axis of secondary)
            for (const value of axis)
                out.push({ type, ...base, ...combo, ...value });
    }
    return out as unknown as GameEvent[];
}

function targetAxis(w: World, idField: string, ctrlField?: string): Axis {
    const perms = ["S", "Y", "O", "H"].map((id) => ({
        [idField]: { type: "permanent", id },
        ...(ctrlField !== undefined ? { [ctrlField]: w.ctrl[id] } : {}),
    }));
    const people = [w.you, w.opp].map((pid) => ({
        [idField]: { type: "player", id: pid },
        ...(ctrlField !== undefined ? { [ctrlField]: pid } : {}),
    }));
    return [...perms, ...people];
}

const typesOf = (field: string): Axis =>
    PERMANENT_TYPES.map((t) => ({ [field]: t.types }));

/** Per event type, the events of one world. */
const GENERATORS: Readonly<
    Partial<Record<GameEventType, (w: World) => GameEvent[]>>
> = {
    PERMANENT_ENTERED: (w) =>
        grid(
            w,
            "PERMANENT_ENTERED",
            { subtypes: [] },
            [
                objects(w, { id: "instanceId", ctrl: "controllerId" }),
                typesOf("types"),
            ],
            [
                values("subtypes", SUBTYPES),
                values("wasCast", [true, false]),
                values("wasPlayed", [true, false]),
                values("enteredFromGraveyard", [true]),
                values("enteredTapped", [true]),
                values("power", [1, 5]),
                values("toughness", [1, 5]),
                values("manaValue", [0, 3, 6]),
                values("isToken", [true]),
                values("keywords", KEYWORDS),
                values("cardId", ["card-S", "card-Y"]),
                values("departedAs", [
                    { isCreature: true, power: 3, toughness: 3 },
                ]),
            ]
        ),
    PHASE_BEGIN: (w) =>
        grid(w, "PHASE_BEGIN", {}, [
            values("phase", PHASES),
            players(w, "activePlayerId"),
        ]),
    SPELL_CAST: (w) =>
        grid(
            w,
            "SPELL_CAST",
            { spellSubtypes: [], spellColors: [] },
            [
                players(w, "casterId"),
                [
                    { spellInstanceId: w.self.id, spellCardId: w.self.cardId },
                    { spellInstanceId: "SP", spellCardId: "card-SP" },
                ],
                values("spellTypes", SPELL_TYPES),
            ],
            [
                values("spellSubtypes", SUBTYPES),
                values("spellColors", COLORS),
                values("priorSpellCount", [0, 1, 2]),
                values("casterSpellCountThisTurn", [1, 2, 3]),
                values("casterSpellTypeCountsThisTurn", [
                    { Instant: 1 },
                    { Creature: 2 },
                ]),
                values("spellCastFromZone", ["hand", "graveyard", "exile"]),
                values("manaSpentToCast", [0, 4]),
                values("spellManaValue", [1, 5]),
            ]
        ),
    SPELL_COPIED: (w) =>
        grid(
            w,
            "SPELL_COPIED",
            {
                spellSubtypes: [],
                spellColors: [],
                originalSpellInstanceId: "SP",
            },
            [
                players(w, "copierId"),
                [
                    { spellInstanceId: w.self.id, spellCardId: w.self.cardId },
                    { spellInstanceId: "SP2", spellCardId: "card-SP" },
                ],
                values("spellTypes", SPELL_TYPES.slice(0, 3)),
                values("fromCastCopyTrigger", [true, false]),
            ],
            [values("spellColors", COLORS), values("spellSubtypes", SUBTYPES)]
        ),
    SPELL_KICKED: (w) =>
        grid(
            w,
            "SPELL_KICKED",
            { spellSubtypes: [], spellColors: [], spellTypes: ["Creature"] },
            [
                players(w, "casterId"),
                [
                    { spellInstanceId: w.self.id, spellCardId: w.self.cardId },
                    { spellInstanceId: "SP", spellCardId: "card-SP" },
                ],
                values("kickerId", ["kicker", "multikicker", "other"]),
            ]
        ),
    ATTACKERS_DECLARED: (w) => {
        const sets = [
            ["S"],
            ["Y"],
            ["S", "Y"],
            ["H"],
            ["Y", "H"],
            ["O"],
            ["O", "K"],
        ];
        return sets.map(
            (ids) =>
                ({
                    type: "ATTACKERS_DECLARED",
                    attackingPlayerId: w.ctrl[ids[0]],
                    attackerIds: ids,
                }) as unknown as GameEvent
        );
    },
    DAMAGE_DEALT: (w) =>
        grid(
            w,
            "DAMAGE_DEALT",
            { amount: 2 },
            [
                objects(
                    w,
                    { id: "sourceInstanceId", ctrl: "sourceControllerId" },
                    ["S", "Y", "O", "H"]
                ),
                targetAxis(w, "target"),
                values("isCombat", [true, false]),
            ],
            [
                values("amount", [1, 4]),
                values("sourceColors", COLORS),
                values("sourceTypes", [
                    ["Creature"],
                    ["Instant"],
                    ["Artifact"],
                ]),
                values("sourceSubtypes", SUBTYPES),
                values("sourceStaticAbilities", [["flying"], []]),
                values("encodedCardIds", [["card-S"]]),
            ]
        ),
    BLOCKERS_CONFIRMED: (w) =>
        grid(
            w,
            "BLOCKERS_CONFIRMED",
            {
                attackerTypes: ["Creature"],
                attackerSubtypes: [],
                blockerTypes: ["Creature"],
                blockerSubtypes: [],
            },
            [
                objects(w, { id: "attackerId", ctrl: "attackerControllerId" }, [
                    "S",
                    "Y",
                    "O",
                    "H",
                ]),
                objects(w, { id: "blockerId", ctrl: "blockerControllerId" }, [
                    "S",
                    "Y",
                    "O",
                    "H",
                ]),
            ],
            [
                values("attackerTypes", [["Artifact", "Creature"]]),
                values("blockerTypes", [["Artifact", "Creature"]]),
                values("attackerSubtypes", SUBTYPES),
                values("blockerSubtypes", SUBTYPES),
                values("attackerToughness", [1, 5]),
                values("blockerToughness", [1, 5]),
                values("attackerColors", COLORS),
                values("blockerColors", COLORS),
            ]
        ),
    ATTACKER_UNBLOCKED: (w) =>
        grid(
            w,
            "ATTACKER_UNBLOCKED",
            { attackerSubtypes: [] },
            [
                objects(w, { id: "attackerId", ctrl: "attackerControllerId" }, [
                    "S",
                    "Y",
                    "O",
                    "H",
                ]),
                values("attackerTypes", [
                    ["Creature"],
                    ["Artifact", "Creature"],
                ]),
            ],
            [values("attackerSubtypes", SUBTYPES)]
        ),
    ATTACKER_BLOCKED: (w) =>
        grid(
            w,
            "ATTACKER_BLOCKED",
            { attackerSubtypes: [] },
            [
                objects(w, { id: "attackerId", ctrl: "attackerControllerId" }, [
                    "S",
                    "Y",
                    "O",
                    "H",
                ]),
                values("attackerTypes", [
                    ["Creature"],
                    ["Artifact", "Creature"],
                ]),
            ],
            [values("attackerSubtypes", SUBTYPES)]
        ),
    BLOCKER_DECLARED: (w) =>
        grid(
            w,
            "BLOCKER_DECLARED",
            { blockerSubtypes: [] },
            [
                objects(w, { id: "blockerId", ctrl: "blockerControllerId" }, [
                    "S",
                    "Y",
                    "O",
                    "H",
                ]),
                values("blockerTypes", [
                    ["Creature"],
                    ["Artifact", "Creature"],
                ]),
            ],
            [values("blockerSubtypes", SUBTYPES)]
        ),
    PERMANENT_LEFT: (w) =>
        grid(
            w,
            "PERMANENT_LEFT",
            { subtypes: [], wasAura: false },
            [
                objects(w, {
                    id: "instanceId",
                    ctrl: "controllerId",
                    owner: "ownerId",
                }),
                values("toZone", ["graveyard", "exile", "hand", "library"]),
                values("cause", [undefined, "sacrifice", "destroy"]),
                typesOf("types"),
            ],
            [
                values("subtypes", SUBTYPES),
                values("keywords", KEYWORDS),
                values("wasAura", [true]),
                values("isToken", [true]),
                values("countersBeforeLeave", [{ "+1/+1": 2 }]),
                values("attachedToBeforeLeave", ["S", "H", "O"]),
                values("attachmentsBeforeLeave", [["S"], ["Y"]]),
                values("linkedExileBeforeLeave", [["c1"]]),
                values("lethalDamage", [true]),
                players(w, "causerControllerId"),
                values("cardId", ["card-S", "card-Y"]),
                values("ownerId", [w.you, w.opp]),
            ]
        ),
    CREATURE_DIED: (w) =>
        grid(
            w,
            "CREATURE_DIED",
            {
                creatureSubtypes: [],
                damagedBySources: [],
                creaturePower: 2,
                creatureToughness: 2,
            },
            [
                objects(w, {
                    id: "creatureInstanceId",
                    ctrl: "creatureControllerId",
                    owner: "creatureOwnerId",
                }),
                values("creatureTypes", [
                    ["Creature"],
                    ["Artifact", "Creature"],
                    ["Creature", "Enchantment"],
                ]),
            ],
            [
                values("creatureSubtypes", SUBTYPES),
                values("creatureKeywords", KEYWORDS),
                values("damagedBySources", [["S"], ["O"], ["Y"]]),
                values("creaturePower", [0, 5]),
                values("creatureToughness", [1, 5]),
                values("combatPartnerIds", [["S"], ["O"]]),
                values("attachmentsBeforeLeave", [["S"], ["Y"]]),
                values("countersBeforeLeave", [{ "+1/+1": 1 }, { "-1/-1": 1 }]),
                values("creatureOwnerId", [w.you, w.opp]),
                values("creatureIsToken", [true]),
            ]
        ),
    PERMANENT_TAPPED: (w) =>
        grid(
            w,
            "PERMANENT_TAPPED",
            { permanentSubtypes: [] },
            [
                objects(w, { id: "permanentId", ctrl: "controllerId" }),
                typesOf("permanentTypes"),
                values("forMana", [true, false]),
            ],
            [
                values("permanentSubtypes", SUBTYPES),
                values("manaProduced", [{ G: 1 }, { R: 2 }]),
                values("manaTriggersResolved", [true]),
            ]
        ),
    PERMANENT_UNTAPPED: (w) =>
        grid(
            w,
            "PERMANENT_UNTAPPED",
            { permanentSubtypes: [] },
            [
                objects(w, { id: "permanentId", ctrl: "controllerId" }),
                typesOf("permanentTypes"),
            ],
            [values("permanentSubtypes", SUBTYPES)]
        ),
    PERMANENT_EXERTED: (w) =>
        grid(
            w,
            "PERMANENT_EXERTED",
            { permanentSubtypes: [] },
            [
                objects(w, { id: "permanentId", ctrl: "controllerId" }),
                // CR 701.43a — a permanent, not only a creature (Arena of
                // Glory exerts a land).
                typesOf("permanentTypes"),
                values("asAttacks", [true, false]),
            ],
            [values("permanentSubtypes", SUBTYPES)]
        ),
    ABILITY_ACTIVATED: (w) =>
        grid(
            w,
            "ABILITY_ACTIVATED",
            { permanentSubtypes: [], abilityId: "a1" },
            [
                objects(w, { id: "permanentId", ctrl: "controllerId" }),
                typesOf("permanentTypes"),
                values("loyaltyAbility", [true, false]),
            ],
            [values("abilityId", ["a2"]), values("permanentSubtypes", SUBTYPES)]
        ),
    STATE_CHECK: () => [{ type: "STATE_CHECK" } as GameEvent],
    CARD_DRAWN: (w) =>
        grid(
            w,
            "CARD_DRAWN",
            {},
            [
                players(w, "playerId"),
                values("count", [1, 2]),
                values("isTurnBasedDrawStepDraw", [true, false]),
            ],
            [values("drawIndexThisTurn", [1, 2, 3])]
        ),
    CARD_DISCARDED: (w) =>
        grid(
            w,
            "CARD_DISCARDED",
            {},
            [
                players(w, "playerId"),
                values("cardInstanceId", [w.self.id, "c1"]),
            ],
            [
                values("cardId", ["card-S", "card-c1"]),
                values("cause", ["cycling"]),
            ]
        ),
    CARD_MILLED: (w) =>
        grid(
            w,
            "CARD_MILLED",
            {},
            [
                players(w, "ownerId"),
                values("cardInstanceId", [w.self.id, "c1"]),
            ],
            [
                values("types", [["Creature"], ["Land"], ["Instant"]]),
                values("cardId", ["card-S"]),
            ]
        ),
    CARD_PUT_INTO_GRAVEYARD: (w) =>
        grid(
            w,
            "CARD_PUT_INTO_GRAVEYARD",
            {},
            [
                players(w, "ownerId"),
                values("cardInstanceId", [w.self.id, "c1"]),
                values("fromZone", [
                    "battlefield",
                    "hand",
                    "library",
                    "stack",
                    "exile",
                ]),
            ],
            [
                values("types", [["Creature"], ["Land"], ["Instant"]]),
                values("cardId", ["card-S"]),
            ]
        ),
    CARD_LEFT_GRAVEYARD: (w) =>
        grid(
            w,
            "CARD_LEFT_GRAVEYARD",
            {},
            [
                players(w, "ownerId"),
                values("toZone", [
                    "exile",
                    "hand",
                    "library",
                    "stack",
                    "battlefield",
                ]),
                values("types", [["Creature"], ["Land"], ["Instant"]]),
            ],
            [
                values("cardInstanceId", [w.self.id, "c1"]),
                values("isToken", [true]),
                values("battlefieldCohort", [["c1", "c2"]]),
                values("cardId", ["card-S"]),
            ]
        ),
    LIFE_LOST: (w) =>
        grid(w, "LIFE_LOST", {}, [
            players(w, "playerId"),
            values("amount", [1, 3]),
            values("fromDamage", [true, false]),
        ]),
    LIFE_GAINED: (w) =>
        grid(w, "LIFE_GAINED", {}, [
            players(w, "playerId"),
            values("amount", [1, 3]),
        ]),
    COUNTER_REMOVED: (w) =>
        grid(
            w,
            "COUNTER_REMOVED",
            {},
            [
                objects(w, { id: "instanceId", ctrl: "controllerId" }),
                values("counterType", ["+1/+1", "time", "loyalty"]),
            ],
            [values("removed", [1, 2]), values("remaining", [0, 2])]
        ),
    COUNTER_ADDED: (w) =>
        grid(
            w,
            "COUNTER_ADDED",
            { added: 1, total: 1, types: ["Creature"], subtypes: [] },
            [
                objects(w, { id: "instanceId", ctrl: "controllerId" }),
                values("counterType", ["+1/+1", "-1/-1", "time", "loyalty"]),
                values("placedBy", [undefined, w.you, w.opp]),
            ],
            [
                values("added", [2]),
                values("total", [3]),
                values("types", [["Land"], ["Artifact", "Creature"]]),
                values("subtypes", SUBTYPES),
                values("byTriggeredAbilityId", ["t1"]),
            ]
        ),
    PERMANENT_BECAME_MONSTROUS: (w) =>
        grid(
            w,
            "PERMANENT_BECAME_MONSTROUS",
            { count: 2, subtypes: [] },
            [
                objects(w, { id: "instanceId", ctrl: "controllerId" }),
                values("types", [["Creature"], ["Artifact", "Creature"]]),
            ],
            [values("count", [1, 3]), values("subtypes", SUBTYPES)]
        ),
    // CR 601.2c / 115.7 — a player chose targets for a spell or ability.
    TARGETS_CHOSEN: (w) =>
        grid(w, "TARGETS_CHOSEN", {}, [
            players(w, "playerId"),
            values("sourceInstanceId", [w.self.id, "c1"]),
            values("sourceKind", [
                "spell",
                "activated-ability",
                "triggered-ability",
                "spell-new-target",
                "ability-new-target",
            ]),
        ]),
    // CR 709.5h — a door of a split permanent was unlocked.
    PERMANENT_HALF_UNLOCKED: (w) =>
        grid(w, "PERMANENT_HALF_UNLOCKED", {}, [
            objects(w, { id: "permanentId", ctrl: "controllerId" }),
            values("side", ["left", "right"]),
        ]),
    // CR 717.2a — a Class gained a level (level / previousLevel transition).
    LEVEL_GAINED: (w) =>
        grid(
            w,
            "LEVEL_GAINED",
            { level: 2, previousLevel: 1, subtypes: [] },
            [
                objects(w, { id: "instanceId", ctrl: "controllerId" }),
                values("types", [["Enchantment"], ["Creature"]]),
                // the pair moves together: previousLevel < level always
                [{ level: 3, previousLevel: 2 }],
            ],
            [values("subtypes", SUBTYPES)]
        ),
    BECAME_TARGET: (w) =>
        grid(
            w,
            "BECAME_TARGET",
            { sourceInstanceId: "SRC" },
            [
                targetAxis(w, "target", "targetControllerId"),
                players(w, "sourceControllerId"),
                values("sourceKind", [
                    "spell",
                    "activated-ability",
                    "triggered-ability",
                    "spell-new-target",
                ]),
            ],
            [values("sourceInstanceId", [w.self.id, "O"])]
        ),
    TOKENS_CREATED: (w) =>
        grid(
            w,
            "TOKENS_CREATED",
            { count: 1, subtypes: [] },
            [players(w, "controllerId"), typesOf("types")],
            [values("count", [2]), values("subtypes", SUBTYPES)]
        ),
    CARDS_EXILED: (w) =>
        grid(w, "CARDS_EXILED", {}, [
            [
                {
                    cards: [
                        {
                            cardInstanceId: w.self.id,
                            fromZone: "graveyard",
                            ownerId: w.you,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "graveyard",
                            ownerId: w.opp,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "library",
                            ownerId: w.you,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "hand",
                            ownerId: w.opp,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "battlefield",
                            ownerId: w.you,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "stack",
                            ownerId: w.opp,
                            cardId: "card-c1",
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "graveyard",
                            ownerId: w.you,
                        },
                        {
                            cardInstanceId: "c2",
                            fromZone: "graveyard",
                            ownerId: w.opp,
                        },
                    ],
                },
            ],
        ]),
    CARDS_PUT_INTO_LIBRARY: (w) =>
        grid(w, "CARDS_PUT_INTO_LIBRARY", {}, [
            [
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "graveyard",
                            ownerId: w.you,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "hand",
                            ownerId: w.opp,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "battlefield",
                            ownerId: w.you,
                            cardId: "card-c1",
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "exile",
                            ownerId: w.opp,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "stack",
                            ownerId: w.you,
                        },
                    ],
                },
                {
                    cards: [
                        {
                            cardInstanceId: "c1",
                            fromZone: "graveyard",
                            ownerId: w.you,
                        },
                        {
                            cardInstanceId: "c2",
                            fromZone: "hand",
                            ownerId: w.opp,
                        },
                    ],
                },
            ],
        ]),
    LIBRARY_SEARCHED: (w) =>
        grid(w, "LIBRARY_SEARCHED", {}, [
            players(w, "playerId"),
            players(w, "libraryOwnerId"),
        ]),
};

const BLOCKERS = ["Y", "O", "S", "H"] as const;

/**
 * Per event type, the state views an event is also seen in, each a patch over
 * its world's state; the world's own state is always one case.
 *
 * A block: the engine emits one `BLOCKERS_CONFIRMED` per attacker-blocker
 * pair with the blocks already in `state.combat.blockerAssignments` (blocker
 * id → the attackers it blocks, in declaration order). The pair's blocker is
 * the attacker's only blocker, its second, or its first of two.
 *
 * An attack: the declaration is checked with the attackers already in
 * `state.combat`, each aimed at the defending player unless
 * `combat.attackTargets` names a planeswalker or battle for it (CR 508.1b).
 * Every attacker at the player, then each one in turn at a planeswalker.
 */
const STATE_VARIANTS: Readonly<
    Partial<Record<GameEventType, (event: GameEvent) => Obj[]>>
> = {
    BLOCKERS_CONFIRMED: (event) => {
        if (event.type !== "BLOCKERS_CONFIRMED") return [];
        const { attackerId: a, blockerId: b } = event;
        const other = BLOCKERS.find((id) => id !== a && id !== b)!;
        const blocks = (assignments: Obj): Obj => ({
            combat: { blockerAssignments: assignments },
        });
        return [
            blocks({ [b]: [a] }),
            blocks({ [other]: [a], [b]: [a] }),
            blocks({ [b]: [a], [other]: [a] }),
        ];
    },
    ATTACKERS_DECLARED: (event) => {
        if (event.type !== "ATTACKERS_DECLARED") return [];
        const ids = event.attackerIds;
        const aimed = (attackTargets: Obj): Obj => ({
            combat: {
                attackerIds: ids,
                blockerAssignments: {},
                attackTargets,
            },
        });
        return [aimed({}), ...ids.map((id) => aimed({ [id]: "PW" }))];
    },
};

/** The event types the corpus generates. */
export const CORPUS_EVENT_TYPES = Object.keys(GENERATORS) as GameEventType[];

export type Corpus = ReadonlyMap<GameEventType, readonly CorpusCase[]>;

let built: Map<GameEventType, CorpusCase[]> | undefined;

/** The corpus, by event type. Built once. */
export function buildCorpus(): Corpus {
    if (built !== undefined) return built;
    const out = new Map<GameEventType, CorpusCase[]>();
    for (const type of CORPUS_EVENT_TYPES) {
        const cases: CorpusCase[] = [];
        const variants = STATE_VARIANTS[type];
        // One object per distinct patched state, so `variedPaths` walks each
        // once however many events share it.
        const states = new Map<string, Obj>();
        const patched = (world: World, patch: Obj): Obj => {
            const key = `${world.name} ${stableJson(patch)}`;
            let state = states.get(key);
            if (state === undefined)
                states.set(key, (state = { ...world.state, ...patch }));
            return state;
        };
        for (const world of WORLDS)
            for (const event of GENERATORS[type]!(world)) {
                cases.push({
                    world: world.name,
                    event,
                    self: world.self,
                    state: world.state,
                });
                for (const patch of variants?.(event) ?? [])
                    cases.push({
                        world: world.name,
                        event,
                        self: world.self,
                        state: patched(world, patch),
                    });
            }
        out.set(type, cases);
    }
    built = out;
    return out;
}

const variedCache = new Map<GameEventType, ReadonlySet<string>>();

/**
 * The paths the corpus varies for one event type: those holding at least two
 * distinct values across its cases, `undefined` counting as a value where a
 * case lacks the path.
 */
export function variedPaths(type: GameEventType): ReadonlySet<string> {
    const cached = variedCache.get(type);
    if (cached !== undefined) return cached;
    const cases = buildCorpus().get(type) ?? [];
    const valuesAt = new Map<string, Set<string>>();
    const presentIn = new Map<string, number>();
    const add = (value: unknown, root: string, times: number) => {
        const one = new Map<string, Set<string>>();
        collectPaths(value, root, one);
        for (const [path, vals] of one) {
            presentIn.set(path, (presentIn.get(path) ?? 0) + times);
            let set = valuesAt.get(path);
            if (set === undefined) valuesAt.set(path, (set = new Set()));
            for (const v of vals) set.add(v);
        }
    };
    // A world's `self` and `state` are shared by its cases: walked once each,
    // counted once per case that holds them.
    const shared = new Map<object, { root: string; times: number }>();
    for (const c of cases) {
        add(c.event, "event", 1);
        for (const [value, root] of [
            [c.self, "self"],
            [c.state, "state"],
        ] as const) {
            const seen = shared.get(value);
            if (seen === undefined) shared.set(value, { root, times: 1 });
            else seen.times++;
        }
    }
    for (const [value, { root, times }] of shared) add(value, root, times);
    const varied = new Set<string>();
    for (const [path, vals] of valuesAt) {
        const size =
            vals.size + ((presentIn.get(path) ?? 0) < cases.length ? 1 : 0);
        if (size >= 2) varied.add(path);
    }
    variedCache.set(type, varied);
    return varied;
}
