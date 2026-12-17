// What a target selection is called, from the object that asks for it: the spell
// being cast wherever it still is (CR 601.2c), the permanent or card whose
// ability is activated (CR 602.2b), the trigger on the stack (CR 603.3d), the
// spell being retargeted (CR 115.7).
import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import type { CardInstance, PendingTarget, StackItem } from "~/types/game";
import { makeTestPlayer } from "~/lib/testing/board-context";
import { describeTargetSource } from "../target-source";

const card = (name: string, zone: CardInstance["zone"]) =>
    ({
        id: "src",
        card: { id: getCardByName(name).id },
        controllerId: "me",
        ownerId: "me",
        zone,
        isTapped: false,
        types: [],
    }) as CardInstance;

const target = (over: Partial<PendingTarget>): PendingTarget => ({
    playerId: "me",
    cardInstanceId: "src",
    targetType: "card",
    zone: "graveyard",
    count: 1,
    selected: [],
    ...over,
});

describe("describeTargetSource", () => {
    it.each(["hand", "graveyard", "exile"] as const)(
        "a spell cast from %s is named by its card, with no ability text",
        (zone) => {
            const me = makeTestPlayer({ [zone]: [card("Regrowth", zone)] });
            const source = describeTargetSource(target({}), [me], []);
            expect(source.cardName).toBe("Regrowth");
            expect(source.abilityText).toBeNull();
        }
    );

    it("a spell cast from an opponent's exile or off a known library top is named too", () => {
        const me = makeTestPlayer({});
        const opp = makeTestPlayer({
            id: "opp",
            exile: [card("Regrowth", "exile")],
        });
        expect(describeTargetSource(target({}), [me, opp], []).cardName).toBe(
            "Regrowth"
        );
        const top = makeTestPlayer({
            library: {
                count: 40,
                known: [{ index: 0, card: card("Regrowth", "library") }],
            } as never,
        });
        expect(describeTargetSource(target({}), [top], []).cardName).toBe(
            "Regrowth"
        );
    });

    it("an activated ability reads its own text, from the battlefield or a graveyard", () => {
        const ability =
            getCardByName("Deathrite Shaman").activatedAbilities![2];
        for (const zone of ["battlefield", "graveyard"] as const) {
            const me = makeTestPlayer({
                [zone]: [card("Deathrite Shaman", zone)],
            });
            expect(
                describeTargetSource(
                    target({ kind: "ability", abilityId: ability.id }),
                    [me],
                    []
                )
            ).toMatchObject({
                cardName: "Deathrite Shaman",
                abilityText: ability.oracleText,
            });
        }
    });

    it("a retargeted spell is named from the stack", () => {
        const spell = {
            id: "src",
            card: { id: getCardByName("Regrowth").id },
        } as StackItem;
        expect(
            describeTargetSource(
                target({ kind: "retarget" }),
                [makeTestPlayer({})],
                [spell]
            ).cardName
        ).toBe("Regrowth");
    });
});
