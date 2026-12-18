// EXPERIMENT ONLY (issue #11173, branch exp/arm-census-trial): the Arm
// Census's Clairvoyant and Dose arms as Determinization models.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { PLACEHOLDER_CARD_ID } from "../constants";
import { determinize } from "../determinize";
import { makeRng } from "../rng";
import type { TrueHandModel } from "../ai/searchVariant";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const BEARS = getCardByName("Grizzly Bears").id;
const GIANT = getCardByName("Hill Giant").id;
const BOLT = getCardByName("Lightning Bolt").id;
const MOUNTAIN = getCardByName("Mountain").id;

const opaque = (owner: string, zone: "hand" | "library", n: number) =>
    Array.from({ length: n }, (_, i) => ({
        id: `placeholder:${zone}:${owner}:${i}`,
        card: { id: PLACEHOLDER_CARD_ID },
        controllerId: owner,
        ownerId: owner,
        zone,
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
    }));

const wire = () =>
    makeState({
        players: [
            makePlayer("p1", {
                hand: [makeInstance(BOLT, { id: "p1-h0", zone: "hand" })],
                library: opaque("p1", "library", 3),
            }),
            makePlayer("p2", {
                hand: opaque("p2", "hand", 2),
                library: opaque("p2", "library", 5),
            }),
        ],
    });
const OPP_DECK = [BEARS, BEARS, BEARS, BEARS, GIANT, BOLT, MOUNTAIN];
const know = [{ playerId: "p2", cardIds: OPP_DECK }];
const ids = (cs: { card: Record<string, unknown> }[]) =>
    cs.map((c) => String(c.card.id)).sort();
const model = (share: number): TrueHandModel => ({
    kind: "true-hand",
    hands: [{ playerId: "p2", cardIds: [GIANT, BOLT] }],
    share,
    opened: 0,
});

describe("true-hand Determinization (Arm Census, exp)", () => {
    it("the Clairvoyant world holds the true hand, library from the rest", () => {
        const m = model(1);
        for (let seed = 1; seed < 20; seed++) {
            const out = determinize(wire(), "p1", makeRng(seed), know, m);
            expect(ids(out.players[1].hand)).toEqual([GIANT, BOLT].sort());
            expect(ids(out.players[1].library)).toEqual(
                [BEARS, BEARS, BEARS, BEARS, MOUNTAIN].sort()
            );
            expect(out.players[0].hand.map((c) => c.id)).toEqual(["p1-h0"]);
        }
        expect(m.opened).toBe(19);
    });

    it("the Dose arm holds it in exactly the stated share of worlds", () => {
        const m = model(0.25);
        let held = 0;
        const rng = makeRng(5);
        for (let k = 0; k < 400; k++) {
            const out = determinize(wire(), "p1", rng, know, m);
            const h = ids(out.players[1].hand).join(",");
            if (k % 4 === 3) {
                expect(h).toBe([GIANT, BOLT].sort().join(","));
                held++;
            }
        }
        expect(held).toBe(100);
    });

    it("refuses without a supplied hand", () => {
        const m: TrueHandModel = { ...model(1), hands: [] };
        expect(() => determinize(wire(), "p1", makeRng(1), know, m)).toThrow(
            /true-hand model/
        );
    });
});
