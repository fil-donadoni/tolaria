import { describe, it, expect } from "vitest";
import { effectivePower, effectiveToughness } from "../effective-stats";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import type { CardInstance, Player } from "~/types/game";
import type { EmblemInstance } from "@convex/cards/types";
import { SORIN_LORD_OF_INNISTRAD_EMBLEM_ID } from "@convex/cards/emblems";
import { preloadDefinitions } from "@convex/cards/registry";
import { resolveCardExport } from "@convex/cards/defineCard";
import { keenEyedCurator } from "@convex/cards/sets/blb/green.cards";

// Known card ids from convex/cards/sets/lea.ts
const SAVANNAH_LIONS = "d05b92bd-797e-413f-a8b0-32e0937a1ee0";
const CASTLE = "b0da8d56-3178-44c2-9344-95d2346d326f";
const BAD_MOON = "43572906-ea74-4411-a549-5dc401591d2a";
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const HOLY_ARMOR = "b01041d2-687e-4972-81c8-16690809275b";
const FIREBREATHING = "3eb27381-505d-4e47-bf66-9e7ba91a5075";

function makePlayer(id: string, battlefield: CardInstance[] = []): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: [],
        graveyard: [],
        exile: [],
        battlefield,
        manaPool: {},
    };
}

function makeCreature(
    overrides: Partial<CardInstance> & {
        cardId?: string;
    } = {}
): CardInstance {
    const { cardId, ...rest } = overrides;
    return {
        id: rest.id ?? "c1",
        card: { id: cardId ?? SAVANNAH_LIONS },
        controllerId: rest.controllerId ?? "me",
        ownerId: rest.ownerId ?? "me",
        zone: "battlefield",
        types: ["Creature"],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        power: 2,
        toughness: 1,
        ...rest,
    };
}

function makeEnchant(cardId: string, controllerId = "me"): CardInstance {
    return {
        id: `enc-${cardId}`,
        card: { id: cardId },
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        types: ["Enchantment"],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
    };
}

/** CR 613.4c — one layer-7c until-end-of-turn pump as the Continuous Effects
 *  Registry stores it (ADR 0082, PRD #2064 S6). The client walks the SAME
 *  entries the server does, so a client-side test states the pump the way the
 *  wire carries it. */
function pumpEntry(
    instanceId: string,
    power: number,
    toughness: number
): ContinuousEffect {
    return {
        id: `ce-pump-${instanceId}`,
        layer: 7,
        sublayer: "7c",
        timestamp: 1,
        expiry: {
            kind: "duration",
            duration: { phase: "end-of-turn" },
            controllerId: "me",
        },
        affected: { kind: "instances", instanceIds: [instanceId] },
        payload: { kind: "pt-modify", power, toughness },
        characteristicDefining: false,
    };
}

describe("effectivePower / effectiveToughness (CR 611, 613)", () => {
    it("returns base stats when no static effects are present", () => {
        const me = makePlayer("me", [makeCreature()]);
        const players: Player[] = [me];
        const card = me.battlefield[0];
        expect(
            effectivePower(players, card, undefined, undefined, undefined)
        ).toBe(2);
        expect(
            effectiveToughness(players, card, undefined, undefined, undefined)
        ).toBe(1);
    });

    it("Castle grants +0/+2 to untapped creatures the controller controls", () => {
        const creature = makeCreature({ id: "lion" });
        const me = makePlayer("me", [creature, makeEnchant(CASTLE)]);
        const players: Player[] = [me];
        expect(
            effectivePower(players, creature, undefined, undefined, undefined)
        ).toBe(2);
        expect(
            effectiveToughness(
                players,
                creature,
                undefined,
                undefined,
                undefined
            )
        ).toBe(3);
    });

    it("Castle does NOT grant toughness to tapped creatures", () => {
        const creature = makeCreature({ id: "lion", isTapped: true });
        const me = makePlayer("me", [creature, makeEnchant(CASTLE)]);
        const players: Player[] = [me];
        expect(
            effectiveToughness(
                players,
                creature,
                undefined,
                undefined,
                undefined
            )
        ).toBe(1);
    });

    it("Castle of one player does NOT affect the opponent's creatures", () => {
        const myLion = makeCreature({
            id: "my-lion",
            controllerId: "me",
            ownerId: "me",
        });
        const oppLion = makeCreature({
            id: "opp-lion",
            controllerId: "opp",
            ownerId: "opp",
        });
        const me = makePlayer("me", [myLion, makeEnchant(CASTLE, "me")]);
        const opp = makePlayer("opp", [oppLion]);
        const players: Player[] = [me, opp];
        expect(
            effectiveToughness(players, myLion, undefined, undefined, undefined)
        ).toBe(3);
        expect(
            effectiveToughness(
                players,
                oppLion,
                undefined,
                undefined,
                undefined
            )
        ).toBe(1);
    });

    it("Bad Moon buffs black creatures +1/+1 even when the card def is slimmed (regression)", () => {
        // Regression: the public/full projection strips `card` to { id } only.
        // The layer system's getColors used to read manaCost from `card.card`
        // directly, which would silently yield no colors after the strip —
        // breaking Bad Moon. Must now resolve manaCost via the registry.
        //
        // Hypbrid Zombies from lea (id known to be black-costed) is covered by
        // `convex/gre/__tests__/layers.test.ts`; here we verify the FRONTEND
        // path (Player[] → adapter → layers) resolves colors correctly.
        //
        // We synthesize a fake "black creature" by overriding types + cardId
        // to a known black card from the registry. Black Knight is not
        // registered; we use Nevinyrral's Disk id with a manual mana override
        // via card.card to exercise the fallback path.
        const blackCreature: CardInstance = {
            id: "black-c",
            // Embedded manaCost survives here — layer reads from embedded first
            // when available (fallback path for non-slim fixtures).
            card: { id: "inline-black", manaCost: { B: 1 } } as unknown as {
                id: string;
            },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Creature"],
            subtypes: [],
            staticAbilities: [],
            isTapped: false,
            power: 1,
            toughness: 1,
        };
        const me = makePlayer("me", [blackCreature, makeEnchant(BAD_MOON)]);
        const players: Player[] = [me];
        expect(
            effectivePower(
                players,
                blackCreature,
                undefined,
                undefined,
                undefined
            )
        ).toBe(2);
        expect(
            effectiveToughness(
                players,
                blackCreature,
                undefined,
                undefined,
                undefined
            )
        ).toBe(2);
    });

    it("Holy Armor static +0/+2 reaches host via attachedTo (regression: client view)", () => {
        // Regression: toPermanentView used to strip `attachedTo`, so the
        // AURA_AFFECTS_HOST predicate (target.id === source.attachedTo) was
        // always false on the client and the static buff did not display.
        const bear: CardInstance = {
            id: "bear",
            card: { id: GRIZZLY_BEARS },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Creature"],
            subtypes: ["Bear"],
            staticAbilities: [],
            isTapped: false,
            power: 2,
            toughness: 2,
        };
        const aura: CardInstance = {
            id: "armor",
            card: { id: HOLY_ARMOR },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            staticAbilities: [],
            isTapped: false,
            attachedTo: "bear",
        };
        const me = makePlayer("me", [bear, aura]);
        expect(
            effectivePower([me], bear, undefined, undefined, undefined)
        ).toBe(2);
        expect(
            effectiveToughness([me], bear, undefined, undefined, undefined)
        ).toBe(4);
    });

    it("a Firebreathing pump reaches the host (regression: client view)", () => {
        // Regression, restated for PRD #2064 S6: the pump used to be
        // `temporaryPTMods` on the instance and `toPermanentView` stripped it;
        // it is a Continuous Effects Registry entry now and `toLayerState` is
        // what can drop it. Either way the symptom is the same — a +1/+0 that
        // resolved server-side never showing up on the client.
        const bear: CardInstance = {
            id: "bear",
            card: { id: GRIZZLY_BEARS },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Creature"],
            subtypes: ["Bear"],
            staticAbilities: [],
            isTapped: false,
            power: 2,
            toughness: 2,
        };
        const aura: CardInstance = {
            id: "fb",
            card: { id: FIREBREATHING },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            staticAbilities: [],
            isTapped: false,
            attachedTo: "bear",
        };
        const me = makePlayer("me", [bear, aura]);
        expect(
            effectivePower(
                [me],
                bear,
                undefined,
                [pumpEntry("bear", 1, 0)],
                undefined
            )
        ).toBe(3);
        expect(
            effectiveToughness(
                [me],
                bear,
                undefined,
                [pumpEntry("bear", 1, 0)],
                undefined
            )
        ).toBe(2);
    });

    it("Counters layer 7d reach the host (regression: client view)", () => {
        // Regression: toPermanentView used to strip `counters`, so +1/+1
        // counters did not affect the displayed P/T.
        const bear: CardInstance = {
            id: "bear",
            card: { id: GRIZZLY_BEARS },
            controllerId: "me",
            ownerId: "me",
            zone: "battlefield",
            types: ["Creature"],
            subtypes: ["Bear"],
            staticAbilities: [],
            isTapped: false,
            power: 2,
            toughness: 2,
            counters: { "+1/+1": 2 },
        };
        const me = makePlayer("me", [bear]);
        expect(
            effectivePower([me], bear, undefined, undefined, undefined)
        ).toBe(4);
        expect(
            effectiveToughness([me], bear, undefined, undefined, undefined)
        ).toBe(4);
    });

    // Wire-format invariant: every PermanentView field the layer system can
    // read must survive the client adapter (toPermanentView). This test is the
    // contract — if the adapter ever goes back to explicit enumeration and
    // drops a field, this fails. Each assertion targets one runtime field
    // through a behavior that depends on it.
    describe("wire-format invariant — PermanentView fields survive the adapter", () => {
        it("attachedTo reaches an aura source (Holy Armor static +0/+2)", () => {
            const bear = makeCreature({
                id: "bear",
                cardId: GRIZZLY_BEARS,
                power: 2,
                toughness: 2,
            });
            const aura: CardInstance = {
                id: "armor",
                card: { id: HOLY_ARMOR },
                controllerId: "me",
                ownerId: "me",
                zone: "battlefield",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                staticAbilities: [],
                isTapped: false,
                attachedTo: "bear",
            };
            const me = makePlayer("me", [bear, aura]);
            expect(
                effectiveToughness([me], bear, undefined, undefined, undefined)
            ).toBe(4);
        });

        it("a registry pump entry reaches the target (Firebreathing)", () => {
            const bear = makeCreature({
                id: "bear",
                cardId: GRIZZLY_BEARS,
                power: 2,
                toughness: 2,
            });
            const me = makePlayer("me", [bear]);
            expect(
                effectivePower(
                    [me],
                    bear,
                    undefined,
                    [pumpEntry("bear", 1, 0)],
                    undefined
                )
            ).toBe(3);
        });

        it("counters reach layer 7d (+1/+1 counters)", () => {
            const bear = makeCreature({
                id: "bear",
                cardId: GRIZZLY_BEARS,
                power: 2,
                toughness: 2,
                counters: { "+1/+1": 2 },
            });
            const me = makePlayer("me", [bear]);
            expect(
                effectivePower([me], bear, undefined, undefined, undefined)
            ).toBe(4);
            expect(
                effectiveToughness([me], bear, undefined, undefined, undefined)
            ).toBe(4);
        });

        it("isTapped reaches predicates (Castle skips tapped creatures)", () => {
            // Castle's `applies` reads target.isTapped — already covered by an
            // earlier test, repeated here to keep the invariant block exhaustive.
            const tapped = makeCreature({
                id: "lion",
                isTapped: true,
            });
            const me = makePlayer("me", [tapped, makeEnchant(CASTLE)]);
            expect(
                effectiveToughness(
                    [me],
                    tapped,
                    undefined,
                    undefined,
                    undefined
                )
            ).toBe(1);
        });

        it("controllerId reaches predicates (Castle scopes to controller)", () => {
            // controllerId mismatch must prevent Castle's grant — also already
            // covered above; kept here to anchor the invariant.
            const myLion = makeCreature({ id: "my-lion", controllerId: "me" });
            const oppLion = makeCreature({
                id: "opp-lion",
                controllerId: "opp",
                ownerId: "opp",
            });
            const me = makePlayer("me", [myLion, makeEnchant(CASTLE, "me")]);
            const opp = makePlayer("opp", [oppLion]);
            expect(
                effectiveToughness(
                    [me, opp],
                    oppLion,
                    undefined,
                    undefined,
                    undefined
                )
            ).toBe(1);
        });

        it("types reach the layer fast-path (non-creature target skipped)", () => {
            // getStaticPTBuff short-circuits when target is not a creature.
            // Strip Creature from types → no buff even with Castle on board.
            const fakeArtifact: CardInstance = {
                id: "art",
                card: { id: SAVANNAH_LIONS },
                controllerId: "me",
                ownerId: "me",
                zone: "battlefield",
                types: ["Artifact"],
                subtypes: [],
                staticAbilities: [],
                isTapped: false,
                power: 2,
                toughness: 1,
            };
            const me = makePlayer("me", [fakeArtifact, makeEnchant(CASTLE)]);
            expect(
                effectiveToughness(
                    [me],
                    fakeArtifact,
                    undefined,
                    undefined,
                    undefined
                )
            ).toBe(1);
        });

        it("card.id reaches getStaticEffects (aura source resolves its def)", () => {
            // getStaticEffects looks up the def by `source.card.id`. Strip the
            // id → no static effects discovered → no buff.
            const bear = makeCreature({
                id: "bear",
                cardId: GRIZZLY_BEARS,
                power: 2,
                toughness: 2,
            });
            const aura: CardInstance = {
                id: "armor",
                card: { id: "" }, // unknown id
                controllerId: "me",
                ownerId: "me",
                zone: "battlefield",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                staticAbilities: [],
                isTapped: false,
                attachedTo: "bear",
            };
            const me = makePlayer("me", [bear, aura]);
            expect(
                effectiveToughness([me], bear, undefined, undefined, undefined)
            ).toBe(2);
        });
    });

    it("Bad Moon resolves color via registry when card.card is slimmed to { id }", () => {
        // Savannah Lions is WHITE (manaCost: W). Bad Moon must NOT buff it
        // even though the card is slimmed to { id } only — getColors must
        // resolve via getDefinition to see the actual cost.
        const whiteLion = makeCreature({
            id: "white-lion",
            cardId: SAVANNAH_LIONS,
        });
        const me = makePlayer("me", [whiteLion, makeEnchant(BAD_MOON)]);
        const players: Player[] = [me];
        expect(
            effectivePower(players, whiteLion, undefined, undefined, undefined)
        ).toBe(2);
        expect(
            effectiveToughness(
                players,
                whiteLion,
                undefined,
                undefined,
                undefined
            )
        ).toBe(1);
    });

    // CR 114 (issue #1221) — a command-zone emblem is a source-less, owner-
    // scoped continuous static. The frontend threads `emblems` through
    // `effectivePower`/`effectiveToughness`; dropping it would recompute P/T
    // without the buff (invisible client-side). Drive the SURFACE assertion
    // through the reducer with the top-level emblems field present.
    describe("command-zone emblem anthem (CR 114, issue #1221)", () => {
        const sorinEmblem = (ownerId: string): EmblemInstance => ({
            id: "emblem-1",
            ownerId,
            emblemId: SORIN_LORD_OF_INNISTRAD_EMBLEM_ID,
            name: "Sorin, Lord of Innistrad emblem",
            text: "Creatures you control get +1/+0.",
        });

        it("gives the owner's creatures +1/+0 through the reducer", () => {
            // The fixture creature is a 2/1 (Savannah Lions stats).
            const lion = makeCreature({ id: "my-lion" });
            const players: Player[] = [makePlayer("me", [lion])];
            // Baseline (no emblem forwarded): 2/1.
            expect(
                effectivePower(players, lion, undefined, undefined, undefined)
            ).toBe(2);
            expect(
                effectiveToughness(
                    players,
                    lion,
                    undefined,
                    undefined,
                    undefined
                )
            ).toBe(1);
            // With the emblem: +1/+0 → 3/1 (toughness unchanged).
            expect(
                effectivePower(
                    players,
                    lion,
                    [sorinEmblem("me")],
                    undefined,
                    undefined
                )
            ).toBe(3);
            expect(
                effectiveToughness(
                    players,
                    lion,
                    [sorinEmblem("me")],
                    undefined,
                    undefined
                )
            ).toBe(1);
        });

        it("is owner-scoped — an opponent's emblem does not buff my creatures", () => {
            const lion = makeCreature({ id: "my-lion" });
            const players: Player[] = [makePlayer("me", [lion])];
            expect(
                effectivePower(
                    players,
                    lion,
                    [sorinEmblem("opp")],
                    undefined,
                    undefined
                )
            ).toBe(2);
        });
    });

    // CR 607.2a / 205.2a — Keen-Eyed Curator counts card types among cards
    // exiled with it; the client's layer view must carry the exiled cards'
    // `types` (the projected `card` handle is stripped) or it reads 3/3.
    describe("card types among cards exiled with the source (Keen-Eyed Curator)", () => {
        const CURATOR = "8cf33d80-0704-4dc4-8e8d-1dcbcbc35add";
        // No catalogue row on the PR head (ADR 0157): register the module's.
        preloadDefinitions([resolveCardExport(keenEyedCurator)!]);
        const exiledWith = (id: string, types: CardInstance["types"]) =>
            ({
                ...makeCreature({ id, cardId: GRIZZLY_BEARS }),
                zone: "exile",
                types,
                exiledBySourceId: "curator",
            }) as CardInstance;

        it("reads +4/+4 from four distinct exiled card types", () => {
            const curator = makeCreature({
                id: "curator",
                cardId: CURATOR,
                power: 3,
                toughness: 3,
            });
            const me = makePlayer("me", [curator]);
            me.exile = [
                exiledWith("e1", ["Land"]),
                exiledWith("e2", ["Instant"]),
                exiledWith("e3", ["Enchantment"]),
                exiledWith("e4", ["Artifact", "Creature"]),
            ];
            expect(
                effectivePower(
                    [me, makePlayer("opp")],
                    curator,
                    [],
                    undefined,
                    undefined
                )
            ).toBe(7);
            me.exile.pop();
            expect(
                effectivePower(
                    [me, makePlayer("opp")],
                    curator,
                    [],
                    undefined,
                    undefined
                )
            ).toBe(3);
        });
    });
});
