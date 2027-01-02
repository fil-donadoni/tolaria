import { describe, it, expect, beforeEach, vi } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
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
    manaSet: 0,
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

/** The box with the open decision on its Search tab. */
function renderSearch() {
    const view = render(<AiDecisionTrace />);
    fireEvent.click(screen.getByRole("tab", { name: "Search" }));
    return view;
}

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

    it("draws mana symbols in every move it names, never the braces", () => {
        const chosen = "float {R}{G} from Gruul Turf";
        const other = "cast Lightning Bolt with {R}";
        const playbook = (proposal: string, followed: boolean) =>
            ({
                proposal,
                followed,
                entries: [],
                weight: 0.5,
                pull: 0.5,
                policy: {
                    margin: 1,
                    runnersUp: [{ label: "tap {G}", margin: 1 }],
                    likeness: "tap {G}",
                    likenessConfidence: 0.4,
                },
            }) as unknown as PlaybookTrace;
        const candidates = [candidate(chosen), candidate(other)];
        pushAiTrace(
            trace({ chosen, candidates, playbook: playbook(chosen, true) }),
            "worker"
        );
        pushAiTrace(
            trace({ chosen, candidates, playbook: playbook(other, false) }),
            "worker"
        );
        const { container } = render(<AiDecisionTrace />);
        const symbols = () => container.querySelectorAll("img[data-symbol]");
        expect(symbols().length).toBeGreaterThan(0);
        expect(container.textContent).not.toMatch(/[{}]/);
        fireEvent.click(screen.getByRole("tab", { name: "Search" }));
        expect(symbols().length).toBeGreaterThan(0);
        expect(container.textContent).not.toMatch(/[{}]/);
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

    /** The headline of the one open decision. */
    const headline = (container: HTMLElement) =>
        container.querySelector("[data-ai-headline]")!.textContent;
    const push = (chosen: string) =>
        act(() => pushAiTrace(trace({ chosen }), "worker"));

    it("opens one decision, the newest, and follows the Bot", () => {
        push("Play Forest");
        const { container } = render(<AiDecisionTrace />);
        expect(headline(container)).toContain("Play Forest");
        push("Cast Grizzly Bears");
        expect(headline(container)).toContain("Cast Grizzly Bears");
        expect(container.querySelectorAll("[data-ai-decision]")).toHaveLength(
            1
        );
    });

    it("stays on the decision the tester opened, until they open the newest", () => {
        push("Play Forest");
        push("Cast Grizzly Bears");
        const { container } = render(<AiDecisionTrace />);
        fireEvent.click(screen.getByRole("button", { name: /Play Forest/ }));
        push("Attack");
        expect(headline(container)).toContain("Play Forest");
        fireEvent.click(screen.getByRole("button", { name: /Attack/ }));
        push("Hold");
        expect(headline(container)).toContain("Hold");
    });

    it("stays on a decision being worked on when the Bot moves again", () => {
        // Judging the newest decision must not be swapped away mid-answer.
        push("Play Forest");
        const { container } = renderSearch();
        const details = numbers(container);
        fireEvent.click(details.querySelector("summary")!);
        details.open = true;
        push("Cast Grizzly Bears");
        expect(headline(container)).toContain("Play Forest");
        // The SAME element, still open.
        expect(numbers(container)).toBe(details);
        expect(details.open).toBe(true);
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
        renderSearch();

        expect(
            screen.getByText(MECHANISM_SENTENCES["hold-trick"])
        ).toBeTruthy();
    });

    it("compares each alternative in eval-term words", () => {
        pushAiTrace(trace(), "worker");
        renderSearch();

        // "Pass" leaves the bot two creature-floors worse off than the cast.
        expect(screen.getByText(/loses a creature/)).toBeTruthy();
    });

    it("attributes an opponent-side difference to the opponent", () => {
        const chosen = trace();
        // The alternative leaves the OPPONENT two creature-floors better off.
        chosen.candidates[1].eval.opp.creatures =
            2 * EVAL_TERM_LABELS.creatures.floor;
        pushAiTrace(chosen, "worker");
        renderSearch();

        expect(screen.getByText(/opponent gains a creature/)).toBeTruthy();
    });

    it("refuses to compare a candidate the search could not replay", () => {
        // `unavailable` (issue #1516) means the breakdown is the UNRESOLVED
        // root position, so a confident sentence about it would describe a
        // position that was never evaluated.
        const t = trace();
        t.candidates[1].unavailable = true;
        pushAiTrace(t, "worker");
        const { container } = renderSearch();

        expect(
            screen.getByText(/the search could not replay this move/)
        ).toBeTruthy();
        expect(screen.queryByText(/loses a creature/)).toBeNull();
        // Nor is the root's own lead printed as this move's.
        const moves = numbers(container).querySelectorAll("details");
        expect(moves[0].textContent).toContain("Lead on the board");
        expect(moves[1].textContent).not.toContain("Lead on the board");
    });

    it("says when a tie-break, not the search, settled the pick", () => {
        pushAiTrace(trace({ mechanism: "free-development" }), "worker");
        renderSearch();
        expect(screen.getByText(/a tie-break decided this/)).toBeTruthy();

        cleanup();
        clearAiTraces();
        pushAiTrace(trace({ mechanism: "mean-reward" }), "worker");
        renderSearch();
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
    it("shows each rating as the sum it is, and the share of the search", () => {
        const t = trace();
        t.candidates[0] = {
            ...t.candidates[0],
            score: 0.24,
            scoreParts: { playouts: 0.07, position: 0.04, playbook: 0.13 },
            visits: 201,
        };
        t.candidates[1] = {
            ...t.candidates[1],
            score: 0.08,
            scoreParts: { playouts: 0.07, position: 0.01, playbook: 0 },
            visits: 115,
        };
        pushAiTrace(t, "worker");
        const { container } = renderSearch();

        const rows = [...container.querySelectorAll("[data-ai-search] li")].map(
            (li) => li.textContent
        );
        expect(rows).toHaveLength(2);
        expect(rows[0]).toContain("Cast Grizzly Bears24");
        expect(rows[0]).toContain("Next turn 7 + Right away 4 + Playbook 13");
        expect(rows[0]).toContain("64% of the search");
        expect(rows[1]).toContain("Pass8");
        expect(rows[1]).toContain("Next turn 7 + Right away 1");
        expect(rows[1]).not.toContain("Playbook");
        expect(rows[1]).toContain("36% of the search");
    });

    it("says what a comparison is about", () => {
        pushAiTrace(trace(), "worker");
        renderSearch();
        expect(screen.getByText(/against the Bot’s move/).textContent).toBe(
            "Board right away, against the Bot’s move: loses a creature"
        );
    });

    it("prints no glyph line", () => {
        const t = trace({ selectionRule: "puct" });
        t.candidates[0] = { ...t.candidates[0], oneplyReward: 0.61 };
        pushAiTrace(t, "worker");
        const { container } = renderSearch();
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
        const { container } = renderSearch();
        const details = numbers(container);
        expect(details.hasAttribute("open")).toBe(false);

        expect(figures(details)).toMatchObject({
            Simulations: "400 of 400",
            "Kept from the last decision": "59",
            "Stopped because": "it used its whole budget",
            Time: "123 ms",
            "Decided by": "mean-reward",
            "Search rule": "puct",
        });
        const [played, pass] = details.querySelectorAll("details");
        expect(figures(played)).toMatchObject({
            Rating: "52 of 100",
            "Board next turn": "31 of 100",
            "Board right away": "61 of 100",
            "Times simulated": "201",
            "Times available": "343",
        });
        // Only when the root memoized a value for the edge (issue #9045).
        expect(figures(pass)).not.toHaveProperty("Board right away");
    });

    it("names each evaluation term, with the difference from the played move", () => {
        const t = trace();
        t.candidates[0].eval.self.hand = 155.126;
        t.candidates[1].eval.self.hand = 244.063;
        pushAiTrace(t, "worker");
        const { container } = renderSearch();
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

    function show(playbook: PlaybookTrace, chosen = "Pass"): HTMLElement {
        pushAiTrace(trace({ playbook, chosen }), "worker");
        return render(<AiDecisionTrace />).container;
    }
    const BOOK = "Playbook's choice";
    const STAR = "Bot's decision";
    const marks = (el: Element) =>
        [...el.querySelectorAll("[role=img]")].map((m) =>
            m.getAttribute("aria-label")
        );

    it("leads with the move, whether it was played and its weight", () => {
        const el = show(PLAYBOOK).querySelector("[data-ai-headline]")!;
        expect(el.textContent).toContain("Playbook suggests · playedPass");
        expect(el.querySelector("[data-ai-weight]")!.textContent).toBe(
            "Weight on search78%"
        );
        expect(marks(el)).toEqual([BOOK, STAR]);
    });

    it("says what the Bot did instead, each move under its own mark", () => {
        const container = show(
            { ...PLAYBOOK, followed: false },
            "Cast Summoner's Pact"
        );
        const el = container.querySelector("[data-ai-headline]")!;
        expect(el.textContent).toContain("Playbook suggests · not playedPass");
        expect(el.textContent).toContain("The Bot played Cast Summoner's Pact");
        expect(marks(el)).toEqual([BOOK, STAR]);
        // The list tells the disagreement without opening anything.
        const row = screen
            .getByRole("list", { name: "Last decisions" })
            .querySelector("li")!;
        expect(row.textContent).toBe("Cast Summoner's PactPass");
        expect(marks(row)).toEqual([STAR, BOOK]);
        // And the ladder keeps the star on the Bot's move.
        const rungs = container.querySelectorAll("[data-ai-ladder] li");
        expect(marks(rungs[0])).toEqual([BOOK]);
        expect(marks(rungs[1])).toEqual([STAR]);
    });

    it("hangs the next two under the suggestion with their gap", () => {
        const rungs = [
            ...show(PLAYBOOK).querySelectorAll("[data-ai-ladder] li"),
        ];
        expect(rungs.map((li) => li.textContent)).toEqual([
            "Passbest",
            "Cast Summoner's Pact−1.32",
            "Attack−2.50",
        ]);
    });

    it("marks the Playbook's move in the search too", () => {
        const container = show(
            { ...PLAYBOOK, followed: false },
            "Cast Grizzly Bears"
        );
        fireEvent.click(screen.getByRole("tab", { name: "Search" }));
        const rows = container.querySelectorAll("[data-ai-search] li");
        expect([...rows].map(marks)).toEqual([[STAR], [BOOK]]);
    });

    it("says why when there is no suggestion", () => {
        const container = show({
            ...PLAYBOOK,
            proposal: null,
            followed: false,
            policy: undefined,
            absence: "timeout",
        });
        expect(container.textContent).toContain("it did not answer in time");
        expect(container.querySelector("[data-ai-weight]")).toBeNull();
        expect(container.querySelector("[data-ai-ladder]")).toBeNull();
    });
});

describe("AiDecisionTrace — copying one decision (issue #15005)", () => {
    it("copies the Playbook's reading and every move the search weighed", async () => {
        const writeText = vi.fn(() => Promise.resolve());
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        pushAiTrace(trace({ chosen: "Play Forest" }), "worker");
        pushAiTrace(trace(), "worker");
        render(<AiDecisionTrace />);
        fireEvent.click(screen.getByRole("button", { name: "Copy decision" }));
        await screen.findByRole("button", { name: "Copied" });
        vi.unstubAllGlobals();

        const text = (writeText.mock.calls as unknown as string[][])[0][0];
        expect(text).toContain("Bot decision: Cast Grizzly Bears");
        expect(text).not.toContain("Play Forest");
        const json = JSON.parse(/```json\n([\s\S]*)\n```/.exec(text)![1]);
        expect(json.trace).toEqual(getAiTraces().at(-1)!.trace);
    });
});
