import ColorRingOverlay from "./color-ring-overlay";
import { useState } from "react";
import { ART_CROP_RATIO } from "~/lib/images";
import CardImageLoader from "./card-image-loader";
import TokenPlaceholder from "./token-placeholder";
import CardPreviewAbilities from "./card-preview-abilities";
import CardPreviewAbilityCosts from "./card-preview-ability-costs";
import CardPreviewManaCost from "./card-preview-mana-cost";
import CardPreviewCapabilities from "./card-preview-capabilities";
import CardPreviewBackFace from "./card-preview-back-face";
import CardPreviewCounters from "./card-preview-counters";
import CardPreviewEnteredThisTurn from "./card-preview-entered-this-turn";
import CardPreviewEngineView from "./card-preview-engine-view";
import CardPreviewHalfSection from "./card-preview-half-section";
import CardPreviewNotedMana from "./card-preview-noted-mana";
import OracleParagraph from "./oracle-paragraph";
import type { PreviewBodyContent } from "~/lib/preview-body";

// One card-preview FACE: the art crop + rules text for a single identity.
// `CardPreviewBody` renders one of these normally, or two side by side
// (current + original) for a copy permanent (CR 707.2). `size` scales the text
// chrome ("sm" = compact desktop dock, "md" = larger mobile overlay).
export type CardPreviewFaceProps = PreviewBodyContent & {
    size: "sm" | "md";
    onImageLoaded?: () => void;
    imageLoaded?: boolean;
    /** How the face arranges its two halves inside the host's flex container.
     *
     *  `"stacked"` (default, every board/lobby surface — unchanged) is a
     *  COLUMN host: full-width art box on its fixed `ART_CROP_RATIO`, rules
     *  text below.
     *
     *  `"split"` is a ROW host — the Inspect Overlay in landscape (PRD #2405,
     *  issue #2583): the art takes a fixed share of the width at full height
     *  and the text takes the rest and scrolls, so a long oracle text never
     *  crops the art and the art never pushes the text off a 390px-tall
     *  screen. The face stays ONE component across both because everything
     *  between the two halves — oracle paragraphs, P/T, counters, noted mana,
     *  owner — is identical; only the two wrappers' classes differ. */
    layout?: "stacked" | "split";
    /** Render the Engine View slot (`engineView`) in its COMPACT form — the
     *  desktop lateral zoom (`CardPreviewDock`, ADR 0103 issue #2728): a
     *  badge chip and an "Alt: engine view" hint, no header/tree well. Every
     *  other host (mobile overlay, anchored pin, `InspectOverlay`) renders
     *  the full slot by omitting this. */
    compactEngineView?: boolean;
};

export default function CardPreviewFace({
    cardName,
    displayName,
    imageSrc,
    imageFallbackSrc,
    types,
    subtypes,
    staticAbilities,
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
    loyaltyDisplay,
    counterDisplays,
    notedMana,
    colorName,
    colorRing,
    ownerName,
    isToken,
    attachedToName,
    skipNextUntap,
    enteredThisTurn,
    exertPending,
    blockedNote,
    combatRestrictions,
    preventionShields,
    chosenX,
    choiceLines,
    abilityWordCounters,
    engineView,
    engineTree,
    capabilities,
    insetHalf,
    otherFaceHalf,
    splitHalves,
    size,
    onImageLoaded,
    imageLoaded = true,
    layout = "stacked",
    compactEngineView = false,
}: CardPreviewFaceProps) {
    const split = layout === "split";
    const compact = size === "sm";
    const textPad = compact ? "p-3" : "p-4";
    const textBase = compact ? "text-xs" : "text-sm";
    const nameSize = compact ? "" : "text-base";
    const manaSize = compact ? "text-sm" : "text-base";
    const ptSize = compact ? "text-sm" : "text-base";
    const ptBaseSize = compact ? "text-xs" : "text-sm";
    const sectionSize = compact ? "text-xs" : "text-sm";

    // `art` WebP-first with art_crop-JPG fallback (old printings lack the
    // `art` rendition — see src/lib/images.ts). Keyed to the primary URL (not
    // a boolean) so a face that switches identity re-tries WebP for the new
    // card instead of inheriting the previous card's failure — the same state
    // pattern CardImage uses.
    const [jpgFallbackFor, setJpgFallbackFor] = useState<string | null>(null);

    return (
        <>
            {/* Fixed ART_CROP_RATIO box: the `art` WebP (626×457) and the
                art_crop JPG (563×451) differ slightly in aspect, so the img
                object-covers the box and the layout never shifts on fallback.

                The img is taken OUT OF FLOW (`absolute inset-0`) and the box
                clips — not a detail. Every preview surface (dock, anchored,
                mobile overlay) is a COLUMN FLEX container, so this box is a
                flex item with `min-height: auto`: its automatic minimum size is
                its content's min-content height, which overrides the
                aspect-ratio height. An in-flow img can't resolve `h-full`
                against that indefinite height, falls back to its intrinsic
                aspect, and stretches the box — `object-fit` never gets a say,
                since the element is sized TO the image. Landscape art (nearly
                the whole catalogue) lands close enough to 563/451 that nothing
                shows; a Saga's art_crop is PORTRAIT (Urza's Saga is 312×752)
                and blew the preview into a tall column. Out of flow the
                min-content height is 0, so the ratio is authoritative again and
                `object-cover` centre-crops whatever aspect the source has.
                Same shape as `stack-row.tsx`, which already had it right. */}
            <div
                className={
                    split
                        ? "relative w-[45%] shrink-0 self-stretch overflow-hidden"
                        : "relative w-full overflow-hidden"
                }
                // In `split` the host row's height is authoritative, so the
                // ratio must NOT also constrain the box (it would fight
                // `self-stretch` and reintroduce the overflow this layout
                // exists to remove).
                style={split ? undefined : { aspectRatio: ART_CROP_RATIO }}
            >
                {imageSrc ? (
                    <>
                        <img
                            src={
                                jpgFallbackFor === imageSrc
                                    ? (imageFallbackSrc ?? imageSrc)
                                    : imageSrc
                            }
                            className="absolute inset-0 w-full h-full block select-none object-cover"
                            // An ART CROP, not a card: its corners are the host panel's
                            // business, so the `check:ui` square-corner floor skips it
                            // (`scripts/ui-gate/probe.js`, issue #4423).
                            data-card-face="art"
                            alt={cardName}
                            decoding="async"
                            style={{
                                WebkitTouchCallout: "none",
                            }}
                            onLoad={onImageLoaded}
                            onError={() => {
                                // `art` WebP missing (old printing) → retry as
                                // art_crop jpg; a second failure ends the loader.
                                if (
                                    jpgFallbackFor !== imageSrc &&
                                    imageFallbackSrc
                                )
                                    setJpgFallbackFor(imageSrc);
                                else onImageLoaded?.();
                            }}
                        />
                        {!imageLoaded && <CardImageLoader />}
                    </>
                ) : (
                    <TokenPlaceholder
                        name={displayName}
                        types={types}
                        subtypes={subtypes}
                        power={effPower ?? basePower}
                        toughness={effToughness ?? baseToughness}
                        staticAbilities={staticAbilities}
                    />
                )}
                {colorRing && <ColorRingOverlay display={colorRing} square />}
            </div>
            <div
                className={`${textPad} ${textBase} text-text space-y-2 overflow-y-auto ${
                    split ? "min-h-0 min-w-0 flex-1" : ""
                }`}
            >
                <div className="flex items-baseline justify-between gap-2">
                    <span className={`font-semibold ${nameSize} truncate`}>
                        {displayName}
                    </span>
                    {manaCost && (
                        <CardPreviewManaCost
                            printed={manaCost}
                            live={liveManaCost}
                            className={`shrink-0 ${manaSize} leading-none`}
                        />
                    )}
                </div>
                <div className="text-text-muted">{typeLine}</div>
                {oracleParagraphs && (
                    <div className="border-t border-border-subtle pt-2 space-y-1.5 text-text">
                        {oracleParagraphs.map((p, i) => (
                            <div key={`oracle-${i}`}>
                                <OracleParagraph
                                    text={p}
                                    counters={abilityWordCounters}
                                />
                                {/* CR 614.12 (issue #10980) — the persistent
                                    as-enters choice, under the paragraph that
                                    asks for it. */}
                                {choiceLines
                                    ?.filter((line) => line.anchorIndex === i)
                                    .map((line) => (
                                        <div
                                            key={line.kind}
                                            data-choice-line={line.kind}
                                            className="font-semibold text-success-strong"
                                        >
                                            {line.label}: {line.value}
                                        </div>
                                    ))}
                            </div>
                        ))}
                    </div>
                )}
                {hasBody && (
                    <CardPreviewAbilities
                        abilities={bodyAbilities}
                        counters={abilityWordCounters}
                    />
                )}
                <CardPreviewAbilityCosts changes={abilityCostChanges ?? []} />
                <CardPreviewCapabilities
                    capabilities={capabilities}
                    compact={compactEngineView}
                />
                {/* CR 716.2 / 723.2 — the other half of a two-part card frame
                    (`Adventure` / `Adventurer card`, off `INSET_SPELL_KINDS`);
                    CR 709 (issue #5490) — a split card's halves, each under its
                    own cost, never one merged paragraph list. */}
                {insetHalf && (
                    <CardPreviewHalfSection half={insetHalf} size={size} />
                )}
                {splitHalves?.map((half) => (
                    <CardPreviewHalfSection
                        key={half.label}
                        half={half}
                        size={size}
                    />
                ))}
                {otherFaceHalf && (
                    <CardPreviewBackFace
                        half={otherFaceHalf}
                        size={size}
                        compactCapabilities={compactEngineView}
                    />
                )}
                <CardPreviewEngineView
                    badge={engineView}
                    tree={engineTree}
                    compact={compactEngineView}
                />
                {hasPT && (
                    <div
                        className={`text-right font-semibold ${ptSize} border-t border-border-subtle pt-2 flex justify-end items-baseline gap-2`}
                    >
                        <span
                            className={
                                ptModified ? "text-success-strong" : "text-text"
                            }
                        >
                            {effPower ?? 0}/{effToughness ?? 0}
                        </span>
                        {ptModified && (
                            <span
                                className={`text-danger-strong ${ptBaseSize} font-normal`}
                            >
                                ({basePower}/{baseToughness})
                            </span>
                        )}
                    </div>
                )}
                {loyaltyDisplay && (
                    <div
                        className={`text-right font-semibold ${ptSize} border-t border-border-subtle pt-2 flex justify-end items-baseline gap-2`}
                    >
                        <span
                            className={
                                !loyaltyDisplay.modified
                                    ? "text-text"
                                    : loyaltyDisplay.current >
                                        (loyaltyDisplay.base ?? 0)
                                      ? "text-success-strong"
                                      : "text-danger-strong"
                            }
                        >
                            Loyalty {loyaltyDisplay.current}
                        </span>
                        {loyaltyDisplay.modified && (
                            <span
                                className={`text-danger-strong ${ptBaseSize} font-normal`}
                            >
                                ({loyaltyDisplay.base})
                            </span>
                        )}
                    </div>
                )}
                <CardPreviewCounters counters={counterDisplays} />
                <CardPreviewEnteredThisTurn
                    entered={!!enteredThisTurn}
                    className={sectionSize}
                />
                <CardPreviewNotedMana noted={notedMana} />
                {/* CR 111.1 / 111.7 — a token is a marker for a permanent
                    not represented by a card, and one that leaves the
                    battlefield ceases to exist as a state-based action. Stated
                    explicitly rather than left to the art, because a token
                    created as a COPY (CR 707.2) wears the copied card's name
                    and art: the preview is the only place a player can learn
                    that bouncing THIS one annihilates it. Pairs with the
                    on-card `TokenBadge` (board/token-badge.tsx). */}
                {isToken && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-secondary-accent-strong`}
                    >
                        Token — ceases to exist if it leaves the battlefield.
                    </div>
                )}
                {colorName && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-accent-strong`}
                    >
                        Color: {colorName}
                    </div>
                )}
                {attachedToName && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-accent-strong`}
                    >
                        Attached to: {attachedToName}
                    </div>
                )}
                {exertPending && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-signal-pending`}
                    >
                        Exert chosen — it won't untap during its controller's
                        next untap step. You can still undo this until you
                        confirm attackers.
                    </div>
                )}
                {blockedNote && (
                    <div
                        data-blocked-note
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-accent-strong`}
                    >
                        {blockedNote}
                    </div>
                )}
                {skipNextUntap && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-danger-strong`}
                    >
                        Doesn't untap during its controller's next untap step.
                    </div>
                )}
                {combatRestrictions?.map((line) => (
                    <div
                        key={line}
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-danger-strong`}
                    >
                        {line}
                    </div>
                ))}
                {chosenX && (
                    <div
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-accent-strong`}
                    >
                        {chosenX}
                    </div>
                )}
                {preventionShields?.map((line, index) => (
                    <div
                        key={`${index}-${line}`}
                        className={`border-t border-border-subtle pt-2 ${sectionSize} font-semibold text-accent-strong`}
                    >
                        {line}
                    </div>
                ))}
                {ownerName && (
                    <div
                        className={`text-text-muted border-t border-border-subtle pt-2 ${sectionSize} italic`}
                    >
                        Owner: {ownerName}
                    </div>
                )}
            </div>
        </>
    );
}
