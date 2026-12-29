import {
    tryGetDefinition,
    FACE_DOWN_CARD_ID,
    isFaceDownSentinelId,
} from "@convex/cards";
import {
    INSET_SPELL_KINDS,
    parentIdOfInsetSpell,
} from "@convex/cards/insetSpell";
import {
    isModalDoubleFaced,
    modalBackFaceDefinitionId,
    modalBackFaceParentId,
} from "@convex/cards/modalDfc";
import { isSplitCard, splitSideOfDefinitionId } from "@convex/cards/splitCard";
import { parentIdOfTwin } from "@convex/cards/twinId";
import { copyExceptName } from "@convex/cards/cardNames";
import { copiableSupertypesOf } from "@convex/cards/snowReads";
import { isMeldCard } from "@convex/cards/meld";
import {
    getArtCropImageUrl,
    getArtImageUrl,
    getPrintedCardImageUrl,
    resolveBackFaceImageId,
    resolveCardImageFace,
    resolveCardImageId,
    type CardImageFace,
} from "~/lib/images";
import {
    capitalizeKeyword,
    formatTypeLine,
    grantedSubtypeNames,
    getDisplayAbilities,
    shouldShowOracleText,
    manaCostToString,
    resolvePreviewAbilities,
    type DisplayAbilities,
} from "~/lib/card-utils";
import { effectivePower, effectiveToughness } from "~/lib/effective-stats";
import {
    liveAbilityCosts,
    liveSpellCost,
    type AbilityCostChange,
} from "~/lib/preview-live-cost";
import {
    EMPTY_TOKEN_PRINT_INDEX,
    resolveArtPrintId,
    type TokenPrintIndex,
} from "~/lib/tokenArt";
import {
    getEffectiveColorDisplay,
    type ColorOverrideDisplay,
} from "~/lib/color-override";
import { getCounterDisplays, type CounterDisplay } from "~/lib/counters";
import { attachmentHostName } from "~/lib/attachment";
import {
    computeAbilityWordCounters,
    type AbilityWordCounter,
} from "~/lib/ability-word-counters";
import type { FaceDownFace } from "~/lib/face-down";
import type { CardInstance, Combat, Player } from "~/types/game";
import { exertStatus } from "~/lib/exert-status";
import { blockedWithoutBlockerLabel } from "~/lib/blocked-status";
import {
    buildChoiceLines,
    type PreviewChoiceLine,
} from "~/lib/preview-choice-lines";
import type {
    CardBackFace,
    EmblemInstance,
    ManaCost,
    SplitHalf,
} from "@convex/cards/types";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import type {
    Duration,
    TargetPreventionShield,
} from "@convex/gre/state/declarations";
import {
    computeEngineViewBadge,
    type EngineViewBadge,
} from "~/lib/engine-view-badge";
import {
    buildPreviewCapabilities,
    type PreviewCapabilities,
} from "~/lib/preview-capabilities";
import {
    buildEngineViewTree,
    type EngineViewTree,
} from "~/lib/engine-view-tree";

// Re-exported at the path they were authored against: the badge moved to its
// own module so `engine-view-tree.ts` could import it without the two files
// importing each other (issue #2704), and every existing importer —
// `card-preview-engine-view*.tsx`, the catalogue guard — still names
// `~/lib/preview-body`.
export { computeEngineViewBadge, type EngineViewBadge };

// The visual content of one card-preview face — the shape consumed by
// `CardPreviewFace` and, through it, the three preview surfaces (anchored dock,
// hold-zoom dock, mobile overlay). Built by `buildPreviewBody` so the same
// derivation feeds both the CURRENT face (presented identity, live instance)
// and the ORIGINAL face of a copy (printed identity, no instance overrides —
// CR 707.2). See the copy-card-preview design (#-copy-preview).
/** CR 716.2 / 723.2 (issue #3303) — the OTHER half of a two-part card frame,
 *  rendered as a subordinate section of the SAME face.
 *
 *  Never a second face: the twin carries the parent's `imagePrintId` (the art
 *  is the print's, not a characteristic — CR 206.1 / 111.1), so composing the
 *  two halves the way a copy's CURRENT/ORIGINAL faces compose would render the
 *  identical art crop twice.
 *
 *  Populated in BOTH directions. Previewing the adventurer card, this is its
 *  Adventure; previewing the Adventure on the stack (def id
 *  `${parentId}#adventure`), this is the card half — CR 716.3b makes the twin's
 *  own characteristics the only real ones, and rendering the other half is what
 *  tells the player which of the two is on the stack. Shown in EVERY zone: the
 *  inset text is PRINTED text, and CR 716.2a keeps "has an Adventure" true for
 *  a card in a graveyard. `label` is what stops the section reading as a live
 *  characteristic, the discipline `abilitiesStripped` already applies. */
export type PreviewInsetHalf = {
    /** Whose half this is, relative to the face rendering it: `"inset"` = the
     *  inset frame's spell (the face is the card), `"card"` = the card's normal
     *  characteristics (the face is the inset spell). */
    role: "inset" | "card";
    /** The rules' name for this half — `INSET_SPELL_KINDS[kind].insetLabel` /
     *  `.cardLabel`, never a `kind === "adventure"` literal. */
    label: string;
    name: string;
    manaCost: string | null;
    typeLine: string;
    oracleParagraphs: string[];
};

/** CR 712.1 / 712.6a (issue #3552) — the BACK face of a double-faced card
 *  that is not showing it, rendered as a subordinate section of the front face.
 *
 *  Outside the battlefield and the stack a double-faced card has only its
 *  front face's characteristics (CR 712.6a), so the front stays the face the
 *  preview is ABOUT; this section is printed text, labelled so it never reads
 *  as a live characteristic — the same discipline {@link PreviewInsetHalf}
 *  keeps. Both kinds (nonmodal transform, modal) produce the identical shape:
 *  they differ in the door that turns the face up, not in what a player needs
 *  to read before walking through it (CR 712.8b / 712.9).
 *
 *  Issue #9959 — the same section serves the opposite direction: an object
 *  with its BACK face up (a transformed permanent, a modal permanent on the
 *  battlefield, a modal spell cast as its back face, CR 712.6d / 712.6e)
 *  prints its FRONT face as the labelled subordinate section, so both faces
 *  are readable whichever one is up. Unlike the inset half it carries its
 *  own ART: the two faces of a double-faced printing are different pictures,
 *  served from the same Scryfall id under the `front/` / `back/` path. */
export type PreviewOtherFaceHalf = {
    /** Which face this section prints: the BACK of a card showing its front,
     *  or the FRONT of a card showing its back (CR 712.6d / 712.6e). */
    face: "front" | "back";
    /** The section heading — states which face this is and that the card HAS
     *  it. */
    label: string;
    name: string;
    /** Always null for every printed back face today (CR 712.6e leaves the
     *  front's cost behind); kept so a face that did print one would show it. */
    manaCost: string | null;
    typeLine: string;
    oracleParagraphs: string[];
    /** "P/T" for a creature face, "Loyalty N" for a planeswalker face (CR
     *  306.5b), null otherwise. */
    statLine: string | null;
    /** `art` WebP of the printing's BACK face; null without a printed id. */
    imageSrc: string | null;
    /** art_crop JPG fallback for {@link imageSrc}. */
    imageFallbackSrc: string | null;
    /** Printed BACK card (grid WebP) — the "Printed card" mode's second image. */
    printedImageSrc: string | null;
    /** The Scryfall id and face `printedImageSrc` was built from, so the
     *  renderer can build a RESPONSIVE srcset for the back face too (issue
     *  #3553). Null exactly when `printedImageSrc` is. */
    printedImageId: { id: string; face: CardImageFace } | null;
    /** The other face's derived Capabilities (issue #13164), when it has a
     *  definition of its own (a modal back face's twin, a transformed
     *  permanent's front). Null for a face with none — a nonmodal back is a
     *  printed record, not a definition. */
    capabilities?: PreviewCapabilities | null;
};

/** CR 601.2b — "the player announces the value of that variable"; CR 602.2b
 *  extends it to an activated ability. The live-text line for a stack item
 *  carrying `chosenX` (the value is public), or null for anything else. */
export function chosenXLine(
    cardInstance: CardInstance | undefined
): string | null {
    if (cardInstance?.zone !== "stack") return null;
    const x = (cardInstance as { chosenX?: number }).chosenX;
    return x === undefined ? null : `X = ${x}`;
}

/** CR 508.1c / 509.1b (issue #5661) — one live-text line per turn-scoped
 *  combat restriction the projected instance carries, in a fixed order. */
export function combatRestrictionLines(
    card:
        | Pick<
              CardInstance,
              | "cantAttackThisTurn"
              | "cantBlockThisTurn"
              | "cantBeBlockedThisTurn"
              | "cantBeBlockedExceptByThisTurn"
          >
        | undefined
): string[] {
    if (!card) return [];
    const lines: string[] = [];
    if (card.cantAttackThisTurn) lines.push("Can't attack this turn.");
    if (card.cantBlockThisTurn) lines.push("Can't block this turn.");
    if (card.cantBeBlockedThisTurn) lines.push("Can't be blocked this turn.");
    for (const filter of card.cantBeBlockedExceptByThisTurn ?? []) {
        lines.push(
            filter.requireAbility
                ? `Can't be blocked this turn except by creatures with ${filter.requireAbility}.`
                : "Can't be blocked this turn except by certain creatures."
        );
    }
    return lines;
}

/** Phrase closing a shield line, per the phase its {@link Duration} ends at. */
function shieldDurationPhrase(duration: Duration): string {
    switch (duration.phase) {
        case "end-of-turn":
            return "this turn";
        case "end-of-combat":
            return "until end of combat";
        case "upkeep":
            return "until an upkeep";
        case "untap":
            return "until an untap step";
    }
}

/** CR 615.1 / 615.7 — one live-text line per active "prevent the next N
 *  damage" shield on this permanent, in shield order. N is the ORIGINAL amount;
 *  once the shield has absorbed damage the line says how much. Shields on other
 *  permanents or on players contribute nothing. */
export function preventionShieldLines(
    cardId: string | undefined,
    shields: readonly TargetPreventionShield[] | undefined
): string[] {
    if (!cardId || !shields) return [];
    const lines: string[] = [];
    for (const shield of shields) {
        if (shield.targetType !== "permanent" || shield.targetId !== cardId) {
            continue;
        }
        const original = shield.amount ?? shield.remaining;
        const prevented = original - shield.remaining;
        const base = `Prevent the next ${original} damage that would be dealt to this permanent ${shieldDurationPhrase(shield.duration)}.`;
        lines.push(
            prevented > 0 ? `${base} (${prevented} already prevented)` : base
        );
    }
    return lines;
}

export const BACK_FACE_HALF_LABEL = "Back face";
export const FRONT_FACE_HALF_LABEL = "Front face";

/** CR 709.1 / 709.4 (issue #5490) — one half of a SPLIT card, rendered as a
 *  labelled subordinate section of the face.
 *
 *  Previewing the split card itself, the face's header keeps the CR 709.4
 *  COMBINED name, cost and type line (the card's real characteristics in every
 *  zone but the stack), and the oracle body is these two sections — never one
 *  merged paragraph list, which reads the right half's text as part of the
 *  left half's cost. Previewing a half on the stack (its CR 709.3b twin), the
 *  face is that half alone and the one section is the OTHER half, labelled so
 *  it never reads as a live characteristic — the discipline
 *  {@link PreviewInsetHalf} keeps. */
export type PreviewSplitHalf = {
    /** Which half this is, relative to the face rendering it. */
    label: string;
    name: string;
    manaCost: string | null;
    typeLine: string;
    oracleParagraphs: string[];
};

export const SPLIT_HALF_LABELS = {
    left: "Left half",
    right: "Right half",
    other: "Other half",
} as const;

export type PreviewLoyaltyDisplay = {
    current: number;
    base: number | undefined;
    modified: boolean;
};

/** CR 306.5a / 306.5c — the Loyalty line of the live text (see
 *  {@link PreviewBodyContent.loyaltyDisplay}). */
function buildLoyaltyDisplay(
    startingLoyalty: number | undefined,
    cardInstance: CardInstance | undefined
): PreviewLoyaltyDisplay | null {
    const counted =
        cardInstance?.zone === "battlefield"
            ? cardInstance.counters?.loyalty
            : undefined;
    if (counted === undefined) {
        return startingLoyalty === undefined
            ? null
            : { current: startingLoyalty, base: undefined, modified: false };
    }
    const modified =
        startingLoyalty !== undefined && counted !== startingLoyalty;
    return {
        current: counted,
        base: modified ? startingLoyalty : undefined,
        modified,
    };
}

export type PreviewBodyContent = {
    cardName: string;
    displayName: string;
    /** Primary preview art — the `art` WebP rendition (626×457). Null for a
     *  token with no printed art (the face renders a placeholder instead). */
    imageSrc: string | null;
    /** onError fallback for `imageSrc` — the always-present art_crop JPG.
     *  Old printings lack the `art` WebP rendition (see src/lib/images.ts),
     *  so the face swaps to this on a 404. */
    imageFallbackSrc: string | null;
    /** The printed full card (grid 488w WebP) — the secondary "printed card"
     *  surface of the phase-2 preview toggle. Null for tokens without a
     *  printed identity (the toggle hides then). */
    printedImageSrc: string | null;
    /** The Scryfall id and face `printedImageSrc` was built from, so the
     *  renderer can build a RESPONSIVE srcset for it rather than pinning the
     *  one rendition this URL names (issue #3553). Null exactly when
     *  `printedImageSrc` is. */
    printedImageId: { id: string; face: CardImageFace } | null;
    types: string[];
    subtypes: string[];
    staticAbilities: string[];
    manaCost: string | null;
    /** CR 601.2f (issue #2291) — the cost a cast would be charged right now,
     *  when it differs from the printed `manaCost`; null otherwise. */
    liveManaCost?: string | null;
    /** CR 602.2b / 601.2f — each activated ability whose live cost differs
     *  from its printed one. */
    abilityCostChanges?: AbilityCostChange[];
    typeLine: string;
    oracleParagraphs: string[] | null;
    bodyAbilities: DisplayAbilities;
    hasBody: boolean;
    hasPT: boolean;
    effPower?: number;
    effToughness?: number;
    basePower?: number;
    baseToughness?: number;
    ptModified: boolean;
    /** CR 306.5a / 306.5c — the Loyalty line, printed where the P/T line sits. `current`
     *  is the live Loyalty Counter count on the battlefield, else the printed
     *  Starting Loyalty; `base` (the printed value) is set only when `modified`.
     *  Null for a card with neither. Read here, not through `counterDisplays`:
     *  the board badge owns the loyalty counter there. Optional so hand-built
     *  fixtures predating the field keep compiling. */
    loyaltyDisplay?: PreviewLoyaltyDisplay | null;
    counterDisplays: CounterDisplay[];
    notedMana?: { mana: Record<string, number>; castableCardId?: string };
    colorName: string | null;
    /** CR 613.1e — the layer-5 colour ring painted over the preview art, the
     *  same swatch `CardImage` rings the card with in its zone. Absent on a
     *  face with no live instance (the ORIGINAL face of a copy). */
    colorRing?: ColorOverrideDisplay | null;
    ownerName: string | null;
    /** Host this permanent is attached to (CR 303.4 Aura / CR 301.5 Equipment)
     *  — a card name, or a player name for an "enchant player" Aura. The
     *  preview prints it as "Attached to: X" so a stacked Aura/Equipment always
     *  states WHAT it enchants, which the board art alone can't (an Aura
     *  enchanting an Aura). Absent for a face with no live instance (the
     *  ORIGINAL face of a copy, emblems, designations). */
    attachedToName?: string | null;
    /** CR 302.6 / 502.1 — true while this permanent's one-shot "doesn't untap
     *  during its controller's next untap step" flag is armed (Tangle, Barl's
     *  Cage, Goblin Rock Sled). Shown unconditionally (not folded into
     *  `oracleParagraphs`, which is null for a card with no reason to print
     *  its full oracle text) so the player always sees the pending
     *  restriction regardless of whether the permanent's own printed text
     *  happens to be visible. */
    skipNextUntap?: boolean;
    /** CR 302.6 — true when this battlefield permanent entered the battlefield
     *  this turn (`enteredOnTurn` equals the engine turn). Not
     *  `isSummoningSick`, which outlives the turn and is set again on a
     *  control change. False off the battlefield and with no game context. */
    enteredThisTurn?: boolean;
    /** CR 701.43a / 508.1g — true while an exert is CHOSEN for the declaration
     *  being made (revocable, on `combat.exertedIds`) and not yet paid. The
     *  paid state is {@link skipNextUntap}'s line, extended not duplicated. */
    exertPending?: boolean;
    /** CR 509.1h (issue #13826) — "Blocked — …" on an attacker that stays
     *  blocked after every blocker left combat, from
     *  {@link blockedWithoutBlockerLabel}; null otherwise. */
    blockedNote?: string | null;
    /** CR 508.1c / 509.1b (issue #5661) — the turn-scoped combat restrictions
     *  in effect on this permanent ("Can't block this turn." for a pile
     *  division's unchosen pile, ADR 0053), from {@link combatRestrictionLines}.
     *  Live text like {@link skipNextUntap}: the engine clears each flag at
     *  CLEANUP, so the line goes with it. Empty when none applies. */
    combatRestrictions?: string[];
    /** CR 615.1 — live "prevent the next N damage" shield lines on this
     *  permanent, from {@link preventionShieldLines}. Empty when none. */
    preventionShields?: string[];
    /** CR 601.2b / 602.2b — "X = n" for a stack item whose controller announced
     *  a value for X, from {@link chosenXLine}. Null off the stack or with no
     *  announced X; `X = 0` is a real choice and is shown. */
    chosenX?: string | null;
    /** CR 614.12 (issue #10980) — one green line per persistent as-enters
     *  choice on the instance, each anchored to the Oracle paragraph that asks
     *  for it, from {@link buildChoiceLines}. Empty with no choice or no
     *  printed text. */
    choiceLines?: PreviewChoiceLine[];
    /** CR 111.1 / 111.7 — true iff this face is a live TOKEN permanent (a
     *  marker for a permanent not represented by a card, which ceases to exist
     *  as an SBA the moment it leaves the battlefield). Read off the projected
     *  `CardInstance.isToken` rather than the name or the art, because the case
     *  that needs the line is precisely the one where those lie: a token
     *  created as a COPY (CR 707.2) carries the copied card's name and art and
     *  is otherwise indistinguishable from the real permanent. Absent for a
     *  face with no live instance (the ORIGINAL face of a copy, emblems,
     *  designations) — that face states the COPIED card's identity, which is
     *  not itself a token. */
    isToken?: boolean;
    /** Live count-based ability-word counters for the controller of this
     *  card, keyed by the matched oracle text (see ability-word-counters.ts).
     *  Non-null only in-game for a card whose oracle text names an active
     *  row; the preview splices a count chip next to the word. */
    abilityWordCounters: Map<string, AbilityWordCounter> | null;
    /** True only in a Manual Game (ADR 0080, issue #2346) — forwarded from
     *  `gameCtx.isManualGame`. A manual card is a bare `card: { id }` with no
     *  hydrated `CardDefinition`, so every computed field above (oracle text,
     *  granted abilities, effective P/T) is genuinely empty rather than merely
     *  unavailable; `CardPreviewBody` uses this to render ONLY the printed
     *  card image and hide the Live text / Printed card toggle, instead of
     *  showing an empty "live text" face. Always `false` for the GRE board
     *  (its `GameContext` never sets `isManualGame`) and for a face built with
     *  no game context at all (the ORIGINAL face of a copy, emblems,
     *  designations). */
    isManualGame: boolean;
    /** How the ENGINE implements this card's effect (ADR 0103 §9, issue
     *  #2728) — drives the Card Preview's "Engine view" slot, which #2704
     *  fills with the real keyword/target/effect tree; until then the slot
     *  renders only this badge. `null` when there is no `CardDefinition` to
     *  read (an emblem/designation face, or a definition-less id) — the slot
     *  renders nothing rather than a misleading badge. Optional (not just
     *  nullable) so existing hand-built `PreviewBodyContent` fixtures
     *  predating this field keep compiling unchanged. */
    engineView?: EngineViewBadge | null;
    /** The full Engine View TREE (issue #2704) — the same `CardDefinition`
     *  {@link engineView} summarises, read as a tree of keyword / target /
     *  effect / triggered / activated nodes. Built here rather than in the
     *  component for the same reason every other field is: a preview face
     *  computes no visual state of its own (`.claude/rules/frontend-
     *  components.md`). `null` exactly when {@link engineView} is — there is
     *  no definition to read. */
    engineTree?: EngineViewTree | null;
    /** The card's derived Capabilities (issue #13164, ADR 0192) — what the
     *  Capabilities section lists, testers only (the gate is the section's,
     *  not this builder's). `null` for a card with no definition, a token, a
     *  Manual Game card, a face-down object, and a card that derives nothing
     *  and reports nothing unread. */
    capabilities?: PreviewCapabilities | null;
    /** The game this preview was opened in, forwarded into the Engine View's
     *  "Report a problem" draft so a maintainer can find the state the misread
     *  happened in. Absent out of game (deck builder, Draft Lab) and for a
     *  face with no game context at all. */
    engineReportGameId?: string | null;
    /** CR 716.2 / 723.2 — the other half of a two-part card frame, or null for
     *  every ordinary card. Optional (not merely nullable) so hand-built
     *  `PreviewBodyContent` fixtures predating the field keep compiling. */
    insetHalf?: PreviewInsetHalf | null;
    /** CR 712 (issue #3552) — the back face of a double-faced card showing its
     *  front, or null. Optional (not merely nullable) so hand-built
     *  `PreviewBodyContent` fixtures predating the field keep compiling. */
    otherFaceHalf?: PreviewOtherFaceHalf | null;
    /** CR 709 (issue #5490) — a split card's halves as labelled sections (both
     *  for the card, the other one for a half on the stack), or null for every
     *  other card. Optional (not merely nullable) so hand-built
     *  `PreviewBodyContent` fixtures predating the field keep compiling. */
    splitHalves?: PreviewSplitHalf[] | null;
};

/** The characteristics a back-face section prints — the subset a
 *  `CardBackFace` record and a registered twin `CardDefinition` share. */
type BackFaceCharacteristics = Pick<
    CardBackFace,
    | "name"
    | "types"
    | "subtypes"
    | "supertypes"
    | "power"
    | "toughness"
    | "loyalty"
    | "oracleText"
> & { manaCost?: ManaCost };

/** Builds the other-face section for the object `defId` (see
 *  {@link PreviewOtherFaceHalf}), or null for a card with no other face.
 *
 *  Front face up: the BACK face. The modal kind reads its registered twin
 *  (`${defId}#back`, ADR 0122 §1), the definition that actually becomes the
 *  permanent; the nonmodal kind has no definition until something transforms,
 *  so it reads the printed `CardBackFace` record. Art is never resolved from
 *  the twin id (synthetic): {@link resolveBackFaceImageId} answers the
 *  printing's id and the `back` face is requested explicitly.
 *
 *  Back face up (issue #9959): the FRONT face. The modal twin id answers its
 *  parent through {@link modalBackFaceParentId}; a transformed permanent keeps
 *  its front id in `transformedFrom` on the instance. */
function buildOtherFaceHalf(
    defId: string,
    cardInstance?: CardInstance
): PreviewOtherFaceHalf | null {
    const def = tryGetDefinition(defId);
    const frontId =
        modalBackFaceParentId(defId) ?? cardInstance?.transformedFrom;
    const frontDef = frontId ? tryGetDefinition(frontId) : undefined;
    if (frontId && frontDef?.backFace) {
        return otherFaceSection({
            face: "front",
            label: FRONT_FACE_HALF_LABEL,
            characteristics: frontDef,
            imageId: resolveCardImageId(frontId),
            imageFace: "front",
            capabilities: buildPreviewCapabilities(frontDef),
        });
    }
    const backFace = def?.backFace;
    if (!def || !backFace) return null;
    const characteristics: BackFaceCharacteristics = isModalDoubleFaced(def)
        ? (tryGetDefinition(modalBackFaceDefinitionId(defId)) ?? backFace)
        : backFace;
    return otherFaceSection({
        face: "back",
        label: BACK_FACE_HALF_LABEL,
        characteristics,
        imageId: resolveBackFaceImageId(defId),
        // CR 713.1 (ADR 0161) — a meld card's combined back face is a Scryfall
        // card of its OWN, single-faced: its art is that print's FRONT image.
        imageFace: isMeldCard(def) ? "front" : "back",
        capabilities: isModalDoubleFaced(def)
            ? buildPreviewCapabilities(
                  tryGetDefinition(modalBackFaceDefinitionId(defId))
              )
            : null,
    });
}

/** An other-face section without its Capabilities when the object is a token
 *  or a Manual Game card (issue #13164): the same rule as the primary face. */
function withCapabilitiesGate(
    half: PreviewOtherFaceHalf | null,
    allowed: boolean
): PreviewOtherFaceHalf | null {
    return half && !allowed ? { ...half, capabilities: null } : half;
}

function otherFaceSection({
    face: shown,
    label,
    characteristics: face,
    imageId,
    imageFace,
    capabilities,
}: {
    capabilities: PreviewCapabilities | null;
    face: PreviewOtherFaceHalf["face"];
    label: string;
    characteristics: BackFaceCharacteristics;
    imageId: string | null;
    imageFace: CardImageFace;
}): PreviewOtherFaceHalf {
    const statLine =
        face.power !== undefined && face.toughness !== undefined
            ? `${face.power}/${face.toughness}`
            : face.loyalty !== undefined
              ? `Loyalty ${face.loyalty}`
              : null;
    return {
        face: shown,
        label,
        name: face.name,
        manaCost: manaCostToString(face.manaCost) || null,
        typeLine: formatTypeLine(face.types, face.subtypes, face.supertypes),
        oracleParagraphs: (face.oracleText ?? "")
            .split("\n")
            .filter((p) => p.length > 0),
        statLine,
        imageSrc: imageId ? getArtImageUrl(imageId, imageFace) : null,
        imageFallbackSrc: imageId
            ? getArtCropImageUrl(imageId, imageFace)
            : null,
        printedImageSrc: imageId
            ? getPrintedCardImageUrl(imageId, imageFace)
            : null,
        printedImageId: imageId ? { id: imageId, face: imageFace } : null,
        capabilities,
    };
}

function toPreviewSplitHalf(label: string, half: SplitHalf): PreviewSplitHalf {
    return {
        label,
        name: half.name,
        manaCost: manaCostToString(half.manaCost),
        typeLine: formatTypeLine(half.types, half.subtypes, undefined),
        oracleParagraphs: half.oracleText
            .split("\n")
            .filter((p) => p.length > 0),
    };
}

/** Builds the split-half sections for `defId` (see {@link PreviewSplitHalf}),
 *  in whichever of the two directions applies: both halves for the split card
 *  (CR 709.4), the other half for a half's twin on the stack (CR 709.3b).
 *  Null for every other card, and for a twin whose parent is not registered. */
function buildSplitHalves(defId: string): PreviewSplitHalf[] | null {
    const def = tryGetDefinition(defId);
    if (def?.splitHalves) {
        return [
            toPreviewSplitHalf(SPLIT_HALF_LABELS.left, def.splitHalves[0]),
            toPreviewSplitHalf(SPLIT_HALF_LABELS.right, def.splitHalves[1]),
        ];
    }
    const side = splitSideOfDefinitionId(defId);
    const parentId = side ? parentIdOfTwin(defId) : undefined;
    const parent = parentId ? tryGetDefinition(parentId) : undefined;
    if (!side || !parent?.splitHalves) return null;
    const other = parent.splitHalves[side === "left" ? 1 : 0];
    return [toPreviewSplitHalf(SPLIT_HALF_LABELS.other, other)];
}

/** Builds the subordinate half-section for `defId` (see {@link
 *  PreviewInsetHalf}), in whichever of the two directions applies. Returns null
 *  for an ordinary card — and for a twin whose parent is not registered, which
 *  is a no-op rather than a throw for the same CR 608.2b-ish reason every other
 *  lookup here is: a preview never blocks on a missing definition. */
function buildInsetHalf(defId: string): PreviewInsetHalf | null {
    const def = tryGetDefinition(defId);
    const inset = def?.insetSpell;
    if (inset) {
        return {
            role: "inset",
            label: INSET_SPELL_KINDS[inset.kind].insetLabel,
            name: inset.name,
            manaCost: manaCostToString(inset.manaCost),
            typeLine: formatTypeLine(inset.types, inset.subtypes, undefined),
            oracleParagraphs: inset.oracleText
                .split("\n")
                .filter((p) => p.length > 0),
        };
    }
    // The twin direction: this face IS the inset spell, so the other half is
    // the parent card's normal characteristics (CR 716.4).
    const parentId = parentIdOfInsetSpell(defId);
    if (!parentId) return null;
    const parent = tryGetDefinition(parentId);
    if (!parent?.insetSpell) return null;
    return {
        role: "card",
        label: INSET_SPELL_KINDS[parent.insetSpell.kind].cardLabel,
        name: parent.name,
        manaCost: manaCostToString(parent.manaCost),
        typeLine: formatTypeLine(
            parent.types,
            parent.subtypes,
            parent.supertypes
        ),
        oracleParagraphs: (parent.oracleText ?? "")
            .split("\n")
            .filter((p) => p.length > 0),
    };
}

// Only the fields of the game context that a preview face reads. Accepting a
// structural subset keeps this pure-ish builder decoupled from the full
// GameContext type (and lets tests pass a minimal object).
type PreviewGameCtx = {
    allPlayers: Player[];
    playerId: string;
    /** Structurally forwarded from `GameContext.gameId` — carried into the
     *  Engine View's "Report a problem" draft (issue #2704) and nothing else.
     *  Optional so the out-of-game callers that build a minimal context object
     *  (and the copy/emblem faces that pass none) keep satisfying this subset. */
    gameId?: string;
    /** CR 114 (issue #1221) — command-zone emblems, so a preview's effective
     *  P/T folds in an owner-scoped emblem anthem. Structurally forwarded from
     *  `GameContext.emblems`. */
    emblems?: EmblemInstance[];
    /** CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry,
     *  structurally forwarded from `GameContext.continuousEffects`, so a
     *  preview's effective P/T folds in an until-boundary pump. */
    continuousEffects?: ContinuousEffect[];
    /** CR 611.3a — structurally forwarded from `GameContext.activePlayerId`,
     *  so a turn-gated static (Kaito's 3/4) previews as the server counts it. */
    activePlayerId?: string;
    /** Structurally forwarded from `GameContext.targetPreventionShields` — the
     *  CR 615.1 "prevent the next N damage" shields the preview lists. */
    targetPreventionShields?: TargetPreventionShield[];
    /** Manual Game discriminator (issue #2346) — structurally forwarded from
     *  `GameContext.isManualGame`. Only `makeManualGameContext`
     *  (`~/lib/manual-game-context`) ever sets it; the GRE's own context value
     *  never declares the field, so it reads `undefined` there, same as
     *  `false`. Optional here (rather than required) is exactly what lets
     *  `GameContext` — which has no such field — satisfy this structural
     *  subset without changing `useGameContext.ts`. */
    isManualGame?: boolean;
    /** Structurally forwarded from `GameContext.combat` — lets the preview
     *  state a PENDING exert (chosen for the declaration in progress). */
    combat?: Combat;
    /** Structurally forwarded from `GameContext.spellsCastThisTurn` — the live
     *  Storm tally (CR 702.40a) the count chip reads for a card off the stack. */
    spellsCastThisTurn?: number;
    /** Structurally forwarded from `GameContext.engineTurn` — the wire
     *  `GameState.turn`, the scale `CardInstance.enteredOnTurn` is stamped on.
     *  Never the display `turn`. */
    engineTurn?: number;
};

// Builds one preview face from a definition id.
//
// - CURRENT face: pass `cardInstance` + `gameCtx` (+ the presented `cardName`)
//   to fold in the live instance — effective P/T (CR 611/613 layer 7c +
//   counters), counters, color override, owner label, granted abilities.
// - ORIGINAL face: pass ONLY the `copiedFrom` def id. With no `cardInstance`
//   and no `gameCtx` every live override falls back to the printed definition,
//   so the result is the original card's pure printed identity (name, art,
//   type line, oracle text, printed P/T) — CR 707.2 copiable-values snapshot.
//
// `imagePrintId` pins the art of a face built WITHOUT an instance: the real
// card behind a face-down object its viewer may look at, shown in the printing
// its owner chose (ADR 0140 §6, issue #4119). A face built WITH an instance
// reads the instance's own pin instead.
export function buildPreviewBody(
    defId: string,
    cardInstance?: CardInstance,
    gameCtx?: PreviewGameCtx | null,
    fallbackName?: string,
    imagePrintId?: string,
    tokenPrints: TokenPrintIndex = EMPTY_TOKEN_PRINT_INDEX
): PreviewBodyContent {
    const def = tryGetDefinition(defId);
    const abilities = def
        ? getDisplayAbilities(defId, cardInstance)
        : { keywords: [], statics: [], activated: [], triggered: [] };
    const manaCost = manaCostToString(def?.manaCost);
    // CR 601.2f — live cost beside the printed one, only under a game context
    // (the printed ORIGINAL face and the deck builder pass none).
    const liveManaCost =
        cardInstance && gameCtx
            ? liveSpellCost(gameCtx, cardInstance, def?.manaCost)
            : null;
    const abilityCostChanges =
        cardInstance && gameCtx
            ? liveAbilityCosts(gameCtx, cardInstance, def)
            : [];
    const typeLine = formatTypeLine(
        cardInstance?.types ?? def?.types,
        cardInstance?.subtypes ?? def?.subtypes,
        // CR 707.9b — a copy effect's "except he's legendary" clause.
        cardInstance
            ? copiableSupertypesOf(def, cardInstance)
            : def?.supertypes,
        grantedSubtypeNames(cardInstance, def?.subtypes)
    );
    const types = cardInstance?.types ?? def?.types ?? [];
    const subtypes = cardInstance?.subtypes ?? def?.subtypes ?? [];
    const isCreatureCard = types.includes("Creature");
    // CR 613.1f — while a "loses all abilities" static applies (Blood Moon on a
    // nonbasic land, Humility, Titania's Song) the PRINTED oracle text states
    // the opposite of the card's current state. Suppressing it hands the rules
    // box to the structured ability block, which `getDisplayAbilities` has
    // already marked row by row: printed abilities and grants that predate the
    // stripper render struck-through, a grant with a later timestamp stays
    // live (CR 613.7). Showing the printed paragraphs instead would tell the
    // player a Moon'd Urza's Saga still has its chapters and its own granted
    // "{T}: Add {C}" — neither of which the engine will honour.
    const abilitiesStripped = !!cardInstance?.abilitiesSuppressedBy?.length;
    const showOracleText =
        shouldShowOracleText(def, types, subtypes) && !abilitiesStripped;
    // CR 709.4 (issue #5490) — a split card's printed text is two halves, each
    // under its own cost; the split-half sections carry it, so the combined
    // face prints no merged paragraph list of its own. `showOracleText` stays
    // unchanged for the ability block below, whose native rows it still hides.
    const oracleParagraphs =
        showOracleText && !isSplitCard(def ?? undefined)
            ? resolveChosenPlayer(
                  resolveChosenName(
                      resolveChosenMode(
                          resolveChosenSubtypes(
                              def!
                                  .oracleText!.split("\n")
                                  .filter((p) => p.length > 0),
                              cardInstance?.chosenSubtypes
                          ),
                          def ?? undefined,
                          cardInstance?.chosenModeId
                      ),
                      cardInstance?.chosenName
                  ),
                  cardInstance?.chosenPlayerId,
                  gameCtx?.allPlayers
              )
            : null;
    const basePower = def?.power;
    const baseToughness = def?.toughness;
    // Effective P/T (CR 611, 613 — layer 7c static buffs + counters) only
    // computable under a game context with the full battlefield. Without one
    // (deck builder, or the printed ORIGINAL face) fall back to printed P/T.
    const effPower =
        cardInstance && gameCtx
            ? effectivePower(
                  gameCtx.allPlayers,
                  cardInstance,
                  gameCtx.emblems,
                  gameCtx.continuousEffects,
                  gameCtx.activePlayerId
              )
            : (cardInstance?.power ?? basePower);
    const effToughness =
        cardInstance && gameCtx
            ? effectiveToughness(
                  gameCtx.allPlayers,
                  cardInstance,
                  gameCtx.emblems,
                  gameCtx.continuousEffects,
                  gameCtx.activePlayerId
              )
            : (cardInstance?.toughness ?? baseToughness);
    const ptModified =
        basePower !== undefined &&
        baseToughness !== undefined &&
        (effPower !== basePower || effToughness !== baseToughness);
    const hasPT =
        isCreatureCard &&
        (effPower !== undefined || effToughness !== undefined);
    const bodyAbilities = resolvePreviewAbilities(abilities, showOracleText);
    const hasBody =
        bodyAbilities.keywords.length > 0 ||
        bodyAbilities.statics.length > 0 ||
        bodyAbilities.activated.length > 0 ||
        bodyAbilities.triggered.length > 0;
    // CR 707.9b — a copy's "except its name is X" names the object it shows.
    const displayName =
        (cardInstance ? copyExceptName(cardInstance) : undefined) ??
        def?.name ??
        fallbackName ??
        defId;
    // An instance-level pin — the printing a player chose for the card (ADR
    // 0140 §6), or a copy token's own frame (CR 707.9) — wins over the
    // definition's art, exactly as it does on the board (`card-image.tsx`), so
    // the preview never shows a different printing from the card it enlarges.
    // A token with no pin of its own resolves its edition's Token Print
    // through the same chain as the board (`tokenArt.ts`, issue #4120).
    const imageId =
        imagePrintId ?? resolveArtPrintId(defId, cardInstance, tokenPrints);
    // A transformed permanent's `defId` is the registered back-face
    // definition (CR 712); resolve its rendered CDN face (issue #1595) so the
    // hover/zoom preview matches the board art.
    const face = resolveCardImageFace(defId);
    const imageSrc = imageId ? getArtImageUrl(imageId, face) : null;
    const imageFallbackSrc = imageId ? getArtCropImageUrl(imageId, face) : null;
    const printedImageSrc = imageId
        ? getPrintedCardImageUrl(imageId, face)
        : null;
    const printedImageId = imageId ? { id: imageId, face } : null;
    const showOwner =
        !!cardInstance &&
        !!gameCtx &&
        cardInstance.zone === "battlefield" &&
        cardInstance.ownerId !== cardInstance.controllerId;
    const ownerName = showOwner
        ? (gameCtx!.allPlayers.find((p) => p.id === cardInstance!.ownerId)
              ?.name ?? null)
        : null;

    const colorDisplay = cardInstance
        ? getEffectiveColorDisplay(cardInstance)
        : null;

    const counterDisplays = cardInstance
        ? getCounterDisplays(cardInstance)
        : [];

    // Live ability-word counts (Domain, Devotion, Delirium, …; CR 207.2c) for
    // the controller of this card. Only in-game and only for cards whose
    // oracle text names an active counter row — the preview reads the
    // CONTROLLER's board so the conditional clause's on/off state is shown
    // from the perspective of whoever would resolve it. The ORIGINAL face of a
    // copy has no instance/context and thus no chips.
    const abilityWordCounters =
        cardInstance && gameCtx
            ? abilityWordCountersForController(
                  oracleParagraphs ?? [],
                  cardInstance,
                  gameCtx
              )
            : null;

    return {
        cardName: displayName,
        displayName,
        imageSrc,
        imageFallbackSrc,
        printedImageSrc,
        printedImageId,
        types,
        subtypes,
        staticAbilities:
            cardInstance?.staticAbilities ?? def?.staticAbilities ?? [],
        manaCost,
        liveManaCost,
        abilityCostChanges,
        typeLine,
        oracleParagraphs,
        bodyAbilities,
        hasBody,
        hasPT,
        effPower,
        effToughness,
        basePower,
        baseToughness,
        ptModified,
        loyaltyDisplay: buildLoyaltyDisplay(def?.loyalty, cardInstance),
        counterDisplays,
        notedMana: cardInstance?.notedMana,
        colorName: colorDisplay?.name ?? null,
        colorRing: colorDisplay,
        ownerName,
        attachedToName:
            cardInstance && gameCtx
                ? attachmentHostName(cardInstance, gameCtx.allPlayers)
                : null,
        skipNextUntap: !!cardInstance?.skipNextUntap,
        enteredThisTurn:
            cardInstance?.zone === "battlefield" &&
            typeof gameCtx?.engineTurn === "number" &&
            cardInstance.enteredOnTurn === gameCtx.engineTurn,
        exertPending: exertStatus(cardInstance, gameCtx?.combat) === "pending",
        blockedNote:
            cardInstance && gameCtx
                ? blockedWithoutBlockerLabel(
                      cardInstance.id,
                      gameCtx.combat,
                      gameCtx.allPlayers
                  )
                : null,
        combatRestrictions: combatRestrictionLines(cardInstance),
        preventionShields: preventionShieldLines(
            cardInstance?.id,
            gameCtx?.targetPreventionShields
        ),
        chosenX: chosenXLine(cardInstance),
        choiceLines: buildChoiceLines(
            oracleParagraphs ?? [],
            cardInstance,
            def ?? undefined,
            gameCtx?.allPlayers
        ),
        isToken: cardInstance?.isToken === true,
        abilityWordCounters,
        isManualGame: !!gameCtx?.isManualGame,
        insetHalf: buildInsetHalf(defId),
        otherFaceHalf: withCapabilitiesGate(
            buildOtherFaceHalf(defId, cardInstance),
            !cardInstance?.isToken && !gameCtx?.isManualGame
        ),
        splitHalves: buildSplitHalves(defId),
        engineView: def ? computeEngineViewBadge(def) : null,
        engineTree: def ? buildEngineViewTree(def) : null,
        capabilities:
            def && !cardInstance?.isToken && !gameCtx?.isManualGame
                ? buildPreviewCapabilities(def)
                : null,
        engineReportGameId: gameCtx?.gameId ?? null,
    };
}

/**
 * The PRIMARY preview face of a face-down object (issue #2904) — the object as
 * it honestly is, never the real card with its text crossed out.
 *
 * Before this, the current face was built from the identification id merged
 * with the face-down instance, which produced a chimera: the real card's name,
 * art and mana pips, over the real card's printed abilities rendered
 * STRUCK-THROUGH — because the instance carries the CR 708.2a vanilla
 * characteristics, so the ability differ marked every printed ability as lost.
 * A face-down permanent has no name, no mana cost and no text at all; text
 * that is merely crossed out states a different rules object.
 *
 * Two shapes, because the rules give them different characteristics:
 *  - a face-down PERMANENT (CR 708.2a): a 2/2 Creature, and the live instance
 *    is genuinely that object — so its counters, layer effects and granted
 *    abilities (CR 611/613) ride along on top.
 *  - a face-down EXILED CARD (CR 406.3a, "A card exiled face down has no
 *    characteristics"): no type line beyond "Card", no P/T, no instance at
 *    all — its stored `types`/`power`/… are the REAL card's, kept in state for
 *    the entitled viewer, and folding them in here would state the identity.
 *
 * `face` is the producer-keyed art (`~/lib/face-down.ts`). `printedImageSrc`
 * is deliberately null: the Live text / Printed card toggle would otherwise
 * offer the real printed scan, which is the whole leak.
 */
export function buildFaceDownPreviewBody(
    face: FaceDownFace,
    cardInstance?: CardInstance,
    gameCtx?: PreviewGameCtx | null
): PreviewBodyContent {
    // CR 708.2a gives a face-down SPELL the same 2/2 creature characteristics
    // as the permanent, and `turnFaceDown` has already rebuilt them on the
    // stack item — so the discriminator is "does this instance carry the
    // sentinel's characteristics", not its zone (issue #2904 review). True on
    // the battlefield AND the stack; false for the CR 406.3a exile leg, whose
    // instance keeps the REAL card's types/P-T for its entitled viewer.
    const hasSentinelBody =
        !!cardInstance &&
        cardInstance.faceDown === true &&
        isFaceDownSentinelId(cardInstance.card.id);
    // The body is read off the sentinel the instance presents: a CR 701.58a
    // cloaked permanent's states its ward {2}, the vanilla one states nothing.
    const base = buildPreviewBody(
        hasSentinelBody && cardInstance
            ? cardInstance.card.id
            : FACE_DOWN_CARD_ID,
        hasSentinelBody ? cardInstance : undefined,
        hasSentinelBody ? gameCtx : undefined
    );
    const imageSrc =
        face.kind === "print" ? getArtImageUrl(face.imagePrintId) : face.src;
    const imageFallbackSrc =
        face.kind === "print"
            ? getArtCropImageUrl(face.imagePrintId)
            : face.src;
    const anonymous: PreviewBodyContent = {
        ...base,
        imageSrc,
        imageFallbackSrc,
        printedImageSrc: null,
        printedImageId: null,
        manaCost: null,
        oracleParagraphs: null,
        abilityWordCounters: null,
        // The Engine View badge is a claim about how the engine reads a card's
        // effect; the sentinel's is not the hidden card's, so say nothing. The
        // TREE would leak strictly more (issue #2704): the hidden card's whole
        // ability list, to a viewer not entitled to its identity.
        engineView: null,
        engineTree: null,
        capabilities: null,
        // A face-down object has no other face to show (CR 708.2); the front
        // of a transformed card would name the hidden identity (issue #9959).
        otherFaceHalf: null,
    };
    if (hasSentinelBody) return anonymous;
    return {
        ...anonymous,
        cardName: "Face-down card",
        displayName: "Face-down card",
        types: [],
        subtypes: [],
        staticAbilities: [],
        typeLine: "Card",
        bodyAbilities: {
            keywords: [],
            statics: [],
            activated: [],
            triggered: [],
        },
        hasBody: false,
        hasPT: false,
        loyaltyDisplay: null,
        effPower: undefined,
        effToughness: undefined,
        basePower: undefined,
        baseToughness: undefined,
        ptModified: false,
        counterDisplays: [],
        ownerName: null,
    };
}

/** Builds a preview face for a command-zone emblem (CR 114, issue #1221).
 *  An emblem is NOT a card registry entry, so `buildPreviewBody` (which
 *  resolves a `CardDefinition`) can't be used — this hand-builds the same
 *  `PreviewBodyContent` struct directly from the wire-denormalized emblem
 *  fields (name, oracle text, art print id). Feeds the exact same preview
 *  surfaces (anchored dock, hover dock, mobile overlay) via
 *  `CardPreview`'s `bodyOverride`. The art uses the same `art` WebP →
 *  `art_crop` JPG fallback as every card face; when the emblem declares no
 *  `imagePrintId` the face renders the in-app placeholder (`imageSrc` null).
 *  No P/T, mana cost, counters, or granted-ability chips — an emblem is pure
 *  continuous/triggered text, shown as its oracle paragraphs. */
export function buildEmblemPreviewBody(
    emblem: EmblemInstance
): PreviewBodyContent {
    const id = emblem.imagePrintId;
    const oracleParagraphs = emblem.text
        .split("\n")
        .filter((p) => p.length > 0);
    return {
        cardName: emblem.name,
        displayName: emblem.name,
        imageSrc: id ? getArtImageUrl(id) : null,
        imageFallbackSrc: id ? getArtCropImageUrl(id) : null,
        printedImageSrc: id ? getPrintedCardImageUrl(id) : null,
        printedImageId: id ? { id, face: "front" } : null,
        types: [],
        subtypes: [],
        staticAbilities: [],
        manaCost: null,
        typeLine: "Emblem",
        oracleParagraphs: oracleParagraphs.length > 0 ? oracleParagraphs : null,
        bodyAbilities: {
            keywords: [],
            statics: [],
            activated: [],
            triggered: [],
        },
        hasBody: false,
        hasPT: false,
        ptModified: false,
        counterDisplays: [],
        colorName: null,
        ownerName: null,
        abilityWordCounters: null,
        // Emblems are GRE-only (CR 114 command zone) — a Manual Game has no
        // GRE state to emit one from, so this is never true in practice; kept
        // explicit rather than defaulted so the field's meaning stays uniform
        // across every `PreviewBodyContent` producer.
        isManualGame: false,
    };
}

/** Preview body for a state designation (The Monarch / City's Blessing) — the
 *  emblem-parallel for a game-state status a player holds (issue #1199 / #1305).
 *  Mirrors {@link buildEmblemPreviewBody}: marker-card art with the same WebP →
 *  JPG fallback, oracle paragraphs, a `Designation` type line, and no P/T /
 *  mana / counters. `imagePrintId` is always present for a designation, so the
 *  in-app placeholder branch is never taken. */
export function buildDesignationPreviewBody(designation: {
    name: string;
    text: string;
    imagePrintId: string;
    imagePrintFace?: CardImageFace;
}): PreviewBodyContent {
    const id = designation.imagePrintId;
    const face = designation.imagePrintFace ?? "front";
    const oracleParagraphs = designation.text
        .split("\n")
        .filter((p) => p.length > 0);
    return {
        cardName: designation.name,
        displayName: designation.name,
        imageSrc: getArtImageUrl(id, face),
        imageFallbackSrc: getArtCropImageUrl(id, face),
        printedImageSrc: getPrintedCardImageUrl(id, face),
        printedImageId: { id, face },
        types: [],
        subtypes: [],
        staticAbilities: [],
        manaCost: null,
        typeLine: "Designation",
        oracleParagraphs: oracleParagraphs.length > 0 ? oracleParagraphs : null,
        bodyAbilities: {
            keywords: [],
            statics: [],
            activated: [],
            triggered: [],
        },
        hasBody: false,
        hasPT: false,
        ptModified: false,
        counterDisplays: [],
        colorName: null,
        ownerName: null,
        abilityWordCounters: null,
        // Designations (Monarch, City's Blessing) are GRE-only status the
        // Manual Board never tracks — see buildEmblemPreviewBody above.
        isManualGame: false,
    };
}

/** Names the type(s) a PERMANENT locked in as it entered, in its own printed
 *  oracle text (CR 614.12a — the choice is made before it enters, so a
 *  permanent on the battlefield always has one).
 *
 *  TWO templates, because the engine ships both cardinalities of the same
 *  `chosenSubtypes` field and a preview that reads only the pair leaves every
 *  single-type card saying nothing about its own answer:
 *
 *  - an ORDERED PAIR of basic land types (ADR 0050, Illusionary Terrain) is
 *    SPLICED: "the first chosen type" → "the Forest type", "the second chosen
 *    type" → "the Island type";
 *  - a SINGLE creature type (CR 205.3m — Engineered Plague, Conspiracy) is
 *    ANNOTATED in place, exactly as `resolveChosenMode` / `resolveChosenName`
 *    annotate theirs: "All creatures of the chosen type (Elf) get -1/-1". The
 *    printed wording is preserved and the live answer added; the green
 *    choice line (`buildChoiceLines`, issue #10980) states it on its own.
 *
 *  The pair branch returns first: its own text CONTAINS "chosen type" inside
 *  "first chosen type", so a single-type annotation run over it would tag the
 *  placeholder it just spliced away. Until the choice is answered (or on a card
 *  without either template) the paragraphs pass through unchanged. */
function resolveChosenSubtypes(
    paragraphs: string[],
    chosen: string[] | undefined
): string[] {
    if (!chosen || chosen.length === 0) return paragraphs;
    if (chosen.length >= 2) {
        const [first, second] = chosen;
        return paragraphs.map((p) =>
            p
                .replace(/first chosen type/g, `${first} type`)
                .replace(/second chosen type/g, `${second} type`)
        );
    }
    const [only] = chosen;
    const phrase = /chosen type/i;
    if (paragraphs.some((p) => phrase.test(p))) {
        return paragraphs.map((p) =>
            p.replace(
                new RegExp(phrase.source, "gi"),
                (match) => `${match} (${only})`
            )
        );
    }
    return paragraphs;
}

/** CR 700.2c — names the mode a PERMANENT locked in as it entered, in its own
 *  printed oracle text.
 *
 *  "Prevent all damage … by sources of the last chosen color" says nothing
 *  about WHICH colour is currently chosen, and on Chromatic Armor that colour
 *  changes during the game (its `{X}` re-choose). The chosen mode is stored on
 *  the instance as `chosenModeId`, and the definition's matching mode carries
 *  the human label, so the preview annotates the phrase in place — the printed
 *  wording is preserved, the live answer added: "… the last chosen color
 *  (white)".
 *
 *  A text the phrase-match didn't catch is left alone: the green choice line
 *  (`buildChoiceLines`, issue #10980) states the value on its own. */
function resolveChosenMode(
    paragraphs: string[],
    def: { modes?: ReadonlyArray<{ id: string; label: string }> } | undefined,
    chosenModeId: string | undefined
): string[] {
    if (!chosenModeId || !def?.modes) return paragraphs;
    const mode = def.modes.find((m) => m.id === chosenModeId);
    if (!mode) return paragraphs;
    const label = mode.label || mode.id;
    const phrase = /chosen colou?r/i;
    if (paragraphs.some((p) => phrase.test(p))) {
        return paragraphs.map((p) =>
            p.replace(
                new RegExp(phrase.source, "gi"),
                (match) => `${match} (${label})`
            )
        );
    }
    return paragraphs;
}

/** CR 614.12 / 201.3 — names the card a PERMANENT locked in as it entered, in
 *  its own printed oracle text.
 *
 *  "Spells with the chosen name can't be cast" (Meddling Mage) says nothing
 *  about WHICH name is chosen, and the name is per-instance: two Mages on the
 *  same board lock different cards. The pick is stored on the instance as
 *  `chosenName` (forwarded intact by `slimCard`), so the preview annotates the
 *  phrase in place — printed wording preserved, live answer added: "… the
 *  chosen name (Lightning Bolt)".
 *
 *  The green choice line (`buildChoiceLines`, issue #10980) states the value
 *  on its own. A permanent with no name locked in (never chosen, or cleared by a zone change
 *  per CR 400.7) is left alone. */
function resolveChosenName(
    paragraphs: string[],
    chosenName: string | undefined
): string[] {
    if (!chosenName) return paragraphs;
    const phrase = /chosen name/i;
    if (paragraphs.some((p) => phrase.test(p))) {
        return paragraphs.map((p) =>
            p.replace(
                new RegExp(phrase.source, "gi"),
                (match) => `${match} (${chosenName})`
            )
        );
    }
    return paragraphs;
}

/** CR 614.12 — names the opponent a PERMANENT locked in as it entered
 *  ("As this artifact enters, choose an opponent": The Rack, Black Vise), in
 *  its own printed oracle text. The pick is stored on the instance as
 *  `chosenPlayerId` (an opaque seat handle) and resolved to the player's
 *  nickname through the game context: "At the beginning of the chosen player
 *  (Bob)'s upkeep, …". The green choice line (`buildChoiceLines`, issue
 *  #10980) states the value on its own. With no id, or no
 *  player list to resolve it against, the text is left alone. */
function resolveChosenPlayer(
    paragraphs: string[],
    chosenPlayerId: string | undefined,
    players: ReadonlyArray<Pick<Player, "id" | "name">> | undefined
): string[] {
    if (!chosenPlayerId) return paragraphs;
    const name = players?.find((p) => p.id === chosenPlayerId)?.name;
    if (!name) return paragraphs;
    const phrase = /chosen player/i;
    if (paragraphs.some((p) => phrase.test(p))) {
        return paragraphs.map((p) =>
            p.replace(
                new RegExp(phrase.source, "gi"),
                (match) => `${match} (${name})`
            )
        );
    }
    return paragraphs;
}

/** Ability-word counters read for the card's CONTROLLER — falling back to
 *  owner, then the viewer, so a card in hand (no distinct controller yet)
 *  still reports its holder's count. */
function abilityWordCountersForController(
    paragraphs: string[],
    cardInstance: CardInstance,
    gameCtx: PreviewGameCtx
): Map<string, AbilityWordCounter> | null {
    const perspectiveId =
        cardInstance.controllerId ?? cardInstance.ownerId ?? gameCtx.playerId;
    // The keyword row (a runtime-granted Storm with no printed storm text) is a
    // surface too: scan the instance's keywords beside the oracle paragraphs.
    const keywordTexts = (cardInstance.staticAbilities ?? []).map(
        capitalizeKeyword
    );
    return computeAbilityWordCounters(
        [...paragraphs, ...keywordTexts],
        gameCtx.allPlayers,
        perspectiveId,
        gameCtx.emblems,
        gameCtx.continuousEffects,
        {
            live: gameCtx.spellsCastThisTurn ?? 0,
            onStack: cardInstance.zone === "stack",
            castTime: (cardInstance as { spellsCastBefore?: number })
                .spellsCastBefore,
        },
        gameCtx.activePlayerId
    );
}
