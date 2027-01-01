import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { getDefinition } from "@convex/cards";
import { declaresAsEntersMode } from "@convex/gre/constants";
import { maxModeCount } from "@convex/gre/modeSelection";
import { useGameContext } from "~/hooks/useGameContext";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { expectedInputAdmits } from "~/lib/expected-input";
import {
    hasPendingGameIntent,
    trackGameIntent,
} from "~/lib/pending-intent-store";
import {
    affordableAltCostsForCard,
    exileRouteChosenX,
    exileRouteLocksX,
    exileRouteRowLabel,
    libraryTopCastChoices,
    announceGraveyardPermission,
    graveyardPermissionChoiceRowLabels,
    type LibraryTopCastChoice,
    affordableKickersForCard,
    escalateModeCapForCard,
    buildTriggerStateView,
    manaCostToString,
    matchesHandCardFilter,
    payableAdditionalCostLegsForCard,
    phyrexianSplitChoices,
    type PhyrexianSplitChoice,
} from "~/lib/card-utils";
import type { CardInstance, Player } from "~/types/game";
import ModePicker from "~/components/cards/mode-picker";
import {
    modeLegalityHint,
    modePickerConstraint,
    viewerModeSelectionFacts,
} from "~/lib/mode-picker-constraint";
import {
    kickerAnnouncesX,
    kickerAnnouncesDistinctColorX,
} from "@convex/gre/kicker";
import AltCostPicker from "~/components/cards/alt-cost-picker";
import { isCastPermissionAltCostId } from "@convex/gre/castPermissions";
import { splitCastOptionsFor } from "@convex/gre/splitCast";
import type { PlayLandFace } from "@convex/gre/modalLandPlay";
import type { CardInstanceState } from "@convex/gre/state";
import PhyrexianPicker from "~/components/cards/phyrexian-picker";
import AdditionalCostPicker from "~/components/cards/additional-cost-picker";
import CastCostDialog from "~/components/cards/cast-cost-dialog";
import { kickerEffect } from "~/lib/cast-cost-line";
import type {
    AdditionalCostLeg,
    AlternativeCost,
    CardDefinition,
} from "@convex/cards/types";

type ModePickerState = {
    chosenX: number | undefined;
    kickerPayments: Record<string, number> | undefined;
    buyback: boolean | undefined;
    payFlashSurcharge: boolean | undefined;
    keepPriority: boolean | undefined;
    anchor: Element | null;
};

type AltCostPickerState = {
    chosenX: number | undefined;
    kickerPayments: Record<string, number> | undefined;
    buyback: boolean | undefined;
    payFlashSurcharge: boolean | undefined;
    keepPriority: boolean | undefined;
    anchor: Element | null;
    /** CR 107.3a / 601.2h (issue #4506) — the DISTINCT colours chosen for X
     *  on a `requiresDistinctColorX` Kicker. A board permission's alternative
     *  cost (Aluren) DOES compose with a kicked cast — any creature MV ≤ 3,
     *  Emblazoned Golem included — so unlike the mode / additional-cost-leg /
     *  Phyrexian pickers this one is reachable with a shipped card and must
     *  carry the field through to `commitAnnounceCast`. */
    chosenXColors: string[] | undefined;
    /** The alternative costs the caster can currently afford (CR 118.9) — the
     *  picker offers exactly these, plus "Pay mana cost" when
     *  {@link printedCostAvailable}. Filtered at open time so a
     *  condition-failing / unaffordable alt is never shown. */
    altCosts: AlternativeCost[];
    /** CR 601.3c / 118.9b (issue #3280) — whether paying the PRINTED mana cost
     *  is a legal announcement right now. `false` under a board permission that
     *  waives the mana cost off the caster's sorcery window (Aluren), where the
     *  free cast is mandatory; the picker then omits its "Pay mana cost" row.
     *  Read from the server-projected `printedCostCastUnavailable`, never
     *  re-derived (ADR 0074). */
    printedCostAvailable: boolean;
    /** CR 601.2b / 118.9 (issue #7525) — the server-projected
     *  `castManaCostReplacementDeclinable`: offer "pay life" AND "pay mana". */
    replacementDeclinable: boolean;
    /** CR 119.4 (issue #7570) — the printed row pays life, not mana. */
    printedPaysLife: boolean;
    /** CR 601.2b — the row wording when an exile permission decides the price. */
    printedRowLabel?: string;
    declineRowLabel?: string;
    /** CR 601.2b / 119.4 (issue #7570) — each option's payment rows. */
    altCostChoices: Record<string, LibraryTopCastChoice[]>;
};

/** CR 601.2b / 118.8 — open state for the caster-chosen ADDITIONAL-cost picker
 *  ("discard a card or pay 3 life"). Present while the caster picks a leg; the
 *  chosen id rides `announceCast`'s `additionalCostLegId`. */
type AdditionalCostPickerState = {
    chosenX: number | undefined;
    kickerPayments: Record<string, number> | undefined;
    buyback: boolean | undefined;
    payFlashSurcharge: boolean | undefined;
    keepPriority: boolean | undefined;
    anchor: Element | null;
    /** The legs the caster can currently AFFORD (CR 601.2h) — an unpayable leg
     *  is never offered, so clicking a row can't throw a hard rejection. */
    legs: AdditionalCostLeg[];
    /** CR 601.2b — set when the cast option was already picked upstream (the
     *  alternative-cost picker): the leg then completes the announcement. */
    picked?: {
        alternativeCostId: string | undefined;
        declineManaCostReplacement: true | undefined;
        /** CR 601.2b — the graveyard permission's row was picked. */
        viaGraveyardPermission: true | undefined;
        chosenXColors: string[] | undefined;
    };
};

/** CR 107.4f — open state for the Phyrexian mana-vs-life split picker. Present
 *  while the caster picks how many `{C/P}` pips to pay with life; the chosen
 *  value rides `announceCast`'s `phyrexianLifePips`. */
type PhyrexianPickerState = {
    chosenX: number | undefined;
    kickerPayments: Record<string, number> | undefined;
    buyback: boolean | undefined;
    payFlashSurcharge: boolean | undefined;
    keepPriority: boolean | undefined;
    anchor: Element | null;
    choices: PhyrexianSplitChoice[];
    /** CR 601.2b — the additional-cost leg already chosen upstream, carried so
     *  the final dispatch still sends it (the Phyrexian step is downstream of
     *  the leg picker in CR 601.2b's own announcement order). */
    additionalCostLegId: string | undefined;
};

/** Cost-choice dialog state (CR 601.2b {X} + CR 702.33 Kicker + CR 702.27 buyback
 *  ). Opened before the mode / alt-cost pickers when the card needs a
 *  numeric X and/or a kicker/buyback decision; `anchor` is captured at click
 *  time so the downstream pickers can still anchor to the card after the
 *  dialog closes. */
type CostDialogState = {
    keepPriority: boolean | undefined;
    askX: boolean;
    kickers:
        | {
              id: string;
              description: string;
              multi: boolean;
              effect?: string;
              announcesX: boolean;
              /** CR 107.3a / 601.2h (issue #4506) — this Kicker's `{X}` is
               *  "spend only colored mana on X, no more than one of each
               *  color" (Emblazoned Golem): the dialog also collects X
               *  distinct colours. */
              requiresDistinctColorX: boolean;
              /** CR 107.3 (issue #3248) — the X floor while this Kicker is
               *  paid ("X can't be 0"). */
              minX?: number;
          }[]
        | undefined;
    buyback: boolean;
    /** CR 601.3c — the rendered surcharge ("{2}") when the server says casting
     *  this card right now owes it; `undefined` at sorcery speed. */
    flashSurcharge: string | undefined;
    /** CR 601.2b / 118.4 (issue #2714) — the ceiling for a "discard X cards"
     *  additional cost: the matching cards in hand MINUS the one being cast.
     *  `undefined` for every other cast, which is how the dialog tells this
     *  cap apart from the flashback-exile one it falls back to. */
    discardXMaxX: number | undefined;
    anchor: Element | null;
};

/** CR 601.2b / 118.4 (issue #2714) — how many cards the caster could announce
 *  for a `discard: { count: "X" }` additional cost, viewed from the client:
 *  every matching card in their own hand except the one being cast (CR 601.2a
 *  — it is on the stack by the time costs are paid). `undefined` when the card
 *  has no announced-X discard leg.
 *
 *  Computed here rather than projected: the viewer's OWN hand is already fully
 *  visible in the projection (only an opponent's is nulled), and the filter
 *  match goes through `matchesHandCardFilter`, the ONE client-side wrapper over
 *  the engine's `handCardMatchesFilter` every other hand-card picker already
 *  shares (ADR 0074 — the frontend imports the pure module, never the
 *  authority). `announceCast` re-derives the same ceiling server-side and
 *  rejects anything above it, so this only ever shapes the affordance. */
function discardXCeilingFor(
    def: CardDefinition,
    cardInstance: CardInstance,
    allPlayers: Player[]
): number | undefined {
    const d = def.additionalCosts?.discard;
    if (!d || d.count !== "X") return undefined;
    const owner = allPlayers.find((p) =>
        p.hand.some((c) => c?.id === cardInstance.id)
    );
    return (owner?.hand ?? []).filter(
        (c): c is CardInstance =>
            c !== null &&
            c.id !== cardInstance.id &&
            matchesHandCardFilter(c, d.filter ?? {})
    ).length;
}

/** CR 702.180b — the `announceCast` field for a harmonize creature: present
 *  only when one was chosen, so every other cast sends the args it always did. */
function harmonizeArg(creatureId: string | undefined): {
    harmonizeCreatureId?: string;
} {
    return creatureId === undefined ? {} : { harmonizeCreatureId: creatureId };
}

/** The shared hand-card commit pipeline (PRD #249, slice #254).
 *
 * Both clicking a hand card (classic board / `selectable-card`) and dragging it
 * out of the hand past the commit threshold (spatial board / drag-to-cast)
 * dispatch the SAME GRE-boundary mutation — `playCard` for lands, `announceCast`
 * for spells — through this one hook. Extracting it guarantees drag and click
 * are provably identical: the cost-choice dialog (X — CR 601.2b — and Kicker —
 * CR 702.33), the modal mode picker (CR 700.2), the `ctrl/meta` keep-priority
 * modifier, and the debug skip-validation flag all run once here and behave the
 * same regardless of which gesture invoked them. Downstream flow (payment
 * banner, target selection) is untouched because the mutation args are
 * identical.
 *
 * Returns the two commit handlers plus overlay nodes (cost-choice dialog, mode
 * picker, alt-cost picker), which the caller renders so each anchors correctly
 * to its card. Each overlay is `null` until its step of the cast is in
 * progress.
 *
 * `opts.onCommitted` fires exactly when the cast/play is actually DISPATCHED to
 * the server — NOT when the button is clicked. This distinction matters for a
 * reveal-dialog host (graveyard Flashback / exile Cast buttons): a cast gated
 * behind a cost dialog (X — CR 601.2b, Kicker, alt-cost, Phyrexian, mode) is
 * deferred, and the dialog overlays are rendered by the SAME component that owns
 * this button. If the host closed the reveal on click, it would unmount those
 * overlays before the caster chose X — the dialog would flash and vanish with no
 * cast. Firing `onCommitted` only at the real dispatch point keeps the reveal
 * (and its overlays) mounted through the whole choice sequence. */
export function useHandCardCommit(
    cardInstance: CardInstance,
    opts?: {
        onCommitted?: () => void;
        /** CR 702.180b — the creature a harmonize cast taps, chosen before
         *  the cast pipeline starts (`GraveyardFlashbackButton`'s picker) and
         *  read at the dispatch point onto `announceCast`'s
         *  `harmonizeCreatureId`. */
        harmonizeCreatureId?: () => string | undefined;
    }
) {
    const game = useGameContext();
    const { gameId, playerId, debugAllActions, allPlayers, activePlayerId } =
        game;
    // Issue #3616 — the ONE gate every commit this hook owns passes through,
    // whichever surface opened it (click, menu row, action sheet, drag, the
    // cost dialog and every picker behind it): the viewer holds the Expected
    // Input a cast or land play declares (`priority`, ADR 0047) with no other
    // announcement in progress. Re-read on every render, so a dialog opened
    // inside the window and confirmed after the projection moved on (a
    // priority timeout, the solo seat switching) finds it shut instead of
    // dispatching into the server's "waiting for priority input from another
    // player" rejection. The server gate stays authoritative.
    const castWindowOpen =
        expectedInputAdmits(game, { playerId, expect: "priority" }) &&
        !game.pendingCast &&
        !game.pendingActivation &&
        !game.pendingTarget;
    const { reportError } = usePendingChoiceBuffer();
    const playCard = useMutation(api.game.playCard);
    const announceCast = useMutation(api.game.announceCast);

    const [modePickerState, setModePickerState] =
        useState<ModePickerState | null>(null);
    const [altCostPickerState, setAltCostPickerState] =
        useState<AltCostPickerState | null>(null);
    const [phyrexianPickerState, setPhyrexianPickerState] =
        useState<PhyrexianPickerState | null>(null);
    const [additionalCostPickerState, setAdditionalCostPickerState] =
        useState<AdditionalCostPickerState | null>(null);
    const [costDialogState, setCostDialogState] =
        useState<CostDialogState | null>(null);

    const onPlayClick = (face: PlayLandFace = "front") => {
        // A second commit fired inside the first one's round trip is always a
        // doomed dispatch (the engine is parked on the first: "Another spell is
        // already being cast" / "the game is waiting for target input"), and in
        // production the player sees it only as an opaque "Server Error". Drop
        // it here — the single dispatch point every gesture funnels through
        // (click, action sheet, tap-stage confirm, drag/swipe), so the guard
        // can't be bypassed by adding another surface.
        if (!castWindowOpen || hasPendingGameIntent()) return;
        // Route a server-side rejection to the shared error toast instead of
        // leaving it as an uncaught promise rejection in the console.
        trackGameIntent(
            Promise.resolve(
                playCard({
                    gameId,
                    playerId,
                    cardInstanceId: cardInstance.id,
                    // CR 712.9 (ADR 0122 §2) — the face chosen before the
                    // card is put onto the battlefield. Omitted for the front
                    // face so an ordinary land play sends exactly the argument
                    // set it always did; the server re-derives the legal face
                    // set and refuses anything else (`playCard`, game.ts).
                    ...(face === "front" ? {} : { face }),
                    skipValidation: debugAllActions || undefined,
                })
            )
        ).catch(reportError);
        // The play is dispatched (a land drop has no deferred cost dialog), so
        // the reveal-dialog host may close now.
        opts?.onCommitted?.();
    };

    function commitAnnounceCast(args: {
        chosenX: number | undefined;
        keepPriority: boolean | undefined;
        /** CR 700.2a (ADR 0094) — the announced mode ids, printed order. */
        chosenModeIds: string[] | undefined;
        alternativeCostId?: string | undefined;
        /** CR 601.2b / 118.9 (issue #7525) — the alt-cost picker's "Pay mana
         *  cost" row under `castManaCostReplacementDeclinable`. */
        declineManaCostReplacement?: true | undefined;
        /** CR 601.2b — the alt-cost picker's graveyard-permission row
         *  (`castPermissionChoice`); absent = `announceGraveyardPermission`. */
        viaGraveyardPermission?: true | undefined;
        kickerPayments?: Record<string, number> | undefined;
        buyback?: boolean | undefined;
        /** CR 601.3c — the caster's acknowledgement of a MANDATORY
         *  conditional-flash surcharge. The server derives and charges it
         *  either way; sending it lets `announceCast` reject a claim on a card
         *  that declares none. */
        payFlashSurcharge?: boolean | undefined;
        /** CR 107.4f — how many `{C/P}` pips the caster chose to pay with life. */
        phyrexianLifePips?: number | undefined;
        /** CR 601.2b / 118.8 — which leg of a caster-chosen ADDITIONAL cost to
         *  pay ("discard a card or pay 3 life"). Required by the server for a
         *  card declaring `additionalCosts.oneOf`, rejected for any other. */
        additionalCostLegId?: string | undefined;
        /** CR 107.3a / 601.2h (issue #4506) — the DISTINCT colours chosen for
         *  X on a `requiresDistinctColorX` Kicker (Emblazoned Golem). Forwarded
         *  by the direct dispatch path AND the alternative-cost picker (Aluren
         *  DOES compose with a kicked cast — any creature MV ≤ 3, review
         *  finding #4506). The mode / caster-chosen-additional-cost / Phyrexian
         *  pickers do NOT carry it: no shipped card combines this restriction
         *  with any of those three, so a future one that does would hit the
         *  server's own "must choose colours" rejection rather than a silently
         *  wrong cast. */
        chosenXColors?: string[] | undefined;
    }) {
        // Every pre-cast picker is DONE the moment the cast is dispatched —
        // clear them all here rather than trusting each picker to close itself.
        // The cast's next step often opens its own surface immediately (Lorehold
        // Charm's second mode announces a graveyard target, so the graveyard
        // dialog appears at once); a picker left standing behind it re-offers a
        // decision that has already been made, which reads as if the click
        // hadn't registered. One clear-all at the single dispatch point closes
        // the whole class, whichever picker opened it.
        setModePickerState(null);
        setAltCostPickerState(null);
        setPhyrexianPickerState(null);
        setAdditionalCostPickerState(null);
        setCostDialogState(null);
        // Same in-flight drop as `onPlayClick` — a double swipe / double click
        // never reaches the server twice — behind the same window gate.
        if (!castWindowOpen || hasPendingGameIntent()) return;
        trackGameIntent(
            Promise.resolve(
                announceCast({
                    gameId,
                    playerId,
                    cardInstanceId: cardInstance.id,
                    keepPriority: args.keepPriority,
                    chosenX: args.chosenX,
                    chosenModeIds: args.chosenModeIds,
                    alternativeCostId: args.alternativeCostId,
                    ...(args.declineManaCostReplacement
                        ? { declineManaCostReplacement: true }
                        : {}),
                    ...((args.viaGraveyardPermission ??
                    announceGraveyardPermission(cardInstance))
                        ? { viaGraveyardPermission: true }
                        : {}),
                    kickerPayments: args.kickerPayments,
                    buyback: args.buyback,
                    payFlashSurcharge: args.payFlashSurcharge,
                    phyrexianLifePips: args.phyrexianLifePips,
                    additionalCostLegId: args.additionalCostLegId,
                    chosenXColors: args.chosenXColors,
                    ...harmonizeArg(opts?.harmonizeCreatureId?.()),
                })
            )
        ).catch(reportError);
        // The cast is now dispatched (after any cost dialog / picker sequence),
        // so the reveal-dialog host may close. Firing here — not on click —
        // keeps the dialog overlays mounted through the whole choice sequence
        // for a deferred (X / kicker / alt-cost / Phyrexian / modal) cast.
        opts?.onCommitted?.();
    }

    // Resume the cast pipeline once the cost choices (X / kicker) are known:
    // CR 700.2 modal mode picker, then CR 118.9 alternative-cost picker, then
    // the actual `announceCast`. Factored out of `onCastClick` so the same tail
    // runs whether the choices came from the `CastCostDialog` or (for a card
    // with neither X nor kicker) directly. `anchor` is captured at click time
    // so the mode / alt-cost pickers still anchor to the card.
    function proceedAfterCost(params: {
        chosenX: number | undefined;
        kickerPayments: Record<string, number> | undefined;
        buyback: boolean | undefined;
        payFlashSurcharge: boolean | undefined;
        keepPriority: boolean | undefined;
        anchor: Element | null;
        /** CR 601.2b / 118.8 — set once the caster has picked a leg of a
         *  caster-chosen ADDITIONAL cost; the leg picker below re-enters this
         *  same tail with it filled in, so the remaining announcement steps
         *  (Phyrexian split, dispatch) run identically either way. `undefined`
         *  on the first pass — which is exactly the "not asked yet" signal the
         *  leg gate reads. */
        additionalCostLegId?: string | undefined;
        /** CR 107.3a / 601.2h (issue #4506) — see `commitAnnounceCast`'s own
         *  doc on this field: forwarded only to the direct dispatch at the
         *  bottom of this function. */
        chosenXColors?: string[] | undefined;
    }) {
        const {
            chosenX,
            kickerPayments,
            buyback,
            payFlashSurcharge,
            keepPriority,
            anchor,
            additionalCostLegId,
            chosenXColors,
        } = params;
        const def = getDefinition(cardInstance.card.id);
        // CR 700.2 — modal spell: pick a mode before announcement.
        // CR 614.12a (issue #2019) — but NOT when the card's pick is an
        // as-enters choice (Voice of All, Prismatic Ward, Quirion Elves,
        // Jihad): that choice is raised by the engine as the permanent ENTERS,
        // on every entry path, and `announceCast` rejects a `chosenModeId` sent
        // at announcement for such a card.
        if (def.modes && def.modes.length > 0 && !declaresAsEntersMode(def)) {
            setModePickerState({
                chosenX,
                kickerPayments,
                buyback,
                payFlashSurcharge,
                keepPriority,
                anchor,
            });
            return;
        }
        // CR 118.9 — a spell with alternative casting costs (Gush, Thwart,
        // Fireblast): pick between paying mana and each alternative before
        // announcement. Not composed with modal spells (none of the alt-cost
        // cards are modal). Only alternatives whose cast-availability condition
        // AND affordability currently hold are offered — a condition-failing /
        // unpayable alt (Force of Negation on your turn, Snuff Out without a
        // Swamp) would otherwise throw a hard `announceCast` rejection on click.
        // With no affordable alternative the picker is skipped and the spell is
        // cast for its normal mana cost. CR 702.74a — Evoke IS an alternative
        // cost ("casting a spell for its evoke cost follows the rules for
        // paying alternative costs"); `def.evoke` lives in its own dedicated
        // field (not `alternativeCosts[]`, see the type doc), so the gate below
        // checks it too — `affordableAltCostsForCard` (delegating to the server's
        // `affordableAlternativeCosts`) already folds `def.evoke` into its
        // result either way. CR 702.109a — Dash gets the SAME treatment via
        // `def.dash` (its own dedicated field, mirroring `evoke`); unlike
        // Evoke, Dash's alt cost still carries a real mana leg
        // (`AlternativeCost.mana`), so picking it opens the normal cast-cost
        // payment flow with a DIFFERENT `manaCost` rather than skipping
        // payment entirely — `affordableAltCostsForCard` doesn't filter on
        // that leg (mana affordability is checked downstream by the normal
        // payment machinery, same as "Pay mana cost" itself is never
        // affordability-filtered here).
        // CR 702.103a — Bestow is likewise an alternative cost ("casting a
        // spell using its bestow ability follows the rules for paying
        // alternative costs"), in its own dedicated `def.bestow` field
        // mirroring `evoke`/`dash`. Picking it here is what makes the cast an
        // AURA cast: `announceCast` derives the "enchant creature" target
        // requirement from the chosen alt-cost id, so the target prompt the
        // player sees next differs by this click. `affordableAltCostsForCard`
        // already folds `def.bestow` in — and filters it out when no creature
        // is on the battlefield to enchant (CR 601.2c).
        //
        // CR 601.2b (issue #2398 review round 1, finding 3) — "A player can't
        // apply two alternative methods of casting or two alternative costs to
        // a single spell." Casting off the top of the library under a
        // permission that REPLACES the mana cost (Bolas's Citadel) already is
        // one such method, so NO alternative cost may be announced alongside
        // it — Bestow included, since it reaches `announceCast` as an ordinary
        // `alternativeCostId`. `announceCast` fails closed on that combination,
        // but a thrown mutation reachable from a legal click is a crash, not a
        // rule: with Gush on top under a Citadel this picker rendered "Return
        // two Islands" and selecting it threw. The gate belongs where the
        // option is OFFERED; the server throw stays as defense-in-depth.
        // CR 702.37a (issue #2705) — Morph is an alternative cost too ("pay {3}
        // rather than pay its mana cost … This follows the rules for paying
        // alternative costs"), but unlike evoke/dash/bestow the COST is not a
        // field on the card: the {3} belongs to the rule, and
        // `affordableAlternativeCosts` synthesizes it from `def.morph` (the
        // printed TURN-UP cost) — which is the first sign that the card's own
        // fields were never the right question here.
        // CR 118.9 (issue #2706) — "An alternative cost is a cost listed in a
        // spell's text, OR APPLIED TO IT FROM ANOTHER EFFECT." That second
        // clause is why this gate no longer pre-screens the card's SHAPE
        // (`def.alternativeCosts` / evoke / dash / bestow / morph): a board
        // `cast-permission` static (Aluren) offers a free cast for a card that
        // declares none of those fields, so the shape test dropped exactly the
        // cards the permission exists for — the picker never opened, the click
        // paid the printed cost inside the sorcery window and hit the CR 118.9b
        // rejection outside it, with no affordance able to satisfy it.
        //
        // The gate is now the ANSWER rather than a proxy for it:
        // `affordableAltCostsForCard` delegates to `castOptionAlternativeCosts`,
        // the same union authority `getLegalActions` and `announceCast` read, so
        // "is there an option" is asked once and cannot disagree with itself.
        // The shape test was only ever an approximation of a non-empty list.
        //
        // `castManaCostReplaced` stays: CR 601.2b — a library-top cast under a
        // cost-replacing permission (Bolas's Citadel) IS an alternative method
        // of casting, and no second one may ride along.
        //
        // CR 709.3 (issue #3344) — with ONE exception, and it is not an
        // alternative cost at all: WHICH HALF of a split card is being cast.
        // "A player chooses which half of a split card they are casting before
        // putting it onto the stack", so that choice is not a second method of
        // casting the same spell — it is the only way to name a spell at all,
        // and `announceCast` refuses an announcement without it. Suppressing
        // the picker under `castManaCostReplaced` therefore left a split card
        // on top of a Bolas's Citadel library uncastable, its click a
        // guaranteed rejection. `splitCastOptionsFor` is the same instance-level
        // authority the server's own offering surfaces read (ADR 0074), and it
        // is empty for every other card, so nothing else moves.
        //
        // CR 601.3c / 118.9b (issue #3280) — the printed-cost cast is itself
        // one of the picker's OPTIONS, and it is not always legal. When a board
        // permission (Aluren) is the only thing licensing this cast right now,
        // its free cast is MANDATORY and paying the printed cost is illegal:
        // the server says so through `printedCostCastUnavailable`, projected
        // from the very predicate `announceCast` rejects on and the Bot's
        // enumerator suppresses the printed-cost move on. The client reads that
        // answer, it does not re-derive cast timing (ADR 0074).
        //
        // With the printed cost counted as an option, the rule the picker
        // follows is the same one every other picker here follows: offer only
        // what is legal, and never open for a decision that has ONE outcome. A
        // single surviving option dispatches straight through, exactly as a
        // card with no options at all casts on click today.
        const halfChoiceOwed =
            splitCastOptionsFor(cardInstance as unknown as CardInstanceState)
                .length > 0;
        // CR 601.3e (issue #7526) — off the library top each option is
        // licensed by its OWN grant: Brazen Borrower may ride Bolas's Citadel
        // while Petty Theft rides an instant-and-sorcery grant that keeps the
        // mana cost. `affordableAltCostsForCard` already drops every row the
        // replacing grant forbids (CR 601.2b), so a surviving row is a legal
        // announcement the replaced-cost flag must not hide. The Adventure
        // under the Citadel itself is one (`ridesManaCostReplacement`).
        const affordableAlts = affordableAltCostsForCard(
            cardInstance,
            playerId,
            allPlayers,
            activePlayerId,
            game.lifeLostThisTurn
        );
        const licensedLibraryAlt =
            cardInstance.zone === "library" && affordableAlts.length > 0;
        // CR 601.2b / 118.9 (issue #7525) — a second covering permission
        // keeps the mana cost (Mystic Forge beside Bolas's Citadel): the
        // caster picks life or mana, so the picker opens with both rows.
        // CR 601.2b — likewise a card in exile holding two permission routes.
        const exileRouteChoice = cardInstance.exileCastRouteChoice;
        // CR 601.2b — likewise a graveyard card that its own mechanism and a
        // charging graveyard permission both let the caster cast.
        const graveyardChoiceRows =
            graveyardPermissionChoiceRowLabels(cardInstance);
        const replacementDeclinable =
            cardInstance.castManaCostReplacementDeclinable === true ||
            exileRouteChoice?.declined !== undefined ||
            graveyardChoiceRows !== undefined;
        if (
            !cardInstance.castManaCostReplaced ||
            halfChoiceOwed ||
            licensedLibraryAlt ||
            replacementDeclinable
        ) {
            const printedCostAvailable =
                !cardInstance.printedCostCastUnavailable;
            // CR 118.9b — the printed cost is not the only row the permission
            // forbids. `announceCast` refuses EVERY `alternativeCostId` that is
            // not the permission's own, so the card's declared alternative
            // costs (evoke / dash / bestow / morph) are equally illegal here —
            // and six shipped creatures at mana value 3 or less carry one
            // (Endurance, Vibrance, Wistfulness, Ragavan, Death-Greeter's
            // Champion, Springheart Nantuko), so this is reachable in the
            // shipped pool, not a hypothetical. Filtering only the printed row
            // left Ragavan's "Dash" standing under Aluren, one click from the
            // same rejection this whole change exists to remove.
            //
            // CR 709.3 (ADR 0121) — but the filter is keyed on the PERMISSION,
            // not on the flag. `printedCostCastUnavailable` now covers a
            // second, unrelated reason: a SPLIT card has no printed cast at
            // all, and its two half options are the whole menu — filtering
            // them to "the permission's own" would leave the picker empty and
            // the card uncastable. A permission that licenses a cast is always
            // itself in `affordableAlts` (`castOptionAlternativeCosts` emits
            // it), so its presence is what distinguishes the two cases.
            //
            // A SPLIT card under a covering permission is the one card where
            // BOTH are true, and the filter stays off for it: the permission's
            // rows there are per HALF (CR 709.3, `castPermissionAltCosts` —
            // each id names the half it casts free), so the paid halves beside
            // them are the half-choice menu, not a forbidden printed cost.
            // `printedCostCastUnavailable` cannot say which half a permission
            // alone licenses; `announceCast` asks that per half (CR 709.3a).
            const permissionRestricted =
                !printedCostAvailable &&
                !halfChoiceOwed &&
                affordableAlts.some((alt) => isCastPermissionAltCostId(alt.id));
            const options = permissionRestricted
                ? affordableAlts.filter((alt) =>
                      isCastPermissionAltCostId(alt.id)
                  )
                : affordableAlts;
            const declineRow = replacementDeclinable && printedCostAvailable;
            // CR 601.2b / 119.4 (issue #7570) — off the library top one option
            // may be paid two ways, or only the way the caster's life allows.
            const altCostChoices = Object.fromEntries(
                options.map((alt) => [
                    alt.id,
                    libraryTopCastChoices(
                        cardInstance,
                        playerId,
                        allPlayers,
                        activePlayerId,
                        alt.id
                    ),
                ])
            );
            const altRows = options.flatMap((alt) =>
                altCostChoices[alt.id].map((choice) => ({ alt, choice }))
            );
            const optionCount =
                altRows.length +
                (printedCostAvailable ? 1 : 0) +
                (declineRow ? 1 : 0);
            if (!printedCostAvailable && altRows.length === 1) {
                // The permission's free cast is the only legal announcement —
                // no picker, no click on a row the mutation would refuse.
                commitAnnounceCast({
                    chosenX,
                    keepPriority,
                    chosenModeIds: undefined,
                    alternativeCostId: altRows[0].alt.id,
                    declineManaCostReplacement: altRows[0].choice.decline,
                    kickerPayments,
                    buyback,
                    payFlashSurcharge,
                    chosenXColors,
                });
                return;
            }
            if (optionCount >= 2 && (options.length > 0 || declineRow)) {
                setAltCostPickerState({
                    chosenX,
                    kickerPayments,
                    buyback,
                    payFlashSurcharge,
                    keepPriority,
                    anchor,
                    altCosts: options,
                    printedCostAvailable,
                    replacementDeclinable: declineRow,
                    printedPaysLife: cardInstance.castManaCostReplaced === true,
                    ...(exileRouteChoice
                        ? {
                              printedRowLabel: exileRouteRowLabel(
                                  exileRouteChoice,
                                  cardInstance
                              ),
                              ...(exileRouteChoice.declined
                                  ? {
                                        declineRowLabel: exileRouteRowLabel(
                                            exileRouteChoice.declined,
                                            cardInstance
                                        ),
                                    }
                                  : {}),
                          }
                        : graveyardChoiceRows
                          ? {
                                printedRowLabel: graveyardChoiceRows.own,
                                declineRowLabel: graveyardChoiceRows.permission,
                            }
                          : {}),
                    altCostChoices,
                    chosenXColors,
                });
                return;
            }
            // `optionCount === 0` falls through to the plain announcement
            // below, where the server's own CR 118.9b rejection stands as
            // defense-in-depth. It is unreachable as written — the flag is set
            // only by a covering permission that waives the mana cost, and
            // `castOptionAlternativeCosts` emits that same permission into the
            // list the client reads here, so the filter above always keeps at
            // least one row. Left as a fall-through rather than a client-side
            // refusal: inventing one would be the second copy of the timing
            // rules this field exists to avoid.
        }
        // CR 601.2b / 118.8 — a spell with a CASTER-CHOSEN additional cost
        // ("As an additional cost to cast this spell, discard a card or pay 3
        // life", Bitter Triumph): the caster names one leg BEFORE targets
        // (CR 601.2c) and before any payment (CR 601.2h), so the picker opens
        // here and its answer rides `announceCast`'s `additionalCostLegId`.
        // Only PAYABLE legs are offered — an empty hand hides the discard leg,
        // 3-or-less life hides the life leg — so a click can never throw a
        // hard "Can't pay that additional cost" rejection; a card whose EVERY
        // leg is unpayable is not castable at all and `getLegalActions`
        // suppressed its Cast affordance upstream. The `undefined` guard is
        // what makes the picker's own re-entry fall through instead of
        // re-asking forever.
        if (additionalCostLegId === undefined) {
            const legs = payableAdditionalCostLegsForCard(
                cardInstance,
                playerId,
                allPlayers
            );
            if (legs.length > 0) {
                setAdditionalCostPickerState({
                    chosenX,
                    kickerPayments,
                    buyback,
                    payFlashSurcharge,
                    keepPriority,
                    anchor,
                    legs,
                });
                return;
            }
        }
        // CR 107.4f — a Phyrexian-mana spell whose `{C/P}` pips can be paid with
        // EITHER colour or 2 life (both legs affordable): let the caster pick the
        // split before announcement instead of silently auto-charging life. The
        // projection only attaches `phyrexianOptions` (≥ 2 entries) when the
        // branch is real; a degenerate zero-branch cost carries none and is
        // auto-resolved server-side.
        const phyrexianChoices = phyrexianSplitChoices(cardInstance);
        if (phyrexianChoices.length >= 2) {
            setPhyrexianPickerState({
                chosenX,
                kickerPayments,
                buyback,
                payFlashSurcharge,
                keepPriority,
                anchor,
                choices: phyrexianChoices,
                additionalCostLegId,
            });
            return;
        }
        commitAnnounceCast({
            chosenX,
            keepPriority,
            chosenModeIds: undefined,
            kickerPayments,
            buyback,
            payFlashSurcharge,
            additionalCostLegId,
            chosenXColors,
        });
    }

    /** Starts the cast. `anchor` is the card on screen: every picker the cast
     *  opens on its way to the stack is glued to it, so it must outlive the
     *  gesture — never the menu row or button that is gone by then. */
    const startCast = (
        anchor: Element | null,
        holdPriority: boolean = false
    ) => {
        // Outside the window no dialog or picker may even open.
        if (!castWindowOpen) return;
        const keepPriority = holdPriority || undefined;
        const def = getDefinition(cardInstance.card.id);
        // CR 107.3 / 601.2b: X in the mana cost is chosen before announcement.
        // CR 702.33: Kicker is an optional additional cost decided at cast time.
        // CR 702.27: Buyback is likewise an optional additional cost decided at
        // cast time.
        // X is chosen before announcement whether it lives in the mana cost
        // (CR 107.3, e.g. Fireball) or is a "pay X life" additional cost
        // (CR 601.2b / 118.4, e.g. Toxic Deluge, Fire Covenant). Both send
        // `chosenX`, so both must open the cost dialog.
        // CR 107.3b — when an effect lets the caster cast this spell while
        // paying neither its mana cost nor an alternative cost that includes X
        // (a cast off the top of the library whose mana cost the permission
        // replaced with life), "the only legal choice for X is 0", so there is
        // no choice to collect: offering the stepper invites an announcement
        // `announceCast` now rejects, and before that clamp it silently bought
        // X = 5 for zero mana and one life
        // (CR 202.3e prices the card at X = 0 off the stack). The `payXLife`
        // ADDITIONAL cost (Toxic Deluge, Fire Covenant) is unaffected — it is
        // not part of the replaced mana cost, so its X is still chosen here.
        //
        // CR 107.3b (issue #3280) — the SAME clamp, for the same reason, on the
        // board-permission free cast beside it: `announceCast` locks X to 0 for
        // any cast made under a `cast-permission` alternative cost, and off the
        // caster's sorcery window that free cast is the ONLY legal announcement
        // (`printedCostCastUnavailable`). So there is no X to collect there
        // either, and the stepper was inviting a value the mutation throws on
        // ("The only legal choice for X is 0…") — Balduvian Hydra and Rock
        // Hydra are both {X}{R}{R} at mana value 2 in hand, inside the shipped
        // permission's "mana value 3 or less" filter.
        //
        // CR 601.2b / 118.4 — the third source of an announced X:
        // an additional cost whose COUNT is the variable ("discard X cards",
        // Sickening Dreams), on a card whose printed cost carries no `{X}` pip
        // at all. Without this the dialog never opens, `announceCast` is called
        // with no `chosenX` and the mutation throws "Must choose X (>= 0) cards
        // to discard" — the cast simply never happens.
        const discardXMaxX = discardXCeilingFor(def, cardInstance, allPlayers);
        const hasX =
            (typeof def.manaCost?.X === "string" &&
                !cardInstance.castManaCostReplaced &&
                !cardInstance.printedCostCastUnavailable &&
                !exileRouteLocksX(cardInstance.exileCastRouteChoice)) ||
            def.additionalCosts?.payXLife === true ||
            discardXMaxX !== undefined;
        // A spell needing an X value and/or a kicker/buyback decision collects
        // all of them in one in-game dialog (replacing the old native
        // prompt/confirm) before the cast pipeline resumes.
        // CR 702.33a — offer only the Kickers whose NON-MANA legs the caster can
        // actually pay (ADR 0079): a "sacrifice two lands" Kicker with one land
        // on the battlefield is not a real option, and the server would reject
        // it. Mana legs are NOT gated — they are paid by the deferred payment
        // path, so an empty pool must not hide the toggle.
        const offeredKickers = affordableKickersForCard(
            cardInstance,
            playerId,
            allPlayers,
            activePlayerId
        );
        // CR 601.3c — the conditional-flash SURCHARGE this cast owes right now,
        // read off the server-authoritative projection (`flashSurchargeRequired`
        // on the hand card) rather than re-derived: the client has no view of
        // cast timing at all. Rendered from the card's own declared cost so the
        // dialog quotes the real amount.
        const flashSurcharge = cardInstance.flashSurchargeRequired
            ? manaCostToString(def.flashSurcharge)
            : undefined;
        // The gate is an OR over "does this cast need a decision from the
        // caster at all". `flashSurcharge` belongs here and is easy to miss:
        // four of the five cards carrying the rider (Rout, Breaking Wave,
        // Twilight's Call, Saproling Symbiosis) have NO X, NO kicker and NO
        // buyback, so without this term they skip the dialog entirely and get
        // surcharged {2} with no warning at all.
        if (
            hasX ||
            offeredKickers.length > 0 ||
            def.buyback ||
            flashSurcharge !== undefined
        ) {
            setCostDialogState({
                keepPriority,
                askX: hasX,
                // CR 702.33 — one dialog row per independently payable Kicker,
                // each carrying its own cost text so a NON-MANA leg is legible
                // before the caster commits (ADR 0079).
                kickers: offeredKickers.map((k) => ({
                    id: k.id,
                    description: k.description,
                    multi: k.multi === true,
                    effect:
                        offeredKickers.length > 1
                            ? kickerEffect(def.oracleText, k.description)
                            : undefined,
                    announcesX: kickerAnnouncesX(k),
                    requiresDistinctColorX: kickerAnnouncesDistinctColorX(k),
                    ...(k.minX !== undefined ? { minX: k.minX } : {}),
                })),
                buyback: def.buyback !== undefined,
                flashSurcharge,
                discardXMaxX,
                anchor,
            });
            return;
        }
        proceedAfterCost({
            chosenX: undefined,
            kickerPayments: undefined,
            buyback: undefined,
            payFlashSurcharge: undefined,
            keepPriority,
            anchor,
        });
    };

    /** The plain click on the card, or on the one button that casts it. */
    const onCastClick = (e: React.MouseEvent | React.PointerEvent) =>
        startCast(e.currentTarget, e.ctrlKey || e.metaKey);

    const def = getDefinition(cardInstance.card.id);
    function commitModesFromPicker(
        state: ModePickerState,
        chosenModeIds: string[]
    ) {
        setModePickerState(null);
        commitAnnounceCast({
            chosenX: state.chosenX,
            keepPriority: state.keepPriority,
            chosenModeIds,
            kickerPayments: state.kickerPayments,
            buyback: state.buyback,
            payFlashSurcharge: state.payFlashSurcharge,
        });
    }

    // ADR 0094 (issue #2264) — a mode list declaring a `ModeSelection` opens
    // the multi-select picker, sized BEFORE any mutation: the conditional
    // count reads the viewer's board and the kicker decision already made in
    // the cost dialog (CR 601.4), and each mode's legality hint (CR 700.2a)
    // sizes a CR 609.3 shortfall. Absent = the single-mode path, unchanged.
    const modePickerOverlay =
        modePickerState && def.modes ? (
            <ModePicker
                modes={def.modes}
                card={cardInstance}
                cardName={def.name}
                anchor={modePickerState.anchor}
                onSelect={(modeId) =>
                    commitModesFromPicker(modePickerState, [modeId])
                }
                multiSelect={
                    def.modeSelection
                        ? {
                              constraint: modePickerConstraint({
                                  modes: def.modes,
                                  selection: def.modeSelection,
                                  facts: viewerModeSelectionFacts(
                                      buildTriggerStateView(
                                          allPlayers,
                                          activePlayerId
                                      ),
                                      allPlayers.find((p) => p.id === playerId),
                                      {
                                          def,
                                          kickerPayments:
                                              modePickerState.kickerPayments,
                                      }
                                  ),
                                  isModeLegal: modeLegalityHint(
                                      cardInstance,
                                      buildTriggerStateView(
                                          allPlayers,
                                          activePlayerId
                                      )
                                  ),
                                  // CR 702.120a (issue #2267) — no more modes
                                  // than the escalate cost can pay for.
                                  affordableModeCap: escalateModeCapForCard(
                                      cardInstance,
                                      playerId,
                                      allPlayers,
                                      activePlayerId,
                                      maxModeCount(def.modeSelection)
                                  ),
                              }),
                              onConfirm: (modeIds) =>
                                  commitModesFromPicker(
                                      modePickerState,
                                      modeIds
                                  ),
                          }
                        : undefined
                }
                onClose={() => setModePickerState(null)}
            />
        ) : null;

    const altCostPickerOverlay =
        altCostPickerState &&
        (altCostPickerState.altCosts.length > 0 ||
            altCostPickerState.replacementDeclinable) ? (
            <AltCostPicker
                altCosts={altCostPickerState.altCosts}
                printedCostAvailable={altCostPickerState.printedCostAvailable}
                replacementDeclinable={altCostPickerState.replacementDeclinable}
                printedPaysLife={altCostPickerState.printedPaysLife}
                printedRowLabel={altCostPickerState.printedRowLabel}
                declineRowLabel={altCostPickerState.declineRowLabel}
                altCostChoices={altCostPickerState.altCostChoices}
                cardName={def.name}
                anchor={altCostPickerState.anchor}
                onSelect={(altCostId, declined) => {
                    // CR 601.2b — on a graveyard card the second row is the
                    // charging graveyard permission, not a declined mana cost
                    // replacement.
                    const graveyardChoice =
                        graveyardPermissionChoiceRowLabels(cardInstance) !==
                        undefined;
                    const declineManaCostReplacement = graveyardChoice
                        ? undefined
                        : declined;
                    const viaGraveyardPermission = graveyardChoice
                        ? declined
                        : undefined;
                    const {
                        chosenX,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        keepPriority,
                        chosenXColors,
                    } = altCostPickerState;
                    setAltCostPickerState(null);
                    const announcedX = exileRouteChosenX(
                        cardInstance.exileCastRouteChoice,
                        altCostId,
                        declineManaCostReplacement,
                        chosenX
                    );
                    // CR 601.2b — the additional cost is owed whatever cast
                    // option was picked: ask its leg before announcing.
                    const legs = payableAdditionalCostLegsForCard(
                        cardInstance,
                        playerId,
                        allPlayers,
                        altCostId,
                        graveyardChoice
                            ? viaGraveyardPermission === true
                            : undefined
                    );
                    if (legs.length > 0) {
                        setAdditionalCostPickerState({
                            chosenX: announcedX,
                            kickerPayments,
                            buyback,
                            payFlashSurcharge,
                            keepPriority,
                            anchor: altCostPickerState.anchor,
                            legs,
                            picked: {
                                alternativeCostId: altCostId,
                                declineManaCostReplacement,
                                viaGraveyardPermission,
                                chosenXColors,
                            },
                        });
                        return;
                    }
                    commitAnnounceCast({
                        chosenX: announcedX,
                        keepPriority,
                        chosenModeIds: undefined,
                        alternativeCostId: altCostId,
                        declineManaCostReplacement,
                        viaGraveyardPermission,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        chosenXColors,
                    });
                }}
                onClose={() => setAltCostPickerState(null)}
            />
        ) : null;

    const phyrexianPickerOverlay =
        phyrexianPickerState && phyrexianPickerState.choices.length >= 2 ? (
            <PhyrexianPicker
                choices={phyrexianPickerState.choices}
                cardName={def.name}
                anchor={phyrexianPickerState.anchor}
                onSelect={(lifePips) => {
                    const {
                        chosenX,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        keepPriority,
                        additionalCostLegId,
                    } = phyrexianPickerState;
                    setPhyrexianPickerState(null);
                    commitAnnounceCast({
                        chosenX,
                        keepPriority,
                        chosenModeIds: undefined,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        phyrexianLifePips: lifePips,
                        additionalCostLegId,
                    });
                }}
                onClose={() => setPhyrexianPickerState(null)}
            />
        ) : null;

    const additionalCostPickerOverlay =
        additionalCostPickerState &&
        additionalCostPickerState.legs.length > 0 ? (
            <AdditionalCostPicker
                legs={additionalCostPickerState.legs}
                cardName={def.name}
                anchor={additionalCostPickerState.anchor}
                onSelect={(legId) => {
                    const {
                        chosenX,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        keepPriority,
                        anchor,
                        picked,
                    } = additionalCostPickerState;
                    setAdditionalCostPickerState(null);
                    if (picked) {
                        commitAnnounceCast({
                            chosenX,
                            keepPriority,
                            chosenModeIds: undefined,
                            alternativeCostId: picked.alternativeCostId,
                            declineManaCostReplacement:
                                picked.declineManaCostReplacement,
                            viaGraveyardPermission:
                                picked.viaGraveyardPermission,
                            kickerPayments,
                            buyback,
                            payFlashSurcharge,
                            additionalCostLegId: legId,
                            chosenXColors: picked.chosenXColors,
                        });
                        return;
                    }
                    // Re-enter the SAME announcement tail with the leg filled
                    // in, rather than dispatching from here: the Phyrexian
                    // split (CR 107.4f) is downstream of this choice in
                    // CR 601.2b's order, and a card carrying both must still
                    // see it.
                    proceedAfterCost({
                        chosenX,
                        kickerPayments,
                        buyback,
                        payFlashSurcharge,
                        keepPriority,
                        anchor,
                        additionalCostLegId: legId,
                    });
                }}
                onClose={() => setAdditionalCostPickerState(null)}
            />
        ) : null;

    const costDialogOverlay = costDialogState ? (
        <CastCostDialog
            open
            card={cardInstance}
            cardName={def.name}
            askX={costDialogState.askX}
            // CR 702.34a / 118.5 — a flashback cast whose exile cost demands X
            // cards from the graveyard caps X at the payable count (projection's
            // `flashbackExileMaxX`); undefined for every other cast.
            // CR 601.2b / 118.4 (issue #2714) — "discard X cards" caps X at the
            // matching cards in hand MINUS the one being cast (CR 601.2a), the
            // same ceiling `announceCast` and the Bot's enumerator read.
            maxX={
                costDialogState.discardXMaxX ?? cardInstance.flashbackExileMaxX
            }
            kickers={costDialogState.kickers}
            buyback={costDialogState.buyback}
            flashSurcharge={costDialogState.flashSurcharge}
            onConfirm={({
                chosenX,
                kickerPayments,
                buyback,
                payFlashSurcharge,
                chosenXColors,
            }) => {
                const { keepPriority, anchor } = costDialogState;
                setCostDialogState(null);
                proceedAfterCost({
                    chosenX,
                    kickerPayments,
                    buyback,
                    payFlashSurcharge,
                    keepPriority,
                    anchor,
                    chosenXColors,
                });
            }}
            onCancel={() => setCostDialogState(null)}
        />
    ) : null;

    return {
        onPlayClick,
        onCastClick,
        startCast,
        modePickerOverlay,
        altCostPickerOverlay,
        phyrexianPickerOverlay,
        additionalCostPickerOverlay,
        costDialogOverlay,
    };
}
