// Verdict Proposal capture for a vs-Bot or a solo game (issue #3984, issue
// #10088, GLOSSARY.md § Verdict Proposal): record the HUMAN seat's decisions
// during play — both seats in solo, where one person plays both — and judge
// them, as the game goes and for the sample's residue once it is over. The
// player's Plan statements and comments ride with the capture
// (`human-decision-capture.ts`).
//
// DURING PLAY each window the engine says the human owes (the tick's
// `owedPlayerIds`, ADR 0047) and that is a fresh decision
// (`isHumanDecisionStart`, the Bot's own gate) is captured as the seat's OWN
// projection plus its OWN decklist; every mutation the seat then submits is
// recorded against it through a read-only tap on the Convex client. Each
// decision that closes is judged in the Bot's idle time, on Workers of the
// judge's own primed with the game's Manifest, and its answer is kept
// (`verdict-judge-session.ts`) — never while the Bot searches.
//
// AT GAME END the game-end module is loaded (a lazy chunk — the sample never
// weighs on the board's bundle), the sample is drawn as ever, the answers
// found during play are taken as they are, and only the residue is asked of
// the judge, at once, at the same fixed budget and seed. The list lands in
// `verdict-proposal-store.ts` for the panel (issue #3986); the server keeps
// no proposal. Leaving the game stops the judge and drops the residue.
//
// A DESIGNATED PLAYER (ADR 0187 Decision 5, Amendment II) is captured the
// same way, judge or no judge: every decision that closes — not the sample —
// is lowered and sent to the Playbook intake in the Bot's idle time
// (`designated-decision-forward.ts`). The judge and the game-end list stay a
// tester's; the forward stays a designated vs-Bot player's.
//
// A RELOAD costs nothing: the capture, the in-play answers and the list are
// kept in client storage, so a remount of the same game resumes the capture
// (re-queueing the decisions still unanswered), and a mount with the game
// already over offers the stored list — or builds it from the stored
// decisions and answers — without depending on the tab never reloading.

import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import { useEffect, useMemo, useRef } from "react";
import { useConvex } from "convex/react";
import { api } from "@convex/_generated/api";
import { publicStateArgs } from "~/lib/public-state-args";
import type { Id } from "@convex/_generated/dataModel";
import type { DefinitionManifestEntry } from "@convex/definitionManifestEntry";
import { useResilientQuery } from "./useResilientQuery";
import { tapClientMutations } from "~/lib/ai/mutation-tap";
import {
    capturingGame,
    clearHumanCapture,
    closeHumanDecision,
    heldHumanDecisions,
    humanCaptureReady,
    humanPlans,
    isSeatOwnView,
    onEveryHumanDecisionClosed,
    onHumanDecisionClosed,
    recordHumanCall,
    startHumanCapture,
    takeHumanDecisions,
} from "~/lib/ai/human-decision-capture";
import { observeHumanWindow } from "~/lib/ai/human-decision-start";
import {
    clearVerdictJudging,
    clearVerdictProposals,
    loadVerdictProposals,
    setVerdictJudging,
    setVerdictProposals,
} from "~/lib/ai/verdict-proposal-store";
import { VERDICT_PROPOSAL_CONFIG } from "~/lib/ai/verdict-proposal-config";
import {
    proposalCountsReport,
    reportDesignatedDrop,
    reportNoDecisionCaptured,
    reportProposalCounts,
    reportSampleFailed,
} from "~/lib/ai/verdict-proposal-telemetry";
import {
    openVerdictJudgeSession,
    type VerdictJudgeSession,
} from "~/lib/ai/verdict-judge-session";
import { isBrainBusy, onBrainBusyChange } from "~/lib/ai/brain-client";
import { seatKnowledge } from "~/lib/ai/seat-knowledge";
import { openDesignatedForwarder } from "~/lib/ai/designated-decision-forward";
import { verdictFunnelEnabled } from "~/lib/ai/verdict-funnel-flag";

/** The seat's decklist as definition ids (issue #5617) — the driver's read.
 *  The judge searches it as the seat's own deck knowledge. */
function useSeatDeckIds(
    gameId: Id<"games">,
    seatId: string | null
): readonly string[] | undefined {
    const knowledge = useResilientQuery(
        api.gameReads.getSeatDeckKnowledge,
        seatId ? { gameId, playerId: seatId } : "skip"
    ).data;
    const legacyDeck = useResilientQuery(
        api.gameReads.getSeatDeck,
        seatId && knowledge === null ? { gameId, playerId: seatId } : "skip"
    ).data;
    return useMemo(
        () => seatKnowledge(knowledge, legacyDeck),
        [knowledge, legacyDeck]
    )?.cardIds;
}

/** The seat's Definition Manifest, as `useVsAiDriver` reads the Bot's: both
 *  maindecks, both companions, the seat's sideboard. The same subscription
 *  the board's gate holds (`definition-manifest-gate.tsx`). */
function useSeatManifest(
    gameId: Id<"games">,
    seatId: string | null
): readonly DefinitionManifestEntry[] | undefined {
    return useResilientQuery(
        api.gameReads.getDefinitionManifest,
        seatId ? { gameId, playerId: seatId } : "skip"
    ).data?.entries;
}

/** The Manifests the judge is primed with — held across renders by the
 *  hook, read when a session opens. */
type JudgeHost = {
    manifests: readonly (readonly DefinitionManifestEntry[])[];
};

/** The tab's one judge session, like its one capture: a remount of the same
 *  game resumes it, a capture for another game replaces it. */
let liveSession: VerdictJudgeSession | null = null;

/** The Bot's "searching" signal: the in-play judge waits for it to drop. */
const BOT_BUSY = { isBusy: isBrainBusy, onChange: onBrainBusyChange };

/** `gameId`'s judge session: the live one, or a fresh one primed with the
 *  Manifests already read — another game's is closed first. */
function judgeSessionFor(host: JudgeHost, gameId: string): VerdictJudgeSession {
    if (liveSession?.gameId === gameId) return liveSession;
    liveSession?.close();
    const session = openVerdictJudgeSession(
        gameId,
        {
            iterations: VERDICT_PROPOSAL_CONFIG.iterations,
            seed: VERDICT_PROPOSAL_CONFIG.seed,
        },
        BOT_BUSY
    );
    for (const entries of host.manifests) session.prime(entries);
    liveSession = session;
    return session;
}

/** Close `session` and forget it, if it is still the live one. */
function releaseSession(session: VerdictJudgeSession): void {
    session.close();
    if (liveSession === session) liveSession = null;
}

/** Stop `gameId`'s judge once the game is really left: an effect that only
 *  re-runs, or a remount, resumes the same capture within the task. */
function closeJudgeIfLeft(gameId: string): void {
    queueMicrotask(() => {
        if (capturingGame() !== gameId && liveSession?.gameId === gameId) {
            releaseSession(liveSession);
        }
    });
}

export function useVerdictProposalCapture(
    gameId: Id<"games">,
    /** The seats whose decisions are captured: a vs-Bot game's human seat,
     *  or a solo game's two seats (at most two). Empty = no capture. */
    seatIds: readonly string[],
    /** Whether the viewer may give a Verdict (issue #10229): the capture and
     *  the game-end judge run for testers and admins only — the review they
     *  feed is offered to no one else, and the server refuses anyone else. */
    mayJudge: boolean,
    /** Whether the viewer is a Playbook source capturing this game (issue
     *  #11342): a designated account that accepted the notice, in a vs-Bot
     *  game. Every decision is then forwarded, judge or no judge. */
    forPlaybook = false
): void {
    const convex = useConvex();
    const [firstSeat = null, secondSeat = null] = seatIds;
    // The capture runs for either reader; the judge for a tester only.
    const active = (mayJudge || forPlaybook) && firstSeat !== null;
    const judging = mayJudge && firstSeat !== null;
    // A stable identity for the effect below: the seats, not the array.
    const seatsKey = seatIds.join("|");

    // The same tick the driver gates on — Convex shares one subscription.
    const tick = useResilientQuery(
        api.gameReads.getGameTick,
        active ? { gameId } : "skip"
    ).data;
    // The captured seat the engine waits on now — solo: whichever of the two.
    const owing =
        active && tick && !tick.gameOver
            ? ([firstSeat, secondSeat].find(
                  (seat) => seat !== null && tick.owedPlayerIds?.includes(seat)
              ) ?? null)
            : null;
    // That seat's own projection — the board holds the same subscription.
    const owingState = useResilientQuery(
        api.game.getPublicState,
        owing ? publicStateArgs(gameId, owing) : "skip"
    ).data;
    const firstDeck = useSeatDeckIds(gameId, active ? firstSeat : null);
    const secondDeck = useSeatDeckIds(gameId, active ? secondSeat : null);
    const firstManifest = useSeatManifest(gameId, judging ? firstSeat : null);
    const secondManifest = useSeatManifest(gameId, judging ? secondSeat : null);
    const gameOver = !!tick?.gameOver;
    const judgeHost = useRef<JudgeHost>({ manifests: [] });

    // Above the capture effect: a judge session opened there finds them.
    useEffect(() => {
        const manifests = [firstManifest, secondManifest].filter(
            (m) => m !== undefined
        );
        judgeHost.current.manifests = manifests;
        if (liveSession?.gameId !== gameId) return;
        for (const entries of manifests) liveSession.prime(entries);
    }, [firstManifest, secondManifest, gameId]);

    useEffect(() => {
        if (!active) return;
        startHumanCapture(gameId, seatsKey.split("|"), {
            limit: VERDICT_PROPOSAL_CONFIG.captureLimit,
            seed: VERDICT_PROPOSAL_CONFIG.seed,
        });
        const untap = tapClientMutations(convex, (call) =>
            recordHumanCall(gameId, call)
        );
        if (!judging) {
            return () => {
                untap();
                clearHumanCapture();
            };
        }
        const session = judgeSessionFor(judgeHost.current, gameId);
        // Each decision held as it closes is judged in the Bot's idle time —
        // and after a reload, those held before it that have no answer yet.
        const unlisten = onHumanDecisionClosed((closedIn, decision) => {
            if (closedIn === gameId) session.decisionClosed(decision);
        });
        void humanCaptureReady(gameId).then(() => {
            for (const decision of heldHumanDecisions(gameId)) {
                session.decisionClosed(decision);
            }
        });
        return () => {
            untap();
            unlisten();
            clearHumanCapture();
            clearVerdictProposals();
            closeJudgeIfLeft(gameId);
        };
    }, [active, judging, convex, gameId, seatsKey]);

    // A Playbook source's every decision, forwarded as it closes (issue
    // #11342). Mounted before any decision of the game can close: the
    // capture effect above only opens one when the tick arrives.
    useEffect(() => {
        if (!active || !forPlaybook) return;
        const forwarder = openDesignatedForwarder(gameId, {
            busy: BOT_BUSY,
            lower: async (closedIn, decision) => {
                const { lowerDesignatedDecision } =
                    await import("~/lib/ai/designated-decision-lowering");
                return lowerDesignatedDecision(closedIn, decision);
            },
            submit: (args) =>
                convex.mutation(api.playbookCapture.submitDecision, {
                    ...args,
                    gameId,
                }),
            onDrop: (reason, detail) =>
                reportDesignatedDrop(gameId, reason, detail),
        });
        const unlisten = onEveryHumanDecisionClosed((closedIn, decision) => {
            if (closedIn === gameId) forwarder.decisionClosed(decision);
        });
        return () => {
            unlisten();
            // Leaving the game drops what is still queued (stated in
            // `designated-decision-forward.ts`).
            forwarder.close();
        };
    }, [active, forPlaybook, convex, gameId]);

    useEffect(() => {
        if (!active || !owing || !owingState || owingState.gameOver) return;
        // Solo: right after the owed seat changes, the query may still hold
        // the other seat's view for a render — never classify on it.
        if (!isSeatOwnView(owingState, owing)) return;
        observeHumanWindow(
            gameId,
            owingState,
            owing,
            owing === firstSeat ? firstDeck : secondDeck
        );
    }, [active, gameId, owing, owingState, firstSeat, firstDeck, secondDeck]);

    useEffect(() => {
        if (!active || judging || !gameOver) return;
        // No game-end list without the judge: the last decision is closed
        // here instead of by the take, so the forward sends it too.
        void humanCaptureReady(gameId).then(() => closeHumanDecision(gameId));
    }, [active, judging, gameId, gameOver]);

    useEffect(() => {
        if (!judging || !gameOver) return;
        // No cancel-on-cleanup: under StrictMode the effect re-runs at once
        // and the re-run finds the buffer already taken. A swap is caught at
        // landing instead — a list for a game no longer captured is dropped.
        void buildProposalsAtGameEnd(judgeHost.current, gameId);
    }, [judging, gameId, gameOver]);
}

/** The game is over: offer the stored list if this game already has one (a
 *  reload after it was built — the Brain is not consulted again), else build
 *  it from the captured decisions, rehydrated first (issue #8889), taking the
 *  answers found during play and consulting the judge for the residue. */
async function buildProposalsAtGameEnd(
    host: JudgeHost,
    gameId: Id<"games">
): Promise<void> {
    const session = judgeSessionFor(host, gameId);
    // Before anything is awaited: the take below closes the last decision, and
    // nothing more is queued for play.
    session.endPlay();
    // Once the game was left — even if it was re-opened since, which builds its
    // own list — this one shows nothing and lands nowhere.
    const current = () => liveSession === session && capturingGame() === gameId;
    if (await loadVerdictProposals(gameId)) {
        if (current()) releaseSession(session);
        return;
    }
    await humanCaptureReady(gameId);
    const decisions = takeHumanDecisions(gameId);
    if (decisions.length === 0) {
        reportNoDecisionCaptured(gameId);
        return;
    }
    // The funnel measurement (ADR 0129 §8): off unless the tab opted in, and
    // then a lazy chunk beside the sample, never in its way.
    if (verdictFunnelEnabled()) {
        void import("~/lib/ai/verdict-funnel")
            .then((m) => m.reportVerdictFunnel(gameId, decisions))
            .catch((cause: unknown) => {
                console.warn("[verdict-funnel] chunk failed to load", cause);
                reportHandledError(cause, "verdict-funnel-chunk");
            });
    }
    // The answers found during play, read back after a reload.
    await session.ready;
    // Shown in the game-over dialog until the list lands (issue #10229): on a
    // slow device a silent judge reads as "no review".
    setVerdictJudging(gameId, 0, null);
    try {
        const { proposeVerdicts } = await import("~/lib/ai/verdict-proposals");
        const list = await proposeVerdicts(
            decisions,
            VERDICT_PROPOSAL_CONFIG,
            // Leaving the game (the capture is dropped on unmount) closes the
            // judge; a consult not yet asked for then is never asked.
            (source, budget, seed) =>
                current()
                    ? session.judge(source, budget, seed)
                    : Promise.resolve(null),
            (done, total) => {
                if (current()) setVerdictJudging(gameId, done, total);
            },
            // The Plans stated during play: each proposal carries the one
            // in force at its decision (issue #10088).
            humanPlans(gameId),
            session.cached
        );
        // Why a game offers no review, or a shorter one than expected — to
        // Sentry as well as the console (issue #8732).
        reportProposalCounts(
            proposalCountsReport(gameId, list, session.tally, session.timings)
        );
        if (current()) setVerdictProposals(gameId, list);
    } catch (cause: unknown) {
        // A failed sample costs only questions, but it takes the post-game
        // review with it: loud, or nobody can tell why.
        reportSampleFailed(gameId, cause);
    } finally {
        if (current()) clearVerdictJudging(gameId);
        releaseSession(session);
    }
}
