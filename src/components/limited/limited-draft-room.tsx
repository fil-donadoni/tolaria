import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { Id } from "@convex/_generated/dataModel";
import { areDraftPicksLegal } from "@convex/limited/eventStatus";
import { passDirection } from "@convex/limited/draftEngine";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import {
    useLimitedEvent,
    useLimitedEventMutations,
} from "~/hooks/useLimitedEvent";
import { useViewportMode } from "~/hooks/useViewportMode";
import BugReportButton from "~/components/bug-report/bug-report-button";
import { buttonVariants } from "~/components/ui/button";
import { limitedEventName } from "~/lib/limitedEventName";
import { cn } from "~/lib/utils";
import { PanelHeader, PanelBody } from "~/components/ui/panel";
import LoadingScreen from "~/components/ui/loading-screen";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import ErrorState from "~/components/ui/error-state";
import OrientationHint from "~/components/ui/orientation-hint";
import LimitedEventPageFrame from "./limited-event-page-frame";
import LimitedDraftBar from "./limited-draft-bar";
import LimitedDraftTable from "./limited-draft-table";
import LimitedDraftPool from "./limited-draft-pool";
import LimitedTableRing from "./limited-table-ring";
import LimitedDraftIntro from "./limited-draft-intro";
import { isDraftIntroRunning } from "~/lib/limited/draftIntro";
import { PRESS_RESPONSE, RESPONSE_MOTION } from "~/lib/surface-response";

/**
 * The Draft Room (issue #2587, PRD #2405 slice 8, ADR 0101 §6) — the pick
 * screen as its own immersive route, `/limited/$eventId/draft`.
 *
 * It used to be a block INSIDE the event page, which is what issue #2515 was
 * fighting: the event's title, badges, seat list and Close Event button pushed
 * the first pack card to 86% of a landscape phone screen, and the fix there
 * was to fold the chrome away on a compact viewport. That whole mechanism is
 * superseded here — the chrome the room does not want is not collapsed, it is
 * on a different route.
 *
 * WHAT THE ROOM OWNS:
 *  - its own chrome. `SHELL_ROUTE_RULES` registers this route `ownChrome`, so
 *    the shell renders NO band at all and `LimitedDraftBar` is the only bar.
 *    That is what makes ADR 0101's "no Event back-link during a pick" true
 *    rather than aspirational: leaving is in the bar's overflow.
 *  - the layout regime. Tablet/desktop get pack | pool side by side (the Peek
 *    Panel supplies the preview rail — it is `fixed`, and `LimitedDraftTable`
 *    reserves its width). Phone portrait and phone landscape each get their
 *    own two-stop snap arrangement (issue #2588, ADR 0101 §6): the room
 *    RESOLVES which one and hands it down as a layout, and gives the phone
 *    body a fixed box instead of a scroller so a snap pane can be a definite
 *    fraction of it.
 *
 * SEALED USES THE ROOM IN REVEAL MODE (ADR 0101 §6): there is no pack and no
 * pass, so the bar drops its counters and the body is the dealt Pool with the
 * way into the builder.
 */
export default function LimitedDraftRoom({
    eventId,
}: {
    eventId: Id<"limitedEvents">;
}) {
    const navigate = useNavigate();
    const user = useCurrentUser();
    const event = useLimitedEvent(eventId);
    const viewport = useViewportMode();
    const { startDraftNow } = useLimitedEventMutations();
    const [poolVisible, setPoolVisible] = useState(true);
    const [tableOpen, setTableOpen] = useState(false);

    const viewerSeat =
        user && event
            ? event.seats.find((s) => s.userId === user._id)
            : undefined;

    // Every phase question through `eventStatus.ts` (ADR 0076), never a raw
    // `status ===`.
    const draftLive =
        event != null &&
        event.type === "draft" &&
        areDraftPicksLegal(event.status) &&
        event.draftCompletedAt === undefined;
    // Sealed uses the room in REVEAL mode (ADR 0101 §6). Same phase fact as
    // the draft's, deliberately: `draftPicksLegal` is the draft/deckbuild
    // phase, which is exactly when a Sealed seat has a pool to be shown and
    // nothing has been played yet. Once the rounds run there is nothing to
    // reveal — the event page and the builder own that.
    const revealMode =
        event != null &&
        event.type !== "draft" &&
        areDraftPicksLegal(event.status);

    // The room has nothing to show: no seat here, or the draft is over (the
    // event page's `useAutoOpenLimitedBuilder` takes that player into the
    // builder, which is where the end of a draft actually leads). `replace`
    // so a bounced visit does not leave a dead room in the history stack.
    //
    // This CANNOT ping-pong with `useDraftRoomRedirect` on the event page: it
    // fires exactly when that one does not (`draftLive` is the same
    // predicate), and that one is additionally one-shot per tab.
    const leave =
        event != null &&
        user !== undefined &&
        (viewerSeat === undefined || (!draftLive && !revealMode));
    useEffect(() => {
        if (!leave) return;
        void navigate({
            to: "/limited/$eventId",
            params: { eventId },
            replace: true,
        });
    }, [leave, eventId, navigate]);

    if (event === undefined || user === undefined) {
        return <LoadingScreen />;
    }

    if (event === null) {
        return (
            <LimitedEventPageFrame>
                <SurfaceReadyMarker />
                <PanelHeader title="Draft" />
                <PanelBody>
                    <ErrorState
                        message="This event no longer exists — it may have been cancelled."
                        action={
                            <Link
                                to="/limited"
                                className="text-link self-start text-xs"
                            >
                                <ArrowLeft
                                    aria-hidden
                                    className="inline size-3.5 align-text-bottom"
                                />{" "}
                                Back to Limited Events
                            </Link>
                        }
                    />
                    {/* No Draft Room bar here, so no overflow to host it. */}
                    {viewport !== "desktop" && (
                        <BugReportButton
                            className={buttonVariants({
                                variant: "secondary",
                                size: "icon-large",
                                className: "mt-3",
                            })}
                        />
                    )}
                </PanelBody>
            </LimitedEventPageFrame>
        );
    }

    if (leave || !viewerSeat) {
        // The effect above is already navigating away; render the loading
        // screen rather than a flash of an empty room. (`!viewerSeat` is
        // implied by `leave` — TypeScript needs it said out loud to narrow.)
        return <LoadingScreen />;
    }

    // The room's ONE viewport branch (ADR 0101 §6). Issue #2587 shipped it as
    // a binary — desktop split vs everything-else stacked — which folded the
    // two phone regimes together; issue #2588 gave each phone orientation its
    // own arrangement but, as a side effect of that split, ALSO turned the
    // non-phone arm into the horizontal split — the desktop/tablet regime had
    // always been stacked before #2587/#2646, and #2588 never intended to
    // change it. Issue #2820 restores the non-phone arm to stacked: the
    // Booster grid full width above the Pool, no narrow side pane. Both
    // tablet models fall into this arm too — `useViewportMode` folds them
    // into `"desktop"` by design (ADR 0101 §6), so no new regime is needed.
    // Resolved HERE and passed down: `LimitedDraftTable` forks on the LAYOUT
    // it is told, never on a media query of its own, so a test can drive
    // either arrangement and the room stays the single place the regime is
    // decided.
    const draftTableLayout =
        viewport === "desktop"
            ? "stacked"
            : viewport === "portrait"
              ? "phone-portrait"
              : "phone-landscape";
    const draftPhone = draftLive && viewport !== "desktop";

    const introStartsAt = isDraftIntroRunning(event)
        ? event.draftStartsAt
        : undefined;
    const round = event.draftRound ?? 0;
    const pack = viewerSeat.currentPack ?? [];
    const pool = viewerSeat.pool ?? [];

    return (
        <div className="flex flex-1 min-h-0 flex-col bg-surface-base text-text">
            <SurfaceReadyMarker />
            <LimitedDraftBar
                eventId={eventId}
                title={limitedEventName(event)}
                pack={
                    draftLive
                        ? {
                              round,
                              totalRounds: event.packSlots.length,
                              cardsLeft: pack.length,
                              picksMade: pool.length,
                              queueCount: viewerSeat.packQueueCount ?? 0,
                              direction: passDirection(round),
                          }
                        : null
                }
                poolVisible={poolVisible}
                onTogglePool={() => setPoolVisible((v) => !v)}
                onOpenTable={() => setTableOpen(true)}
            />

            {/* The body is a SCROLLER off the phone regimes and a fixed box on
                them (issue #2588). A snap pane has to be exactly its share of
                a definite height, so the surface underneath cannot also be
                free to grow — and the 12px of padding a scrolling body wants
                is 12px the two panes would be measured against. Every other
                regime keeps the scroller #2587 gave it verbatim. */}
            <div
                data-slot="draft-room-body"
                className={cn(
                    "flex min-h-0 flex-1 flex-col",
                    draftPhone ? "overflow-hidden" : "overflow-y-auto p-3"
                )}
            >
                {draftLive ? (
                    <>
                        {/* Portrait phone specifically (issue #2594): pack/pool
                            are both width-driven, and landscape gives them more
                            of it — a discoverability nudge for the layout the
                            room already renders (narrower), never a
                            broken-state warning. Mirrors the board's mount in
                            `game.route.tsx`; dropped here by the #2646 rebase
                            when that PR moved the Draft Room out of
                            `limited-event-detail.tsx` into this component.
                            Survives the #2652 phone-panes restructure: the
                            hint is `shrink-0` and sits ABOVE the `flex-1`
                            `<LimitedDraftTable>` root, so it still just eats
                            its own height out of `draft-room-body` — the
                            same reduction it always made — and the snap
                            panes' percentages (computed against their own
                            scroller box, not the viewport) are unaffected. */}
                        {viewport === "portrait" && (
                            <OrientationHint
                                surfaceId="draft-room"
                                message="Rotate for more room to see your pack and pool side by side."
                            />
                        )}
                        {introStartsAt !== undefined ? (
                            <LimitedDraftIntro
                                event={event}
                                startsAt={introStartsAt}
                                canStartNow={event.createdBy === user?._id}
                                onStartNow={() =>
                                    void startDraftNow({ eventId })
                                }
                            />
                        ) : (
                            <LimitedDraftTable
                                eventId={eventId}
                                seat={viewerSeat}
                                round={round}
                                layout={draftTableLayout}
                                showPool={poolVisible}
                            />
                        )}
                    </>
                ) : (
                    <div className="flex min-h-0 flex-1 flex-col gap-3">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="heading-panel text-base tracking-caps uppercase">
                                Your Sealed Pool ({pool.length})
                            </h2>
                            <Link
                                to="/limited/$eventId/build"
                                params={{ eventId }}
                                className={`rounded-sm px-2 py-1 text-xs tracking-caps text-accent-strong uppercase hover:text-parchment ${RESPONSE_MOTION} ${PRESS_RESPONSE}`}
                            >
                                Build your deck{" "}
                                <ArrowRight
                                    aria-hidden
                                    className="inline size-3.5 align-text-bottom"
                                />
                            </Link>
                        </div>
                        {poolVisible && (
                            <LimitedDraftPool
                                eventId={eventId}
                                pool={pool}
                                arrangement={viewerSeat.poolArrangement}
                            />
                        )}
                    </div>
                )}
            </div>

            <LimitedTableRing
                open={tableOpen}
                onOpenChange={setTableOpen}
                event={event}
                round={round}
            />
        </div>
    );
}
