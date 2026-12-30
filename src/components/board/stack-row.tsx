import { ChevronRight } from "lucide-react";
import { tryGetDefinition, FACE_DOWN_CARD_ID } from "@convex/cards";
import { isFaceDownCard } from "~/lib/face-down";
import { useTokenPrints } from "~/hooks/useTokenPrints";
import { resolveArtPrintId, resolveTokenPrintId } from "~/lib/tokenArt";
import { tryGetStateDesignation } from "@convex/cards/designations";
import { tryGetEmblemDefinition } from "@convex/cards/emblems";
import { motion, useReducedMotion } from "motion/react";
import type { Player, StackItem } from "~/types/game";
import {
    displayCardId,
    getStackAbilityOracleText,
    getStackModeLines,
    manaCostToString,
    stackAbilityKindOf,
    type StackAbilityKind,
} from "~/lib/card-utils";
import { formatOracleText } from "~/lib/oracle-text";
import { eventSubjectName } from "~/lib/event-subject";
import {
    ART_CROP_RATIO,
    getArtCropImageUrl,
    resolveCardImageFace,
    resolveCardImageId,
} from "~/lib/images";
import { SLOT_SPRING } from "~/lib/board-motion";
import { useManualCardInteraction } from "~/lib/manual-card-verbs";
import { V4_EYEBROW_FAINT } from "~/lib/board-chrome-v4";
import ArrivalGlow from "./arrival-glow";
import ControllerChip from "./controller-chip";
import StackRowTargets from "./stack-row-targets";
import StackYieldToggle from "./stack-yield-toggle";
import ManualCardMenu from "./manual-card-menu";
import StackCardImage from "../cards/stack-card-image";
import TokenPlaceholder from "../cards/token-placeholder";

const KIND_LABEL: Record<StackAbilityKind, string> = {
    activated: "Activated ability",
    triggered: "Triggered ability",
    delayed: "Delayed trigger",
    reflexive: "Reflexive trigger",
};

function StackControllerChip({
    item,
    allPlayers,
    viewerId,
}: {
    item: StackItem;
    allPlayers: Player[];
    viewerId: string;
}) {
    const name =
        allPlayers.find((p) => p.id === item.castById)?.name ?? item.castById;
    return <ControllerChip name={name} mine={item.castById === viewerId} />;
}

/** One card-forward row of the readable stack list (phase 2, winner B): art
 *  tile + resolve-order badge, name + mana pips + controller chip, chosen-mode
 *  lines and FULL oracle text (never truncated).
 *
 *  Targets are listed in the row's own Targets block (issue #9326,
 *  `StackRowTargets`): every target, whatever its kind, with WHERE it is — the
 *  stack row number, the card's position in its zone. It supersedes both the
 *  arrows-only rule (an arrow into a graveyard lands on the pile and cannot
 *  say which card) and the phone-only name line of issue #2727. */
export default function StackRow({
    item,
    order,
    isTop,
    isTargetable,
    isSelected = false,
    onSelect,
    onHoverSeed,
    dimmed,
    arrived,
    allPlayers,
    viewerId,
    stack,
}: {
    item: StackItem;
    /** 1-based resolve order — 1 resolves first (top of stack). */
    order: number;
    isTop: boolean;
    isTargetable: boolean;
    /** Picked into the open choice's buffer — a CR 609.7a "source of your
     *  choice" pick of this spell (issue #5601). Reads as the `selected`
     *  role (ADR 0103 §8) rather than the targetable one. */
    isSelected?: boolean;
    onSelect: () => void;
    onHoverSeed: (seeding: boolean) => void;
    /** Dimmed out of the hovered arrow relationship (combat-read dimming). */
    dimmed: boolean;
    arrived: boolean;
    allPlayers: Player[];
    viewerId: string;
    /** The whole stack — the only way to name a `spell`-type target (CR
     *  601.2c), which is another item on this same stack. */
    stack: StackItem[];
}) {
    const reduceMotion = useReducedMotion();
    const tokenPrints = useTokenPrints();
    const kind = stackAbilityKindOf(item);
    // CR 726 (issue #1305) — a source-less inherent designation triggered
    // ability (the Monarch's end-step draw) carries `designationId` but no card
    // (`card.id` is ""). Render its marker-card art + name and label it a plain
    // triggered ability rather than the internal "Delayed trigger".
    const designation = tryGetStateDesignation(item.designationId);
    // Issue #1735 — a face-down spell's `item.card.id` is the sentinel for
    // EVERY viewer, caster included: rules reads (mv/color/type filters) must
    // resolve off it. Name/art are display-only, so they read `identityId`
    // instead, which prefers the caster's own `knownCardId` (their "I may
    // look at my own face-down spell" affordance) and falls back to the
    // sentinel for everyone else — exactly the sibling of `getCardImageDefId`.
    //
    // Issue #2904 narrowed that: the caster's BOARD-FACE entitlement moved to
    // the preview's second face, and this row's art (a `CardImage`) now paints
    // the face-down face for the caster too. The row's TEXT has to follow, or
    // it renders a card back captioned "Exalted Angel {4}{W}{W}" — a face-down
    // spell has no name and no mana cost (CR 708.2a). `displayCardId` stays the
    // read for every other object, face-down or not.
    const identityId = isFaceDownCard(item)
        ? FACE_DOWN_CARD_ID
        : displayCardId(item);
    // CR 114 — an emblem-sourced trigger's `card.id` is an emblem KEY, absent
    // from the card registry; resolve its name/art from the emblem registry so
    // the stack tile shows the emblem card instead of a raw id / missing image.
    const emblem = tryGetEmblemDefinition(identityId);
    const def = tryGetDefinition(identityId);
    // A Manual Game card has no registry definition (issue #2351): the printed
    // name it carries (`ManualCardInstance.name`) is the only name it has, so
    // the row degrades to it rather than to the raw print id.
    const isManual = useManualCardInteraction() !== null;
    const name =
        designation?.name ??
        def?.name ??
        emblem?.name ??
        item.name ??
        identityId;
    const oracle = kind
        ? getStackAbilityOracleText(item)
        : (def?.oracleText ?? null);
    const kindLabel = designation
        ? "Triggered ability"
        : kind
          ? KIND_LABEL[kind]
          : null;
    const modeLines = getStackModeLines(item);
    const subjectName = eventSubjectName(item.eventSubject?.cardId);
    // Per-source marker art (issue #1305) wins over the designation's global
    // printing, so the Monarch tile matches the card that crowned the player:
    // the crowning card's `sourcePrintId` names the edition, and its Token
    // Print called like the designation is that card's own marker (#4120).
    const imageId =
        (designation
            ? resolveTokenPrintId(
                  item.sourcePrintId,
                  designation.name,
                  tokenPrints
              )
            : undefined) ??
        designation?.imagePrintId ??
        emblem?.imagePrintId ??
        // The chosen printing (ADR 0140 §6) and, for a token's own ability,
        // its edition's Token Print — never for a face-down item, whose art
        // is the anonymous face even for its caster.
        (isFaceDownCard(item)
            ? resolveCardImageId(identityId)
            : resolveArtPrintId(identityId, item, tokenPrints));
    // Only the permanent-sourced fallback above can be a transformed
    // permanent's back face (a designation/emblem marker never transforms) —
    // resolving on `identityId` regardless is still correct since neither
    // has a registered `imagePrintFace` (issue #1595).
    const imageFace = resolveCardImageFace(identityId);

    const row = (
        // The shared-layout flight identity lives on the CARD TILE below, not on
        // this row. A row is a wide text block; matching a 5:7 hand card to it
        // made the FLIP interpolate between two different aspect ratios and the
        // card art visibly SQUASHED across the flight. The tile keeps the card's
        // own proportions, so the flight is a pure translate + uniform scale.
        <div
            data-flight-id={item.id}
            // Inert drag-source handle for the Manual Board (issue #2351).
            data-board-card={isManual ? item.id : undefined}
            className="relative shrink-0 transition-opacity duration-150"
            style={{ opacity: dimmed ? 0.3 : 1 }}
        >
            <button
                type="button"
                data-arrow-anchor-stack={item.id}
                disabled={!isTargetable && !isManual}
                onPointerEnter={() => onHoverSeed(true)}
                onPointerLeave={() => onHoverSeed(false)}
                onClick={onSelect}
                // v4 (ADR 0103 §5): a quiet row on the panel corner. The TOP
                // row — the one about to resolve — is the only one that gets
                // the ivory accent edge, so "what happens next" is the single
                // thing the eye lands on. The row is a targetable BUTTON, so
                // its resting edge is `border-strong` (WCAG 1.4.11's 3:1 for a
                // control boundary), not the decorative `--hairline` pair
                // (round-2 review; `.btn-base` in `src/index.css`).
                className={`flex w-full gap-3 rounded-panel border p-2 text-left ${
                    isTop
                        ? "border-accent/50 bg-accent-soft/40"
                        : "border-border-strong"
                } ${
                    isSelected
                        ? "cursor-pointer ring-2 ring-signal-self"
                        : isTargetable
                          ? "cursor-pointer ring-2 ring-signal-target/60 hover:ring-signal-target-strong"
                          : "cursor-default"
                }`}
                data-choice-selected={isSelected ? "true" : undefined}
            >
                <span
                    data-arrow-anchor-point
                    className="relative block w-16 shrink-0 self-start"
                >
                    {kind ? (
                        // Ability/trigger tile: art crop + kind badge (never a
                        // bare card image for a non-spell stack object).
                        <span className="block">
                            <span
                                className="relative block overflow-hidden card-corner"
                                style={{ aspectRatio: ART_CROP_RATIO }}
                            >
                                {imageId ? (
                                    <img
                                        src={getArtCropImageUrl(
                                            imageId,
                                            imageFace
                                        )}
                                        alt=""
                                        className="absolute inset-0 h-full w-full object-cover"
                                    />
                                ) : (
                                    <TokenPlaceholder
                                        name={name}
                                        types={def?.types ?? []}
                                    />
                                )}
                            </span>
                            {/* `-mx-1`: the 11px "TRIGGERED" is wider than the
                                art column less its padding, so the pill borrows
                                4px of each gutter. */}
                            <span className="-mx-1 mt-0.5 block rounded-sm bg-black/70 px-1 py-0.5 text-center type-label font-semibold text-text">
                                {kindLabel}
                            </span>
                        </span>
                    ) : (
                        <motion.span
                            layoutId={item.id}
                            transition={
                                reduceMotion
                                    ? { duration: 0 }
                                    : SLOT_SPRING.motion
                            }
                            className="block"
                        >
                            <StackCardImage
                                card={item}
                                showCopyBadge={item.isCopy}
                                sizes="96px"
                            />
                        </motion.span>
                    )}
                    <span className="absolute -top-1 -left-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent font-display type-secondary font-bold tabular-nums text-surface-base">
                        {order}
                    </span>
                </span>

                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-display text-sm text-text">
                            {name}
                        </span>
                        {def?.manaCost && (
                            <span className="type-secondary">
                                {formatOracleText(
                                    manaCostToString(def.manaCost)
                                )}
                            </span>
                        )}
                        <StackControllerChip
                            item={item}
                            allPlayers={allPlayers}
                            viewerId={viewerId}
                        />
                    </span>

                    {subjectName && (
                        <span
                            data-stack-event-subject={
                                item.eventSubject?.instanceId
                            }
                            className="type-secondary leading-tight text-text"
                        >
                            For {subjectName}
                        </span>
                    )}

                    <StackRowTargets
                        item={item}
                        allPlayers={allPlayers}
                        stack={stack}
                        viewerId={viewerId}
                    />

                    {modeLines?.map((line) => (
                        <span
                            key={line.key}
                            data-mode-id={line.modeId}
                            data-mode-chosen={line.chosen}
                            className={
                                line.chosen
                                    ? "flex gap-1 type-secondary leading-tight font-semibold text-accent"
                                    : "flex gap-1 type-secondary leading-tight text-text-muted/60"
                            }
                        >
                            <span aria-hidden>
                                {line.chosen ? (
                                    <ChevronRight
                                        aria-hidden
                                        className="mt-0.5 size-3"
                                    />
                                ) : (
                                    "•"
                                )}
                            </span>
                            <span className="min-w-0">
                                {formatOracleText(line.oracleText)}
                            </span>
                        </span>
                    ))}

                    {kindLabel && (
                        <span className={V4_EYEBROW_FAINT}>{kindLabel}</span>
                    )}
                    {oracle && !modeLines && (
                        <span className="type-secondary leading-snug whitespace-pre-line text-text-muted">
                            {formatOracleText(oracle)}
                        </span>
                    )}
                </span>
            </button>
            {/* Issue #3556 — a SIBLING of the row button, not a child: the row
                itself is a button (spell targeting), and nesting a control in
                a control is invalid HTML / an axe `nested-interactive` red.
                The wrapper is already `relative`, so the toggle anchors to the
                row's own box. */}
            {!isManual && <StackYieldToggle item={item} />}
            <ArrivalGlow show={arrived} />
        </div>
    );
    // Passthrough on every GRE board; on a Manual Board it wraps the row in the
    // card's verb menu, so a stack card can be sent to any other zone.
    return <ManualCardMenu card={item}>{row}</ManualCardMenu>;
}
