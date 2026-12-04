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
