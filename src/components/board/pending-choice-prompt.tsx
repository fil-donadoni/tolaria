import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { PendingChoice } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { usePromptBannerPosition } from "~/hooks/usePromptBannerPosition";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { usePendingChoicePrimaryAction } from "~/hooks/usePendingChoicePrimaryAction";
import {
    mayPayCostLabel,
    mayPayIsBeholdOnly,
    mayPayRequiredBeholdPicks,
    mayPayRequiredSacrifices,
    mayPaySacrificeThreshold,
    mayPaySacrificeSelectionPower,
    mayPayGraveyardVerb,
    mayPayHandVerb,
    mayPayRequiredDiscards,
    mayPayRequiredGraveyardReturns,
} from "~/lib/card-utils";
import { numberChoiceRange } from "@convex/gre/state";
import { formatOracleText, withSymbols } from "~/lib/oracle-text";
import {
    mayPayPermanentPickHint,
    pendingChoiceHeader,
    pendingChoiceRequiresBoardTap,
} from "~/lib/pending-choice-labels";
import {
    pendingChoiceMin,
    pendingChoiceMax,
} from "~/lib/pending-choice-confirm";
import { Panel } from "~/components/ui/panel";
import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";
import PendingChoiceOptions from "~/components/board/pending-choice-options";
import CardNameInput from "~/components/board/card-name-input";
import MiracleRevealButtons from "~/components/board/miracle-reveal-buttons";
import NumberAmountInput from "~/components/board/number-amount-input";
import CardImage from "~/components/cards/card-image";
import RandomRevealOverlay from "~/components/board/random-reveal-overlay";
import MinimizeChoiceButton, {
    MINIMIZE_BUTTON_INSET,
} from "~/components/board/minimize-choice-button";
import TriggerOrderPrompt from "~/components/board/trigger-order-prompt";
import OptionalAnswerToggles from "~/components/board/optional-answer-toggles";
import { useOptionalAnswer } from "~/hooks/useOptionalAnswer";
import TriggerModeMultiPick from "~/components/board/trigger-mode-multi-pick";

/** Banner shown at the top-center of the board while a mid-resolution
 *  player choice is active (CR 608.2). Displays the prompt and, for the
 *  chooser, the progress (selected / max) and an explicit Skip/Done button
 *  for kinds that use the client-buffered submit model (ADR 0007). For the
 *  opponent, only a static "Waiting for X" line is shown — selection
 *  progress is private until submit.
 *
 *  For `may-pay` choices, the prompt renders Pay/Skip buttons that submit
 *  through `submitMayPay`. For kinds not yet migrated to client-buffered
 *  submit (`mulligan-bottom` until slice #84 lands), the legacy per-click
 *  counter is shown without a Done button — commit is server-side at
 *  `selected.length === max`. */
export default function PendingChoicePrompt({
    choice,
    playerId,
    gameId,
}: {
    choice: PendingChoice;
    playerId: string;
    gameId: Id<"games">;
}) {
    const { allPlayers } = useGameContext();
    // Issue #1813 (review fixup #1823) — pin only when THIS choice requires a
    // board tap WHILE THE PROMPT IS OPEN: every `zone: "battlefield"` choice
    // (a may-pay sacrifice/threshold leg, `choose-aura-host`, a zone-pick from
    // the battlefield) PLUS a zone-LESS `may-pay` whose cost has a payable
    // mana leg (Echo, cumulative upkeep, "unless you pay {mana}" triggers —
    // see `pendingChoiceRequiresBoardTap`'s own docstring). Every other kind
    // (hand/library/graveyard/exile zone picks, option-pick, name-card, plain
    // yes/no, a costless or life/sacrifice/discard-only may-pay) has nothing
    // on the board to cover, so it centers like any other non-targeting
    // prompt.
    const { outerClassName, outerStyle, innerClassName, dragHandlers } =
        usePromptBannerPosition({
            pinned: pendingChoiceRequiresBoardTap(choice),
        });
    const submitMayPay = useMutation(api.game.submitMayPay);
    const submitLandEntryChoice = useMutation(api.game.submitLandEntryChoice);
    const submitDrawReplacementPay = useMutation(
        api.game.submitDrawReplacementPay
    );
    const submitMiracleReveal = useMutation(api.game.submitMiracleReveal);
    const submitReplacementOrder = useMutation(api.game.submitReplacementOrder);
    const submitMadnessDecline = useMutation(api.game.submitMadnessDecline);
    const submitReboundDecline = useMutation(api.game.submitReboundDecline);
    const announceCast = useMutation(api.game.announceCast);
    const submitNameCard = useMutation(api.game.submitNameCard);
    const submitNumberChoice = useMutation(api.game.submitNumberChoice);
    const submitResolutionChoice = useMutation(api.game.submitResolutionChoice);
    const [isBusy, setIsBusy] = useState(false);
    const bufferCtx = usePendingChoiceBuffer();
    // Issue #9863 — **Auto-answer**: the "Always yes" / "Always skip" toggles
    // and the remembered answer's auto-submit for this seat's `may-pay`.
    const optionalAnswer = useOptionalAnswer(choice, gameId, playerId);
    // Primary (affirmative) action — shared with the Space hotkey so the button
    // and the key commit through one code path. Non-null when this viewer is
    // the chooser; the Skip/No path below stays local (it's the secondary).
    const primary = usePendingChoicePrimaryAction();
    const isChooser = choice.playerId === playerId;
    const min = pendingChoiceMin(choice.count);
    const max = pendingChoiceMax(choice.count);
    const isMayPay = choice.kind === "may-pay";
    // CR 614.12 / ADR 0051 — shock-land pay-choice: same yes-no Pay/Skip UI as
    // may-pay, only the submit mutation differs (dispatched below).
    const isLandEntry = choice.kind === "land-entry-tapped";
    // CR 614 / issue #735 — Zur's Weirding pay-choice: same yes-no Pay/Skip UI
    // as may-pay, only the submit mutation differs (dispatched below).
    const isDrawReplacement = choice.kind === "draw-replacement";
    const isYesNoPay = isMayPay || isLandEntry || isDrawReplacement;
    // CR 614.12 `option-pick` and CR 603.3c `trigger-mode` (issue #2461) share
    // one surface: a row of author-labelled buttons, one of which is submitted
    // immediately. They differ in WHEN the answer applies (during resolution vs
    // as the trigger is announced), which is entirely the backend's concern —
    // the chooser sees the same thing either way.
    const isOptionPick =
        choice.kind === "option-pick" || choice.kind === "trigger-mode";
    // CR 616.1 (ADR 0190) — which replacement/prevention effect applies first:
    // the same row of labelled buttons, answered through its own mutation.
    const isReplacementOrder = choice.kind === "replacement-order";
    // CR 702.35a — reflexive Madness cast-choice: Cast (fires the ordinary
    // announceCast on the exiled card, which consumes this choice) or Decline
    // (submitMadnessDecline → graveyard). Its own two-button branch — the Cast
    // affordance is a cast, not a choice submit.
    const isMadnessCast = choice.kind === "madness-cast";
    const madnessCostSymbols =
        isMadnessCast && choice.cost
            ? formatOracleText(mayPayCostLabel(choice.cost))
            : null;
    // CR 702.88a — reflexive Rebound cast-choice: same two-button Cast/Decline
    // UI as Madness above (Cast fires the ordinary announceCast, which
    // consumes this choice; Decline routes through its own mutation — the
    // card remains exiled rather than binning to the graveyard). Rebound's
    // recast is always free, so there is no cost to display.
    const isReboundCast = choice.kind === "rebound-cast";
    const isReflexiveCastChoice = isMadnessCast || isReboundCast;
    // CR 702.94a — the miracle reveal window: Reveal / Don't reveal, through
    // its own mutation. A private choice, so only its chooser ever sees it.
    const isMiracleReveal = choice.kind === "miracle-reveal";
    // ADR 0053 pile division (`divide-piles` / `pick-pile`) is NOT handled here:
    // the chooser's surface is owned by `PileDivisionPicker` (this component
    // returns null for the chooser of those kinds, above); the non-chooser gets
    // the generic "Waiting for X" line at the bottom.
    const isNameCard = choice.kind === "name-card";
    // CR 107.1b / 107.3f (issue #1701) — a NUMERIC nomination ("pay any amount
    // of mana", "you may pay {X}"): a bounded stepper, not a yes/no. The bounds
    // come from `numberChoiceRange`, the SAME server authority
    // `applyNumberChoiceSubmit` re-validates against, read against the LIVE
    // chooser — so tapping another land while the prompt is open raises the
    // ceiling here exactly as it does server-side, and the stepper can never
    // offer an amount the submit would refuse.
    const isNumberPick = choice.kind === "number-pick";
    const numberRange = numberChoiceRange(
        choice,
        allPlayers.find((p) => p.id === choice.playerId)
    );

    // All zone-pick kinds use the client-side buffer (ADR 0007).
    const selected = bufferCtx.buffer.length;
    const remaining = Math.max(0, max - selected);

    const chooserName =
        allPlayers.find((p) => p.id === choice.playerId)?.name ?? "opponent";
    const sourceLabel = pendingChoiceHeader(choice);

    // "Pay" enables once the chooser's mana pool covers the cost (CR 118.3);
    // the chooser may activate mana abilities while the may-pay window is open
    // (CR 608.2g) and the button enables as soon as the pool can cover it. The
    // gating itself lives in usePendingChoicePrimaryAction (shared with Space).
    const canConfirm = primary?.canConfirm ?? false;
    const costSymbols =
        isYesNoPay && choice.cost
            ? formatOracleText(mayPayCostLabel(choice.cost))
            : null;

    // CR 701.21a / 400.7 — a may-pay PERMANENT leg with a real choice sets
    // `zone: "battlefield"`; the chooser clicks the permanent(s) to sacrifice
    // (or, for a `"return"` leg, to bounce — ADR 0079) before Pay enables.
    // Show the pick progress; the verb comes from `choice.permanentAction`.
    const sacrificePickCount =
        isMayPay && choice.zone === "battlefield"
            ? mayPayRequiredSacrifices(choice.cost)
            : 0;
    const needsSacrificePick = sacrificePickCount > 0;
    // CR 118 threshold mode (Phyrexian Dreadnought): no fixed count — the pick
    // is complete once the selected permanents' summed power reaches the
    // threshold. Show power progress instead of a count.
    const sacrificeThreshold =
        isMayPay && choice.zone === "battlefield"
            ? mayPaySacrificeThreshold(choice.cost)
            : undefined;
    const chooser = allPlayers.find((p) => p.id === choice.playerId);
    const selectedSacrificePower =
        sacrificeThreshold !== undefined
            ? mayPaySacrificeSelectionPower(
                  bufferCtx.buffer,
                  chooser?.battlefield ?? []
              )
            : 0;

    // CR 701.9 / 118.3 (issue #899) — a may-pay discard leg with a real card
    // choice sets `zone: "hand"`; the chooser clicks the card(s) in hand to
    // discard (routed into the shared buffer) before Pay enables. Show the
    // pick progress, mirroring the sacrifice pick above.
    const discardPickCount =
        isMayPay && choice.zone === "hand"
            ? mayPayRequiredDiscards(choice.cost)
            : 0;
    // CR 701.4a — a behold leg's hand pick also sets `zone: "hand"`: the
    // chooser clicks the card(s) to REVEAL, not to discard.
    const chooserHandCards = (
        allPlayers.find((p) => p.id === choice.playerId)?.hand ?? []
    ).filter((c): c is NonNullable<typeof c> => c !== null);
    const beholdPickCount =
        isYesNoPay && choice.zone === "hand"
            ? mayPayRequiredBeholdPicks(
                  choice.cost,
                  allPlayers.find((p) => p.id === choice.playerId)
                      ?.battlefield ?? [],
                  chooserHandCards,
                  { selfControllerId: choice.playerId }
              )
            : 0;
    const beholdOnly = mayPayIsBeholdOnly(choice.cost);
    const needsDiscardPick = discardPickCount > 0 && beholdPickCount === 0;
    // CR 118.3 / 118.12a — a may-pay graveyard leg sets `zone: "graveyard"`;
    // the chooser picks the card(s) that pay it in the graveyard picker.
    const graveyardPickCount =
        isMayPay && choice.zone === "graveyard"
            ? mayPayRequiredGraveyardReturns(choice.cost)
            : 0;

    // Done/Skip label (ADR 0007): switches to "Skip" only when min === 0 and
    // the buffer is empty.
    const submitLabel = min === 0 && selected === 0 ? "Skip" : "Done";

    // The remembered answer is on its way to the server: nothing to ask.
    if (optionalAnswer.autoAnswering) return null;

    // Random-reveal (CR 705 / ADR 0023): an engine-drawn outcome with NO
    // decision — route to the center-screen reveal overlay (coin animation,
    // auto-acknowledge on landing) instead of the buttons. Both clients render
    // it; only the chooser's client acks.
    if (choice.kind === "random-reveal") {
        return (
            <RandomRevealOverlay
                // A fresh reveal (the next of two simultaneous flip triggers)
                // restarts playback and its once-only ack.
                key={`${choice.stackItemId}:${choice.choiceId}`}
                choice={choice}
                playerId={playerId}
                gameId={gameId}
            />
        );
    }

    // divide-piles / pick-pile (Fact or Fiction, ADR 0053) own the dedicated
    // `PileDivisionPicker` (mounted by the board) for the CHOOSER — a 3-zone
    // drag stage for the divider, a face-up two-pile pick for the chooser.
    // Suppress this generic banner for the chooser so it doesn't double up; the
    // non-chooser still gets the "Waiting for X" line below.
    if (
        isChooser &&
        (choice.kind === "divide-piles" || choice.kind === "pick-pile")
    )
        return null;

    // order-top (scry / surveil / ponder), look-distribute (Impulse / Stock Up)
    // and reorder-library ("put them back in any order" — Portent, Natural
    // Selection, Drafna's Restoration) all own the same full-screen drag picker
    // (`LibraryOrderPicker`, mounted by `PlayerLibrary`), which carries the
    // prompt, the ordering and the submit. Suppress this generic banner so it
    // doesn't double up with a stale "N / max selected" counter whose buffered
    // Done would submit an empty (illegal) selection.
    if (
        choice.kind === "order-top" ||
        choice.kind === "look-distribute" ||
        choice.kind === "reorder-library"
    )
        return null;

    // graveyard-order (CR 404.3) — the chooser owns the same drag picker
    // (`GraveyardOrderPicker`, mounted by the board) with its own Done and
    // "Order randomly". The opponent falls through to "Waiting for X".
    if (choice.kind === "graveyard-order" && isChooser) return null;

    // trigger-order (CR 603.3b, ADR 0058) — the chooser owns the same full-screen
    // drag strip (order-only mode) to order their simultaneous triggers on the
    // stack. The non-chooser falls through to the generic "Waiting for X" banner.
    if (choice.kind === "trigger-order" && isChooser) {
        // Keyed by the choice: two ordering decisions back to back must not
        // share one instance's drag order and Auto-order toggle (issue #3617).
        return (
            <TriggerOrderPrompt
                key={`${choice.stackItemId}:${choice.step}:${choice.choiceId}`}
                choice={choice}
                gameId={gameId}
            />
        );
    }

    // Brainstorm's putBack pick (`choose-hand-card` + `putOnTop`) — the chooser
    // orders cards from their OWN hand onto the library top via the full-screen
    // `PutBackPicker` (mounted by the board). Suppress the generic banner + the
    // in-hand toggle so they don't double up with the ordered drag surface.
    if (choice.kind === "choose-hand-card" && choice.putOnTop) return null;

    // A hand-zone pick from ANOTHER player's hand (Thoughtseize / Duress /
    // Hymn to Tourach's `choose-hand-card`; Mind Warp / Leshrac's Sigil's
    // `discard-hand` — the caster picks which of the TARGET's cards get
    // discarded) owns its own modal picker (`HandCardPick`, mounted by the
    // board), which reuses the search-library surface + a reachable Done.
    // Suppress this generic banner so it doesn't double up with a
    // "0 / max selected" counter over cards the viewer can't reach here (the
    // opponent's hand is not clickable in-place). Gated on "chooser ≠ zone
    // owner", NOT `kind` (issue #1698 / #1719 review finding 1 — a `kind`-only
    // check missed `discard-hand`, leaving both the modal AND this banner
    // unreachable for Mind Warp/Leshrac's Sigil). `reveal-hand` is excluded —
    // its own dedicated suppression is below. Own-hand picks keep the banner
    // + in-hand toggle.
    if (
        choice.kind !== "reveal-hand" &&
        choice.zone === "hand" &&
        !!choice.zoneOwnerId &&
        choice.zoneOwnerId !== playerId
    ) {
        return null;
    }

    // A `reveal-hand` look (CR 401.4 / 400.2 — Gitaxian Probe / Glasses of
    // Urza) for the CHOOSER owns its own modal picker (`RevealHandView`, mounted
    // by the board), which shows the target's hand face-up as a CardsPile grid +
    // a Done ack. Suppress this generic "Reveal" banner so it doesn't double up
    // with the pile modal. The non-chooser falls through to the "Waiting for X"
    // line below.
    if (isChooser && choice.kind === "reveal-hand") return null;

    // A Wish pick (CR 400.11b) for the CHOOSER owns its modal picker
    // (`OutsideGameCardPick`, mounted by the board) with its own Done/Skip —
    // the cards are outside the game, so nothing on the board is clickable.
    if (isChooser && choice.kind === "choose-outside-game-card") return null;

    return (
        <div className={outerClassName} style={outerStyle}>
            {/* Drag chrome stays on a plain wrapper — Panel forwards no
                handlers, so the frame lives inside it. `pointer-events-none`
                / `pointer-events-auto` now come from the hook itself (issue
                #1762 review) — every banner gets the gutter-tap fix for
                free instead of re-declaring it per file. */}
            <div
                {...dragHandlers}
                className={`cursor-move select-none ${innerClassName}`.trim()}
            >
                <Panel
                    density="compact"
                    className="flex max-h-[90vh] flex-col items-center gap-2 overflow-y-auto px-5 py-3"
                >
                    {isChooser ? (
                        <>
                            {/* {@link MINIMIZE_BUTTON_INSET} (`top-2.5
                                right-2.5`, 10px) — not `top-1.5 right-1.5`
                                (6px, #1770 review): the button's own
                                `before:-inset-2.5` pseudo-hit overhangs 10px,
                                and this Panel is `overflow-y-auto` — a 6px
                                inset clipped 4px of the hit box, shrinking the
                                delivered target to ~40px. The inset must be
                                >= the overhang for the full 44px target to
                                survive the clip. */}
                            <MinimizeChoiceButton
                                className={`absolute ${MINIMIZE_BUTTON_INSET}`}
                            />
                            <div className="flex flex-col items-center text-center gap-1">
                                {/* v4 (ADR 0103 §4, issue #2730): source
                                    label off Beleren onto the chrome display
                                    face — Beleren is confined to the card
                                    domain, and this prompt's title is chrome,
                                    not a card face. */}
                                <p className="text-display text-sm text-text">
                                    {sourceLabel}
                                </p>
                                <div className="panel-rule h-px w-full" />
                                {choice.subjectCardId && (
                                    // The card the choice is ABOUT, ABOVE the
                                    // question (issue #3413) — a prompt that
                                    // says "the card" and shows nothing is
                                    // asking about something the player cannot
                                    // see. Reading order is title → card →
                                    // question, so the question lands with its
                                    // subject already on screen; below the
                                    // question the image read as an
                                    // afterthought and, on a phone viewport,
                                    // sat under the fold with the buttons.
                                    //
                                    // CR 303.4f / 406.3 — the server decides
                                    // WHETHER there is anything to show here
                                    // (`getPublicCardIdentity`): a subject held
                                    // off every zone (a `choose-aura-host`
                                    // Aura) pins its id, a face-down one never
                                    // does. This renders whatever it is given.
                                    <div className="w-28 shrink-0">
                                        <CardImage
                                            card={{ id: choice.subjectCardId }}
                                            sizes="112px"
                                            includeThumb={false}
                                        />
                                    </div>
                                )}
                                <p className="text-text-muted text-xs">
                                    {formatOracleText(choice.prompt)}
                                </p>
                            </div>
                            {isMiracleReveal ? (
                                <MiracleRevealButtons
                                    disabled={isBusy}
                                    onAnswer={async (reveal) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitMiracleReveal({
                                                gameId,
                                                playerId,
                                                reveal,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : isReflexiveCastChoice ? (
                                <div className="flex gap-2 mt-1">
                                    <Button
                                        type="button"
                                        variant="primary"
                                        size="sm"
                                        disabled={isBusy}
                                        onClick={async () => {
                                            if (
                                                isBusy ||
                                                !choice.cardInstanceId
                                            )
                                                return;
                                            setIsBusy(true);
                                            try {
                                                // CR 702.35a / 702.88a — accept:
                                                // cast the exiled card via the
                                                // ordinary cast path (consumes
                                                // this choice server-side, then
                                                // runs targets/mana — Rebound's
                                                // recast pays no mana).
                                                await announceCast({
                                                    gameId,
                                                    playerId,
                                                    cardInstanceId:
                                                        choice.cardInstanceId,
                                                });
                                            } finally {
                                                setIsBusy(false);
                                            }
                                        }}
                                    >
                                        <span>Cast</span>
                                        {madnessCostSymbols && (
                                            <span className="inline-flex items-center">
                                                {madnessCostSymbols}
                                            </span>
                                        )}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={isBusy}
                                        onClick={async () => {
                                            if (isBusy) return;
                                            setIsBusy(true);
                                            try {
                                                if (isReboundCast) {
                                                    // CR 702.88c — decline:
                                                    // the card remains exiled
                                                    // (no zone change).
                                                    await submitReboundDecline({
                                                        gameId,
                                                        playerId,
                                                    });
                                                } else {
                                                    // CR 702.35a — decline:
                                                    // send the card to the
                                                    // graveyard.
                                                    await submitMadnessDecline({
                                                        gameId,
                                                        playerId,
                                                    });
                                                }
                                            } finally {
                                                setIsBusy(false);
                                            }
                                        }}
                                    >
                                        Decline
                                    </Button>
                                </div>
                            ) : choice.kind === "trigger-mode" && max > 1 ? (
                                <TriggerModeMultiPick
                                    key={choice.choiceId}
                                    choice={choice}
                                    disabled={isBusy}
                                    onConfirm={async (ids) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitResolutionChoice({
                                                gameId,
                                                playerId,
                                                stackItemId: choice.stackItemId,
                                                step: choice.step,
                                                choiceId: choice.choiceId,
                                                cardInstanceIds: ids,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : isOptionPick ? (
                                <PendingChoiceOptions
                                    options={choice.options ?? []}
                                    disabled={isBusy}
                                    onPick={async (id) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            // Single-select: submit the chosen
                                            // option id directly (one id), bypassing
                                            // the multi-pick buffer — no stale
                                            // closure on the buffer contents.
                                            await submitResolutionChoice({
                                                gameId,
                                                playerId,
                                                stackItemId: choice.stackItemId,
                                                step: choice.step,
                                                choiceId: choice.choiceId,
                                                cardInstanceIds: [id],
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : isReplacementOrder ? (
                                <PendingChoiceOptions
                                    options={choice.options ?? []}
                                    disabled={isBusy}
                                    onPick={async (id) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitReplacementOrder({
                                                gameId,
                                                playerId,
                                                optionId: id,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : choice.assistPayment?.stage === "mana" ? (
                                // CR 702.132a — this step has no amount, only
                                // the end of the assistant's mana abilities.
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={async () => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitNumberChoice({
                                                gameId,
                                                playerId,
                                                amount: 0,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                >
                                    Continue
                                </Button>
                            ) : isNumberPick ? (
                                <NumberAmountInput
                                    min={numberRange.min}
                                    max={numberRange.max}
                                    paysMana={choice.paysMana === true}
                                    disabled={isBusy}
                                    onSubmit={async (amount) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitNumberChoice({
                                                gameId,
                                                playerId,
                                                amount,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : isNameCard ? (
                                <CardNameInput
                                    disabled={isBusy}
                                    onSubmit={async (cardName) => {
                                        if (isBusy) return;
                                        setIsBusy(true);
                                        try {
                                            await submitNameCard({
                                                gameId,
                                                playerId,
                                                cardName,
                                            });
                                        } finally {
                                            setIsBusy(false);
                                        }
                                    }}
                                />
                            ) : isYesNoPay ? (
                                <>
                                    {needsSacrificePick && (
                                        <p className="text-text-disabled text-xs">
                                            {mayPayPermanentPickHint(
                                                choice,
                                                selected,
                                                sacrificePickCount
                                            )}
                                        </p>
                                    )}
                                    {sacrificeThreshold !== undefined && (
                                        <p className="text-text-disabled text-xs">
                                            {selectedSacrificePower} /{" "}
                                            {sacrificeThreshold} power selected
                                            — click creatures to sacrifice
                                        </p>
                                    )}
                                    {needsDiscardPick && (
                                        <p className="text-text-disabled text-xs">
                                            {selected} / {discardPickCount}{" "}
                                            selected — click a card in hand to{" "}
                                            {mayPayHandVerb(choice.cost)}
                                        </p>
                                    )}
                                    {beholdPickCount > 0 && (
                                        <p className="text-text-disabled text-xs">
                                            {selected} / {beholdPickCount}{" "}
                                            selected — click a card in hand to
                                            reveal
                                        </p>
                                    )}
                                    {graveyardPickCount > 0 && (
                                        <p className="text-text-disabled text-xs">
                                            {selected} / {graveyardPickCount}{" "}
                                            selected — choose a card in your
                                            graveyard to{" "}
                                            {mayPayGraveyardVerb(choice.cost)}
                                        </p>
                                    )}
                                    <div className="flex gap-2 mt-1">
                                        <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            disabled={
                                                !canConfirm ||
                                                optionalAnswer.answering !==
                                                    null
                                            }
                                            onClick={() => primary?.confirm()}
                                            aria-keyshortcuts={ariaKeyShortcuts(
                                                HOTKEYS.passPriority
                                            )}
                                        >
                                            {choice.cost && beholdOnly ? (
                                                <span>
                                                    {mayPayCostLabel(
                                                        choice.cost
                                                    ).replace(/^./, (c) =>
                                                        c.toUpperCase()
                                                    )}
                                                </span>
                                            ) : choice.cost ? (
                                                <>
                                                    <span>Pay</span>
                                                    <span className="inline-flex items-center">
                                                        {costSymbols}
                                                    </span>
                                                </>
                                            ) : (
                                                "Yes"
                                            )}
                                            <Keycap
                                                hotkey={HOTKEYS.passPriority}
                                                className="hidden md:inline-flex"
                                            />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={
                                                isBusy ||
                                                optionalAnswer.answering !==
                                                    null
                                            }
                                            onClick={async () => {
                                                if (isBusy) return;
                                                setIsBusy(true);
                                                try {
                                                    // CR 614.12 / ADR 0051 / #735 —
                                                    // decline routes to the kind's own
                                                    // mutation.
                                                    if (isLandEntry) {
                                                        await submitLandEntryChoice(
                                                            {
                                                                gameId,
                                                                playerId,
                                                                accept: false,
                                                            }
                                                        );
                                                    } else if (
                                                        isDrawReplacement
                                                    ) {
                                                        await submitDrawReplacementPay(
                                                            {
                                                                gameId,
                                                                playerId,
                                                                accept: false,
                                                            }
                                                        );
                                                    } else {
                                                        await submitMayPay({
                                                            gameId,
                                                            playerId,
                                                            accept: false,
                                                        });
                                                    }
                                                } finally {
                                                    setIsBusy(false);
                                                }
                                            }}
                                        >
                                            {choice.cost ? "Skip" : "No"}
                                        </Button>
                                    </div>
                                    {isMayPay && (
                                        <OptionalAnswerToggles
                                            control={optionalAnswer}
                                        />
                                    )}
                                </>
                            ) : (
                                <>
                                    <p className="text-text-disabled text-xs">
                                        {selected} / {max} selected
                                        {min < max && remaining > 0
                                            ? ` — click ${remaining === 1 ? "one more" : `up to ${remaining} more`}`
                                            : ""}
                                    </p>
                                    <Button
                                        type="button"
                                        variant="primary"
                                        size="sm"
                                        disabled={!canConfirm}
                                        className="mt-1"
                                        onClick={() => primary?.confirm()}
                                        aria-keyshortcuts={ariaKeyShortcuts(
                                            HOTKEYS.passPriority
                                        )}
                                    >
                                        {submitLabel}
                                        <Keycap
                                            hotkey={HOTKEYS.passPriority}
                                            className="hidden md:inline-flex"
                                        />
                                    </Button>
                                </>
                            )}
                        </>
                    ) : (
                        <p className="text-text-muted text-xs text-center">
                            Waiting for{" "}
                            <span className="text-display text-text">
                                {chooserName}
                            </span>{" "}
                            — {withSymbols(choice.prompt)}
                        </p>
                    )}
                </Panel>
            </div>
        </div>
    );
}
