// Issue #8956 — the `lastChoiceAnnouncement` one-slot record that lets EVERY
// seat read a named card and the shape of a scry / surveil split
// (CR 701.22a / 701.25a: counts public; CR 401.2: the library half hidden).
// The opponent's wire copy never names a card left in the library; a graveyard destination is public.
import { describe, it, expect } from "vitest";
import { ponder } from "../../cards/sets/lrw/blue.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { buildSpellContext, type StackItem } from "../state";
import {
    applyNameCardSubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import { compactState, expandState } from "../serialize";
import { projectPublicState } from "../../gameProjections";
import { getDefinition } from "../../cards";

const BEAR = getDefinition("0ddb98e8-13fe-4786-83f7-b72c56db135a");

const lib = (ids: string[]) =>
    ids.map((id) =>
        makeInstance(BEAR.id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );

function pushItem(state: ReturnType<typeof makeState>): StackItem {
    const item: StackItem = {
        ...makeInstance(ponder().id, { controllerId: "p1", ownerId: "p1" }),
        id: "s1",
        castById: "p1",
        targets: [],
        resolutionStep: 0,
    };
    state.stack.push(item);
    return item;
}

function scryState(destination: "library-bottom" | "graveyard") {
    const state = makeState({
        players: [
            makePlayer("p1", { library: lib(["a", "b", "c", "d"]) }),
            makePlayer("p2"),
        ],
    });
    const item = pushItem(state);
    buildSpellContext(state, item).orderTop("p1", 2, { destination });
    return state;
}

function answer(
    state: ReturnType<typeof makeState>,
    top: string[],
    second: string[]
) {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: top,
        secondZoneIds: second,
    });
}

describe("lastChoiceAnnouncement — order-top (CR 701.22a / 701.25a)", () => {
    it("scry: the opponent's projection carries counts and no library name", () => {
        const state = scryState("library-bottom");
        answer(state, ["a"], ["b"]);
        const note = state.lastChoiceAnnouncement!;
        expect(note).toMatchObject({
            kind: "top-split",
            chooserId: "p1",
            looked: 2,
            onTop: 1,
            second: 1,
            secondZone: "library-bottom",
        });

        const opp = projectPublicState(state, 1, "p2").lastChoiceAnnouncement!;
        expect(opp.looked).toBe(2);
        expect(opp.chooserNames).toBeUndefined();
        expect(JSON.stringify(opp)).not.toContain(BEAR.name);

        const mine = projectPublicState(state, 1, "p1").lastChoiceAnnouncement!;
        expect(mine.chooserNames).toEqual({
            top: [BEAR.name],
            bottom: [BEAR.name],
        });
    });

    it("surveil: graveyard names reach both seats, the top names only the chooser", () => {
        const state = scryState("graveyard");
        answer(state, ["a"], ["b"]);
        const opp = projectPublicState(state, 1, "p2").lastChoiceAnnouncement!;
        expect(opp).toMatchObject({
            secondZone: "graveyard",
            onTop: 1,
            second: 1,
            graveyardNames: [BEAR.name],
        });
        expect(opp.chooserNames).toBeUndefined();
    });

    it("an order-only look (no second zone) records nothing", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib(["a", "b"]) }),
                makePlayer("p2"),
            ],
        });
        buildSpellContext(state, pushItem(state)).orderTop("p1", 2, {
            destination: "none",
        });
        answer(state, ["b", "a"], []);
        expect(state.lastChoiceAnnouncement).toBeUndefined();
    });

    it("a second answer overwrites the slot with a fresh seq and key", () => {
        const state = scryState("library-bottom");
        answer(state, ["a", "b"], []);
        const first = state.lastChoiceAnnouncement!;
        // The first answer resumed the (Ponder) item; start a clean second look.
        state.stack.length = 0;
        state.pendingChoices = [];
        buildSpellContext(state, pushItem(state)).orderTop("p1", 2, {
            destination: "library-bottom",
        });
        answer(state, ["a"], ["b"]);
        expect(state.lastChoiceAnnouncement!.seq).toBe(first.seq + 1);
        expect(state.lastChoiceAnnouncement!.key).not.toBe(first.key);
    });

    it("survives the save round-trip", () => {
        const state = scryState("library-bottom");
        answer(state, ["a"], ["b"]);
        const back = expandState(compactState(state));
        expect(back.lastChoiceAnnouncement).toEqual(
            state.lastChoiceAnnouncement
        );
    });
});

describe("lastChoiceAnnouncement — order-top public notice (CR 701.22a / 701.29a)", () => {
    const LOOKED = ["lib-card-a", "lib-card-b"];

    function fatesealState() {
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    library: LOOKED.concat(["lib-card-c"]).map((id) =>
                        makeInstance(BEAR.id, {
                            id,
                            controllerId: "p2",
                            ownerId: "p2",
                            zone: "library",
                        })
                    ),
                }),
            ],
        });
        buildSpellContext(state, pushItem(state)).orderTop("p2", 2, {
            destination: "library-bottom",
            chooserId: "p1",
        });
        return state;
    }

    it("fateseal: both seats read the counts and whose library it was", () => {
        const state = fatesealState();
        answer(state, ["lib-card-a"], ["lib-card-b"]);
        for (const viewer of ["p1", "p2"]) {
            expect(
                projectPublicState(state, 1, viewer).lastChoiceAnnouncement
            ).toMatchObject({
                kind: "top-split",
                chooserId: "p1",
                libraryOwnerId: "p2",
                looked: 2,
                onTop: 1,
                second: 1,
                secondZone: "library-bottom",
            });
        }
    });

    it("a scry of one's own library names no other library owner", () => {
        const state = scryState("library-bottom");
        answer(state, ["a"], ["b"]);
        expect(state.lastChoiceAnnouncement!.libraryOwnerId).toBeUndefined();
    });

    it("names the resolving source for both seats", () => {
        const state = scryState("library-bottom");
        answer(state, ["a"], ["b"]);
        for (const viewer of ["p1", "p2"]) {
            expect(
                projectPublicState(state, 1, viewer).lastChoiceAnnouncement
                    ?.cardName
            ).toBe(ponder().name);
        }
    });

    it("neither seat's copy carries an instance id or card id of a looked-at card", () => {
        const state = fatesealState();
        answer(state, ["lib-card-a"], ["lib-card-b"]);
        for (const viewer of ["p1", "p2"]) {
            const wire = JSON.stringify(
                projectPublicState(state, 1, viewer).lastChoiceAnnouncement
            );
            for (const id of LOOKED) expect(wire).not.toContain(id);
            expect(wire).not.toContain(BEAR.id);
        }
    });

    it("scry 0 and a scry of an empty library raise nothing and announce nothing", () => {
        const empty = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        expect(
            buildSpellContext(empty, pushItem(empty)).orderTop("p1", 2, {
                destination: "library-bottom",
            })
        ).toBe(true);
        const zero = makeState({
            players: [
                makePlayer("p1", { library: lib(["a"]) }),
                makePlayer("p2"),
            ],
        });
        expect(
            buildSpellContext(zero, pushItem(zero)).orderTop("p1", 0, {
                destination: "library-bottom",
            })
        ).toBe(true);
        for (const state of [empty, zero]) {
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.lastChoiceAnnouncement).toBeUndefined();
        }
    });

    it("the key is identical across two runs of the same resolution", () => {
        const run = () => {
            const state = scryState("graveyard");
            answer(state, ["a"], ["b"]);
            return state.lastChoiceAnnouncement!.key;
        };
        expect(run()).toBe(run());
    });
});

describe("lastChoiceAnnouncement — name-card", () => {
    it("records the canonical name, public to both seats", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const item = pushItem(state);
        buildSpellContext(state, item).requestNameCard({
            playerId: "p1",
            choiceId: "n1",
            prompt: "Name a card",
        });
        applyNameCardSubmit(state, {
            playerId: "p1",
            cardName: BEAR.name.toLowerCase(),
        });
        for (const viewer of ["p1", "p2"]) {
            expect(
                projectPublicState(state, 1, viewer).lastChoiceAnnouncement
            ).toMatchObject({
                kind: "named-card",
                chooserId: "p1",
                cardName: BEAR.name,
            });
        }
    });
});
