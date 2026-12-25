// CR 613.8 — the dependency system (issue #2068, ADR 0115).
//
// Every case is asserted under BOTH timestamp orders. A dependency exists
// precisely to make the board independent of play order, so a test that only
// exercises the order in which timestamp and dependency happen to agree proves
// nothing at all.
//
// The CR's own examples come first, and they are NON-dependencies (CR 613.9):
// false positives are this design's characteristic failure mode, since a
// one-directional phantom edge reorders effects the CR says timestamp order
// decides.
import { describe, it, expect } from "vitest";
import { beginApplyingStaticEffects, type GameState } from "../state";
import type { CardInstanceState } from "../state";
import { deriveLayers2to5 } from "../layers2to5";
import { deriveLayer6 } from "../layer6";
import {
    getEffectivePower,
    getEffectiveToughness,
    STATIC_EFFECT_CTX,
} from "../layers";
import type { LayerStateView } from "../layers";
import {
    continuousEffectDependsOn,
    orderByDependency,
    STATIC_EFFECT_READS,
    CDA_STATIC_EFFECT_KINDS,
    type DependencyTemplate,
} from "../dependency";
import { compareContinuousEffects } from "../continuousEffects";
import type { ContinuousEffect } from "../continuousEffects";
import type {
    CardDefinition,
    CardType,
    PermanentView,
    StaticEffect,
} from "../../cards/types";
import { AURA_AFFECTS_HOST } from "../../cards/types";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { LAYER_2_5_STATIC_EFFECT_KINDS } from "../layers2to5";
import { LAYER_6_STATIC_EFFECT_KINDS } from "../layer6";
import { bloodMoon } from "../../cards/sets/drk/red.cards";
import { magusOfTheMoon } from "../../cards/sets/fut/red.cards";
import { urborgTombOfYawgmoth } from "../../cards/sets/plc/colorless.cards";
import { conspiracy } from "../../cards/sets/mmq/black.cards";
import { lifeAndLimb } from "../../cards/sets/plc/green.cards";
import { lordOfAtlantis } from "../../cards/sets/lea/blue.cards";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const flight = () => getDefinition("67c7784b-6b79-4268-a714-895c82809aff");

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const tropicalIsland = () =>
    getDefinition("a9c6c759-aabf-44e7-ba8c-33c5df232b56");

const prismaticOmen = () =>
    getDefinition("e75594cc-de47-49f2-9a8b-ba76c576368e");
const humility = () => getDefinition("a2fb7128-806b-4148-80fe-eb967f248021");
const opalescence = () => getDefinition("3c0071fb-afa5-47b5-b266-2b10a4f5a98a");

const view = (state: GameState): LayerStateView =>
    state as unknown as LayerStateView;
const asView = (card: CardInstanceState): PermanentView =>
    card as unknown as PermanentView;

/** Builds a one-player board and stamps the sources in the order given, so a
 *  case can be run under both CR 613.7 timestamp orders by permuting the
 *  argument. `beginApplyingStaticEffects` is the only stamp mint (CR 613.7a). */
function boardWith(
    permanents: readonly CardInstanceState[],
    stampOrder: readonly CardInstanceState[]
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [...permanents] }),
            makePlayer("p2"),
        ],
    });
    for (const source of stampOrder) beginApplyingStaticEffects(state, source);
    return state;
}

describe("CR 613.9 — the CR's own NON-dependency examples", () => {
    // "Two effects are affecting the same creature: one from an Aura that says
    // 'Enchanted creature has flying' and one from an Aura that says 'Enchanted
    // creature loses flying.' Neither of these depends on the other, since
    // nothing changes what they affect or what they're doing to it. Applying
    // them in timestamp order means the one that was generated last 'wins.'"
    it("a flying GRANT and a flying REMOVAL in layer 6 stay in timestamp order — the later one wins, in both orders", () => {
        // Built from REAL aura templates and run through the REAL layer-6
        // derivation, and the relation itself is asserted below rather than
        // inferred from the outcome: neither aura's predicate reads an ability
        // (both are `AURA_AFFECTS_HOST`, which reads the host's id), so neither
        // declares a read and neither depends on the other — "nothing changes
        // what they affect or what they're doing to it". Declaring a read here
        // to force the graph would be declaring a lie.
        const REMOVER_ID = "test-613-9-flying-remover";
        const remover: CardDefinition = {
            ...flight(),
            id: REMOVER_ID,
            name: "Test Flight Remover",
            oracleText: "Enchant creature\nEnchanted creature loses flying.",
            staticEffects: [
                {
                    kind: "keyword-remove",
                    applies: AURA_AFFECTS_HOST,
                    keyword: "flying",
                },
            ],
        };
        withTemporaryDefinition(remover, () => {
            for (const grantFirst of [true, false]) {
                const bears = makeInstance(grizzlyBears().id, {
                    id: "bears",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const grant = makeInstance(flight().id, {
                    id: "grant",
                    controllerId: "p1",
                    ownerId: "p1",
                    attachedTo: "bears",
                });
                const strip = makeInstance(REMOVER_ID, {
                    id: "strip",
                    controllerId: "p1",
                    ownerId: "p1",
                    attachedTo: "bears",
                });
                const state = boardWith(
                    [bears, grant, strip],
                    grantFirst ? [grant, strip] : [strip, grant]
                );
                const derived = deriveLayer6(view(state), asView(bears));
                // The later effect wins, exactly as CR 613.9's example says.
                expect(derived.staticAbilities.includes("flying")).toBe(
                    !grantFirst
                );

                // …and the RELATION says so, in both directions, rather than the
                // fast path merely happening to preserve the order.
                const entryFor = (
                    source: typeof grant,
                    def: CardDefinition
                ): ContinuousEffect => ({
                    id: `ce-src-${source.id}-0`,
                    layer: 6,
                    timestamp: 0,
                    expiry: { kind: "source", sourceId: source.id },
                    affected: { kind: "predicate" },
                    payload: {
                        kind: "template",
                        sourceCardId: def.id,
                        effectIndex: 0,
                    },
                    characteristicDefining: false,
                });
                const grantEntry = entryFor(grant, flight());
                const stripEntry = entryFor(strip, remover);
                const templates = new Map<string, DependencyTemplate>([
                    [
                        grantEntry.id,
                        {
                            source: asView(grant),
                            effect: flight().staticEffects![0],
                        },
                    ],
                    [
                        stripEntry.id,
                        {
                            source: asView(strip),
                            effect: remover.staticEffects![0],
                        },
                    ],
                ]);
                const context = {
                    template: (entry: ContinuousEffect) =>
                        templates.get(entry.id),
                    ctx: STATIC_EFFECT_CTX,
                };
                expect(
                    continuousEffectDependsOn(grantEntry, stripEntry, context)
                ).toBe(false);
                expect(
                    continuousEffectDependsOn(stripEntry, grantEntry, context)
                ).toBe(false);
            }
        });
    });

    // "One effect reads, 'White creatures get +1/+1,' and another reads,
    // 'Enchanted creature is white.' The enchanted creature gets +1/+1 from the
    // first effect, regardless of its previous color." Clause (a) alone rules
    // the dependency out: layer 5 and layer 7c are different layers, so
    // `orderByDependency` never puts the two in one group.
    it("effects in different layers are never grouped, so no dependency between them is even askable", () => {
        const colour: ContinuousEffect = {
            id: "ce-white",
            layer: 5,
            timestamp: 2,
            expiry: { kind: "indefinite", controllerId: "p1" },
            affected: { kind: "instances", instanceIds: ["bears"] },
            payload: { kind: "color-change", add: ["W"] },
            characteristicDefining: false,
        };
        const anthem: ContinuousEffect = {
            id: "ce-anthem",
            layer: 7,
            sublayer: "7c",
            timestamp: 1,
            expiry: { kind: "indefinite", controllerId: "p1" },
            affected: { kind: "instances", instanceIds: ["bears"] },
            payload: { kind: "pt-modify", power: 1, toughness: 1 },
            characteristicDefining: false,
        };
        const ordered = orderByDependency([colour, anthem], {
            compare: compareContinuousEffects,
            template: () => undefined,
            ctx: STATIC_EFFECT_CTX,
        });
        expect(ordered.map((e) => e.id)).toEqual(["ce-white", "ce-anthem"]);
    });
});

describe("CR 613.8a/b — the dependency cases", () => {
    // CR 305.7 — "If an effect sets a land's subtype to one or more of the basic
    // land types ... It loses all abilities generated from its rules text."
    // Applying Blood Moon makes Urborg a Mountain and destroys the very ability
    // generating Urborg's effect, so Urborg DEPENDS on Blood Moon (clause (b),
    // the existence limb). Blood Moon depends on nothing: `IS_NONBASIC_LAND`
    // reads the printed type line and the Basic supertype, neither of which
    // Urborg writes.
    for (const moonFirst of [true, false]) {
        it(`Blood Moon beats Urborg with Blood Moon stamped ${moonFirst ? "first" : "second"} (CR 613.8b over CR 613.7)`, () => {
            const moon = makeInstance(bloodMoon().id, {
                id: "moon",
                controllerId: "p1",
                ownerId: "p1",
            });
            const urborg = makeInstance(urborgTombOfYawgmoth().id, {
                id: "urborg",
                controllerId: "p1",
                ownerId: "p1",
            });
            const island = makeInstance(tropicalIsland().id, {
                id: "island",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = boardWith(
                [moon, urborg, island],
                moonFirst ? [moon, urborg] : [urborg, moon]
            );
            // Blood Moon applies first at either timestamp, and Urborg's own
            // effect no longer exists once it has: no Swamp anywhere.
            expect(
                deriveLayers2to5(view(state), asView(island)).subtypes
            ).toEqual(["Mountain"]);
            expect(
                deriveLayers2to5(view(state), asView(urborg)).subtypes
            ).toEqual(["Mountain"]);
        });
    }

    // Magus of the Moon and Prismatic Omen are INDEPENDENT (CR 613.8a): Magus
    // reads the printed type line and the Basic supertype, which Prismatic Omen
    // never writes; Prismatic Omen reads card TYPES and its controller, which
    // Magus never writes; and Prismatic Omen is an enchantment, so CR 305.7
    // cannot reach its rules text. The board is therefore decided by CR 613.7
    // timestamp order, and the two orders differ.
    for (const magusFirst of [true, false]) {
        it(`Magus of the Moon and Prismatic Omen are independent — the later stamp wins (Magus ${magusFirst ? "first" : "second"})`, () => {
            const magus = makeInstance(magusOfTheMoon().id, {
                id: "magus",
                controllerId: "p1",
                ownerId: "p1",
            });
            const omen = makeInstance(prismaticOmen().id, {
                id: "omen",
                controllerId: "p1",
                ownerId: "p1",
            });
            const island = makeInstance(tropicalIsland().id, {
                id: "island",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = boardWith(
                [magus, omen, island],
                magusFirst ? [magus, omen] : [omen, magus]
            );
            const subtypes = deriveLayers2to5(
                view(state),
                asView(island)
            ).subtypes;
            if (magusFirst) {
                // Magus sets to Mountain, then Prismatic Omen adds all five.
                expect([...subtypes].sort()).toEqual(
                    ["Forest", "Island", "Mountain", "Plains", "Swamp"].sort()
                );
            } else {
                // Prismatic Omen adds all five, then Magus replaces the line.
                expect(subtypes).toEqual(["Mountain"]);
            }
        });
    }

    // Conspiracy reads card TYPES (`ctx.isCreature`) and writes subtypes; Life
    // and Limb reads SUBTYPES and writes both card types and subtypes. Each
    // changes what the other applies to, so the two form CR 613.8b's dependency
    // loop: "this rule is ignored and the effects in the dependency loop are
    // applied in timestamp order".
    for (const conspiracyFirst of [true, false]) {
        it(`Conspiracy and Life and Limb form a dependency LOOP, resolved in timestamp order (Conspiracy ${conspiracyFirst ? "first" : "second"})`, () => {
            const consp = makeInstance(conspiracy().id, {
                id: "conspiracy",
                controllerId: "p1",
                ownerId: "p1",
                chosenSubtypes: ["Zombie"],
            });
            const lal = makeInstance(lifeAndLimb().id, {
                id: "lal",
                controllerId: "p1",
                ownerId: "p1",
            });
            const bears = makeInstance(grizzlyBears().id, {
                id: "bears",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = boardWith(
                [consp, lal, bears],
                conspiracyFirst ? [consp, lal] : [lal, consp]
            );
            const subtypes = deriveLayers2to5(
                view(state),
                asView(bears)
            ).subtypes;
            if (conspiracyFirst) {
                // Conspiracy replaces the line with Zombie; Life and Limb then
                // no longer sees a Forest or a Saproling, so it adds nothing.
                expect(subtypes).toEqual(["Zombie"]);
            } else {
                // Life and Limb goes first and sees no Forest or Saproling
                // either; Conspiracy then replaces the line.
                expect(subtypes).toEqual(["Zombie"]);
            }
        });
    }

    // CR 205.1a — removing Land takes the land's Forest with it, which changes
    // what Life and Limb applies to. So it waits for the removal at either
    // timestamp, and never sees a Forest.
    for (const removalFirst of [true, false]) {
        it(`Life and Limb waits for a card-type removal that takes its Forest away (removal ${removalFirst ? "first" : "second"})`, () => {
            const remover: CardDefinition = {
                ...flight(),
                id: "test-land-type-remover",
                staticEffects: [
                    {
                        kind: "type-remove",
                        applies: AURA_AFFECTS_HOST,
                        types: ["Land"],
                    },
                ],
            };
            withTemporaryDefinition(remover, () => {
                const forest = makeInstance(tropicalIsland().id, {
                    id: "forest",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const aura = makeInstance(remover.id, {
                    id: "aura",
                    controllerId: "p1",
                    ownerId: "p1",
                    attachedTo: "forest",
                });
                const lal = makeInstance(lifeAndLimb().id, {
                    id: "lal",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const state = boardWith(
                    [forest, aura, lal],
                    removalFirst ? [aura, lal] : [lal, aura]
                );
                const derived = deriveLayers2to5(view(state), asView(forest));
                expect(derived.types).toEqual([]);
                expect(derived.subtypes).toEqual([]);
            });
        });
    }

    it("a card-type removal creates no dependency for a read of another type's subtypes", () => {
        const reader = lifeAndLimb();
        const entry = (
            id: string,
            effect: StaticEffect,
            effectIndex: number
        ): {
            entry: ContinuousEffect;
            template: DependencyTemplate;
        } => ({
            entry: {
                id,
                layer: 4,
                timestamp: 0,
                expiry: { kind: "source", sourceId: id },
                affected: { kind: "predicate" },
                payload: {
                    kind: "template",
                    sourceCardId: reader.id,
                    effectIndex,
                },
                characteristicDefining: false,
            },
            template: {
                source: asView(makeInstance(reader.id, { id })),
                effect,
            },
        });
        const dependsOnRemovalOf = (types: CardType[]): boolean => {
            const read = entry("read", reader.staticEffects![0], 0);
            const removal = entry(
                "removal",
                { kind: "type-remove", applies: AURA_AFFECTS_HOST, types },
                1
            );
            return continuousEffectDependsOn(read.entry, removal.entry, {
                template: (e) =>
                    e.id === "read" ? read.template : removal.template,
                ctx: STATIC_EFFECT_CTX,
            });
        };
        expect(dependsOnRemovalOf(["Land"])).toBe(true);
        expect(dependsOnRemovalOf(["Planeswalker"])).toBe(false);
    });

    // The false positive a FAMILY-level read set would invent, and the reason
    // `reads` narrows to values. Urborg depends on Life and Limb — the
    // `type-add` makes a Saproling token a Land, which changes what Urborg
    // applies to. Life and Limb does NOT depend on Urborg: adding Swamp can
    // never make a permanent a Forest or a Saproling, and CR 305.7's last
    // sentence keeps the rules text of a land that only GAINS a type. So the
    // edge is one-directional and the token is a Swamp at either timestamp. Read
    // at the family level the two would be mutually dependent, the loop would
    // swallow the real edge, and CR 613.8b would hand the pair back to timestamp
    // order — a wrong board half the time.
    for (const urborgFirst of [true, false]) {
        it(`Urborg waits for Life and Limb and never the other way round (Urborg ${urborgFirst ? "first" : "second"})`, () => {
            const urborg = makeInstance(urborgTombOfYawgmoth().id, {
                id: "urborg",
                controllerId: "p1",
                ownerId: "p1",
            });
            const lal = makeInstance(lifeAndLimb().id, {
                id: "lal",
                controllerId: "p1",
                ownerId: "p1",
            });
            const token = makeInstance(grizzlyBears().id, {
                id: "token",
                controllerId: "p1",
                ownerId: "p1",
                subtypes: ["Saproling"],
            });
            const state = boardWith(
                [urborg, lal, token],
                urborgFirst ? [urborg, lal] : [lal, urborg]
            );
            const subtypes = deriveLayers2to5(
                view(state),
                asView(token)
            ).subtypes;
            // Life and Limb makes it a Land; Urborg then sees a Land and adds
            // Swamp. Both orders, because the dependency decides it.
            expect([...subtypes].sort()).toEqual(
                ["Forest", "Saproling", "Swamp"].sort()
            );
        });
    }

    // CR 613.8a clause (b), the EXISTENCE limb in layer 6 (CR 613.1f). Applying
    // Humility takes every ability away from Lord of Atlantis, and the islandwalk
    // grant is one of that ability's continuous effects — so the grant DEPENDS on
    // Humility, waits for it, and by then does not exist. Before CR 613.8 a Lord
    // that entered after Humility kept handing out islandwalk.
    for (const humilityFirst of [true, false]) {
        it(`Humility destroys Lord of Atlantis's islandwalk grant at either timestamp (Humility ${humilityFirst ? "first" : "second"})`, () => {
            const hum = makeInstance(humility().id, {
                id: "humility",
                controllerId: "p1",
                ownerId: "p1",
            });
            const lord = makeInstance(lordOfAtlantis().id, {
                id: "lord",
                controllerId: "p1",
                ownerId: "p1",
            });
            const merfolk = makeInstance(lordOfAtlantis().id, {
                id: "merfolk",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = boardWith(
                [hum, lord, merfolk],
                humilityFirst ? [hum, lord, merfolk] : [lord, merfolk, hum]
            );
            expect(
                deriveLayer6(view(state), asView(merfolk)).staticAbilities
            ).toEqual([]);
        });
    }

    // CR 613.4b / 613.7 — Opalescence's base P/T is a 7b SET (its ability is not
    // printed on the enchantments it affects, so it is no CDA, CR 604.3a), and
    // so is Humility's. Same sublayer, same kind: the later timestamp wins, and
    // neither waits for the other.
    for (const humilityFirst of [true, false]) {
        it(`Humility and Opalescence order their 7b sets by timestamp (Humility ${humilityFirst ? "first" : "second"})`, () => {
            const hum = makeInstance(humility().id, {
                id: "humility",
                controllerId: "p1",
                ownerId: "p1",
            });
            const opal = makeInstance(opalescence().id, {
                id: "opalescence",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = boardWith(
                [hum, opal],
                humilityFirst ? [hum, opal] : [opal, hum]
            );
            // Opalescence's set (Humility's mana value, 4) beats Humility's
            // own 1/1 only when it is the later one.
            const expected = humilityFirst ? 4 : 1;
            expect(getEffectivePower(view(state), asView(hum))).toBe(expected);
            expect(getEffectiveToughness(view(state), asView(hum))).toBe(
                expected
            );
        });
    }
});

describe("CR 613.8a clause (c) — the CDA guard", () => {
    it("no layer-2-to-6 static effect kind generates a characteristic-defining ability", () => {
        // ADR 0115: clause (c) is enforced through `characteristicDefining`,
        // which every layer-2-to-6 producer hardcodes to `false`. That is
        // catalogue-conditional — CR 702.73 Changeling stays outside it only by
        // being a base subtype line — so this reds the day such a kind lands,
        // instead of clause (c) failing open and silently.
        const layered = [
            ...Object.keys(LAYER_2_5_STATIC_EFFECT_KINDS),
            ...Object.keys(LAYER_6_STATIC_EFFECT_KINDS),
        ];
        for (const kind of layered) {
            expect(
                CDA_STATIC_EFFECT_KINDS.has(kind as StaticEffect["kind"])
            ).toBe(false);
        }
    });

    it("every StaticEffect kind has a read-set row", () => {
        // The `Record<StaticEffect["kind"], …>` makes this a `tsc` error too;
        // the runtime assertion catches a row typed as present but written
        // `undefined`.
        for (const value of Object.values(STATIC_EFFECT_READS)) {
            expect(Array.isArray(value)).toBe(true);
        }
    });
});

describe("CR 613.8a — the oracle", () => {
    // A test-only implementation of CR 613.8a taken LITERALLY, asserted to agree
    // with the declared table (ADR 0115 decision 4). Clause (b) unpacks into two
    // probes that need no layer derivation at all:
    //
    //   - what it applies to — re-run A's predicate over the board with B's
    //     payload applied to the candidate, and compare the affected set;
    //   - existence — ask whether A's source still generates the ability once B
    //     has applied.
    //
    // "What it does to them" is trivially unchanged for every effect on these
    // boards: an inline payload is frozen data, and every template payload here
    // is a literal subtype/type list rather than a computed one.
    type Probe = {
        entry: ContinuousEffect;
        template: DependencyTemplate;
    };

    /** Applies `b`'s layer-4 payload to a COPY of `candidate`, then asks `a`'s
     *  predicate about both copies. A disagreement is CR 613.8a clause (b). */
    function oracleDependsOn(
        a: Probe,
        b: Probe,
        board: readonly PermanentView[],
        probes: readonly Probe[]
    ): boolean {
        if (a.entry.layer !== b.entry.layer) return false;
        if (a.entry.sublayer !== b.entry.sublayer) return false;
        if (a.entry.characteristicDefining !== b.entry.characteristicDefining) {
            return false;
        }
        for (const candidate of board) {
            // CR 613.8c — "after each effect is applied, the order of remaining
            // effects is reevaluated". The question "would applying B change
            // what A applies to" is therefore asked on the board as the layer
            // leaves it, with every OTHER effect of the layer applied, not on
            // the untouched printed card.
            const base = probes
                .filter((probe) => probe !== b)
                .reduce((view, probe) => applied(probe, view), candidate);
            if (matches(a, base) !== matches(a, applied(b, base))) return true;
        }
        // The existence limb: CR 305.7 destroys the rules text generating `a`.
        const source = a.template.source;
        if (!source.types.includes("Land")) return false;
        const replaced = replacement(b, source);
        return (
            replaced !== undefined &&
            replaced.some((s) =>
                ["Plains", "Island", "Swamp", "Mountain", "Forest"].includes(s)
            )
        );
    }

    function matches(probe: Probe, target: PermanentView): boolean {
        const effect = probe.template.effect;
        if (effect.kind === "subtype-set") {
            return replacement(probe, target) !== undefined;
        }
        const applies = (
            effect as {
                applies?: StaticEffect["kind"] extends never
                    ? never
                    : (
                          t: PermanentView,
                          s: PermanentView,
                          c: typeof STATIC_EFFECT_CTX
                      ) => boolean;
            }
        ).applies;
        return applies
            ? applies(target, probe.template.source, STATIC_EFFECT_CTX)
            : false;
    }

    function replacement(
        probe: Probe,
        target: PermanentView
    ): readonly string[] | undefined {
        const effect = probe.template.effect;
        if (effect.kind !== "subtype-set") return undefined;
        if (effect.subtypesFor) {
            return (
                effect.subtypesFor(
                    target,
                    probe.template.source,
                    STATIC_EFFECT_CTX
                ) ?? undefined
            );
        }
        return effect.applies?.(
            target,
            probe.template.source,
            STATIC_EFFECT_CTX
        )
            ? effect.subtypes
            : undefined;
    }

    /** `candidate` as it would be with `b` already applied — the "applying the
     *  other" of CR 613.8a clause (b), for the layer-4 payloads on these
     *  boards. */
    function applied(b: Probe, candidate: PermanentView): PermanentView {
        const effect = b.template.effect;
        const copy: PermanentView = {
            ...candidate,
            types: [...candidate.types],
            subtypes: [...candidate.subtypes],
        };
        if (effect.kind === "subtype-set") {
            const next = replacement(b, candidate);
            if (next) copy.subtypes = [...next];
        } else if (
            effect.kind === "subtype-add" &&
            effect.applies(candidate, b.template.source, STATIC_EFFECT_CTX)
        ) {
            copy.subtypes = [
                ...new Set([...copy.subtypes, ...effect.subtypes]),
            ];
        } else if (
            effect.kind === "type-add" &&
            effect.applies(candidate, b.template.source, STATIC_EFFECT_CTX)
        ) {
            copy.types = [...new Set([...copy.types, ...effect.types])];
        }
        return copy;
    }

    const cases: {
        name: string;
        cards: {
            def: { id: string; staticEffects?: readonly StaticEffect[] };
            id: string;
        }[];
        expected: [string, string][];
    }[] = [
        {
            name: "Blood Moon + Urborg",
            cards: [
                { def: bloodMoon(), id: "moon" },
                { def: urborgTombOfYawgmoth(), id: "urborg" },
            ],
            expected: [["urborg#0", "moon#1"]],
        },
        {
            name: "Magus of the Moon + Prismatic Omen",
            cards: [
                { def: magusOfTheMoon(), id: "magus" },
                { def: prismaticOmen(), id: "omen" },
            ],
            expected: [],
        },
        {
            name: "Conspiracy + Life and Limb",
            cards: [
                { def: conspiracy(), id: "conspiracy" },
                { def: lifeAndLimb(), id: "lal" },
            ],
            expected: [
                ["conspiracy#0", "lal#0"],
                ["lal#0", "conspiracy#0"],
                ["lal#1", "conspiracy#0"],
                // OVER-DECLARED. Life and Limb's `type-add` reads subtypes and
                // its own `subtype-add` writes them, so the table draws an edge;
                // no board can realise it, because the `subtype-add` only ever
                // fires on a permanent the predicate ALREADY matches and can
                // never create a new match. Harmless: both effects come from one
                // source at one timestamp and their payloads commute, and on
                // this board the edge lands inside the Conspiracy loop anyway.
                // Narrowing it would need a read set that can say "not the
                // subtypes I write", which `reads` deliberately cannot.
                ["lal#0", "lal#1"],
            ],
        },
    ];

    for (const testCase of cases) {
        it(`agrees with the declared table on ${testCase.name}`, () => {
            const permanents = testCase.cards.map(({ def, id }) =>
                makeInstance(def.id, {
                    id,
                    controllerId: "p1",
                    ownerId: "p1",
                    ...(def.id === conspiracy().id
                        ? { chosenSubtypes: ["Zombie"] }
                        : {}),
                })
            );
            const island = makeInstance(tropicalIsland().id, {
                id: "island",
                controllerId: "p1",
                ownerId: "p1",
            });
            const bears = makeInstance(grizzlyBears().id, {
                id: "bears",
                controllerId: "p1",
                ownerId: "p1",
            });
            const board = [...permanents, island, bears].map(asView);

            const probes: Probe[] = [];
            for (let p = 0; p < permanents.length; p++) {
                const effects = testCase.cards[p].def.staticEffects ?? [];
                for (let i = 0; i < effects.length; i++) {
                    const effect = effects[i];
                    if (LAYER_2_5_STATIC_EFFECT_KINDS[effect.kind] !== 4) {
                        continue;
                    }
                    probes.push({
                        entry: {
                            id: `${permanents[p].id}#${i}`,
                            layer: 4,
                            timestamp: probes.length,
                            expiry: {
                                kind: "source",
                                sourceId: permanents[p].id,
                            },
                            affected: { kind: "predicate" },
                            payload: {
                                kind: "template",
                                sourceCardId: testCase.cards[p].def.id,
                                effectIndex: i,
                            },
                            characteristicDefining: false,
                        },
                        template: {
                            source: asView(permanents[p]),
                            effect,
                        },
                    });
                }
            }

            const byId = new Map(
                probes.map((probe) => [probe.entry.id, probe.template])
            );
            const production: string[] = [];
            const oracle: string[] = [];
            for (const a of probes) {
                for (const b of probes) {
                    if (a === b) continue;
                    const edge = `${a.entry.id}->${b.entry.id}`;
                    if (oracleDependsOn(a, b, board, probes)) oracle.push(edge);
                    if (
                        continuousEffectDependsOn(a.entry, b.entry, {
                            template: (entry) => byId.get(entry.id),
                            ctx: STATIC_EFFECT_CTX,
                        })
                    ) {
                        production.push(edge);
                    }
                }
            }
            // The oracle is held against the SHIPPING relation, not against an
            // answer key: its whole job is to disagree with the declared table
            // when a declaration is wrong (ADR 0115 decision 4). The two
            // directions of disagreement are not symmetric:
            //
            //  - a FALSE NEGATIVE (the oracle sees an edge the table does not)
            //    is a missed dependency and a wrong board. Always fatal.
            //  - a FALSE POSITIVE is an over-approximation of a declared read
            //    set. It is harmless on a linear path and fatal only when it
            //    closes a loop that swallows a real dependency, so each one is
            //    LISTED below and argued rather than tolerated in bulk. The
            //    acceptance cases above assert the resulting board, which is
            //    what proves an over-declaration changed nothing.
            const missed = oracle.filter((e) => !production.includes(e));
            expect(missed).toEqual([]);
            const expected = testCase.expected.map(
                ([from, to]) => `${from}->${to}`
            );
            expect([...production].sort()).toEqual([...expected].sort());
        });
    }
});
