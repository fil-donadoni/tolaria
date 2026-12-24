// The CLIENT half of mana in counted amounts (issue #14032, CR 608.2h): the
// picker's rows are the ones the server resolves the submitted index against,
// read off the PROJECTED board — the chosen creature type, the counters behind
// an effective power and the opponent's permanents must all survive the wire.

import { describe, it, expect } from "vitest";
import { getManaChoices } from "../card-utils";
import type { CardInstance } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import { withTemporaryDefinition } from "@convex/cards/registry";
import type { CardDefinition } from "@convex/cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstanceState } from "@convex/gre/state";

const ANY_COLOR = [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];
const scaled = (n: number) =>
    ANY_COLOR.map((unit) => ({ [Object.keys(unit)[0]!]: n }));

const tapFor = (
    amount: CardDefinition["activatedAbilities"] extends
        | readonly (infer A)[]
        | undefined
        ? A extends { manaAmountSource?: infer S }
            ? S
            : never
        : never
): NonNullable<CardDefinition["activatedAbilities"]>[number] => ({
    id: "counted",
    oracleText: "",
    cost: { tap: true },
    useStack: false,
    manaChoices: ANY_COLOR,
    manaAmountSource: amount,
});

const HOST: CardDefinition = {
    id: "test-14032-wire-host",
    name: "Wire Host",
    rarity: "rare",
    oracleText: "",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        tapFor({
            filter: {
                types: ["Creature"],
                subtypeChosenBySource: true,
                controllerRelation: "you",
            },
        }),
    ],
};
const SEER: CardDefinition = {
    id: "test-14032-wire-seer",
    name: "Wire Seer",
    rarity: "rare",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Frog"],
    power: 1,
    toughness: 3,
    activatedAbilities: [tapFor({ characteristic: "source-power" })],
};

function picker(cards: CardInstanceState[], theirs: CardInstanceState[] = []) {
    const wire = projectPublicState(
        makeState({
            players: [
                makePlayer("p1", { battlefield: cards }),
                makePlayer("p2", { battlefield: theirs }),
            ],
        }),
        1,
        "p1"
    );
    const players = wire.players.map((p) => ({
        id: p.id,
        battlefield: p.battlefield as unknown as CardInstance[],
    }));
    return (id: string) =>
        getManaChoices(
            players.flatMap((p) => p.battlefield).find((c) => c.id === id)!,
            players
        );
}

const withDefs = (run: () => void) =>
    withTemporaryDefinition(HOST, () => withTemporaryDefinition(SEER, run));
const seer = (id: string, controllerId: string, plus = 0) =>
    makeInstance(SEER.id, {
        id,
        controllerId,
        ownerId: controllerId,
        ...(plus > 0 ? { counters: { "+1/+1": plus } } : {}),
    });

describe("counted mana on the client picker (CR 608.2h)", () => {
    it("the chosen type's count: own Frogs only", () =>
        withDefs(() => {
            const host = (chosen: string) =>
                makeInstance(HOST.id, {
                    id: "host",
                    controllerId: "p1",
                    ownerId: "p1",
                    chosenSubtypes: [chosen],
                });
            const mine = [seer("a", "p1"), seer("b", "p1")];
            const theirs = [seer("c", "p2")];
            expect(picker([host("Frog"), ...mine], theirs)("host")).toEqual(
                scaled(2)
            );
            expect(picker([host("Elf"), ...mine], theirs)("host")).toBeNull();
        }));

    it("the source's power, counters counted once", () =>
        withDefs(() => {
            expect(picker([seer("a", "p1", 3)])("a")).toEqual(scaled(4));
        }));
});
