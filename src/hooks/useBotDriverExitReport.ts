// The vs-AI driver telling the server the player is no longer at the board
// while the Bot is owed (`botLiveness.reportDriverExit`,
// `convex/botDriverExitStore.ts`). The server deadline advances that window
// either way; told the player was gone at that exact state version, it files
// no Bot fault — a page nobody is looking at is not a driver that died on a
// live board.
//
// Three ways the player goes, one report each, at most once per version:
//
// - the hook's cleanup — navigation away, or a swap to another game on the
//   same driver instance;
// - `pagehide` — the tab closed (no React cleanup runs then);
// - `visibilitychange` → `hidden` — the tab switched away or the window
//   minimised. A hidden page is throttled or frozen by the browser and
//   suspended by a phone OS (an iOS app switch fires `visibilitychange`,
//   never `pagehide`), so its driver may miss the deadline without any fault.
//   While the page STAYS hidden, every new owed version is reported too.
//
// A hidden driver that still acts moves the game past the reported version,
// and an exit at an older version says nothing to the deadline — except the
// one its own move saves: a report made with the Bot's move on that version
// under way (consulting or submitted) carries `botMoved`, since the page can
// be suspended before the version that move saves ever arrives (the flag
// rides the next render: a hidden page suspended between a move's start and
// its settle keeps the unflagged report). The player's OWN move is the same
// case from the other side (issue #13191): a page that goes away while the
// player is owed reports nothing, unless its own request is still in flight —
// a pass ending their turn, say, whose version, with the Bot owed, the page
// never renders. Then it reports the version it renders, flagged the same way
// (the wire field keeps its name `botMoved`: "a move from this page on that
// version was under way"). In flight = the Convex client holds a request it
// has not seen land (`hasInflightRequests`), which may be another of the
// page's own requests rather than the move: that costs at most the same lost
// report on the next version. Known limits:
// a player who comes back to the SAME version and finds the driver dead gets
// the advance unreported; and with the same game open in two tabs, the hidden
// one reports every owed version, so a driver dying in the VISIBLE tab is
// advanced unreported too. Both lose a report, never a move.

import { useEffect, useRef } from "react";
import { useConvex, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

type ReportExit = (args: {
    gameId: Id<"games">;
    seq: number;
    botMoved?: true;
}) => Promise<unknown>;

/** Whether the driver's move for the Bot on version `seq` is under way —
 *  consulting or submitted. */
export type BotMovedOn = (seq: number) => boolean;

/** The version the page renders, and whether the Bot is owed on it. */
export type RenderedVersion = { seq: number; botOwed: boolean } | null;

type Exit = { seq: number; botMoved: boolean };

type Reported = { gameId: string; seq: number; botMoved: boolean } | null;

function pageHidden(): boolean {
    return (
        typeof document !== "undefined" && document.visibilityState === "hidden"
    );
}

/** The exit a page leaving `version` owes, or `null`: the Bot owed there,
 *  flagged when the driver's move on it is under way; or the player owed
 *  there with a request of the page's own in flight — the move that saves the
 *  next version (issue #13191). */
export function exitOwed(
    version: RenderedVersion,
    botMovedOn: BotMovedOn,
    requestInFlight: () => boolean
): Exit | null {
    if (version === null) return null;
    const { seq, botOwed } = version;
    if (botOwed) return { seq, botMoved: botMovedOn(seq) };
    return requestInFlight() ? { seq, botMoved: true } : null;
}

/** Send one exit report unless this game's version was already reported
 *  as it stands — a version reported before the driver moved on it is sent
 *  once more with `botMoved`. Fire-and-forget: a rejection or a throw is
 *  swallowed. */
function sendExit(
    report: ReportExit,
    dedupe: { reported: Reported },
    gameId: Id<"games">,
    exit: Exit | null
): void {
    if (exit === null) return;
    const { seq, botMoved } = exit;
    const last = dedupe.reported;
    if (
        last &&
        last.gameId === gameId &&
        last.seq === seq &&
        last.botMoved === botMoved
    ) {
        return;
    }
    dedupe.reported = { gameId, seq, botMoved };
    try {
        void report({ gameId, seq, ...(botMoved ? { botMoved } : {}) }).catch(
            () => {}
        );
    } catch {
        // A lost exit costs one noisy report, never a move.
    }
}

type InFlightReader = {
    connectionState?: () => { hasInflightRequests: boolean };
};

/** What a send reads at send time, held in refs: every path fires from an
 *  event or a cleanup that outlives the render it was bound in. */
type ExitRefs = {
    report: ReportExit;
    version: RenderedVersion;
    botMovedOn: BotMovedOn;
    convex: InFlightReader;
    /** The version last reported, per game: the dedupe for every path. */
    reported: Reported;
};

/** The exit the page owes now, sent through the dedupe. */
function sendOwedExit(refs: { current: ExitRefs }, gameId: Id<"games">): void {
    const r = refs.current;
    sendExit(
        r.report,
        r,
        gameId,
        exitOwed(r.version, r.botMovedOn, () => requestInFlight(r.convex))
    );
}

/** Report, at most once per state version, that the player left the board
 *  while the Bot was owed on the rendered `version` (`null`: no tick yet), or
 *  while the player's own move from it was in flight. `botMovedOn` and the
 *  in-flight read happen at send time. */
export function useBotDriverExitReport(
    gameId: Id<"games">,
    botId: string | null,
    version: RenderedVersion,
    botMovedOn: BotMovedOn
): void {
    const reportDriverExit = useMutation(api.botLiveness.reportDriverExit);
    const convex = useConvex();
    const refs = useRef<ExitRefs>({
        report: reportDriverExit,
        version: null,
        botMovedOn,
        convex,
        reported: null,
    });

    useEffect(() => {
        refs.current.report = reportDriverExit;
        refs.current.botMovedOn = botMovedOn;
        refs.current.convex = convex;
        refs.current.version = botId ? version : null;
        // Still hidden, and a NEW version owes an exit: the player is still
        // away from it.
        if (pageHidden()) sendOwedExit(refs, gameId);
    });

    useEffect(() => {
        if (!botId) return;
        const send = () => sendOwedExit(refs, gameId);
        const onVisibility = () => {
            if (pageHidden()) send();
        };
        window.addEventListener("pagehide", send);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("pagehide", send);
            document.removeEventListener("visibilitychange", onVisibility);
            send();
            refs.current.version = null;
        };
    }, [gameId, botId]);
}

/** Whether the Convex client holds a request it has not yet seen land. */
function requestInFlight(convex: InFlightReader): boolean {
    try {
        return convex.connectionState?.().hasInflightRequests === true;
    } catch {
        return false;
    }
}
