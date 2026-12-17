import {
    cardHasLegalAction,
    libraryTopActionSources,
} from "~/lib/card-actionable";
import type { CardInstance } from "~/types/game";
import { useHandCardCommit } from "~/hooks/useHandCardCommit";
import { V4_ZONE_CTA_HOST, V4_ZONE_CTA_HOSTED } from "~/lib/board-chrome-v4";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Cast-from-top-of-library affordance (CR 601.3 — an unconditional,
 *  player-wide permission granted by a battlefield source while it remains in
 *  play, e.g. Bolas's Citadel). Rendered over the NONLAND card on top of the
 *  viewer's own library when the projection tagged it with `legalActions`
 *  (`isCastableLibraryTopSpell`, re-derived live from the battlefield every
 *  projection — the affordance disappears the instant the granting source
 *  leaves play, or a draw/shuffle moves a different card to the top).
 *
 *  Routes through the SAME commit pipeline as a hand-card cast
 *  ({@link useHandCardCommit}): `announceCast` locates the card through
 *  `locateCastSource`'s library branch and, where the permission replaces the
 *  mana cost, charges life equal to the card's mana value instead
 *  (CR 118.9-analog / 119.4). The X-cost prompt, modal mode picker and
 *  keep-priority modifier behave identically.
 *
 *  Sibling of `library-play-land-button.tsx` (the LAND half of the same Oracle
 *  sentence) and of `graveyard-flashback-button.tsx`, deliberately a separate
 *  component rather than a shared one with a prop: they live in different
 *  branches, carry different disabled-state copy, and the one-component-per-
 *  file rule makes the duplication cheaper than the indirection.
 *
 *  `onCommitted` is threaded into the hook and fires at the real dispatch
 *  point (not on click) so a deferred X / kicker cast keeps its dialog mounted
 *  through the choice sequence. */
export default function LibraryCastButton({
    card,
    onCommitted,
}: {
    card: CardInstance;
    onCommitted?: () => void;
}) {
    const {
        onCastClick,
        modePickerOverlay,
        altCostPickerOverlay,
        phyrexianPickerOverlay,
        additionalCostPickerOverlay,
        costDialogOverlay,
    } = useHandCardCommit(card, { onCommitted });

    // The projection attaches "cast" only when the cast is legal right now
    // (correct timing AND the cost — life or mana — is payable). Gate the
    // button so an illegal cast is disabled rather than dispatched and
    // rejected by `assertLegalAction`.
    const enabled = cardHasLegalAction(true, libraryTopActionSources(card));

    return (
        <>
            <ControlTooltip
                disabledHost={V4_ZONE_CTA_HOST}
                label={
                    enabled
                        ? undefined
                        : "Can't cast yet — not the right timing, or you can't pay this card's cost."
                }
                trigger={
                    <button
                        type="button"
                        disabled={!enabled}
                        onClick={(e) => {
                            if (!enabled) return;
                            onCastClick(e);
                        }}
                        className={V4_ZONE_CTA_HOSTED}
                    >
                        Cast
                    </button>
                }
            />
            {costDialogOverlay}
            {modePickerOverlay}
            {altCostPickerOverlay}
            {phyrexianPickerOverlay}
            {additionalCostPickerOverlay}
        </>
    );
}
