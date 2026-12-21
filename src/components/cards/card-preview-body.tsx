import { useLayoutEffect, useState } from "react";
import CardPreviewFace from "./card-preview-face";
import PrintedFaceImage from "./printed-face-image";
import CardPreviewModeToggle, {
    type CardPreviewView,
} from "./card-preview-mode-toggle";
import CardPreviewPrintedPair from "./card-preview-printed-pair";
import CardPreviewRulings from "./card-preview-rulings";
import CardPreviewReportButton from "./card-preview-report-button";
import type { PreviewBodyContent } from "~/lib/preview-body";
import { previewFaceCount } from "~/lib/card-preview-placement";
import { previewFaceShape } from "~/lib/preview-face-count";
import { getPreviewPreferenceDefault } from "~/lib/preview-preference-store";

// Composes the card-preview content shown by all three surfaces (desktop
// anchored dock, hover/hold dock, mobile overlay). Normally one face; for a copy
// permanent (CR 707.2) or a full-text effect (CR 612.6, issue #9795) it renders
// TWO faces side by side, in Live text AND Printed card — the CURRENT
// (presented) identity and the ORIGINAL (printed) identity — each with a small
// label, mirroring Arena's copy treatment. A spell copy on the stack (CR
// 707.10 — Fork, storm) has no distinct printed identity, so it gets a `Copy`
// badge on the single face instead of a second face.
export type CardPreviewBodyProps = PreviewBodyContent & {
    size: "sm" | "md";
    onImageLoaded?: () => void;
    imageLoaded?: boolean;
    /** The SECOND face's content, when this object has one. Three producers, one
     *  composition (issues #2904, #9795): the printed identity of a copy
     *  permanent (`copiedFrom`, CR 707.2), the card's own identity under a
     *  full-text effect (`fullTextAnchor`, CR 612.6), or the real card behind a face-down object for
     *  a viewer entitled to look at it (CR 708.5 / CR 406.3). Null → one face. */
    originalBody?: PreviewBodyContent | null;
    /** Labels over the two faces. Default to the copy treatment's
     *  Current / Original; a face-down object passes its own pair, because
     *  "Current" would claim the anonymous face is this card's live identity
     *  when it is the whole card the viewer is being shown instead of it. */
    primaryFaceLabel?: string;
    secondaryFaceLabel?: string;
    /** Render a `Copy` badge on the single face (spell copy on the stack). */
    showCopyBadge?: boolean;
    /** Forwarded to `CardPreviewFace` — the desktop lateral zoom
     *  (`CardPreviewDock`) renders the Engine View slot compact (issue
     *  #2728); every other host omits it for the full slot. */
    compactEngineView?: boolean;
    /** Controlled mode (issue #9820). A host that passes it keeps the
     *  viewer's last choice (Live text / Printed / Rulings) across cards —
     *  Sideboarding persists it for the session — instead of re-seeding from
     *  Settings at every mount. Omitted: the body owns its mode. */
    view?: CardPreviewView;
    onViewChange?: (view: CardPreviewView) => void;
    /** Reports how many single-card widths the current mode needs (issue
     *  #13746) so a host can size its panel; Printed card widens for a DFC. */
    onFaceCountChange?: (faces: number) => void;
};

const LABEL_CLASS = "px-3 pt-2 type-label font-semibold text-text-muted";

export default function CardPreviewBody({
    size,
    onImageLoaded,
    imageLoaded,
    originalBody,
    showCopyBadge,
    compactEngineView,
    primaryFaceLabel = "Current",
    secondaryFaceLabel = "Original",
    view,
    onViewChange,
    onFaceCountChange,
    ...content
}: CardPreviewBodyProps) {
    // Seeded from the user's saved Settings default (issue #2595,
    // `~/lib/preview-preference-store`), NOT a live binding — the lazy
    // `useState` initializer reads it exactly once, at mount. A preview
    // already open when the Settings value changes elsewhere keeps whatever
    // the viewer toggled it to (see `SettingsPreviewSection`'s docblock).
    const [ownMode, setOwnMode] = useState<CardPreviewView>(
        getPreviewPreferenceDefault
    );
    const toggledMode = view ?? ownMode;
    const setToggledMode = onViewChange ?? setOwnMode;
    // Manual Game (issue #2346): every computed field is genuinely empty for
    // a manual card (ADR 0080 — no hydrated CardDefinition, no oracle text,
    // no granted abilities, no effective P/T), so the live-text face is never
    // worth showing. Force the printed card image and hide the toggle instead
    // of letting the player land on the useless default. `content.isManualGame`
    // is the explicit discriminator forwarded through the shared game context
    // (`~/lib/manual-game-context`) — never a sniff on a missing definition,
    // which would also hide a GRE card whose definition genuinely failed to
    // resolve (a real bug that must stay visible).
    const isManualGame = !!content.isManualGame;
    // Rulings (issue #4816) are keyed on the print the preview already holds,
    // so the entry exists iff `printedImageId` is non-null — never on the
    // definition id: the face-down anonymous face carries null, and a token
    // has no printed card to rule on (CR 111.1).
    // A Manual Game card keeps it too (issue #4817): its printed identity is
    // real even though its live text is not.
    const rulingsPrintId = !content.isToken
        ? (content.printedImageId?.id ?? null)
        : null;
    // A mount reused for content with no print falls back to the computed face.
    const mode: CardPreviewView =
        isManualGame && toggledMode !== "rulings"
            ? "printed"
            : toggledMode === "rulings" && !rulingsPrintId
              ? isManualGame
                  ? "printed"
                  : "computed"
              : toggledMode;
    const faceCount = previewFaceCount(
        mode,
        previewFaceShape(content, originalBody)
    );
    useLayoutEffect(() => {
        onFaceCountChange?.(faceCount);
    }, [faceCount, onFaceCountChange]);
    // "Report a problem" (issue #9162): every viewer, every mode, every host —
    // it rides the toggle's bottom bar, or stands alone where there is no
    // toggle (token, Manual Game without a print, a copy's two faces).
    const report = (
        <CardPreviewReportButton
            cardName={content.displayName}
            cardId={content.engineTree?.cardId}
        />
    );
    const reportBar = (
        <div className="flex justify-end border-t border-border-subtle px-3 py-1">
            {report}
        </div>
    );
    // `printedImageId` rather than `printedImageSrc`: the renderer builds its
    // own responsive srcset from the id (issue #3553), and the two are null
    // together by construction.
    if (mode === "rulings" && rulingsPrintId) {
        return (
            <div className="flex w-full flex-col">
                <CardPreviewRulings printId={rulingsPrintId} />
                <CardPreviewModeToggle
                    mode={mode}
                    onChange={setToggledMode}
                    showRulings
                    hideComputed={isManualGame}
                    trailing={report}
                />
            </div>
        );
    }

    // A two-face preview has the same view switch as a one-face one (issue
    // #9795); one without a print for the presented face (a face-down object's
    // anonymous face) has nothing to switch to, so it keeps the bare report bar.
    const twoFaceToggle =
        content.printedImageSrc && !isManualGame ? (
            <CardPreviewModeToggle
                mode={mode}
                onChange={setToggledMode}
                showRulings={!!rulingsPrintId}
                trailing={report}
            />
        ) : (
            reportBar
        );
    // Two faces, Printed card view: both prints side by side.
    if (originalBody && mode === "printed" && content.printedImageId) {
        return (
            <div className="flex w-full flex-col">
                <CardPreviewPrintedPair
                    presented={content}
                    original={originalBody}
                    presentedLabel={primaryFaceLabel}
                    originalLabel={secondaryFaceLabel}
                    onImageLoaded={onImageLoaded}
                />
                {twoFaceToggle}
            </div>
        );
    }

    if (originalBody) {
        return (
            <div className="flex w-full flex-col">
                <div className="flex w-full items-stretch">
                    <div className="flex flex-1 min-w-0 flex-col border-r border-border-subtle">
                        <div className={LABEL_CLASS}>{primaryFaceLabel}</div>
                        <CardPreviewFace
                            {...content}
                            size={size}
                            onImageLoaded={onImageLoaded}
                            imageLoaded={imageLoaded}
                            compactEngineView={compactEngineView}
                        />
                    </div>
                    <div className="flex flex-1 min-w-0 flex-col">
                        <div className={LABEL_CLASS}>{secondaryFaceLabel}</div>
                        <CardPreviewFace
                            {...originalBody}
                            size={size}
                            compactEngineView={compactEngineView}
                        />
                    </div>
                </div>
                {twoFaceToggle}
            </div>
        );
    }

    if (mode === "printed" && content.printedImageId) {
        return (
            <div className="flex w-full flex-col">
                {content.otherFaceHalf?.printedImageId ? (
                    // CR 712 (issue #3552) — a double-faced card's printed
                    // BACK beside its front, the way the physical card is
                    // read: side by side keeps the host's height unchanged.
                    <div className="grid grid-cols-2 gap-1">
                        <PrintedFaceImage
                            imageId={content.printedImageId.id}
                            face={content.printedImageId.face}
                            alt={
                                isManualGame
                                    ? content.displayName
                                    : `${content.displayName} (printed)`
                            }
                            className="w-full card-corner"
                            onLoad={onImageLoaded}
                        />
                        <PrintedFaceImage
                            imageId={content.otherFaceHalf.printedImageId.id}
                            face={content.otherFaceHalf.printedImageId.face}
                            alt={`${content.otherFaceHalf.name} (printed ${content.otherFaceHalf.face} face)`}
                            className="w-full card-corner"
                            backFaceMarker
                        />
                    </div>
                ) : (
                    <PrintedFaceImage
                        imageId={content.printedImageId.id}
                        face={content.printedImageId.face}
                        alt={
                            isManualGame
                                ? content.displayName
                                : `${content.displayName} (printed)`
                        }
                        className="w-full card-corner"
                        onLoad={onImageLoaded}
                    />
                )}
                {!isManualGame || rulingsPrintId ? (
                    <CardPreviewModeToggle
                        mode={mode}
                        onChange={setToggledMode}
                        showRulings={!!rulingsPrintId}
                        hideComputed={isManualGame}
                        trailing={report}
                    />
                ) : (
                    reportBar
                )}
            </div>
        );
    }

    return (
        <>
            {showCopyBadge && (
                <div className="px-3 pt-2">
                    <span className="inline-block rounded-sm bg-accent-strong/20 px-1.5 py-0.5 type-label font-semibold text-accent-strong">
                        Copy
                    </span>
                </div>
            )}
            <CardPreviewFace
                {...content}
                size={size}
                onImageLoaded={onImageLoaded}
                imageLoaded={imageLoaded}
                compactEngineView={compactEngineView}
            />
            {content.printedImageSrc && !isManualGame ? (
                <CardPreviewModeToggle
                    mode={mode}
                    onChange={setToggledMode}
                    showRulings={!!rulingsPrintId}
                    trailing={report}
                />
            ) : (
                reportBar
            )}
        </>
    );
}
