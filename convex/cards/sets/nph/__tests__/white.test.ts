// nph white — Puresteel Paladin: Metalcraft equip {0} grant (CR 613.1f layer 6,
// CR 611.3a "as long as") and the Equipment-enters optional draw (CR 603.6a).
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { paradiseMantle } from "../../5dn/colorless.cards";
import { puresteelPaladin } from "../white.cards";
import { syncLayer6 } from "../../../../gre/layer6";
import { getEffectiveActivatedAbilities } from "../../../../gre/activatedAbilities";
import type { CardInstanceState } from "../../../../gre/state";

preloadDefinitions([puresteelPaladin(), paradiseMantle()]);
const paladin = getDefinition("ca100248-fcd6-41ed-8d75-bcb473845edd");
// Paradise Mantle (5DN) — an Equipment artifact.
const bonesplitter = getDefinition("1252e9e2-2dd5-4bd6-aa56-f0a0ba056a77");
const GRANT_ID = "puresteel-paladin-equip-0";

function perm(
    cardId: string,
    id: string,
    controllerId: string,
    seq: number
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId,
        ownerId: controllerId,
        staticSeq: seq,
    });
}

function board(artifactCount: number) {
    const pal = perm(paladin.id, "pal", "p1", 1);
    const equip = perm(bonesplitter.id, "equip", "p1", 2);
    const oppEquip = perm(bonesplitter.id, "oppEquip", "p2", 3);
    // Bonesplitter itself is artifact #1; pad with further artifacts.
    const extra = Array.from(
        { length: Math.max(0, artifactCount - 1) },
        (_, i) => perm(bonesplitter.id, `art-${i}`, "p1", 10 + i)
    );
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [pal, equip, ...extra] }),
            makePlayer("p2", { battlefield: [oppEquip] }),
        ],
    });
    syncLayer6(state);
    return { equip, oppEquip, extra };
}

const ids = (c: CardInstanceState) =>
    getEffectiveActivatedAbilities(c).map((e) => e.ability.id);

describe("Puresteel Paladin metalcraft equip {0} (CR 613.1f, CR 611.3a)", () => {
    it("grants equip {0} to your Equipment with three artifacts", () => {
        const { equip, oppEquip, extra } = board(3);
        expect(ids(equip)).toContain(GRANT_ID);
        expect(ids(extra[0])).toContain(GRANT_ID);
        // Only Equipment YOU control.
        expect(ids(oppEquip)).not.toContain(GRANT_ID);
    });

    it("grants nothing below metalcraft", () => {
        const { equip } = board(2);
        expect(ids(equip)).not.toContain(GRANT_ID);
    });
});
