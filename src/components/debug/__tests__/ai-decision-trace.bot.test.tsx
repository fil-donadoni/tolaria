import { describe, it, expect, beforeEach } from "vitest";
import { render, cleanup, screen, within } from "@testing-library/react";
import type {
    CandidateTrace,
    DecisionTrace,
    EvalTerms,
    Move,
    PlaybookTrace,
} from "@convex/gre";
import { EVAL_TERM_LABELS } from "~/lib/ai/eval-term-labels";
import { MECHANISM_SENTENCES } from "~/lib/ai/decision-phrases";
import { pushAiTrace, clearAiTraces, getAiTraces } from "~/lib/ai/trace-store";
import AiDecisionTrace from "../ai-decision-trace";

/**
 * The AI decision box, as a TESTER reads it (issue #3404, PRD #3397).
 *
 * Three properties, each of which the box shipped without and each of which
 * made it unusable for the person it is mounted for:
 *
 *   1. the last N decisions, not only the newest — the blunder is two decisions
 *      old by the time anyone opens the panel;
 *   2. a sentence, in words, naming why the move was taken and what the
 *      alternatives would have cost;
 *   3. the numbers still there, behind a disclosure rather than in front of it.
 */

const ZERO_TERMS: EvalTerms = {
    life: 0,
    hand: 0,
    creatures: 0,
    permanents: 0,
    mana: 0,
    finiteManaUses: 0,
    manaDevelopment: 0,
    colorCoverage: 0,
    flexibility: 0,
    combatReserve: 0,
    landTempo: 0,
    library: 0,
    poison: 0,
    energy: 0,
    graveyard: 0,
    graveyardReach: 0,
    generated: 0,
};

const PASS_MOVE: Move = { kind: "pass" };

function candidate(
    label: string,
    terms: Partial<EvalTerms> = {}
): CandidateTrace {
    return {
        label,
        move: PASS_MOVE,
        visits: 100,
        meanReward: 0.5,
        score: 0.5,
        meanMargin: 0,
        avail: 100,
        eval: {
            self: { ...ZERO_TERMS, ...terms },
            opp: { ...ZERO_TERMS },
            margin: 0,
            danger: 0,
            total: 0,
        },
    };
}

/** A trace whose candidate list is the chosen move plus a `Pass` that would
 *  leave the bot two creature-floors worse off — the smallest fixture that
 *  produces a real comparison phrase. */
function trace(over: Partial<DecisionTrace> = {}): DecisionTrace {
    const chosen = over.chosen ?? "Cast Grizzly Bears";
    return {
        botId: "bot",
        iterationsCompleted: 400,
        iterationsRequested: 400,
        elapsedMs: 123.4,
        stoppedBy: "iterations",
        mechanism: "mean-reward",
        candidates: [
            candidate(chosen, {
                creatures: 6 * EVAL_TERM_LABELS.creatures.floor,
            }),
            candidate("Pass", {
                creatures: 4 * EVAL_TERM_LABELS.creatures.floor,
            }),
        ],
        ...over,
        chosen,
    };
}

beforeEach(() => {
    cleanup();
    clearAiTraces();
});

describe("AiDecisionTrace — the decision ring (issue #3404)", () => {
    it("shows nothing before the bot has thought", () => {
        render(<AiDecisionTrace />);
        expect(screen.getByText("No bot decision yet.")).toBeTruthy();
    });

    it("keeps earlier decisions instead of only the newest", () => {
        pushAiTrace(trace({ chosen: "Play Forest" }), "worker");
        pushAiTrace(trace({ chosen: "Cast Grizzly Bears" }), "worker");
        render(<AiDecisionTrace />);

        expect(screen.getAllByText(/Play Forest/).length).toBeGreaterThan(0);
        expect(
            screen.getAllByText(/Cast Grizzly Bears/).length
        ).toBeGreaterThan(0);
        expect(screen.getByText(/last decisions \(2\)/)).toBeTruthy();
    });

    it("puts the newest decision first", () => {
        pushAiTrace(trace({ chosen: "Play Forest" }), "worker");
        pushAiTrace(trace({ chosen: "Cast Grizzly Bears" }), "worker");
        const { container } = render(<AiDecisionTrace />);

        const rendered = container.textContent ?? "";
        expect(rendered.indexOf("Cast Grizzly Bears")).toBeLessThan(
            rendered.indexOf("Play Forest")
        );
    });

    it("drops the oldest decision once the ring is full", () => {
        for (let i = 0; i < 12; i++) {
            pushAiTrace(trace({ chosen: `Move ${i}` }), "worker");
        }
        render(<AiDecisionTrace />);

        // Eight kept, the four oldest gone — the bound is what stops a long
        // game from growing the ring without limit.
        expect(getAiTraces()).toHaveLength(8);
        expect(screen.queryByText(/Move 3\b/)).toBeNull();
        expect(screen.getAllByText(/Move 4\b/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Move 11\b/).length).toBeGreaterThan(0);
    });

    it("keeps a row's identity stable when a newer decision arrives", () => {
        // The ring renders newest-first, so every row's INDEX shifts on each
        // push. Keyed on the index, React remounts the list and snaps shut any
        // disclosure the tester had opened — the one piece of uncontrolled DOM
        // state this box has.
        pushAiTrace(trace({ chosen: "Play Forest" }), "worker");
        const { container, rerender } = render(<AiDecisionTrace />);
        const details = container.querySelector(
            "[data-ai-decision-numbers]"
        ) as HTMLDetailsElement;
        details.open = true;

        pushAiTrace(trace({ chosen: "Cast Grizzly Bears" }), "worker");
        rerender(<AiDecisionTrace />);

        const all = [
            ...container.querySelectorAll<HTMLDetailsElement>(
                "[data-ai-decision-numbers]"
            ),
        ];
        expect(all).toHaveLength(2);
        // The Forest row is now second, and it is still the SAME element.
        expect(all[1]).toBe(details);
        expect(all[1].open).toBe(true);
    });

    it("clears the ring on request", () => {
        pushAiTrace(trace(), "worker");
        clearAiTraces();
        render(<AiDecisionTrace />);
        expect(screen.getByText("No bot decision yet.")).toBeTruthy();
    });

    it("drops a null trace rather than clearing what the ring already holds", () => {
        // A failed or empty consult has nothing to explain, and the decisions
        // the tester opened the panel for must survive it.
        pushAiTrace(trace({ chosen: "Play Forest" }), "worker");
        pushAiTrace(null, "worker");
        render(<AiDecisionTrace />);

        expect(screen.getAllByText(/Play Forest/).length).toBeGreaterThan(0);
        expect(screen.getByText(/last decisions \(1\)/)).toBeTruthy();
    });
});

describe("AiDecisionTrace — the reading in words (issue #3404)", () => {
    it("names the mechanism in a sentence, not by its identifier", () => {
        pushAiTrace(trace({ mechanism: "hold-trick" }), "worker");
        render(<AiDecisionTrace />);

        expect(
            screen.getByText(MECHANISM_SENTENCES["hold-trick"])
        ).toBeTruthy();
    });

    it("compares each alternative in eval-term words", () => {
        pushAiTrace(trace(), "worker");
        render(<AiDecisionTrace />);

        // "Pass" leaves the bot two creature-floors worse off than the cast.
        expect(screen.getByText("loses a creature")).toBeTruthy();
    });

    it("attributes an opponent-side difference to the opponent", () => {
        const chosen = trace();
        // The alternative leaves the OPPONENT two creature-floors better off.
        chosen.candidates[1].eval.opp.creatures =
            2 * EVAL_TERM_LABELS.creatures.floor;
        pushAiTrace(chosen, "worker");
        render(<AiDecisionTrace />);

        expect(screen.getByText(/opponent gains a creature/)).toBeTruthy();
    });

    it("refuses to compare a candidate the search could not replay", () => {
        // `unavailable` (issue #1516) means the breakdown is the UNRESOLVED
        // root position, so a confident sentence about it would describe a
        // position that was never evaluated.
        const t = trace();
        t.candidates[1].unavailable = true;
        pushAiTrace(t, "worker");
        render(<AiDecisionTrace />);

        expect(
            screen.getByText(/the search could not replay this move/)
        ).toBeTruthy();
        expect(screen.queryByText("loses a creature")).toBeNull();
    });

    it("says when a tie-break, not the search, settled the pick", () => {
        pushAiTrace(trace({ mechanism: "free-development" }), "worker");
        render(<AiDecisionTrace />);
        expect(screen.getByText(/a tie-break decided this/)).toBeTruthy();

        cleanup();
        clearAiTraces();
        pushAiTrace(trace({ mechanism: "mean-reward" }), "worker");
        render(<AiDecisionTrace />);
        expect(screen.queryByText(/a tie-break decided this/)).toBeNull();
    });
});

describe("AiDecisionTrace — the fallback marker (issue #3404)", () => {
    it("marks a decision the Brain worker did not produce", () => {
        pushAiTrace(trace(), "inline");
        render(<AiDecisionTrace />);
        expect(screen.getByText("fallback")).toBeTruthy();
    });

    it("leaves an ordinary worker decision unmarked", () => {
        pushAiTrace(trace(), "worker");
        render(<AiDecisionTrace />);
        expect(screen.queryByText("fallback")).toBeNull();
    });
});

/** The rows of a `<dl>` as `name → value`. */
function figures(root: Element): Record<string, string> {
    return Object.fromEntries(
        [...root.querySelectorAll("dl > div")].map((row) => [
            row.querySelector("dt")!.textContent,
            row.querySelector("dd")!.textContent,
        ])
    );
}

function numbers(container: HTMLElement): HTMLDetailsElement {
    return container.querySelector<HTMLDetailsElement>(
        "[data-ai-decision-numbers]"
    )!;
}

describe("AiDecisionTrace — the search at a glance (issue #15005)", () => {
    it("rates every move on one scale and shows its share of the search", () => {
        const t = trace();
        t.candidates[0] = { ...t.candidates[0], score: 0.24, visits: 201 };
        t.candidates[1] = { ...t.candidates[1], score: 0.08, visits: 115 };
        pushAiTrace(t, "worker");
        const { container } = render(<AiDecisionTrace />);

        const rows = [...container.querySelectorAll("[data-ai-search] li")].map(
            (li) => li.textContent
        );
        expect(rows).toHaveLength(2);
        expect(rows[0]).toContain("Cast Grizzly Bears24");
        expect(rows[0]).toContain("64% of the search");
        expect(rows[1]).toContain("Pass8");
        expect(rows[1]).toContain("36% of the search");
    });

    it("prints no glyph line", () => {
        const t = trace({ selectionRule: "puct" });
        t.candidates[0] = { ...t.candidates[0], oneplyReward: 0.61 };
        pushAiTrace(t, "worker");
        const { container } = render(<AiDecisionTrace />);
        // `v100`, `r0.50`, `s0.50`, `a100`, `C774` and their kin.
        const leaves = [...container.querySelectorAll("*")].filter(
            (el) => el.childElementCount === 0
        );
        for (const el of leaves) {
            expect(el.textContent).not.toMatch(
                /(?:^|\s)(?:v|r|h|s|a|Δ|clk|L|H|C|Pm|M|Fx)-?\d/
            );
        }
    });
});

describe("AiDecisionTrace — the numbers (issue #3404)", () => {
    it("keeps every figure behind a closed disclosure, named", () => {
        const t = trace({ selectionRule: "puct", iterationsKept: 59 });
        t.candidates[0] = {
            ...t.candidates[0],
            meanReward: 0.31,
            oneplyReward: 0.61,
            score: 0.52,
            visits: 201,
            avail: 343,
        };
        pushAiTrace(t, "worker");
        const { container } = render(<AiDecisionTrace />);
        const details = numbers(container);
        expect(details.hasAttribute("open")).toBe(false);

        expect(figures(details)).toMatchObject({
            Playouts: "400 of 400",
            "Kept from the last decision": "59",
            "Stopped because": "it used its whole budget",
            Time: "123 ms",
            "Decided by": "mean-reward",
            "Search rule": "puct",
        });
        const [played, pass] = details.querySelectorAll("details");
        expect(figures(played)).toMatchObject({
            Rating: "52 of 100",
            "Result of the playouts": "31 of 100",
            "Position right after": "61 of 100",
            "Times played out": "201",
            "Times available": "343",
        });
        // Only when the root memoized a value for the edge (issue #9045).
        expect(figures(pass)).not.toHaveProperty("Position right after");
    });

    it("names each evaluation term, with the difference from the played move", () => {
        const t = trace();
        t.candidates[0].eval.self.hand = 155.126;
        t.candidates[1].eval.self.hand = 244.063;
        pushAiTrace(t, "worker");
        const { container } = render(<AiDecisionTrace />);
        const [played, pass] = numbers(container).querySelectorAll("details");
        expect(
            within(played).getByText("Hand").closest("tr")!.textContent
        ).toBe("Hand155.1 0 ");
        expect(within(pass).getByText("Hand").closest("tr")!.textContent).toBe(
            "Hand244.1 +88.90 "
        );
    });
});

describe("AiDecisionTrace — the Playbook's suggestion (issue #15005)", () => {
    const PLAYBOOK: PlaybookTrace = {
        kind: "remote",
        weight: 1,
        confidence: 0.1,
        pull: 0.78,
        proposal: "Pass",
        nearestDistance: 62,
        entries: [],
        followed: true,
        policy: {
            margin: 1.321,
            runnersUp: [
                { label: "Cast Summoner's Pact", margin: 1.321 },
                { label: "Attack", margin: 2.5 },
            ],
            likeness: null,
            likenessConfidence: null,
        },
    };

    function block(playbook: PlaybookTrace): HTMLElement {
        pushAiTrace(trace({ playbook }), "worker");
        const { container } = render(<AiDecisionTrace />);
        return container.querySelector<HTMLElement>("[data-ai-playbook]")!;
    }

    it("shows the move, that it was played, and the next two with their margin", () => {
        const el = block(PLAYBOOK);
        expect(el.dataset.aiPlaybook).toBe("played");
        expect(el.querySelector("[data-ai-playbook-move]")!.textContent).toBe(
            "Pass"
        );
        expect(within(el).getByText("Played")).toBeTruthy();
        expect(
            [...el.querySelectorAll("ol > li")].map((li) => li.textContent)
        ).toEqual(["2ndCast Summoner's Pact−1.32", "3rdAttack−2.50"]);
    });

    it("stands above the search", () => {
        const el = block(PLAYBOOK);
        const search = el.parentElement!.querySelector("[data-ai-search]")!;
        expect(
            el.compareDocumentPosition(search) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
    });

    it("says so when the Bot played something else", () => {
        const el = block({ ...PLAYBOOK, followed: false });
        expect(el.dataset.aiPlaybook).toBe("not-played");
        expect(within(el).getByText("Not played")).toBeTruthy();
    });

    it("shows no ranking when nothing else was scored", () => {
        const el = block({
            ...PLAYBOOK,
            policy: { ...PLAYBOOK.policy!, runnersUp: [] },
        });
        expect(el.querySelector("ol")).toBeNull();
    });

    it("says why when there is no suggestion", () => {
        const el = block({
            ...PLAYBOOK,
            proposal: null,
            followed: false,
            policy: undefined,
            absence: "timeout",
        });
        expect(el.dataset.aiPlaybook).toBe("silent");
        expect(el.textContent).toContain("it did not answer in time");
    });
});
