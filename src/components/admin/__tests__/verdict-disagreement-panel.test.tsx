// The owner–model disagreement review (PRD issue #11330, ADR 0187).
//
// The claims worth a DOM: a loaded `verdicts:judge` result lists EXACTLY the
// Verdicts the model's no-guidance answer differs on; opening one shows the
// rebuilt board, the player's answer, the model's move and its reasoning;
// "the model was right" refuses to go without a reason and sends the model's
// move as candidate indexes, in one action; "I was right" records the ruling,
// and a standing one is listed as Guideline material.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JudgeResultRead } from "@convex/gre/ai/verdicts/judgePosition";
import type { JudgeRuling } from "@convex/verdictResolutions";
import type { ReviewVerdict } from "@convex/verdictReview";
import { verdictPositionView } from "@convex/verdictPositionView";
import VerdictDisagreementPanel from "../verdict-disagreement-panel";
import { judgeDisagreementsOf } from "../verdict-review-model";

const disagreementVerdicts = vi.fn();
const concedeToModel = vi.fn();
const recordOwnerRuling = vi.fn();
const bothStand = vi.fn();
let rulings: JudgeRuling[] = [];
const positionView = () =>
    verdictPositionView(VERDICT_A.judgement.spec, undefined, "me");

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
    render(<VerdictDisagreementPanel />);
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
        render(<VerdictDisagreementPanel />);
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

    it('changes a standing "I was right": the three rulings come back, and "Both stand" records it', async () => {
        rulings = [standing("owner")];
        await loadFile();
        fireEvent.click(await screen.findByTestId("verdict-disagreement-row"));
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
            fireEvent.click(
                await screen.findByTestId("verdict-disagreement-row")
            );
            expect(
                screen.queryByRole("button", { name: "Change ruling" })
            ).toBeNull();
            expect(
                screen.queryByRole("button", { name: "Both stand" })
            ).toBeNull();
        }
    );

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
        expect(
            (await screen.findByTestId("verdict-disagreement-row")).textContent
        ).toContain("I was right");
    });
});
