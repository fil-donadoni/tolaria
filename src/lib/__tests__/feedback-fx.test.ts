import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedbackEvent } from "@convex/gre/state";
import {
    FEEDBACK_FX_ATTR,
    holdLandedCard,
    playFeedbackEvent,
    snapshotPermanents,
} from "../feedback-fx";

type Leave = Extract<FeedbackEvent, { kind: "left-battlefield" }>;

/** An element with a real-looking box (happy-dom lays nothing out). */
function placed(attrs: Record<string, string>, rect: DOMRect): HTMLElement {
    const el = document.createElement("div");
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.getBoundingClientRect = () => rect;
    document.body.appendChild(el);
    return el;
}

/** Every `animate` call, kept running so the drawn marks stay inspectable. */
const animations: { el: Element; frames: unknown }[] = [];

beforeEach(() => {
    animations.length = 0;
    Element.prototype.animate = function (this: Element, frames: unknown) {
        animations.push({ el: this, frames });
        return { finished: new Promise(() => {}) } as unknown as Animation;
    } as Element["animate"];
    document.documentElement.dataset.motion = "";
});
afterEach(() => {
    document.body.innerHTML = "";
    delete (Element.prototype as Partial<Element>).animate;
    delete document.documentElement.dataset.motion;
    vi.restoreAllMocks();
});

const marks = (kind: string) =>
    document.querySelectorAll(`[${FEEDBACK_FX_ATTR}="${kind}"]`);

const bolt: FeedbackEvent = {
    kind: "damage",
    sourceId: "bolt",
    target: { type: "player", id: "p2" },
    amount: 3,
    combat: false,
};

const death: Leave = {
    kind: "left-battlefield",
    permanentId: "bear",
    ownerId: "p2",
    to: "graveyard",
    cause: "destroyed",
};

describe("damage — a red flash with the amount", () => {
    it("draws the number and the flash on the target", () => {
        placed({ "data-arrow-anchor-player": "p2" }, new DOMRect(0, 0, 80, 40));
        playFeedbackEvent(bolt, new Map());
        expect(marks("damage-number")[0]?.textContent).toBe("−3");
        expect(marks("damage-flash")).toHaveLength(1);
    });

    it("reduced motion: the number only, standing still", () => {
        document.documentElement.dataset.motion = "reduced";
        placed({ "data-arrow-anchor-player": "p2" }, new DOMRect(0, 0, 80, 40));
        playFeedbackEvent(bolt, new Map());
        expect(marks("damage-number")).toHaveLength(1);
        expect(marks("damage-flash")).toHaveLength(0);
        const frames = animations[0]!.frames as Keyframe[];
        expect(frames.some((f) => "transform" in f)).toBe(false);
    });
});

describe("left-battlefield — the mark, then the journey", () => {
    function departedBear() {
        const bear = placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(100, 300, 60, 84)
        );
        const cache = snapshotPermanents();
        bear.remove();
        placed(
            { "data-arrow-anchor-graveyard": "p2" },
            new DOMRect(700, 20, 50, 70)
        );
        return cache;
    }

    it("a copy of the departed permanent travels to its owner's graveyard, darkened", () => {
        playFeedbackEvent(death, departedBear());
        expect(marks("leave")).toHaveLength(1);
        const frames = animations[0]!.frames as Keyframe[];
        expect(frames[1]).toMatchObject({
            filter: "grayscale(1) brightness(0.35)",
        });
        expect(String(frames.at(-1)!.transform)).toContain("translate(");
    });

    it("reduced motion: the copy darkens and fades in place, no journey", () => {
        document.documentElement.dataset.motion = "reduced";
        playFeedbackEvent(death, departedBear());
        const frames = animations[0]!.frames as Keyframe[];
        expect(frames.some((f) => "transform" in f)).toBe(false);
        expect(frames.at(-1)).toMatchObject({ opacity: 0 });
    });

    it("the landed card is held hidden until the copy lands — never under reduced motion", () => {
        const landed = placed(
            { "data-flight-id": "bear" },
            new DOMRect(700, 20, 50, 70)
        );
        holdLandedCard(death, 700);
        expect(animations.map((a) => a.el)).toEqual([landed]);
        animations.length = 0;
        document.documentElement.dataset.motion = "reduced";
        holdLandedCard(death, 700);
        expect(animations).toEqual([]);
    });
});

describe("combat damage — the attacker lunges at what it damages (CR 510.2)", () => {
    const combatHit: FeedbackEvent = {
        kind: "damage",
        sourceId: "attacker",
        target: { type: "permanent", id: "blocker" },
        amount: 2,
        combat: true,
    };

    it("animates the source's translate toward the target, then flashes the target", () => {
        const attacker = placed(
            { "data-arrow-anchor-permanent": "attacker" },
            new DOMRect(100, 400, 60, 84)
        );
        placed(
            { "data-arrow-anchor-permanent": "blocker" },
            new DOMRect(100, 100, 60, 84)
        );
        playFeedbackEvent(combatHit, new Map());
        const lunged = animations.find((a) => a.el === attacker);
        const frames = lunged!.frames as Keyframe[];
        expect(String(frames[1]!.translate)).toMatch(/^0px -\d/);
        expect(marks("damage-flash")).toHaveLength(1);
    });

    it("a non-combat hit never moves its source", () => {
        const source = placed(
            { "data-arrow-anchor-permanent": "attacker" },
            new DOMRect(100, 400, 60, 84)
        );
        placed(
            { "data-arrow-anchor-permanent": "blocker" },
            new DOMRect(100, 100, 60, 84)
        );
        playFeedbackEvent({ ...combatHit, combat: false }, new Map());
        expect(animations.some((a) => a.el === source)).toBe(false);
    });

    it("reduced motion: no lunge", () => {
        document.documentElement.dataset.motion = "reduced";
        const source = placed(
            { "data-arrow-anchor-permanent": "attacker" },
            new DOMRect(100, 400, 60, 84)
        );
        placed(
            { "data-arrow-anchor-permanent": "blocker" },
            new DOMRect(100, 100, 60, 84)
        );
        playFeedbackEvent(combatHit, new Map());
        expect(animations.some((a) => a.el === source)).toBe(false);
    });
});

describe("the remaining kinds", () => {
    const label = () => marks("label")[0]?.textContent;

    it("counter: the signed delta and the counter's name at the permanent", () => {
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(10, 10, 60, 84)
        );
        playFeedbackEvent(
            {
                kind: "counter",
                permanentId: "bear",
                counterType: "+1/+1",
                delta: 2,
                total: 2,
            },
            new Map()
        );
        expect(label()).toBe("+2 +1/+1");
        playFeedbackEvent(
            {
                kind: "counter",
                permanentId: "bear",
                counterType: "charge",
                delta: -1,
                total: 0,
            },
            new Map()
        );
        expect(marks("label")[1]?.textContent).toBe("−1 charge");
    });

    it("token-created: a ring on the new permanent", () => {
        placed(
            { "data-arrow-anchor-permanent": "tok" },
            new DOMRect(10, 10, 60, 84)
        );
        playFeedbackEvent(
            { kind: "token-created", permanentId: "tok" },
            new Map()
        );
        expect(marks("token-ring")).toHaveLength(1);
    });

    it("draw: a label at the drawing seat that names no card", () => {
        placed({ "data-arrow-anchor-player": "p2" }, new DOMRect(0, 0, 80, 40));
        playFeedbackEvent(
            { kind: "draw", playerId: "p2", count: 3 },
            new Map()
        );
        expect(label()).toBe("Draw 3");
    });

    it("spell-countered: the spell's last stack row, struck Countered", () => {
        const row = placed(
            { "data-arrow-anchor-stack": "spell-1" },
            new DOMRect(400, 200, 120, 40)
        );
        const cache = snapshotPermanents();
        row.remove();
        playFeedbackEvent(
            { kind: "spell-countered", spellId: "spell-1", ownerId: "p2" },
            cache
        );
        expect(marks("leave")).toHaveLength(1);
        expect(label()).toBe("Countered");
    });

    it("damage-prevented and regenerated: shield labels at the recipient", () => {
        placed({ "data-arrow-anchor-player": "p2" }, new DOMRect(0, 0, 80, 40));
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(10, 10, 60, 84)
        );
        playFeedbackEvent(
            {
                kind: "damage-prevented",
                target: { type: "player", id: "p2" },
                amount: 3,
            },
            new Map()
        );
        playFeedbackEvent(
            { kind: "regenerated", permanentId: "bear" },
            new Map()
        );
        expect(marks("label")[0]?.textContent).toBe("Prevented 3");
        expect(marks("label")[1]?.textContent).toBe("Regenerated");
    });
});

describe("attachments and linked exile (issue #11643)", () => {
    it("an equip draws a tether from the Equipment to the host and rings the host", () => {
        placed(
            { "data-arrow-anchor-permanent": "sword" },
            new DOMRect(0, 0, 40, 60)
        );
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(200, 0, 40, 60)
        );
        playFeedbackEvent(
            {
                kind: "equipped",
                attachmentId: "sword",
                host: { type: "permanent", id: "bear" },
            },
            snapshotPermanents()
        );
        expect(marks("tether")).toHaveLength(1);
        expect(marks("attach-ring")).toHaveLength(1);
    });

    it("an Aura with no box of its own still rings its host", () => {
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(200, 0, 40, 60)
        );
        playFeedbackEvent(
            {
                kind: "aura-attached",
                attachmentId: "aura",
                host: { type: "permanent", id: "bear" },
            },
            snapshotPermanents()
        );
        expect(marks("tether")).toHaveLength(0);
        expect(marks("attach-ring")).toHaveLength(1);
    });

    it("the linked exile tethers the source to where the host stood", () => {
        placed(
            { "data-arrow-anchor-permanent": "ring" },
            new DOMRect(0, 0, 40, 60)
        );
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(200, 0, 40, 60)
        );
        const cache = snapshotPermanents();
        document
            .querySelector('[data-arrow-anchor-permanent="bear"]')!
            .remove();
        playFeedbackEvent(
            {
                kind: "linked-exile",
                phase: "exiled",
                sourceId: "ring",
                hostId: "bear",
                ownerId: "p2",
            },
            cache
        );
        expect(marks("tether")).toHaveLength(1);
        expect(marks("label")[0]?.textContent).toBe("Exiled");
    });

    it("the return flies a frame from the exile pile to the host", () => {
        placed(
            { "data-arrow-anchor-exile": "p2" },
            new DOMRect(500, 0, 40, 60)
        );
        placed(
            { "data-arrow-anchor-permanent": "bear" },
            new DOMRect(200, 0, 40, 60)
        );
        playFeedbackEvent(
            {
                kind: "linked-exile",
                phase: "returned",
                sourceId: "ring",
                hostId: "bear",
                ownerId: "p2",
            },
            snapshotPermanents()
        );
        expect(marks("return-frame")).toHaveLength(1);
        expect(marks("label")[0]?.textContent).toBe("Returns");
    });
});
