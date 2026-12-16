// What a left click on a permanent does (PRD #11621 §B, issue #11652), over
// real definitions as they reach the client: every card goes through
// `projectPublicState`, so a field the wire drops fails here.
import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstance } from "~/types/game";
import type { ClickPlan, MenuAbility } from "~/types/battlefield";
import { getEffectiveClientAbilities } from "../card-utils";
import {
    INTRINSIC_LAND_MANA_ID,
    planCardClick,
    planFromVerbs,
} from "../card-click-plan";

type Options = {
    /** The viewer's other permanents, by name. */
    mine?: string[];
    /** The opponent's permanents, by name. */
    theirs?: string[];
    /** Ids `getActivatable` would offer; every stack ability by default. */
    offered?: string[];
    canTapForMana?: boolean;
};

function plan(name: string, options: Options = {}): ClickPlan {
    const permanent = (seat: "p1" | "p2") => (cardName: string, i: number) =>
        makeInstance(getCardByName(cardName).id, {
            id: `${seat}-${i}`,
            controllerId: seat,
            ownerId: seat,
        });
    const projected = projectPublicState(
        makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [name, ...(options.mine ?? [])].map(
                        permanent("p1")
                    ),
                }),
                makePlayer("p2", {
                    battlefield: (options.theirs ?? []).map(permanent("p2")),
                }),
            ],
        }),
        1,
        "p1"
    );
    const players = projected.players.map((p) => ({
        id: p.id,
        battlefield: p.battlefield as unknown as CardInstance[],
    }));
    const card = players[0].battlefield[0];
    const activatable = getEffectiveClientAbilities(card)
        .filter((a) =>
            options.offered ? options.offered.includes(a.id) : a.useStack
        )
        .map(({ id, oracleText }) => ({ id, oracleText }));
    return planCardClick({
        card,
        activatable,
        canTapForMana: options.canTapForMana ?? true,
        players,
    });
}

function menuOf(result: ClickPlan): MenuAbility[] {
    if (result.kind !== "menu")
        throw new Error(`expected a menu: ${result.kind}`);
    return result.items;
}

const choicesOf = (item: MenuAbility) =>
    item.mana?.map(({ index, mana }) => ({ index, mana }));

describe("planCardClick — nothing to choose acts as today", () => {
    it.each(["Forest", "Llanowar Elves", "Sol Ring"])("%s taps", (name) => {
        expect(plan(name)).toEqual({ kind: "today" });
    });

    it("a source that cannot be tapped now opens nothing", () => {
        expect(plan("Underground Sea", { canTapForMana: false })).toEqual({
            kind: "today",
        });
    });
});

describe("planCardClick — a lone mana choice is its symbols", () => {
    it("an any-colour creature offers the five colours", () => {
        const items = menuOf(plan("Birds of Paradise"));
        expect(items).toHaveLength(1);
        expect(choicesOf(items[0])).toEqual([
            { index: 0, mana: { W: 1 } },
            { index: 1, mana: { U: 1 } },
            { index: 2, mana: { B: 1 } },
            { index: 3, mana: { R: 1 } },
            { index: 4, mana: { G: 1 } },
        ]);
        expect(items[0].costText).toBeUndefined();
    });

    it("a land with two basic land types offers one symbol per type (CR 305.6)", () => {
        const items = menuOf(plan("Underground Sea"));
        expect(items.map((i) => i.id)).toEqual([INTRINSIC_LAND_MANA_ID]);
        expect(items[0].oracleText).toBe("{T}: Add {U} or {B}.");
        expect(choicesOf(items[0])).toEqual([
            { index: 0, mana: { U: 1 } },
            { index: 1, mana: { B: 1 } },
        ]);
    });

    it("a board-dependent source offers what the opposing lands make now (CR 106.1)", () => {
        const items = menuOf(
            plan("Fellwar Stone", { theirs: ["Forest", "Underground Sea"] })
        );
        expect(items).toHaveLength(1);
        expect(
            items[0].mana
                ?.map(({ mana }) => Object.keys(mana))
                .flat()
                .sort()
        ).toEqual(["B", "G", "U"]);
    });

    it("a board-dependent source with nothing to copy opens nothing", () => {
        expect(plan("Fellwar Stone")).toEqual({ kind: "today" });
    });

    it("says what each symbol costs when prices differ (CR 605.3a)", () => {
        const [item] = menuOf(plan("Adarkar Wastes"));
        expect(item.mana?.map((o) => o.costLabel)).toEqual([
            null,
            "1 damage to you",
            "1 damage to you",
        ]);
    });

    it("says what the ability costs beyond its tap", () => {
        const [item] = menuOf(
            plan("Chromatic Star", { offered: ["chromatic-star-mana"] })
        );
        expect(item.costText).toBe("{1}, {T}, Sacrifice this artifact");
        expect(item.mana).toHaveLength(5);
    });

    it("a sacrifice source names the sacrifice once, on the ability (CR 605.3a)", () => {
        const [item] = menuOf(plan("Lotus Petal"));
        expect(item.costText).toBe("{T}, Sacrifice this artifact");
        expect(item.mana?.every((o) => o.costLabel === "Sacrifice")).toBe(true);
    });

    it("a tapless chooser resolves through its activation, not the tap (CR 605.1a)", () => {
        const [item] = menuOf(
            plan("Vivi Ornitier", { offered: ["vivi-ornitier-mana"] })
        );
        expect(item.mana?.length).toBeGreaterThan(0);
        expect(item.mana?.every((o) => o.route === "activate")).toBe(true);
    });
});

describe("planCardClick — several abilities are rows", () => {
    it("a land with mana and other abilities lists the mana first, then each ability's whole text", () => {
        const items = menuOf(
            plan("Mishra's Factory", {
                offered: [
                    "mishras-factory-mana",
                    "mishras-factory-animate",
                    "mishras-factory-pump",
                ],
            })
        );
        expect(items.map((i) => i.oracleText)).toEqual(
            getCardByName("Mishra's Factory").activatedAbilities?.map(
                (a) => a.oracleText
            )
        );
        expect(items.every((i) => i.mana === undefined)).toBe(true);
    });

    it("keeps a mana choice inside its own row", () => {
        const items = menuOf(
            plan("Horizon Canopy", {
                offered: ["horizon-canopy-mana", "horizon-canopy-ability-2"],
            })
        );
        expect(items.map((i) => [i.id, i.mana?.length])).toEqual([
            ["horizon-canopy-mana", 2],
            ["horizon-canopy-ability-2", undefined],
        ]);
    });

    it("two mana abilities are two rows, each naming its options in the engine's one list", () => {
        const items = menuOf(plan("Mystic Gate"));
        expect(items.map((i) => i.id)).toEqual([
            "mystic-gate-mana",
            "mystic-gate-mana-2",
        ]);
        expect(items[0].fixedMana?.index).toBe(0);
        expect(items[1].mana?.map((o) => o.index)).toEqual([1, 2, 3]);
    });

    it("a sacrifice land's second ability is its own row, never a free second amount (issue #3630)", () => {
        const items = menuOf(plan("Havenwood Battleground"));
        expect(
            items.map((i) => [i.fixedMana?.index, i.fixedMana?.costLabel])
        ).toEqual([
            [0, null],
            [1, "Sacrifice"],
        ]);
        expect(items[1].oracleText).toContain("Sacrifice");
    });

    it("a dual land given another colour by the board keeps every option (Urborg)", () => {
        const items = menuOf(
            plan("Mishra's Factory", {
                mine: ["Urborg, Tomb of Yawgmoth"],
                offered: ["mishras-factory-mana", "mishras-factory-animate"],
            })
        );
        expect(items.map((i) => i.id)).toEqual([
            "mishras-factory-mana",
            INTRINSIC_LAND_MANA_ID,
            "mishras-factory-animate",
        ]);
        expect(items[1].oracleText).toBe("{T}: Add {B}.");
    });
});

describe("planCardClick — a lone non-mana ability", () => {
    it("a {T} ability is direct: its cost is recoverable", () => {
        expect(plan("Prodigal Sorcerer")).toEqual({
            kind: "direct",
            ability: {
                id: "prodigal-sorcerer-ability",
                oracleText: "{T}: This creature deals 1 damage to any target.",
            },
        });
    });

    it.each([
        ["a sacrifice", "Mogg Fanatic"],
        ["a life payment", "Griselbrand"],
    ])("%s always shows its bar", (_cost, name) => {
        expect(menuOf(plan(name))).toHaveLength(1);
    });

    it("a mana ability that charges mana shows its bar (CR 605.3c)", () => {
        const items = menuOf(
            plan("Izzet Signet", { offered: ["izzet-signet-mana"] })
        );
        expect(items).toEqual([
            { id: "izzet-signet-mana", oracleText: "{1}, {T}: Add {U}{R}." },
        ]);
    });
});

describe("planFromVerbs", () => {
    it("lists every verb, and nothing without one", () => {
        const verbs = [{ id: "tap", oracleText: "Tap" }];
        expect(planFromVerbs(verbs)).toEqual({ kind: "menu", items: verbs });
        expect(planFromVerbs([])).toEqual({ kind: "today" });
    });
});
