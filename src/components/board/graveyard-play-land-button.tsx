import {
    cardHasLegalAction,
    graveyardActionSources,
} from "~/lib/card-actionable";
import type { CardInstance } from "~/types/game";
import { useHandCardCommit } from "~/hooks/useHandCardCommit";
import { V4_ZONE_CTA_HOST, V4_ZONE_CTA_HOSTED } from "~/lib/board-chrome-v4";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Play-lands-from-graveyard affordance (CR 305.1-analog — an unconditional,
 *  player-wide permission granted by a battlefield source while it remains in
 *  play, e.g. Icetill Explorer, issue #1190). Rendered over a LAND card in the
 *  viewer's own graveyard that the projection tagged with `legalActions`
 *  (`canPlayLandsFromGraveyard`, re-derived live from the battlefield every
 *  projection — the affordance disappears the instant the granting source
 *  leaves play). Routes through the SAME commit pipeline as a hand-land play
 *  ({@link useHandCardCommit}): `playCard` locates the card across
 *  hand/exile/graveyard by id and, for a graveyard source, resolves it via
 *  `applyPlayLandFromGraveyard` (moves graveyard → battlefield, consumes the
 *  CR 305.2 land drop). Calls `onCommitted` after dispatch so the host can
 *  close the reveal dialog. */
export default function GraveyardPlayLandButton({
    card,
    onCommitted,
}: {
    card: CardInstance;
    onCommitted?: () => void;
}) {
    const { onPlayClick } = useHandCardCommit(card);

    // CR 305.2 — the projection attaches "play" only when a land drop remains
    // at sorcery timing (mirrors the hand/exile play affordance). Gate the
    // button so an illegal play is disabled rather than dispatched and
    // rejected by `assertLegalAction`.
    const enabled = cardHasLegalAction(true, graveyardActionSources(card, 0));

    return (
        <ControlTooltip
            disabledHost={V4_ZONE_CTA_HOST}
            label={
                enabled
                    ? undefined
                    : "Can't play yet — no land drop remaining, or not your main phase."
            }
            trigger={
                <button
                    type="button"
                    disabled={!enabled}
                    onClick={() => {
                        if (!enabled) return;
                        onPlayClick();
                        onCommitted?.();
                    }}
                    className={V4_ZONE_CTA_HOSTED}
                >
                    Play
                </button>
            }
        />
    );
}
