import type { PendingActivation, PendingCast, Player } from "~/types/game";
import type { PermanentView } from "@convex/cards/types";
import { getDefinition } from "@convex/cards";
import { displayCardId, isManaCostCovered } from "~/lib/card-utils";
import {
    genericSubstitutionsLeft,
    isTapOtherChoicePaid,
} from "@convex/gre/tapOtherCost";
import {
    describeGenericSubstitution,
    describeGenericSubstitutionOffer,
    describeTapOtherProgress,
} from "~/lib/tap-other-progress";
import {
    spendablePoolForAbility,
    spendablePoolForSpell,
    sourceRestrictionSubject,
    spellRestrictionSubject,
} from "@convex/gre/state";
import {
    describeSacrificeChoice,
    isSacrificeComplete,
} from "~/lib/sacrifice-selection";

/** Subtitle for a pending activation whose mana leg is fully covered (or
 *  absent) — the "Auto-tap" affordance below is hidden in that case, so this
 *  describes the still-outstanding non-mana pick instead (#939). Falls back
 *  to the generic phrasing if somehow called with nothing left to pick (the
 *  activation would already have auto-committed server-side by then). */
function describeActivationCostChoice(pa: PendingActivation): string {
    const toc = pa.tapOtherChoice;
    if (toc && !isTapOtherChoicePaid(toc)) {
        // Shared with the client-local mana-ability tap-other picker's banner
        // (issue #2371) — see `lib/tap-other-progress.ts`.
        return describeTapOtherProgress(
            toc,
            toc.pickedIds.length,
            toc.pickedPower ?? 0
        );
    }
    return "pay the activation costs";
}

export type PaymentRequestInput =
    | { kind: "cast"; pendingCast: PendingCast; me: Player | undefined }
    | {
          kind: "activation";
          pendingActivation: PendingActivation;
          me: Player | undefined;
      };

export type PaymentRequestView = {
    cardName: string;
    subtitle: string;
    /** Whether the mana leg still owes anything (gates Auto-tap). */
    manaOwed: boolean;
    /** CR 702.132a — the caster must say they finished activating mana abilities. */
    awaitingAssistHandoff: boolean;
    /** CR 701.67a — the player may keep the mana pool by tapping instead. */
    substitutionOffered: boolean;
};

/** What a pending cast / activation payment still asks of the viewer: shared by
 *  the mobile payment banner and the desktop pod's request state (issue
 *  #11647), so the two never word one cost two ways. */
export function describePaymentRequest(
    input: PaymentRequestInput
): PaymentRequestView {
    // CR 702.132a — the player the caster named pays only once the caster has
    // finished activating mana abilities, which a fully covered cost cannot
    // signal by itself: nothing commits until the caster says so.
    const awaitingAssistHandoff =
        input.kind === "cast" &&
        input.pendingCast.assistChoice?.stage === "caster-mana";

    let cardName: string;
    let subtitle: string;
    // Gates the "Auto-tap" affordance below. A cast's mana leg is always
    // real — spells in the catalogue don't ship mana-less costs — so casts
    // keep the affordance unconditionally. An activation can land here purely
    // because of a sacrifice/tap-other cost picker (CR 602.1) with the mana
    // leg already covered or altogether absent (Goblin Bombardment, Sylvan
    // Safekeeper): Auto-tap would have nothing to do, so it's hidden and the
    // subtitle instead names the outstanding non-mana pick (#939). The legal
    // permanents themselves are highlighted/clickable on the battlefield via
    // `useBattlefieldVisualState` regardless of this banner.
    let manaOwed = true;
    // CR 701.67a — the server is holding the commit so the player can keep the
    // mana in their pool by tapping instead; nothing to auto-tap, one answer to
    // give.
    let substitutionOffered = false;

    if (input.kind === "cast") {
        const cardInHand = input.me?.hand.find(
            (c) => c !== null && c.id === input.pendingCast.cardInstanceId
        );
        const castCardDef = cardInHand
            ? getDefinition(cardInHand.card.id)
            : undefined;
        cardName = castCardDef ? castCardDef.name : "spell";
        // CR 701.21a — when the cast is parked on a sacrifice choice, hide the
        // Auto-tap affordance once the mana leg is covered and name the pick.
        const castSac = input.pendingCast.sacrificeSelection;
        // CR 106.6 (issue #1713) — restricted mana already eligible for this
        // spell (Mishra's Workshop / Soldevi Machinist-style buckets) counts
        // toward coverage here too, mirroring the server's
        // `spendablePoolForSpell` check at the cast-commit sites
        // (`convex/game.ts`) instead of reading the raw `manaPool`.
        const castManaCovered =
            Object.keys(input.pendingCast.manaCost).length === 0 ||
            (input.me !== undefined &&
                isManaCostCovered(
                    spendablePoolForSpell(
                        input.me,
                        castCardDef?.types ?? [],
                        input.pendingCast.cardInstanceId,
                        castCardDef?.supertypes ?? [],
                        castCardDef
                            ? spellRestrictionSubject(castCardDef)
                            : undefined
                    ),
                    input.pendingCast.manaCost
                ));
        if (castSac && !isSacrificeComplete(castSac) && castManaCovered) {
            manaOwed = false;
            subtitle = describeSacrificeChoice(castSac);
        } else if (awaitingAssistHandoff) {
            manaOwed = !castManaCovered;
            subtitle =
                "activate mana abilities, then let the assisting player pay";
        } else {
            subtitle = "pay the casting costs";
        }
    } else {
        // CR 113.6 / 702.29a — the source is normally on the battlefield, but a
        // zone-restricted activated ability pays from another zone while its
        // source still sits there: Cycling (`fromHand`) from the hand, Ashen
        // Ghoul (`fromGraveyard`) from the graveyard. Search all three so the
        // banner names the card (e.g. "Raugrin Triome") instead of a bare
        // "ability".
        const pa = input.pendingActivation;
        const onBattlefield = input.me?.battlefield.find(
            (c) => c.id === pa.cardInstanceId
        );
        const inGraveyard = input.me?.graveyard?.find(
            (c) => c.id === pa.cardInstanceId
        );
        const source =
            onBattlefield ??
            input.me?.hand.find(
                (c) => c !== null && c.id === pa.cardInstanceId
            ) ??
            inGraveyard ??
            input.me?.exile?.find((c) => c.id === pa.cardInstanceId);
        cardName = source
            ? getDefinition(displayCardId(source)).name
            : "ability";
        // CR 106.6 (issue #1713) — restricted mana eligible for an ability of
        // THIS source (Soldevi Machinist's artifact-ability mana) counts
        // toward coverage here too, mirroring the server's
        // `spendablePoolForAbility` check at the activation-commit sites
        // (`convex/game.ts`) instead of reading the raw `manaPool`.
        //
        // The eligibility key must mirror the server's `activationSourceTypes`
        // EXACTLY, and that helper searches battlefields + graveyards only —
        // a HAND source (Cycling / any `fromHand` ability) yields `[]`, which
        // makes every restriction ineligible. Reusing `source` here (which
        // also looks in hand, purely so the banner can NAME the card) would
        // let the client conclude "covered" and hide Auto-tap while the server
        // refuses to auto-commit — a dead banner.
        const sourceCard = onBattlefield ?? inGraveyard;
        const sourceTypes = sourceCard?.types ?? [];
        manaOwed =
            Object.keys(input.pendingActivation.manaCost).length > 0 &&
            !(
                input.me !== undefined &&
                isManaCostCovered(
                    spendablePoolForAbility(
                        input.me,
                        sourceTypes,
                        sourceCard
                            ? sourceRestrictionSubject(
                                  sourceCard as unknown as PermanentView
                              )
                            : undefined
                    ),
                    input.pendingActivation.manaCost
                )
            );
        const actSac = input.pendingActivation.sacrificeSelection;
        const substitutions = pa.tapOtherChoice
            ? genericSubstitutionsLeft(pa.tapOtherChoice, pa.manaCost)
            : 0;
        substitutionOffered =
            !!pa.genericSubstitutionOffer && substitutions > 0;
        if (substitutionOffered) manaOwed = false;
        subtitle = substitutionOffered
            ? describeGenericSubstitutionOffer(
                  pa.tapOtherChoice!.filter,
                  substitutions
              )
            : substitutions
              ? describeGenericSubstitution(
                    pa.tapOtherChoice!.filter,
                    substitutions
                )
              : manaOwed
                ? "pay the activation costs"
                : actSac && !isSacrificeComplete(actSac)
                  ? describeSacrificeChoice(actSac)
                  : describeActivationCostChoice(input.pendingActivation);
    }

    return {
        cardName,
        subtitle,
        manaOwed,
        awaitingAssistHandoff,
        substitutionOffered,
    };
}
