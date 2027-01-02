// "Report anomaly": reporting a bug and judging a move are the same gesture
// (issue #3405, PRD #3397 user story 34).
//
// Two halves, and both are load-bearing. The box has to be able to OPEN the
// dialog — it lives in the debug sheet and the dialog is mounted once at the
// router root, so without the hand-off there is no way to reach it from a
// decision at all. And the report has to CARRY the decision: a bug report about
// the Bot that arrives with a board snapshot and nothing about what the Bot
// weighed is the exact shape of report that could not be root-caused before
// (#2450), which is why the payload's allowlist gains a field rather than the
// reporter being asked to paste a trace by hand.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";

vi.mock("convex/react", () => ({
    useQuery: () => null,
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
    useConvex: () => ({
        connectionState: () => ({
            isWebSocketConnected: true,
            hasEverConnected: true,
            connectionCount: 1,
            connectionRetries: 0,
            hasInflightRequests: false,
        }),
    }),
}));
vi.mock("@convex/_generated/api", () => ({
    api: {
        users: { currentUser: { _name: "currentUser" } },
        verdicts: { submit: { _name: "submit" } },
        bugReports: {
            generateUploadUrl: { _name: "generateUploadUrl" },
            submitBugReport: { _name: "submitBugReport" },
        },
    },
}));

import type { CandidateTrace, DecisionTrace, EvalTerms } from "@convex/gre";
import {
    clearAiTraces,
    getAiTraces,
    pushAiTrace,
    type AiTraceSource,
} from "~/lib/ai/trace-store";
import { decisionDebugText } from "~/lib/ai/decision-copy";
import {
    collectDiagnosticPayload,
    describeDiagnosticPayload,
} from "~/components/bug-report/diagnostic-payload";
import { clearAnomalyReport } from "~/lib/ai/anomaly-report";
import { collectAiDiagnostics } from "~/lib/ai/diagnostics";
import { describeClientDiagnostics } from "~/lib/diagnostics/client-diagnostics";
import AiDecisionTrace from "../ai-decision-trace";
import BugReportHost from "~/components/bug-report/bug-report-host";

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

function candidate(label: string, visits: number): CandidateTrace {
    return {
        label,
        move: { kind: "pass" },
        visits,
        meanReward: 0.5,
        score: 0.5,
        meanMargin: -2,
        avail: visits,
        eval: {
            self: ZERO_TERMS,
            opp: ZERO_TERMS,
            margin: 0,
            danger: 0,
            total: 0,
        },
    };
}

const TRACE: DecisionTrace = {
    botId: "p1",
    chosen: "attack with Grizzly Bears",
    iterationsCompleted: 400,
    iterationsRequested: 400,
    elapsedMs: 50,
    stoppedBy: "iterations",
    mechanism: "material-tiebreak",
    candidates: [
        candidate("attack with Grizzly Bears", 300),
        candidate("pass", 100),
    ],
};

beforeEach(() => {
    cleanup();
    clearAiTraces();
    clearAnomalyReport();
});

describe("Report anomaly, from the decision box (issue #3405)", () => {
    it("attaches the decision to the diagnostics payload the report sends", () => {
        pushAiTrace(TRACE, "worker");
        render(<AiDecisionTrace />);

        // Nothing before the tester asks — a payload is an allowlist, and a
        // field that filled itself would travel on every report from anywhere.
        expect(collectAiDiagnostics()?.reportedDecision).toBeUndefined();

        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));

        const reported = collectAiDiagnostics()?.reportedDecision;
        expect(reported).toBeDefined();
        expect(reported!.chosen).toBe("attack with Grizzly Bears");
        expect(reported!.mechanism).toBe("material-tiebreak");
        expect(reported!.via).toBe("worker");
        // Every alternative it weighed, with the played one marked — the
        // question "was the search wrong or was the evaluation wrong" cannot be
        // asked without both.
        expect(reported!.candidates.map((c) => c.label)).toEqual([
            "attack with Grizzly Bears",
            "pass",
        ]);
        expect(reported!.candidates.map((c) => c.chosen)).toEqual([
            true,
            false,
        ]);
        expect(reported!.candidates[0].visits).toBe(300);
    });

    it("names the decision in the consent summary, since it is being sent", () => {
        // The gate's sentence is DERIVED from the payload (issue #3255): a
        // field that travels unnamed is a disclosure that lies by omission.
        pushAiTrace(TRACE, "worker");
        render(<AiDecisionTrace />);
        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));

        const described = describeClientDiagnostics({
            build: {} as never,
            ai: collectAiDiagnostics()!,
        });
        expect(described).toContain("the Bot decision you are reporting");
    });

    it("sends the whole log and the position the decision was taken on (issue #15034)", () => {
        const source = {
            state: { seq: 41, players: [] },
            botId: "p1",
        } as unknown as AiTraceSource;
        pushAiTrace(TRACE, "worker", source);
        render(<AiDecisionTrace />);
        expect(collectDiagnosticPayload().botDecision).toBeUndefined();

        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));

        const payload = collectDiagnosticPayload();
        const { log, seq, position } = payload.botDecision!;
        expect(log).toBe(decisionDebugText(getAiTraces()[0]));
        expect(seq).toBe(41);
        expect(JSON.parse(position!)).toEqual(source);
        expect(describeDiagnosticPayload(payload, true)).toContain(
            "the Bot's full log of that decision with everything it saw"
        );
    });

    it("opens the bug-report dialog, which is mounted in another subtree", () => {
        pushAiTrace(TRACE, "worker");
        render(
            <>
                <BugReportHost />
                <AiDecisionTrace />
            </>
        );
        expect(screen.queryByText("Report a bug")).toBe(null);

        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));

        expect(screen.getByText("Report a bug")).toBeTruthy();
    });

    it("drops the decision when nothing is left that could open a dialog", () => {
        // The dialog's owner can unmount between the ask and the open (a route
        // or auth gate re-rendering). The request is then unactionable, and a
        // decision left standing would attach itself to the next bug report,
        // filed from somewhere else entirely.
        const view = render(
            <>
                <BugReportHost />
                <AiDecisionTrace />
            </>
        );
        pushAiTrace(TRACE, "worker");
        view.rerender(
            <>
                <BugReportHost />
                <AiDecisionTrace />
            </>
        );
        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));
        expect(collectAiDiagnostics()?.reportedDecision).toBeDefined();

        view.unmount();
        expect(collectAiDiagnostics()?.reportedDecision).toBeUndefined();
    });

    it("drops the decision when the dialog is closed, so it cannot ride the next report", () => {
        pushAiTrace(TRACE, "worker");
        render(
            <>
                <BugReportHost />
                <AiDecisionTrace />
            </>
        );
        fireEvent.click(screen.getByRole("button", { name: "Report anomaly" }));
        expect(collectAiDiagnostics()?.reportedDecision).toBeDefined();

        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(collectAiDiagnostics()?.reportedDecision).toBeUndefined();
    });
});
