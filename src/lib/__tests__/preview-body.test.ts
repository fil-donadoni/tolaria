// Copy card preview — the body builder (CR 707.2). A copy permanent's preview
// shows two faces: the CURRENT (presented) identity built from the live
// instance, and the ORIGINAL (printed) identity built from `copiedFrom` with no
// instance/context. This suite pins the ORIGINAL-face contract: a printed
// snapshot independent of any live-instance overrides.
import { describe, it, expect } from "vitest";
import {
    getAllCatalogueCards,
    getCardByName,
    tokenDefinitionId,
    tryGetDefinition,
} from "@convex/cards";
import { indexTokenPrintRows } from "../tokenArt";
import {
    buildPreviewBody,
    buildEmblemPreviewBody,
    computeEngineViewBadge,
} from "~/lib/preview-body";
import { modalBackFaceDefinitionId } from "@convex/cards/modalDfc";
import { splitHalfDefinitionId } from "@convex/cards/splitCard";
import { backFaceDefinitionIdOf } from "@convex/gre/transform";
import type { CardInstance, Player } from "~/types/game";
import type { EmblemInstance, TokenSpec } from "@convex/cards/types";
import type { GameState } from "@convex/gre/state";
import type { TargetPreventionShield } from "@convex/gre/state/declarations";
import { projectPublicState } from "@convex/gameProjections";

const CLONE = getCardByName("Clone");
const SERRA = getCardByName("Serra Angel");
const TERRAIN = getCardByName("Illusionary Terrain");

describe("buildPreviewBody — original (printed) face (CR 707.2)", () => {
    it("returns the printed identity of the copiedFrom card", () => {
        const original = buildPreviewBody(CLONE.id);

        expect(original.displayName).toBe("Clone");
        // Printed art comes from Clone's own image id, not the copied object.
        expect(original.imageSrc).toContain(CLONE.id);
        // Primary is the `art` WebP; the art_crop JPG rides along as fallback.
        expect(original.imageSrc).toContain("/art/");
        expect(original.imageFallbackSrc).toContain("/art_crop/");
        expect(original.imageFallbackSrc).toContain(CLONE.id);
        // Phase 2: the printed-card toggle surface resolves to the grid WebP
        // of the card's own printing.
        expect(original.printedImageSrc).toContain("/grid/");
        expect(original.printedImageSrc).toContain(CLONE.id);
        expect(original.printedImageSrc).toContain(".webp");
        expect(original.typeLine).toContain("Creature");
        // Clone is printed 0/0 (its copiable P/T comes only from a copy effect).
        expect(original.basePower).toBe(CLONE.power);
        expect(original.baseToughness).toBe(CLONE.toughness);
    });

    it("ignores live-instance overrides — it never reads an instance", () => {
        // A copy instance presenting as Serra Angel, with pumped P/T and a
        // color override. The ORIGINAL face is built from `copiedFrom` ONLY, so
        // none of these live fields leak into it.
        const copyInstance = {
            id: "inst-1",
            card: { id: SERRA.id },
            copiedFrom: CLONE.id,
            types: SERRA.types,
            subtypes: SERRA.subtypes ?? [],
            power: 99,
            toughness: 99,
            staticAbilities: SERRA.staticAbilities ?? [],
            colorOverride: ["red"],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            isSummoningSick: false,
        } as unknown as CardInstance;

        const original = buildPreviewBody(copyInstance.copiedFrom!);

        expect(original.displayName).toBe("Clone");
        expect(original.basePower).toBe(CLONE.power);
        expect(original.effPower).toBe(CLONE.power); // no instance ⇒ printed
        expect(original.ptModified).toBe(false);
        expect(original.colorName).toBeNull();
        expect(original.ownerName).toBeNull();
    });

    it("current face presents the copied object's identity", () => {
        const copyInstance = {
            id: "inst-1",
            card: { id: SERRA.id },
            copiedFrom: CLONE.id,
            types: SERRA.types,
            subtypes: SERRA.subtypes ?? [],
            power: SERRA.power,
            toughness: SERRA.toughness,
            staticAbilities: SERRA.staticAbilities ?? [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            isSummoningSick: false,
        } as unknown as CardInstance;

        // Presented (current) face: built from card.id (Serra Angel).
        const current = buildPreviewBody(
            SERRA.id,
            copyInstance,
            { allPlayers: [], playerId: "p1" },
            "Serra Angel"
        );
        expect(current.displayName).toBe("Serra Angel");
        expect(current.hasPT).toBe(true);
    });
});

describe("buildPreviewBody — Illusionary Terrain chosen types (CR 614.12, ADR 0050)", () => {
    function terrainInstance(chosenSubtypes?: string[]): CardInstance {
        return {
            id: "terr-1",
            card: { id: TERRAIN.id },
            types: TERRAIN.types,
            subtypes: TERRAIN.subtypes ?? [],
            staticAbilities: TERRAIN.staticAbilities ?? [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            isSummoningSick: false,
            ...(chosenSubtypes ? { chosenSubtypes } : {}),
        } as unknown as CardInstance;
    }

    it("splices the chosen pair into the oracle text once picked", () => {
        const body = buildPreviewBody(
            TERRAIN.id,
            terrainInstance(["Forest", "Island"]),
            { allPlayers: [], playerId: "p1" }
        );
        const joined = (body.oracleParagraphs ?? []).join("\n");
        expect(joined).toContain(
            "Basic lands of the Forest type are the Island type."
        );
        expect(joined).not.toContain("first chosen type");
        expect(joined).not.toContain("second chosen type");
    });

    it("shows the printed placeholder text before a pair is chosen", () => {
        const body = buildPreviewBody(TERRAIN.id, terrainInstance(), {
            allPlayers: [],
            playerId: "p1",
        });
        const joined = (body.oracleParagraphs ?? []).join("\n");
        expect(joined).toContain(
            "Basic lands of the first chosen type are the second chosen type."
        );
    });

    // The single-type annotation below must not reach this template: its own
    // text CONTAINS "chosen type" inside "first chosen type".
    it("is not double-annotated by the single-type branch", () => {
        const body = buildPreviewBody(
            TERRAIN.id,
            terrainInstance(["Forest", "Island"]),
            { allPlayers: [], playerId: "p1" }
        );
        const joined = (body.oracleParagraphs ?? []).join("\n");
        expect(joined).toContain(
            "Basic lands of the Forest type are the Island type."
        );
        expect(joined).not.toContain("chosen type (");
    });
});

// CR 205.3m / 614.12a — the SINGLE-type half of the same `chosenSubtypes`
// field: "as this enchantment enters, choose a creature type". Until this
// shipped, the preview's only template was Illusionary Terrain's ORDERED PAIR,
// so a permanent that had locked in one creature type rendered its printed
// "the chosen type" placeholder and never said which type it had chosen —
// invisible on both Engineered Plague and Conspiracy.
describe("buildPreviewBody — single chosen creature type (CR 205.3m, CR 614.12a)", () => {
    const PLAGUE = getCardByName("Engineered Plague");

    function plagueInstance(chosenSubtypes?: string[]): CardInstance {
        return {
            id: "plague-1",
            card: { id: PLAGUE.id },
            types: PLAGUE.types,
            subtypes: PLAGUE.subtypes ?? [],
            staticAbilities: PLAGUE.staticAbilities ?? [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            isSummoningSick: false,
            ...(chosenSubtypes ? { chosenSubtypes } : {}),
        } as unknown as CardInstance;
    }

    it("annotates the chosen type in place once picked", () => {
        const body = buildPreviewBody(PLAGUE.id, plagueInstance(["Elf"]), {
            allPlayers: [],
            playerId: "p1",
        });
        const joined = (body.oracleParagraphs ?? []).join("\n");
        expect(joined).toContain(
            "All creatures of the chosen type (Elf) get -1/-1."
        );
    });

    it("shows the printed placeholder before a type is chosen", () => {
        const body = buildPreviewBody(PLAGUE.id, plagueInstance(), {
            allPlayers: [],
            playerId: "p1",
        });
        const joined = (body.oracleParagraphs ?? []).join("\n");
        expect(joined).toContain("All creatures of the chosen type get -1/-1.");
        expect(joined).not.toContain("(Elf)");
    });
});

// Issue #2346 — the explicit Manual-vs-GRE discriminator forwarded from
// `gameCtx.isManualGame` through `buildPreviewBody`, so `CardPreviewBody` can
// force the printed-image-only face without ever sniffing "the definition
// failed to resolve" (a real GRE bug must stay visible, not read as manual).
describe("buildPreviewBody — isManualGame discriminator (issue #2346)", () => {
    it("is true when the game context flags a Manual Game", () => {
        const body = buildPreviewBody(SERRA.id, undefined, {
            allPlayers: [],
            playerId: "p1",
            isManualGame: true,
        });
        expect(body.isManualGame).toBe(true);
    });

    it("is false for a GRE context (no isManualGame field set)", () => {
        const body = buildPreviewBody(SERRA.id, undefined, {
            allPlayers: [],
            playerId: "p1",
        });
        expect(body.isManualGame).toBe(false);
    });

    it("is false with no game context at all (deck builder / ORIGINAL face)", () => {
        const body = buildPreviewBody(SERRA.id);
        expect(body.isManualGame).toBe(false);
    });

    it("never derives from a missing CardDefinition — an unresolved def id still reads false", () => {
        // A card whose definition genuinely fails to resolve is a real bug
        // that must stay visible, never silently reinterpreted as "manual".
        const body = buildPreviewBody("no-such-definition-id", undefined, {
            allPlayers: [],
            playerId: "p1",
        });
        expect(body.isManualGame).toBe(false);
        expect(body.displayName).toBe("no-such-definition-id");
    });
});

// Issue #2933 — the owner line is keyed on owner-vs-controller, never on
// viewer-vs-controller: it is redundant when the two players are the same
// (an ordinary opponent-controlled permanent) and it is exactly the
// information a control change (Control Magic and friends) adds, in both
// directions.
describe("buildPreviewBody — owner line gated on owner-vs-controller (issue #2933)", () => {
    function battlefieldInstance(
        controllerId: string,
        ownerId: string,
        zone: CardInstance["zone"] = "battlefield"
    ): CardInstance {
        return {
            id: "perm-1",
            card: { id: SERRA.id },
            types: SERRA.types,
            subtypes: SERRA.subtypes ?? [],
            staticAbilities: SERRA.staticAbilities ?? [],
            controllerId,
            ownerId,
            zone,
            isTapped: false,
            isSummoningSick: false,
        } as unknown as CardInstance;
    }

    function testPlayer(id: string, name: string) {
        return {
            id,
            name,
            bgColor: "#000",
            life: 20,
            hand: [],
            library: [],
            graveyard: [],
            exile: [],
            battlefield: [],
        } as unknown as Player;
    }

    const allPlayers = [
        testPlayer("p1", "Viewer"),
        testPlayer("p2", "Opponent"),
    ];

    it("shows the owner for a permanent the viewer controls but does not own", () => {
        const body = buildPreviewBody(
            SERRA.id,
            battlefieldInstance("p1", "p2"),
            { allPlayers, playerId: "p1" }
        );
        expect(body.ownerName).toBe("Opponent");
    });

    it("shows the owner for a permanent the opponent controls but does not own", () => {
        const body = buildPreviewBody(
            SERRA.id,
            battlefieldInstance("p2", "p1"),
            { allPlayers, playerId: "p1" }
        );
        expect(body.ownerName).toBe("Viewer");
    });

    it("shows no owner when owner and controller are the same player", () => {
        const controlledByViewer = buildPreviewBody(
            SERRA.id,
            battlefieldInstance("p1", "p1"),
            { allPlayers, playerId: "p1" }
        );
        expect(controlledByViewer.ownerName).toBeNull();

        const controlledByOpponent = buildPreviewBody(
            SERRA.id,
            battlefieldInstance("p2", "p2"),
            { allPlayers, playerId: "p1" }
        );
        expect(controlledByOpponent.ownerName).toBeNull();
    });

    it("shows no owner off the battlefield, even when owner and controller differ", () => {
        const body = buildPreviewBody(
            SERRA.id,
            battlefieldInstance("p1", "p2", "graveyard"),
            { allPlayers, playerId: "p1" }
        );
        expect(body.ownerName).toBeNull();
    });
});

describe("buildEmblemPreviewBody — command-zone emblem face (CR 114, issue #1221)", () => {
    const SORIN_ART = "327ddaaf-b6a7-4c80-9b38-5ab68181b3d6";
    const emblem: EmblemInstance = {
        id: "emblem-1",
        ownerId: "p1",
        emblemId: "sorin-lord-of-innistrad-emblem",
        name: "Sorin, Lord of Innistrad emblem",
        text: "Creatures you control get +1/+0.",
        imagePrintId: SORIN_ART,
    };

    it("builds the emblem face from the denormalized wire fields (no registry)", () => {
        const body = buildEmblemPreviewBody(emblem);

        expect(body.displayName).toBe("Sorin, Lord of Innistrad emblem");
        expect(body.typeLine).toBe("Emblem");
        // Oracle text becomes the preview's paragraphs.
        expect(body.oracleParagraphs).toEqual([
            "Creatures you control get +1/+0.",
        ]);
        // Art resolves from the print id via the shared image helpers: `art`
        // WebP primary, art_crop JPG fallback, grid WebP for the printed toggle.
        expect(body.imageSrc).toContain("/art/");
        expect(body.imageSrc).toContain(SORIN_ART);
        expect(body.imageFallbackSrc).toContain("/art_crop/");
        expect(body.printedImageSrc).toContain("/grid/");
        // An emblem is pure text — no P/T, mana cost, counters, or chips.
        expect(body.hasPT).toBe(false);
        expect(body.hasBody).toBe(false);
        expect(body.manaCost).toBeNull();
        // Emblems are GRE-only (CR 114) — never reachable from a Manual Game.
        expect(body.isManualGame).toBe(false);
    });

    it("falls back to a null image (in-app placeholder) when no art print id", () => {
        const body = buildEmblemPreviewBody({
            ...emblem,
            imagePrintId: undefined,
        });
        expect(body.imageSrc).toBeNull();
        expect(body.imageFallbackSrc).toBeNull();
        expect(body.printedImageSrc).toBeNull();
        // The oracle text still shows so the placeholder is informative.
        expect(body.oracleParagraphs).toEqual([
            "Creatures you control get +1/+0.",
        ]);
    });
});

// CR 700.2c — a permanent that locked in a mode as it entered (Chromatic Armor
// / Prismatic Ward: "As this Aura enters, choose a color") must SAY which one
// in its live rules box. The printed text only says "the last chosen color",
// and on Chromatic Armor that colour changes during the game via its {X}
// re-choose, so the board had no way to read the current answer.
describe("buildPreviewBody — chosen mode in the live oracle text", () => {
    const CHROMATIC_ARMOR_ID = "2657e85b-8f77-41fa-9df2-233443efef43";

    function armor(chosenModeId?: string): CardInstance {
        return {
            id: "armor-1",
            card: { id: CHROMATIC_ARMOR_ID },
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            types: ["Enchantment"],
            subtypes: ["Aura"],
            ...(chosenModeId ? { chosenModeId } : {}),
        } as CardInstance;
    }

    it("names the chosen colour next to the printed phrase", () => {
        const body = buildPreviewBody(CHROMATIC_ARMOR_ID, armor("W"));
        const line = body.oracleParagraphs?.find((p) =>
            /chosen color/i.test(p)
        );
        expect(line).toBeDefined();
        expect(line).toContain("(white)");
    });

    it("tracks a re-choose", () => {
        const body = buildPreviewBody(CHROMATIC_ARMOR_ID, armor("R"));
        expect(
            body.oracleParagraphs?.find((p) => /chosen color/i.test(p))
        ).toContain("(red)");
    });

    it("leaves the printed text alone before a colour is chosen", () => {
        const body = buildPreviewBody(CHROMATIC_ARMOR_ID, armor());
        expect(body.oracleParagraphs?.some((p) => p.includes("("))).toBe(false);
    });
});

// Same CR 700.2c idiom as Chromatic Armor, on a creature instead of an Aura:
// Quirion Elves' "As this creature enters, choose a color." + "{T}: Add one
// mana of the chosen color." (mir/green.cards.ts).
describe("buildPreviewBody — Quirion Elves chosen colour", () => {
    const QUIRION_ELVES_ID = "be9a64fb-1e8d-4ed8-b4c5-3d44db9c1d3b";

    function elves(chosenModeId?: string): CardInstance {
        return {
            id: "elves-1",
            card: { id: QUIRION_ELVES_ID },
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            types: ["Creature"],
            subtypes: ["Elf", "Druid"],
            ...(chosenModeId ? { chosenModeId } : {}),
        } as CardInstance;
    }

    it("names the chosen colour next to the printed phrase", () => {
        const body = buildPreviewBody(QUIRION_ELVES_ID, elves("R"));
        const line = body.oracleParagraphs?.find((p) =>
            /chosen color/i.test(p)
        );
        expect(line).toBeDefined();
        expect(line).toContain("(red)");
    });

    it("leaves the printed text alone before a colour is chosen", () => {
        const body = buildPreviewBody(QUIRION_ELVES_ID, elves());
        expect(body.oracleParagraphs?.some((p) => p.includes("("))).toBe(false);
    });
});

// CR 302.6 / 502.1 — a one-shot "doesn't untap during its controller's next
// untap step" flag (Tangle, Barl's Cage) works in the GRE but was invisible in
// the card preview: nothing about it appeared in the oracle text, so the
// player had no way to see the pending restriction was armed. Shown as its
// own always-on status line (not folded into `oracleParagraphs`, which is
// null for a vanilla creature with no other reason to print its full text).
describe("buildPreviewBody — skipNextUntap status", () => {
    const GRIZZLY_BEARS = getCardByName("Grizzly Bears");

    function bear(skipNextUntap?: boolean): CardInstance {
        return {
            id: "bear-1",
            card: { id: GRIZZLY_BEARS.id },
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            types: ["Creature"],
            subtypes: ["Bear"],
            ...(skipNextUntap ? { skipNextUntap: true } : {}),
        } as CardInstance;
    }

    it("shows the status when the flag is armed", () => {
        const body = buildPreviewBody(GRIZZLY_BEARS.id, bear(true));
        expect(body.skipNextUntap).toBe(true);
    });

    it("stays false when the flag is absent", () => {
        const body = buildPreviewBody(GRIZZLY_BEARS.id, bear());
        expect(body.skipNextUntap).toBe(false);
    });

    // CR 701.43a / 508.1g — an exert chosen for the declaration in progress
    // lives on the combat state, not yet on the permanent.
    it("flags a pending exert from the combat state, not the paid flag", () => {
        const ctx = {
            allPlayers: [],
            playerId: "p1",
            combat: {
                attackerIds: ["bear-1"],
                confirmed: false,
                exertedIds: ["bear-1"],
            },
        } as never;
        const body = buildPreviewBody(GRIZZLY_BEARS.id, bear(), ctx);
        expect(body.exertPending).toBe(true);
        expect(body.skipNextUntap).toBe(false);
        expect(buildPreviewBody(GRIZZLY_BEARS.id, bear()).exertPending).toBe(
            false
        );
    });

    // CR 509.1h (issue #13826) — an attacker stays blocked after its only
    // blocker leaves; the record keeps the blocker under a tombstone id.
    it("says an attacker is blocked once its only blocker left the battlefield, naming it", () => {
        const elves = {
            id: "elves-1",
            card: { id: getCardByName("Llanowar Elves").id },
        } as CardInstance;
        const ctx = {
            allPlayers: [
                {
                    id: "p2",
                    hand: [],
                    library: [],
                    battlefield: [],
                    graveyard: [elves],
                    exile: [],
                } as unknown as Player,
            ],
            playerId: "p1",
            combat: {
                attackerIds: ["bear-1"],
                confirmed: true,
                blockersConfirmed: true,
                blockedAttackerIds: ["bear-1"],
                blockerAssignments: { "elves-1~left0": ["bear-1"] },
            },
        } as never;
        expect(
            buildPreviewBody(GRIZZLY_BEARS.id, bear(), ctx).blockedNote
        ).toBe("Blocked — its blocker, Llanowar Elves, left the battlefield");
    });
});

// CR 509.1b / ADR 0053 (issue #5661) — a pile division's unchosen pile can't
// block this turn (Stand or Fall). The flag lived in engine state but the
// preview never read it; it is live text, gone once CLEANUP clears the flag.
describe("buildPreviewBody — turn-scoped combat restrictions", () => {
    const GRIZZLY_BEARS = getCardByName("Grizzly Bears");

    function bear(flags: Partial<CardInstance> = {}): CardInstance {
        return {
            id: "bear-1",
            card: { id: GRIZZLY_BEARS.id },
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            types: ["Creature"],
            subtypes: ["Bear"],
            ...flags,
        } as CardInstance;
    }

    it('states "Can\'t block this turn." while the flag is set', () => {
        const body = buildPreviewBody(
            GRIZZLY_BEARS.id,
            bear({ cantBlockThisTurn: true })
        );
        expect(body.combatRestrictions).toEqual(["Can't block this turn."]);
    });

    it("states nothing once the flag is cleared", () => {
        const body = buildPreviewBody(GRIZZLY_BEARS.id, bear());
        expect(body.combatRestrictions).toEqual([]);
    });

    it("names the keyword of an evasion exception (CR 509.1b)", () => {
        const body = buildPreviewBody(
            GRIZZLY_BEARS.id,
            bear({
                cantBeBlockedExceptByThisTurn: [{ requireAbility: "haste" }],
            })
        );
        expect(body.combatRestrictions).toEqual([
            "Can't be blocked this turn except by creatures with haste.",
        ]);
    });

    it("lists the attack and unblockable twins too, in a fixed order", () => {
        const body = buildPreviewBody(
            GRIZZLY_BEARS.id,
            bear({
                cantBeBlockedThisTurn: true,
                cantAttackThisTurn: true,
            })
        );
        expect(body.combatRestrictions).toEqual([
            "Can't attack this turn.",
            "Can't be blocked this turn.",
        ]);
    });
});

// CR 614.12 / 201.3 — a permanent that named a card as it entered (Meddling
// Mage) must SAY which one in its live rules box. The printed text only says
// "the chosen name", and the pick is per-instance: two Mages on the same board
// lock different cards, so without this the board had no way to read either.
describe("buildPreviewBody — chosen card name in the live oracle text", () => {
    const MEDDLING_MAGE = getCardByName("Meddling Mage");

    function mage(chosenName?: string): CardInstance {
        return {
            id: "mage-1",
            card: { id: MEDDLING_MAGE.id },
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            ...(chosenName ? { chosenName } : {}),
        } as CardInstance;
    }

    it("names the chosen card next to the printed phrase", () => {
        const body = buildPreviewBody(MEDDLING_MAGE.id, mage("Lightning Bolt"));
        const line = body.oracleParagraphs?.find((p) => /chosen name/i.test(p));
        expect(line).toBeDefined();
        expect(line).toContain("(Lightning Bolt)");
    });

    it("is per-instance — a second Mage shows its own pick", () => {
        const body = buildPreviewBody(MEDDLING_MAGE.id, mage("Counterspell"));
        expect(
            body.oracleParagraphs?.find((p) => /chosen name/i.test(p))
        ).toContain("(Counterspell)");
    });

    it("leaves the printed text alone before a name is chosen (CR 400.7 — a reanimated Mage has none)", () => {
        const body = buildPreviewBody(MEDDLING_MAGE.id, mage());
        expect(body.oracleParagraphs?.some((p) => p.includes("("))).toBe(false);
    });
});

// ADR 0103 §9 / issue #2728 — the Card Preview's Engine View slot reads how
// the ENGINE implements a card's effect straight off the real
// `CardDefinition` (never a projected/wire field — `projectPublicState`
// never touches `CardDefinition`, and `tryGetDefinition` is a client-side
// registry lookup, ADR 0045/0046).
describe("computeEngineViewBadge (ADR 0103 §9, issue #2728)", () => {
    it("reads DSL with an Op count for a scripted spell (Lightning Bolt — one dealDamage Op)", () => {
        const def = tryGetDefinition(getCardByName("Lightning Bolt").id)!;
        expect(computeEngineViewBadge(def)).toEqual({
            kind: "dsl",
            opCount: 1,
        });
    });

    it("reads protocol for a hand-written resolve() card (Word of Command)", () => {
        const def = tryGetDefinition(getCardByName("Word of Command").id)!;
        expect(computeEngineViewBadge(def)).toEqual({ kind: "protocol" });
    });

    it("reads NONE — no chip at all — for a French-vanilla creature with no resolution body (Grizzly Bears)", () => {
        const def = tryGetDefinition(getCardByName("Grizzly Bears").id)!;
        expect(computeEngineViewBadge(def)).toEqual({ kind: "none" });
    });

    it("reads NONE for a compiled mana ability, which has no resolution body (Black Lotus, retired to its compiled twin)", () => {
        const def = tryGetDefinition(getCardByName("Black Lotus").id)!;
        expect(computeEngineViewBadge(def)).toEqual({ kind: "none" });
    });

    it("reads protocol for a hand-written resolve() living in a GRANTED ability template (Urza's Saga, `grantTemplates[]`)", () => {
        const def = tryGetDefinition(getCardByName("Urza's Saga").id)!;
        expect(computeEngineViewBadge(def)).toEqual({ kind: "protocol" });
    });

    it("counts the declarative `EffectShorthand` as one primitive, not as a hand-written body (Disenchant)", () => {
        const def = tryGetDefinition(getCardByName("Disenchant").id)!;
        expect(computeEngineViewBadge(def)).toEqual({
            kind: "dsl",
            opCount: 1,
        });
    });

    it("counts Ops nested under the `if` structural construct's then/else branches", () => {
        const def = tryGetDefinition(getCardByName("Lightning Bolt").id)!;
        const scripted = {
            ...def,
            effects: [
                {
                    op: "if" as const,
                    predicate: { kind: "always" } as never,
                    then: [
                        { op: "draw", count: 1, player: "controller" } as never,
                    ],
                    else: [
                        {
                            op: "loseLife",
                            amount: 1,
                            player: "controller",
                        } as never,
                    ],
                },
            ],
        };
        // The `if` itself + one Op in `then` + one Op in `else` = 3.
        expect(computeEngineViewBadge(scripted)).toEqual({
            kind: "dsl",
            opCount: 3,
        });
    });

    it("counts Ops nested under a modal Op's `modes[]` (Sisay's Ingenuity's granted five-mode choice)", () => {
        const def = tryGetDefinition(getCardByName("Lightning Bolt").id)!;
        const scripted = {
            ...def,
            effects: [
                {
                    op: "optionChoice" as const,
                    prompt: "Choose one.",
                    modes: [
                        {
                            label: "Draw",
                            effects: [
                                {
                                    op: "draw",
                                    count: 1,
                                    player: "controller",
                                } as never,
                            ],
                        },
                        {
                            label: "Lose life",
                            effects: [
                                {
                                    op: "loseLife",
                                    amount: 1,
                                    player: "controller",
                                } as never,
                            ],
                        },
                    ],
                } as never,
            ],
        };
        // The `optionChoice` itself + one Op per mode = 3. Missed entirely before
        // the mode walk, which read this whole script as a single Op.
        expect(computeEngineViewBadge(scripted)).toEqual({
            kind: "dsl",
            opCount: 3,
        });
    });
});

// `buildPreviewBody` wires the badge onto `PreviewBodyContent.engineView` for
// every real definition, and reports `null` — never a stale/misleading badge
// — when there is no `CardDefinition` to read at all.
describe("buildPreviewBody — engineView field (issue #2728)", () => {
    it("carries the DSL badge for a scripted card", () => {
        const body = buildPreviewBody(getCardByName("Lightning Bolt").id);
        expect(body.engineView).toEqual({ kind: "dsl", opCount: 1 });
    });

    it("carries the protocol badge for a resolve() card", () => {
        const body = buildPreviewBody(getCardByName("Word of Command").id);
        expect(body.engineView).toEqual({ kind: "protocol" });
    });

    it("is null when the definition id doesn't resolve (no CardDefinition to read)", () => {
        const body = buildPreviewBody("no-such-definition-id");
        expect(body.engineView).toBeNull();
    });
});

// CR 715.2 / 722.2 (issue #3303) — a two-part card frame's OTHER half. The
// builder is the one place it is derived; every preview surface inherits it
// through `CardPreviewFace` with no diff of its own, which is why this suite
// pins the DATA and `card-preview-body.test.tsx` pins that it reaches the DOM.
describe("buildPreviewBody — the inset half of a two-part frame (CR 715.2)", () => {
    const BORROWER = getCardByName("Brazen Borrower");
    const GIANT = getCardByName("Bonecrusher Giant");

    it("carries the Adventure half when the face is the adventurer card", () => {
        const half = buildPreviewBody(BORROWER.id).insetHalf;

        expect(half).not.toBeNull();
        expect(half!.role).toBe("inset");
        // The label comes off `INSET_SPELL_KINDS`, not off the card.
        expect(half!.label).toBe("Adventure");
        expect(half!.name).toBe("Petty Theft");
        expect(half!.manaCost).toBe("{1}{U}");
        expect(half!.typeLine).toContain("Instant");
        expect(half!.typeLine).toContain("Adventure");
        expect(half!.oracleParagraphs.join(" ")).toContain(
            "Return target nonland permanent"
        );
    });

    it("carries the CARD half when the face is the Adventure on the stack (CR 715.3b)", () => {
        const half = buildPreviewBody(`${GIANT.id}#adventure`).insetHalf;

        expect(half).not.toBeNull();
        expect(half!.role).toBe("card");
        expect(half!.label).toBe("Adventurer card");
        expect(half!.name).toBe("Bonecrusher Giant");
        expect(half!.manaCost).toBe("{2}{R}");
        expect(half!.typeLine).toContain("Giant");
        expect(half!.oracleParagraphs.join(" ")).toContain(
            "becomes the target of a spell"
        );
    });

    it("the twin face's OWN identity stays the Adventure's (the half is context, not a swap)", () => {
        const body = buildPreviewBody(`${GIANT.id}#adventure`);

        expect(body.displayName).toBe("Stomp");
        expect(body.manaCost).toBe("{1}{R}");
        expect(body.oracleParagraphs?.join(" ")).toContain(
            "Damage can't be prevented this turn"
        );
    });

    it("is null for an ordinary card", () => {
        expect(buildPreviewBody(SERRA.id).insetHalf).toBeNull();
    });
});

// CR 709 (issue #5490) — a SPLIT card's two halves. Before this the combined
// definition's oracle text reached the face as one merged paragraph list, so
// Deliver's sentence read as part of Stand's {W}. This suite pins the DATA;
// `card-preview-body.test.tsx` pins that each half reaches the DOM.
describe("buildPreviewBody — the halves of a split card (CR 709)", () => {
    const STAND_DELIVER = getCardByName("Stand // Deliver");

    it("keeps the combined header (CR 709.4) and prints no merged oracle list", () => {
        const body = buildPreviewBody(STAND_DELIVER.id);

        expect(body.displayName).toBe("Stand // Deliver");
        expect(body.manaCost).toBe("{2}{W}{U}");
        expect(body.oracleParagraphs).toBeNull();
    });

    it("carries each half under its own name, cost, type line and text", () => {
        const halves = buildPreviewBody(STAND_DELIVER.id).splitHalves;

        expect(halves).toHaveLength(2);
        const [stand, deliver] = halves!;
        expect(stand.label).toBe("Left half");
        expect(stand.name).toBe("Stand");
        expect(stand.manaCost).toBe("{W}");
        expect(stand.typeLine).toBe("Instant");
        expect(stand.oracleParagraphs).toEqual([
            "Prevent the next 2 damage that would be dealt to target creature this turn.",
        ]);
        expect(deliver.label).toBe("Right half");
        expect(deliver.name).toBe("Deliver");
        expect(deliver.manaCost).toBe("{2}{U}");
        expect(deliver.typeLine).toBe("Instant");
        expect(deliver.oracleParagraphs).toEqual([
            "Return target permanent to its owner's hand.",
        ]);
    });

    it("a half on the stack is only that half (CR 709.3b), the other one labelled apart", () => {
        const body = buildPreviewBody(
            splitHalfDefinitionId(STAND_DELIVER.id, "right")
        );

        expect(body.displayName).toBe("Deliver");
        expect(body.manaCost).toBe("{2}{U}");
        expect(body.typeLine).toBe("Instant");
        expect(body.oracleParagraphs).toEqual([
            "Return target permanent to its owner's hand.",
        ]);
        expect(body.splitHalves).toHaveLength(1);
        expect(body.splitHalves![0].label).toBe("Other half");
        expect(body.splitHalves![0].name).toBe("Stand");
    });

    it("is null for an ordinary card", () => {
        expect(buildPreviewBody(SERRA.id).splitHalves).toBeNull();
    });
});

// CR 712.1 / 712.8a (issue #3552) — the BACK face of a double-faced card that is
// showing its front. Before this, every preview surface rendered only the front
// definition, so a player could not read the land behind a modal spell
// (CR 712.11b / 712.12) or the planeswalker a transform card becomes. This
// suite pins the DATA; `card-preview-body.test.tsx`, `card-preview.test.tsx`
// and `inspect-overlay.test.tsx` pin that it reaches every host's DOM.
describe("buildPreviewBody — the back face of a double-faced card (CR 712)", () => {
    const SINK = getCardByName("Sink into Stupor");
    const JACE = getCardByName("Jace, Vryn's Prodigy");

    it("carries the MODAL back face, read off its registered twin", () => {
        const half = buildPreviewBody(SINK.id).otherFaceHalf;

        expect(half).toBeTruthy();
        expect(half!.label).toBe("Back face");
        expect(half!.name).toBe("Soporific Springs");
        expect(half!.manaCost).toBeNull();
        expect(half!.typeLine).toBe("Land");
        const text = half!.oracleParagraphs.join(" ");
        expect(text).toContain("you may pay 3 life");
        expect(text).toContain("{T}: Add {U}.");
        expect(half!.statLine).toBeNull();
    });

    it("carries the NONMODAL back face of a card that has not transformed, loyalty included (CR 306.5b)", () => {
        const half = buildPreviewBody(JACE.id).otherFaceHalf;

        expect(half).toBeTruthy();
        expect(half!.label).toBe("Back face");
        expect(half!.name).toBe("Jace, Telepath Unbound");
        expect(half!.typeLine).toContain("Planeswalker");
        expect(half!.typeLine).toContain("Jace");
        expect(half!.statLine).toBe("Loyalty 5");
        expect(half!.oracleParagraphs[0]).toContain(
            "+1: Up to one target creature gets -2/-0"
        );
    });

    it("requests the printing's BACK art from the real print id, never a synthetic twin id", () => {
        for (const card of [SINK, JACE]) {
            const half = buildPreviewBody(card.id).otherFaceHalf!;
            const path = `back/${card.id[0]}/${card.id[1]}/${card.id}`;
            expect(half.imageSrc).toBe(
                `https://cards.scryfall.io/art/${path}.webp`
            );
            expect(half.imageFallbackSrc).toBe(
                `https://cards.scryfall.io/art_crop/${path}.jpg`
            );
            expect(half.printedImageSrc).toBe(
                `https://cards.scryfall.io/grid/${path}.webp`
            );
        }
    });

    it("keeps the FRONT face as the face the preview is about (CR 712.8a)", () => {
        const body = buildPreviewBody(SINK.id);

        expect(body.displayName).toBe("Sink into Stupor");
        expect(body.typeLine).toBe("Instant");
        expect(body.imageSrc).toContain("/art/front/");
    });

    // Issue #9959 — the opposite direction: an object showing its BACK face
    // labels its FRONT face, so both faces stay readable whichever is up.
    // The instance goes through the real `projectPublicState` wire view, as a
    // client would receive it; a hand-built body would not prove the field
    // `transformedFrom` survives the projection.
    function projectedBackUp(backId: string, frontId: string): CardInstance {
        const backDef = tryGetDefinition(backId)!;
        const state = {
            players: [
                {
                    id: "p1",
                    name: "p1",
                    bgColor: "#000",
                    life: 20,
                    hand: [],
                    library: [],
                    graveyard: [],
                    exile: [],
                    battlefield: [
                        {
                            id: "dfc-1",
                            card: { id: backId },
                            transformedFrom: frontId,
                            types: [...backDef.types],
                            subtypes: [...(backDef.subtypes ?? [])],
                            supertypes: [...(backDef.supertypes ?? [])],
                            staticAbilities: [],
                            counters: {},
                        },
                    ],
                    manaPool: {},
                },
            ],
            stack: [],
            turn: 1,
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            passCount: 0,
            phase: "PRECOMBAT_MAIN",
            rngSeed: 0,
            rngCounter: 0,
        } as unknown as GameState;
        return projectPublicState(state, 1, "p1").players[0]
            .battlefield[0] as unknown as CardInstance;
    }

    it("a MODAL permanent with its back face up labels the FRONT face (CR 712.8f)", () => {
        const TRAWLER = getCardByName("Boggart Trawler");
        const backId = modalBackFaceDefinitionId(TRAWLER.id);
        const body = buildPreviewBody(
            backId,
            projectedBackUp(backId, TRAWLER.id)
        );

        expect(body.displayName).toBe("Boggart Bog");
        const half = body.otherFaceHalf!;
        expect(half.face).toBe("front");
        expect(half.label).toBe("Front face");
        expect(half.name).toBe("Boggart Trawler");
        expect(half.manaCost).toBe("{2}{B}");
        expect(half.typeLine).toBe("Creature — Goblin");
        expect(half.statLine).toBe("3/1");
        expect(half.oracleParagraphs.join(" ")).toContain(
            "exile target player's graveyard"
        );
        expect(half.imageSrc).toContain("/art/front/");
        expect(half.printedImageId).toEqual({
            id: TRAWLER.id,
            face: "front",
        });
    });

    it("a modal spell cast as its back face (no instance) labels the front", () => {
        const body = buildPreviewBody(modalBackFaceDefinitionId(SINK.id));

        expect(body.displayName).toBe("Soporific Springs");
        expect(body.otherFaceHalf!.face).toBe("front");
        expect(body.otherFaceHalf!.name).toBe("Sink into Stupor");
        expect(body.otherFaceHalf!.typeLine).toBe("Instant");
    });

    it("a TRANSFORMED permanent labels the front face from `transformedFrom`", () => {
        const backId = backFaceDefinitionIdOf(JACE.id)!;
        const body = buildPreviewBody(backId, projectedBackUp(backId, JACE.id));

        expect(body.displayName).toBe("Jace, Telepath Unbound");
        expect(body.imageSrc).toContain("/art/back/");
        const half = body.otherFaceHalf!;
        expect(half.face).toBe("front");
        expect(half.label).toBe("Front face");
        expect(half.name).toBe("Jace, Vryn's Prodigy");
        expect(half.printedImageId).toEqual({ id: JACE.id, face: "front" });
    });

    it("is null for a card with no back face", () => {
        expect(buildPreviewBody(SERRA.id).otherFaceHalf).toBeNull();
    });
});

describe("buildPreviewBody — the chosen printing (ADR 0140 §6, issue #4119)", () => {
    const BIRDS = getCardByName("Birds of Paradise");
    const PRINT = "4e50454c-3927-4e7e-b4f6-7f5d5fd9b913"; // Birds, 2ED
    const pinned = {
        id: "inst-birds",
        card: { id: BIRDS.id },
        types: BIRDS.types,
        subtypes: BIRDS.subtypes ?? [],
        power: BIRDS.power,
        toughness: BIRDS.toughness,
        staticAbilities: BIRDS.staticAbilities ?? [],
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
        imagePrintId: PRINT,
    } as CardInstance;

    it("the current face paints the instance's printing, like the board does", () => {
        const body = buildPreviewBody(BIRDS.id, pinned);
        expect(body.imageSrc).toContain(PRINT);
        expect(body.printedImageSrc).toContain(PRINT);
        expect(body.imageSrc).not.toContain(BIRDS.id);
    });

    it("a face built without an instance paints an explicit printing", () => {
        const body = buildPreviewBody(
            BIRDS.id,
            undefined,
            undefined,
            undefined,
            PRINT
        );
        expect(body.imageSrc).toContain(PRINT);
    });

    it("no pin keeps the definition's own printing", () => {
        expect(buildPreviewBody(BIRDS.id).imageSrc).toContain(BIRDS.id);
    });
});

describe("buildPreviewBody — a token's edition art (ADR 0140 §4, issue #4120)", () => {
    const SPEC: TokenSpec = {
        name: "Elephant",
        types: ["Creature"],
        subtypes: ["Elephant"],
        power: 3,
        toughness: 3,
        colors: ["G"],
    };
    const DEF_ID = tokenDefinitionId(SPEC);
    const CARD = "429a88cc-53db-4c5e-a061-f0f49a38c675";
    const EDITION_TOKEN = "22222222-2222-4222-8222-222222222222";
    const rows = indexTokenPrintRows([
        {
            printId: CARD,
            cardId: CARD,
            tokenPrints: [{ name: "Elephant", tokenPrintId: EDITION_TOKEN }],
        },
    ]);
    const token = {
        id: "token-1",
        isToken: true,
        card: { id: DEF_ID },
        types: ["Creature"],
        subtypes: ["Elephant"],
        staticAbilities: [],
        power: 3,
        toughness: 3,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
        sourcePrintId: CARD,
    } as CardInstance;

    it("the preview paints the same Token Print the board does", () => {
        const body = buildPreviewBody(
            DEF_ID,
            token,
            undefined,
            undefined,
            undefined,
            rows
        );
        expect(body.imageSrc).toContain(EDITION_TOKEN);
        expect(body.printedImageSrc).toContain(EDITION_TOKEN);
    });

    it("without the Game's rows the face is the placeholder (no art)", () => {
        expect(buildPreviewBody(DEF_ID, token).imageSrc).toBeNull();
    });
});

// Issue #5443 — a tap-for-mana self-damage rider (CR 605.1a: Ancient Tomb,
// the painlands, Barbarian Ring) is a real cost the preview must print. The
// structured ability row's own `oracleText` is what the rules box renders
// when the paragraph-coverage gate hides the printed text, so a row that
// stops at the mana clause made the damage invisible. Traverses the whole
// preview build for every catalogue card (hand-written and compiled)
// carrying either rider.
describe("buildPreviewBody — tap-for-mana self-damage rider is rendered", () => {
    function renderedRulesText(defId: string): string {
        const body = buildPreviewBody(defId);
        return [
            ...(body.oracleParagraphs ?? []),
            ...body.bodyAbilities.activated.map((a) => a.oracleText),
        ].join("\n");
    }

    const riderCards = getAllCatalogueCards().filter((def) =>
        (def.activatedAbilities ?? []).some(
            (a) =>
                a.dealsDamageToControllerOnTap !== undefined ||
                a.dealsDamageToControllerOnColoredTap !== undefined
        )
    );

    it("finds the rider cards (Ancient Tomb among them)", () => {
        expect(riderCards.map((d) => d.name)).toContain("Ancient Tomb");
        expect(riderCards.length).toBeGreaterThan(20);
    });

    it.each(riderCards.map((d) => [d.name, d.id] as const))(
        "%s prints its damage sentence",
        (_name, id) => {
            expect(renderedRulesText(id)).toMatch(/deals \d+ damage to you\./);
        }
    );
});

// Issue #3324 — Conspiracy names its own choice; a subtype a static effect
// granted reads apart from the printed ones (CR 613.1d, CR 205.3m).
describe("buildPreviewBody — chosen / granted subtypes (issue #3324)", () => {
    const CONSPIRACY = getCardByName("Conspiracy");
    const SERRA_ANGEL = getCardByName("Serra Angel");

    function instance(def: typeof CONSPIRACY, extra: object): CardInstance {
        return {
            id: "x-1",
            card: { id: def.id },
            types: def.types,
            subtypes: def.subtypes ?? [],
            staticAbilities: def.staticAbilities ?? [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            isSummoningSick: false,
            ...extra,
        } as unknown as CardInstance;
    }

    it("each Conspiracy preview shows its own chosen type", () => {
        const ctx = { allPlayers: [], playerId: "p1" };
        const a = buildPreviewBody(
            CONSPIRACY.id,
            instance(CONSPIRACY, { chosenSubtypes: ["Shaman"] }),
            ctx
        );
        const b = buildPreviewBody(
            CONSPIRACY.id,
            instance(CONSPIRACY, { chosenSubtypes: ["Wizard"] }),
            ctx
        );
        expect((a.oracleParagraphs ?? []).join("\n")).toContain("(Shaman)");
        expect((b.oracleParagraphs ?? []).join("\n")).toContain("(Wizard)");
        expect((a.oracleParagraphs ?? []).join("\n")).not.toContain("Wizard");
    });

    it("marks a granted subtype in the type line, not a printed one", () => {
        const body = buildPreviewBody(
            SERRA_ANGEL.id,
            instance(SERRA_ANGEL, {
                subtypes: ["Angel", "Shaman"],
                grantedSubtypesAdd: [{ subtype: "Shaman", auraId: "c-1" }],
            }),
            { allPlayers: [], playerId: "p1" }
        );
        expect(body.typeLine).toContain("[+] Shaman");
        expect(body.typeLine).not.toContain("[+] Angel");
    });
});

// CR 615.1 — a "prevent the next N damage" shield on a permanent is public
// information; the preview lists it, and how much it already prevented.
describe("buildPreviewBody — prevention shield lines (CR 615.1)", () => {
    const GRIZZLY_BEARS = getCardByName("Grizzly Bears");
    const bear = {
        id: "bear-1",
        card: { id: GRIZZLY_BEARS.id },
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
        types: ["Creature"],
        subtypes: ["Bear"],
    } as unknown as CardInstance;
    const shield = (
        over: Partial<TargetPreventionShield> = {}
    ): TargetPreventionShield => ({
        targetType: "permanent",
        targetId: "bear-1",
        remaining: 4,
        amount: 4,
        duration: { phase: "end-of-turn" },
        ...over,
    });
    const linesFor = (shields: TargetPreventionShield[]) =>
        buildPreviewBody(GRIZZLY_BEARS.id, bear, {
            allPlayers: [],
            playerId: "p1",
            targetPreventionShields: shields,
        }).preventionShields;

    it("fresh shield: original N, no suffix", () => {
        expect(linesFor([shield()])).toEqual([
            "Prevent the next 4 damage that would be dealt to this permanent this turn.",
        ]);
    });

    it("partly used shield: original N plus the prevented count", () => {
        expect(linesFor([shield({ remaining: 1 })])).toEqual([
            "Prevent the next 4 damage that would be dealt to this permanent this turn. (3 already prevented)",
        ]);
    });

    it("two shields on one permanent: two lines in shield order", () => {
        expect(
            linesFor([shield(), shield({ remaining: 2, amount: 2 })])
        ).toEqual([
            "Prevent the next 4 damage that would be dealt to this permanent this turn.",
            "Prevent the next 2 damage that would be dealt to this permanent this turn.",
        ]);
    });

    it("ignores shields on other permanents and on players", () => {
        expect(
            linesFor([
                shield({ targetId: "other" }),
                shield({ targetType: "player", targetId: "bear-1" }),
            ])
        ).toEqual([]);
    });

    it("a shield persisted without `amount` falls back to remaining", () => {
        expect(linesFor([shield({ amount: undefined, remaining: 3 })])).toEqual(
            [
                "Prevent the next 3 damage that would be dealt to this permanent this turn.",
            ]
        );
    });

    it("reads the shield off the projectPublicState wire view", () => {
        const state = {
            players: [
                {
                    id: "p1",
                    name: "p1",
                    bgColor: "#000",
                    life: 20,
                    hand: [],
                    library: [],
                    graveyard: [],
                    exile: [],
                    battlefield: [
                        {
                            ...bear,
                            staticAbilities: [],
                            card: {
                                id: GRIZZLY_BEARS.id,
                                name: "Grizzly Bears",
                            },
                        },
                    ],
                    manaPool: {},
                },
            ],
            stack: [],
            turn: 1,
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            passCount: 0,
            phase: "PRECOMBAT_MAIN",
            rngSeed: 0,
            rngCounter: 0,
            targetPreventionShields: [shield({ remaining: 1 })],
        } as unknown as GameState;
        const wire = projectPublicState(state, 1, "p1");
        const wireBear = wire.players[0]
            .battlefield[0] as unknown as CardInstance;
        const body = buildPreviewBody(GRIZZLY_BEARS.id, wireBear, {
            allPlayers: [],
            playerId: "p1",
            targetPreventionShields: wire.targetPreventionShields,
        });
        expect(body.preventionShields).toEqual([
            "Prevent the next 4 damage that would be dealt to this permanent this turn. (3 already prevented)",
        ]);
    });
});

// CR 601.2b / 602.2b — the value announced for X is public: a stack item that
// carries `chosenX` shows an `X = n` Live text line, read off the real wire.
describe("buildPreviewBody — announced X on the stack (CR 601.2b)", () => {
    const FIREBALL = getCardByName("Fireball");

    function wireStackItem(chosenX: number | undefined): CardInstance {
        const state = {
            players: [
                {
                    id: "p1",
                    name: "p1",
                    bgColor: "#000",
                    life: 20,
                    hand: [],
                    library: [],
                    graveyard: [],
                    exile: [],
                    battlefield: [],
                    manaPool: {},
                },
                {
                    id: "p2",
                    name: "p2",
                    bgColor: "#000",
                    life: 20,
                    hand: [],
                    library: [],
                    graveyard: [],
                    exile: [],
                    battlefield: [],
                    manaPool: {},
                },
            ],
            stack: [
                {
                    id: "fireball-1",
                    card: { id: FIREBALL.id, name: "Fireball" },
                    zone: "stack",
                    controllerId: "p1",
                    ownerId: "p1",
                    castById: "p1",
                    types: ["Sorcery"],
                    subtypes: [],
                    staticAbilities: [],
                    isTapped: false,
                    counters: {},
                    ...(chosenX !== undefined ? { chosenX } : {}),
                },
            ],
            turn: 1,
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            passCount: 0,
            phase: "PRECOMBAT_MAIN",
            rngSeed: 0,
            rngCounter: 0,
        } as unknown as GameState;
        // The opponent's view: the value is public, not caster-only.
        return projectPublicState(state, 1, "p2")
            .stack[0] as unknown as CardInstance;
    }

    const ctx = { allPlayers: [], playerId: "p2" };

    it("shows X = 5 for a Fireball cast with X = 5", () => {
        const body = buildPreviewBody(FIREBALL.id, wireStackItem(5), ctx);
        expect(body.chosenX).toBe("X = 5");
    });

    it("shows X = 0 (a real choice)", () => {
        const body = buildPreviewBody(FIREBALL.id, wireStackItem(0), ctx);
        expect(body.chosenX).toBe("X = 0");
    });

    it("shows no line for a stack item without X", () => {
        const body = buildPreviewBody(
            FIREBALL.id,
            wireStackItem(undefined),
            ctx
        );
        expect(body.chosenX).toBeNull();
    });
});

describe("buildPreviewBody — Loyalty line (CR 306.5a, CR 306.5c, issue #13745)", () => {
    const LILIANA = getCardByName("Liliana of the Veil");

    function walker(
        counters: Record<string, number> | undefined,
        zone: CardInstance["zone"] = "battlefield"
    ): CardInstance {
        return {
            id: "pw-1",
            card: { id: LILIANA.id },
            types: LILIANA.types,
            subtypes: LILIANA.subtypes ?? [],
            staticAbilities: [],
            controllerId: "p1",
            ownerId: "p1",
            zone,
            isTapped: false,
            isSummoningSick: false,
            counters,
        } as unknown as CardInstance;
    }

    it("off the battlefield prints the Starting Loyalty", () => {
        const body = buildPreviewBody(LILIANA.id);
        expect(body.loyaltyDisplay).toEqual({
            current: LILIANA.loyalty,
            base: undefined,
            modified: false,
        });
    });

    it("on the battlefield with the starting count shows the value alone", () => {
        const body = buildPreviewBody(
            LILIANA.id,
            walker({ loyalty: LILIANA.loyalty! })
        );
        expect(body.loyaltyDisplay).toEqual({
            current: LILIANA.loyalty,
            base: undefined,
            modified: false,
        });
    });

    it("on the battlefield with a different count adds the printed value", () => {
        const body = buildPreviewBody(LILIANA.id, walker({ loyalty: 5 }));
        expect(body.loyaltyDisplay).toEqual({
            current: 5,
            base: LILIANA.loyalty,
            modified: true,
        });
        expect(body.counterDisplays.some((c) => c.type === "loyalty")).toBe(
            false
        );
    });

    it("a non-planeswalker holding loyalty counters shows its current Loyalty", () => {
        const bear = {
            ...walker({ loyalty: 2 }),
            card: { id: SERRA.id },
            types: SERRA.types,
            subtypes: SERRA.subtypes ?? [],
        } as CardInstance;
        const body = buildPreviewBody(SERRA.id, bear);
        expect(body.loyaltyDisplay).toEqual({
            current: 2,
            base: undefined,
            modified: false,
        });
    });

    it("a creature with no loyalty has no Loyalty line", () => {
        expect(buildPreviewBody(SERRA.id).loyaltyDisplay).toBeNull();
    });
});
