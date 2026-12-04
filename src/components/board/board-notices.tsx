import type { Id } from "@convex/_generated/dataModel";
import type {
    ChoiceAnnouncement,
    PileChoiceNotice,
    Player,
} from "~/types/game";
import type { MutationError } from "~/lib/mutation-error";
import type { NoticeItem } from "~/lib/notice-queue";
import {
    formatChoiceAnnouncement,
    formatPileChoiceNotice,
} from "~/lib/pile-choice-notice";
import { REVEAL_SUMMARY_MS } from "~/lib/random-reveal-summary";
import ErrorCopyButton from "./error-copy-button";
import NoticeColumn from "./notice-column";

type Dismissable<T> = { value: T | null; dismiss: () => void };

/** Feeds the board's notice sources into the one {@link NoticeColumn}
 *  (issue #11644): the mutation error is the alarm; the pile pick, the
 *  scry / surveil / named-card announcement and the coin-flip summary are
 *  news. Every news text keeps naming the public cards it concerns (the
 *  formatters carry the names). */
export default function BoardNotices({
    gameId,
    allPlayers,
    error,
    onDismissError,
    pile,
    announcement,
    revealSummary,
    keysSuppressed,
}: {
    gameId: Id<"games">;
    allPlayers: Pick<Player, "id" | "name">[];
    error: MutationError | null;
    onDismissError: () => void;
    pile: Dismissable<PileChoiceNotice>;
    announcement: Dismissable<ChoiceAnnouncement>;
    revealSummary: Dismissable<{ key: string; message: string }>;
    keysSuppressed: boolean;
}) {
    const items: NoticeItem[] = [];
    if (error) {
        items.push({
            key: `error:${error.title}`,
            kind: "alarm",
            message: error.title,
            trailing: <ErrorCopyButton error={error} gameId={gameId} />,
            onDismiss: onDismissError,
        });
    }
    if (pile.value) {
        items.push({
            key: `pile:${pile.value.key}`,
            kind: "news",
            message: formatPileChoiceNotice(pile.value, allPlayers),
            onDismiss: pile.dismiss,
        });
    }
    if (announcement.value) {
        items.push({
            key: `choice:${announcement.value.key}`,
            kind: "news",
            message: formatChoiceAnnouncement(announcement.value, allPlayers),
            onDismiss: announcement.dismiss,
        });
    }
    if (revealSummary.value) {
        items.push({
            key: `summary:${revealSummary.value.key}`,
            kind: "news",
            message: revealSummary.value.message,
            durationMs: REVEAL_SUMMARY_MS,
            onDismiss: revealSummary.dismiss,
        });
    }
    return <NoticeColumn items={items} keysSuppressed={keysSuppressed} />;
}
