// The owner–model disagreement review (PRD issue #11330, ADR 0187).
//
// The claims worth a DOM: a loaded `verdicts:judge` result lists EXACTLY the
// Verdicts the model's no-guidance answer differs on; opening one shows the
// rebuilt board, the player's answer, the model's move and its reasoning;
// "the model was right" refuses to go without a reason and sends the model's
// move as candidate indexes, in one action; "I was right" records the ruling,
// and a standing one is listed as Guideline material. Opening one is a
// navigation to `/admin/verdicts/$verdictId` (the router is stood in for by a
// harness that swaps the list for the detail route), and the loaded file
// outlives it — in this tab's session storage too.
import { useEffect, useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JudgeResultRead } from "@convex/gre/ai/verdicts/judgePosition";
import type { JudgeRuling } from "@convex/verdictResolutions";
import type { ReviewVerdict } from "@convex/verdictReview";
import { verdictPositionView } from "@convex/verdictPositionView";
import AdminVerdictDisagreementRoute from "@/routes/admin/admin-verdict-disagreement.route";
import { DISAGREEMENTS_STORAGE_KEY } from "~/hooks/useDisagreementReview";
import DisagreementReviewProvider from "../disagreement-review-provider";
import VerdictDisagreementPanel from "../verdict-disagreement-panel";
import { judgeDisagreementsOf } from "../verdict-review-model";

/** The route the harness shows: `null` is `/admin/verdicts`, an id is
 *  `/admin/verdicts/$verdictId`. */
let go: (verdictId: string | null) => void = () => {};
let currentId: string | null = null;
const navigations: unknown[] = [];

vi.mock("@tanstack/react-router", () => ({
    useNavigate:
        () => (opts: { to: string; params?: { verdictId?: string } }) => {
            navigations.push(opts);
            go(opts.params?.verdictId ?? null);
        },
    useParams: () => ({ verdictId: currentId }),
    Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

function Harness() {
    const [id, setId] = useState<string | null>(currentId);
    useEffect(() => {
        go = (next) => {
            currentId = next;
            setId(next);
        };
    }, []);
    return (
        <DisagreementReviewProvider>
            {id === null ? (
                <VerdictDisagreementPanel />
            ) : (
                <AdminVerdictDisagreementRoute />
            )}
        </DisagreementReviewProvider>
    );
}

const disagreementVerdicts = vi.fn();
const concedeToModel = vi.fn();
const recordOwnerRuling = vi.fn();
const bothStand = vi.fn();
let rulings: JudgeRuling[] = [];
let candidateCards: string[][] | null = null;
const positionView = () => {
    const view = verdictPositionView(VERDICT_A.judgement.spec, undefined, "me");
    return view.ok && candidateCards !== null
        ? { ...view, candidateCards }
        : view;
};

vi.mock("convex/react", () => ({
    useAction: (fn: { _name: string }) =>
        fn._name === "disagreementVerdicts"
            ? disagreementVerdicts
            : fn._name === "concedeToModel"
              ? concedeToModel
              : fn._name === "bothStand"
                ? bothStand
                : vi.fn(),
    useMutation: (fn: { _name: string }) =>
        fn._name === "recordOwnerRuling" ? recordOwnerRuling : vi.fn(),
    // The real board's position (issue #11452) is its own query; every other
    // read here is the rulings list.
    useQuery: (fn: { _name: string }) =>
        fn._name === "positionView" ? positionView() : rulings,
}));

// The board's Token Print read (`useTokenPrintsState`): cosmetic, answered
// with nothing here.
vi.mock("~/hooks/useResilientQuery", () => ({
    useResilientQuery: () => ({ data: undefined }),
}));

vi.mock("@convex/_generated/api", () => {
    const leaf = (name: string): unknown =>
        new Proxy(
            { _name: name },
            {
                get: (target, prop) =>
                    prop === "_name" || typeof prop === "symbol"
                        ? Reflect.get(target, prop)
                        : leaf(String(prop)),
            }
        );
    return { api: leaf("") };
});

const ID_A = "v1-" + "a".repeat(64);
const ID_B = "v1-" + "b".repeat(64);
const ID_C = "v1-" + "c".repeat(64);

const candidates = [
    { label: "Pass priority", verdictIndexes: [0], agrees: true },
    {
        label: "Cast Lightning Bolt targeting Grizzly Bears",
        verdictIndexes: [1, 2],
        agrees: false,
    },
];

const answer = (
    verdictId: string,
    pick: number | null,
    agrees: boolean,
    extra: Partial<JudgeResultRead["answers"][number]> = {}
): JudgeResultRead["answers"][number] => ({
    verdictId,
    arm: "none",
    pass: 1,
    model: "claude-opus-5-5",
    promptVersion: "judge-2",
    pick,
    move: pick === null ? null : candidates[pick - 1].label,
    reasoning: pick === 2 ? "The Bears are the only blocker." : "",
    agrees,
    ...extra,
});

const RESULT: JudgeResultRead = {
    promptVersion: "judge-2",
    builtAt: "abc",
    model: "claude-opus-5-5",
    effort: "high",
    positions: [ID_A, ID_B, ID_C].map((verdictId) => ({
        verdictId,
        decisionClass: "cast",
        indifferent: false,
        board: "…",
        candidates,
    })),
    answers: [
        answer(ID_A, 2, false), // disagrees
        answer(ID_B, 1, true), // agrees
        answer(ID_C, null, false), // no answer came: no move, no disagreement
        answer(ID_B, 2, false, { arm: "tron" }), // a guidance arm: not the model's own
    ],
};

const VERDICT_A: ReviewVerdict = {
    verdictId: ID_A,
    positionKey: "v1-" + "9".repeat(64),
    judgement: {
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Grizzly Bears", owner: "opp" },
            ],
            turn: 5,
            phase: "PRECOMBAT_MAIN",
        },
        seat: "me",
        candidates: [
            { key: '{"kind":"pass"}', description: "Pass priority" },
            {
                key: '{"kind":"bolt-1"}',
                description: "Cast Lightning Bolt targeting Grizzly Bears",
            },
            {
                key: '{"kind":"bolt-2"}',
                description:
                    "Cast Lightning Bolt targeting Grizzly Bears (copy)",
            },
        ],
        answer: { kind: "right", rightIndexes: [0] },
    },
    attestations: [{ author: "prod:owner", nickname: "Owner" }],
};

async function loadFile(result: unknown = RESULT) {
    render(<Harness />);
    const input = screen.getByLabelText(/Judge result file/);
    const file = new File([JSON.stringify(result)], "judge.json", {
        type: "application/json",
    });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(disagreementVerdicts).toHaveBeenCalled());
}

beforeEach(() => {
    vi.clearAllMocks();
    rulings = [];
    currentId = null;
    candidateCards = null;
    navigations.length = 0;
    window.sessionStorage.clear();
    disagreementVerdicts.mockResolvedValue({
        verdicts: [VERDICT_A],
        storeRead: true,
    });
    concedeToModel.mockResolvedValue({
        correctedVerdictId: ID_B,
        resolutionId: "v1-r",
    });
    recordOwnerRuling.mockResolvedValue("row");
    bothStand.mockResolvedValue("row");
});

describe("which Verdicts are disagreements", () => {
    it("is exactly those the model's no-guidance answer picked against the player", () => {
        expect(judgeDisagreementsOf(RESULT)).toEqual([
            {
                verdictId: ID_A,
                decisionClass: "cast",
                modelMoves: [
                    {
                        pass: 1,
                        move: "Cast Lightning Bolt targeting Grizzly Bears",
                        reasoning: "The Bears are the only blocker.",
                        rightIndexes: [1, 2],
                    },
                ],
            },
        ]);
    });
});

describe("the disagreement review", () => {
    it("lists the disagreements of a loaded file and opens only their Verdicts", async () => {
        await loadFile();
        expect(disagreementVerdicts).toHaveBeenCalledWith({
            verdictIds: [ID_A],
        });
        expect(
            await screen.findAllByTestId("verdict-disagreement-row")
        ).toHaveLength(1);
        expect(screen.getByText(/1 disagreements · 0 ruled/)).toBeTruthy();
    });

    it("refuses a file that is not a Judge result", async () => {
        render(<Harness />);
        fireEvent.change(screen.getByLabelText(/Judge result file/), {
            target: { files: [new File(["{}"], "x.json")] },
        });
        expect(
            await screen.findByText(/not a verdicts:judge result/)
        ).toBeTruthy();
        expect(disagreementVerdicts).not.toHaveBeenCalled();
    });

    it("opens one with the board, both moves and the reasoning", async () => {
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        expect(await screen.findByTestId("static-board")).toBeTruthy();
        expect(screen.getByTestId("verdict-answer-card").textContent).toContain(
            "Pass priority"
        );
        const move = screen.getByTestId("verdict-model-move");
        expect(move.textContent).toContain(
            "Cast Lightning Bolt targeting Grizzly Bears"
        );
        expect(move.textContent).toContain("The Bears are the only blocker.");
        // The Judge's first run, never "pass 1": that reads as the move.
        expect(move.textContent).toContain("The model's move (run 1)");
        expect(move.textContent).not.toMatch(/\(pass \d/);
    });

    it("concedes to the model only with a reason, sending its move as candidate indexes", async () => {
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        fireEvent.click(
            screen.getByRole("button", { name: "The model was right" })
        );
        expect(
            screen.getByText(/Say why the answer on record is wrong/)
        ).toBeTruthy();
        expect(concedeToModel).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText(/Note/), {
            target: { value: "Bolt the blocker, then attack" },
        });
        fireEvent.click(
            screen.getByRole("button", { name: "The model was right" })
        );
        await waitFor(() => expect(concedeToModel).toHaveBeenCalledTimes(1));
        expect(concedeToModel).toHaveBeenCalledWith({
            verdictId: ID_A,
            rightIndexes: [1, 2],
            reason: "Bolt the blocker, then attack",
            modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
            modelReasoning: "The Bears are the only blocker.",
            model: "claude-opus-5-5",
            promptVersion: "judge-2",
        });
        expect(recordOwnerRuling).not.toHaveBeenCalled();
    });

    it('records "I was right" with an optional note', async () => {
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        fireEvent.click(screen.getByRole("button", { name: "I was right" }));
        await waitFor(() => expect(recordOwnerRuling).toHaveBeenCalledTimes(1));
        expect(recordOwnerRuling.mock.calls[0][0]).toMatchObject({
            verdictId: ID_A,
            modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
        });
        expect(recordOwnerRuling.mock.calls[0][0]).not.toHaveProperty("note");
    });

    it('records "both stand" with the model\'s move as the accepted alternative, no reason required', async () => {
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        fireEvent.click(screen.getByRole("button", { name: "Both stand" }));
        await waitFor(() => expect(bothStand).toHaveBeenCalledTimes(1));
        expect(bothStand).toHaveBeenCalledWith({
            verdictId: ID_A,
            acceptedIndexes: [1, 2],
            modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
            modelReasoning: "The Bears are the only blocker.",
            model: "claude-opus-5-5",
            promptVersion: "judge-2",
        });
        expect(concedeToModel).not.toHaveBeenCalled();
        expect(recordOwnerRuling).not.toHaveBeenCalled();
        expect(
            await screen.findByText(
                /graded Preferred with the model's move accepted, or Indifferent/
            )
        ).toBeTruthy();
    });

    const standing = (ruling: JudgeRuling["ruling"]): JudgeRuling => ({
        _id: "r1" as JudgeRuling["_id"],
        verdictId: ID_A,
        ruling,
        note: "we agree",
        modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
        modelReasoning: "…",
        model: "claude-opus-5-5",
        promptVersion: "judge-2",
        author: "Owner",
        createdAt: Date.parse("2026-11-30T10:00:00Z"),
    });
    // A ruled disagreement sits folded under "Ruled": unfold it, open its row.
    const openRuled = async () => {
        fireEvent.click(
            screen
                .getByTestId("verdict-disagreement-group-ruled")
                .querySelector("button")!
        );
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
    };

    it('changes a standing "I was right": the three rulings come back, and "Both stand" records it', async () => {
        rulings = [standing("owner")];
        await loadFile();
        await openRuled();
        expect(screen.queryByRole("button", { name: "Both stand" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Change ruling" }));
        fireEvent.click(screen.getByRole("button", { name: "Both stand" }));
        await waitFor(() => expect(bothStand).toHaveBeenCalledTimes(1));
        expect(bothStand.mock.calls[0][0]).toMatchObject({
            verdictId: ID_A,
            acceptedIndexes: [1, 2],
        });
    });

    it.each(["model", "both"] as const)(
        'offers no change to a standing "%s" ruling: it wrote to the Verdict Store',
        async (ruling) => {
            rulings = [standing(ruling)];
            await loadFile();
            await openRuled();
            expect(
                screen.queryByRole("button", { name: "Change ruling" })
            ).toBeNull();
            expect(
                screen.queryByRole("button", { name: "Both stand" })
            ).toBeNull();
        }
    );

    it("spins the pressed button while the ruling is in flight, then closes the detail back to the list", async () => {
        let land: (value: string) => void = () => {};
        recordOwnerRuling.mockReturnValue(
            new Promise<string>((resolve) => {
                land = resolve;
            })
        );
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        const pressed = screen.getByRole("button", { name: "I was right" });
        fireEvent.click(pressed);
        await waitFor(() =>
            expect(pressed.getAttribute("aria-busy")).toBe("true")
        );
        expect(screen.getByText("Recording the ruling…")).toBeTruthy();
        for (const name of [
            "I was right",
            "The model was right",
            "Both stand",
        ]) {
            expect(
                (screen.getByRole("button", { name }) as HTMLButtonElement)
                    .disabled
            ).toBe(true);
        }
        land("row");
        await waitFor(() =>
            expect(
                screen.queryByTestId("verdict-disagreement-detail")
            ).toBeNull()
        );
        expect(screen.getAllByTestId("verdict-disagreement-row")).toHaveLength(
            1
        );
        expect(screen.getByRole("status").textContent).toContain(
            "your answer stands"
        );
    });

    it("keeps the detail open, the form usable, when the ruling is refused", async () => {
        recordOwnerRuling.mockRejectedValue(new Error("Not the owner"));
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        fireEvent.click(screen.getByRole("button", { name: "I was right" }));
        expect(await screen.findByText("Not the owner")).toBeTruthy();
        expect(screen.getByTestId("verdict-disagreement-detail")).toBeTruthy();
        expect(
            (
                screen.getByRole("button", {
                    name: "I was right",
                }) as HTMLButtonElement
            ).disabled
        ).toBe(false);
    });

    it("shows a loader, not the missing-Verdict refusal, while the Verdicts are still opening", async () => {
        let arrive: (value: unknown) => void = () => {};
        disagreementVerdicts.mockReturnValue(
            new Promise((resolve) => {
                arrive = resolve;
            })
        );
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        expect(screen.getByTestId("verdict-disagreement-loading")).toBeTruthy();
        expect(screen.queryByText(/is not in the store/)).toBeNull();
        arrive({ verdicts: [VERDICT_A], storeRead: true });
        expect(await screen.findByTestId("static-board")).toBeTruthy();
        expect(screen.queryByTestId("verdict-disagreement-loading")).toBeNull();
    });

    it("says the Verdict is not in the store once opening is done without it", async () => {
        disagreementVerdicts.mockResolvedValue({
            verdicts: [],
            storeRead: true,
        });
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        expect(await screen.findByText(/is not in the store/)).toBeTruthy();
        expect(screen.queryByTestId("verdict-disagreement-loading")).toBeNull();
    });

    it("titles each row with the turn, the step and the two moves", async () => {
        await loadFile();
        await waitFor(() =>
            expect(
                screen.getByTestId("verdict-disagreement-title").textContent
            ).toContain("Turn 3")
        );
        const title = screen.getByTestId(
            "verdict-disagreement-title"
        ).textContent;
        expect(title).toContain("You: Pass priority");
        expect(title).toContain(
            "Model: Cast Lightning Bolt targeting Grizzly Bears"
        );
    });

    it('lists a standing "I was right" as Guideline material and marks the row ruled', async () => {
        rulings = [
            {
                _id: "r1" as JudgeRuling["_id"],
                verdictId: ID_A,
                ruling: "owner",
                note: "Bolt is held for the flier",
                modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
                modelReasoning: "…",
                model: "claude-opus-5-5",
                promptVersion: "judge-2",
                author: "Owner",
                createdAt: Date.parse("2026-11-30T10:00:00Z"),
            },
        ];
        await loadFile();
        const material = screen.getByTestId("verdict-guideline-material");
        expect(material.textContent).toContain("Guideline material (1)");
        expect(material.textContent).toContain("Bolt is held for the flier");
        // A ruled one is folded away under "Ruled"; nothing is left to rule.
        const ruled = screen.getByTestId("verdict-disagreement-group-ruled");
        expect(
            screen.queryAllByTestId("verdict-disagreement-row")
        ).toHaveLength(0);
        fireEvent.click(ruled.querySelector("button")!);
        expect(
            (await screen.findByTestId("verdict-disagreement-row")).textContent
        ).toContain("I was right");
    });

    it('lists a noted "The model was right" as Guideline material with its kind, reasoning and corrected Verdict', async () => {
        rulings = [
            {
                _id: "r1" as JudgeRuling["_id"],
                verdictId: ID_A,
                ruling: "model",
                note: "Standing still loses to the lock",
                modelMove: "Cast Lightning Bolt targeting Grizzly Bears",
                modelReasoning: "The bears are the only clock",
                model: "claude-opus-5-5",
                promptVersion: "judge-2",
                correctedVerdictId: "corrected-verdict-id",
                resolutionId: "resolution-id",
                author: "Owner",
                createdAt: Date.parse("2026-11-30T10:00:00Z"),
            },
        ];
        await loadFile();
        const row = screen.getByTestId("verdict-guideline-material-row");
        expect(row.textContent).toContain("The model was right");
        expect(row.textContent).toContain("Standing still loses to the lock");
        expect(row.textContent).toContain("The bears are the only clock");
        expect(row.textContent).toContain(
            "Corrected Verdict: corrected-verdict-id"
        );
    });

    it("lists the ones to rule open and the ruled ones folded", async () => {
        rulings = [
            {
                _id: "r1" as JudgeRuling["_id"],
                verdictId: ID_B,
                ruling: "owner",
                modelMove: "Pass priority",
                modelReasoning: "…",
                model: "claude-opus-5-5",
                promptVersion: "judge-2",
                author: "Owner",
                createdAt: 1,
            },
        ];
        const twoDisagree: JudgeResultRead = {
            ...RESULT,
            answers: [answer(ID_A, 2, false), answer(ID_B, 2, false)],
        };
        await loadFile(twoDisagree);
        const toRule = screen.getByTestId("verdict-disagreement-group-open");
        const ruled = screen.getByTestId("verdict-disagreement-group-ruled");
        expect(toRule.textContent).toContain("To rule");
        expect(
            toRule.querySelectorAll('[data-testid="verdict-disagreement-row"]')
        ).toHaveLength(1);
        expect(
            ruled.querySelector("button")!.getAttribute("aria-expanded")
        ).toBe("false");
        expect(
            ruled.querySelectorAll('[data-testid="verdict-disagreement-row"]')
        ).toHaveLength(0);
        fireEvent.click(ruled.querySelector("button")!);
        expect(
            ruled.querySelectorAll('[data-testid="verdict-disagreement-row"]')
        ).toHaveLength(1);
    });

    it("opens a disagreement at its own route", async () => {
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        expect(navigations).toEqual([
            {
                to: "/admin/verdicts/$verdictId",
                params: { verdictId: ID_A },
            },
        ]);
        expect(
            await screen.findByTestId("verdict-disagreement-detail")
        ).toBeTruthy();
    });

    it("reopens a linked disagreement from this tab's session, without the file", async () => {
        await loadFile();
        expect(
            window.sessionStorage.getItem(DISAGREEMENTS_STORAGE_KEY)
        ).toContain(ID_A);
        // A reload straight onto the disagreement's address.
        currentId = ID_A;
        disagreementVerdicts.mockClear();
        const second = render(<Harness />);
        await waitFor(() =>
            expect(disagreementVerdicts).toHaveBeenCalledWith({
                verdictIds: [ID_A],
            })
        );
        expect(await second.findAllByTestId("verdict-model-move")).toHaveLength(
            1
        );
        expect(await second.findAllByTestId("static-board")).not.toHaveLength(
            0
        );
    });

    it("says so when no file is loaded for a linked disagreement", () => {
        currentId = ID_A;
        render(<Harness />);
        expect(
            screen.getByText(/No judge result file is loaded in this tab/)
        ).toBeTruthy();
        expect(disagreementVerdicts).not.toHaveBeenCalled();
    });

    it("names the cards each candidate picks in the rebuilt board", async () => {
        candidateCards = [[], ["Grizzly Bears"], ["Grizzly Bears"]];
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        expect(
            (await screen.findByTestId("verdict-candidates")).textContent
        ).toContain(
            "Cast Lightning Bolt targeting Grizzly Bears: Grizzly Bears"
        );
    });

    // Issue #13820: the model disagreed two different ways across passes and
    // the owner rules both right — one concession, the union of their indexes.
    const TWO_MOVES: JudgeResultRead = {
        ...RESULT,
        positions: RESULT.positions.map((p) => ({
            ...p,
            candidates: [
                ...candidates,
                {
                    label: "Attack with everything",
                    verdictIndexes: [3],
                    agrees: false,
                },
            ],
        })),
        answers: [
            answer(ID_A, 2, false),
            answer(ID_A, 2, false, {
                pass: 2,
                pick: 3,
                move: "Attack with everything",
                reasoning: "They are tapped out.",
            }),
        ],
    };

    it("concedes to several of the model's moves in one ruling", async () => {
        await loadFile(TWO_MOVES);
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        const boxes = screen.getAllByRole("checkbox");
        expect(boxes).toHaveLength(2);
        expect(screen.getByText("Attack with everything (run 2)")).toBeTruthy();
        fireEvent.click(boxes[1]);
        fireEvent.change(screen.getByLabelText(/Note/), {
            target: { value: "Both lines pressure the planeswalker" },
        });
        fireEvent.click(
            screen.getByRole("button", { name: "The model was right" })
        );
        await waitFor(() => expect(concedeToModel).toHaveBeenCalledTimes(1));
        expect(concedeToModel).toHaveBeenCalledWith({
            verdictId: ID_A,
            rightIndexes: [1, 2, 3],
            reason: "Both lines pressure the planeswalker",
            modelMove:
                "Cast Lightning Bolt targeting Grizzly Bears / Attack with everything",
            modelReasoning:
                "The Bears are the only blocker.\n\nThey are tapped out.",
            model: "claude-opus-5-5",
            promptVersion: "judge-2",
        });
    });

    it("refuses a ruling with none of the model's moves ticked", async () => {
        await loadFile(TWO_MOVES);
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
        fireEvent.click(screen.getAllByRole("checkbox")[0]);
        fireEvent.click(screen.getByRole("button", { name: "Both stand" }));
        expect(
            screen.getByText(/Tick the model's move this ruling is about/)
        ).toBeTruthy();
        expect(bothStand).not.toHaveBeenCalled();
    });
});
