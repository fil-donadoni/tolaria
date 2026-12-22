// Card preview — the live CR 601.2f cost beside the printed one (issue #2291).
//
// The number under test is the ENGINE's: the preview folds `getCostModifiers` +
// `applyCostModifiers` over the projected battlefield the client holds. Every
// case goes through the real wire projection (`projectPublicState`) into the
// real `buildPreviewBody`, so a field the projection strips would show here.
import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "@convex/gre/state";
import { buildPreviewBody } from "~/lib/preview-body";
import type { CardInstance } from "~/types/game";

type Seat = {
    hand?: CardInstanceState[];
    battlefield?: CardInstanceState[];
};

function view(p1: Seat, p2: Seat = {}) {
    const state: GameState = makeState({
        players: [makePlayer("p1", p1), makePlayer("p2", p2)],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const projected = projectPublicState(state, 1, "p1");
    const ctx = {
        allPlayers: projected.players as never,
        playerId: "p1",
        activePlayerId: "p1",
    };
    const find = (id: string): CardInstance => {
        for (const p of projected.players) {
            for (const c of [...p.hand, ...p.battlefield]) {
                if (c.id === id) return c as unknown as CardInstance;
            }
        }
        throw new Error(`no ${id}`);
    };
    return { ctx, find };
}

const inst = (name: string, id: string, extra = {}) =>
    makeInstance(getCardByName(name).id, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...extra,
    });

function previewOf(
    name: string,
    id: string,
    ctx: ReturnType<typeof view>["ctx"],
    c: CardInstance
) {
    return buildPreviewBody(getCardByName(name).id, c, ctx);
}

describe("preview live cost (CR 601.2f, issue #2291)", () => {
    it("an increase: Thalia on the opponent's side taxes a noncreature spell in hand", () => {
        const thalia = inst("Thalia, Guardian of Thraben", "thalia", {
            controllerId: "p2",
            ownerId: "p2",
        });
        const bolt = inst("Lightning Bolt", "bolt", { zone: "hand" });
        const { ctx, find } = view({ hand: [bolt] }, { battlefield: [thalia] });
        const body = previewOf("Lightning Bolt", "bolt", ctx, find("bolt"));
        expect(body.manaCost).toBe("{R}");
        expect(body.liveManaCost).toBe("{1}{R}");
    });

    it("a reduction: Emry shows the reduced cost, and only the printed cost at zero artifacts", () => {
        const emry = inst("Emry, Lurker of the Loch", "emry", { zone: "hand" });
        const arts = [1, 2].map((i) => inst("Millstone", `art${i}`));
        const two = view({ hand: [emry], battlefield: arts });
        const reduced = previewOf(
            "Emry, Lurker of the Loch",
            "emry",
            two.ctx,
            two.find("emry")
        );
        expect(reduced.manaCost).toBe("{2}{U}");
        expect(reduced.liveManaCost).toBe("{U}");

        const none = view({ hand: [inst("Emry, Lurker of the Loch", "emry")] });
        const plain = previewOf(
            "Emry, Lurker of the Loch",
            "emry",
            none.ctx,
            none.find("emry")
        );
        expect(plain.liveManaCost).toBeNull();
    });

    it("an ability: channel shows the self-reduced cost; the other ability is untouched", () => {
        const land = inst("Boseiju, Who Endures", "bos", { zone: "hand" });
        const legends = [1, 2].map((i) =>
            inst("Thalia, Guardian of Thraben", `leg${i}`)
        );
        const { ctx, find } = view({ hand: [land], battlefield: legends });
        const body = previewOf("Boseiju, Who Endures", "bos", ctx, find("bos"));
        expect(body.abilityCostChanges).toEqual([
            expect.objectContaining({
                abilityId: "boseiju-channel",
                live: "{G}",
                printed: "{1}{G}",
            }),
        ]);
    });

    it("Power Artifact reduces its host's ability, floored at one mana", () => {
        const mill = inst("Millstone", "mill");
        const aura = inst("Power Artifact", "pa", { attachedTo: "mill" });
        const { ctx, find } = view({ battlefield: [mill, aura] });
        const body = previewOf("Millstone", "mill", ctx, find("mill"));
        expect(body.abilityCostChanges).toEqual([
            expect.objectContaining({ live: "{1}", printed: "{2}" }),
        ]);
    });

    it("a generic reduction never removes a coloured pip", () => {
        const emry = inst("Emry, Lurker of the Loch", "emry", { zone: "hand" });
        const arts = [1, 2, 3, 4].map((i) => inst("Millstone", `art${i}`));
        const { ctx, find } = view({ hand: [emry], battlefield: arts });
        const body = previewOf(
            "Emry, Lurker of the Loch",
            "emry",
            ctx,
            find("emry")
        );
        expect(body.liveManaCost).toBe("{U}");
    });

    it("a permanent already on the battlefield shows no cast cost", () => {
        const thalia = inst("Thalia, Guardian of Thraben", "thalia", {
            controllerId: "p2",
            ownerId: "p2",
        });
        const { ctx, find } = view(
            { battlefield: [inst("Millstone", "mill")] },
            { battlefield: [thalia] }
        );
        const body = previewOf("Millstone", "mill", ctx, find("mill"));
        expect(body.liveManaCost).toBeNull();
    });

    it("a hand card lists only its hand-activated abilities", () => {
        const mill = inst("Millstone", "mill", { zone: "hand" });
        const aura = inst("Power Artifact", "pa", { attachedTo: "mill" });
        const { ctx, find } = view({ hand: [mill], battlefield: [aura] });
        const body = previewOf("Millstone", "mill", ctx, find("mill"));
        expect(body.abilityCostChanges).toEqual([]);
    });

    it("a hidden opponent hand slot does not break the preview", () => {
        const { ctx, find } = view(
            { battlefield: [inst("Millstone", "mill")] },
            {
                hand: [
                    inst("Lightning Bolt", "hidden", {
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "hand",
                    }),
                ],
            }
        );
        expect(() =>
            previewOf("Millstone", "mill", ctx, find("mill"))
        ).not.toThrow();
    });

    it("a target-conditioned self-reduction in hand prices without a stack", () => {
        const { ctx, find } = view({
            hand: [inst("Mystical Dispute", "md", { zone: "hand" })],
        });
        const body = previewOf("Mystical Dispute", "md", ctx, find("md"));
        expect(body.liveManaCost).toBeNull();
    });

    it("a monocolour-hybrid cost is left printed", () => {
        const thalia = inst("Thalia, Guardian of Thraben", "thalia", {
            controllerId: "p2",
            ownerId: "p2",
        });
        const { ctx, find } = view(
            { hand: [inst("Spectral Procession", "sp", { zone: "hand" })] },
            { battlefield: [thalia] }
        );
        const body = previewOf("Spectral Procession", "sp", ctx, find("sp"));
        expect(body.liveManaCost).toBeNull();
    });

    it("without a game context the printed cost stands", () => {
        const body = buildPreviewBody(getCardByName("Lightning Bolt").id);
        expect(body.liveManaCost).toBeNull();
        expect(body.abilityCostChanges).toEqual([]);
    });
});
