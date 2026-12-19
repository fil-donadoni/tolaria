import { memo, useState } from "react";
import { DEFAULT_CARD_IMAGE_SIZES, resolveCardImageFace } from "~/lib/images";
import { tryGetDefinition } from "@convex/cards";
import { copyExceptName } from "@convex/cards/cardNames";
import type { CardInstance } from "~/types/game";
import {
    cardImageSignature,
    getCardImageDefId,
} from "~/lib/card-image-signature";
import {
    faceDownProducer,
    isFaceDownCard,
    resolveFaceDownFace,
} from "~/lib/face-down";
import CardPreview from "./card-preview";
import CardImageLoader from "./card-image-loader";
import TokenPlaceholder from "./token-placeholder";
import CardBack from "./card-back";
import ColorRingOverlay from "./color-ring-overlay";
import { getEffectiveColorDisplay } from "~/lib/color-override";
import usePrintedFaceSource from "~/hooks/usePrintedFaceSource";
import { useTokenPrints } from "~/hooks/useTokenPrints";
import { resolveArtPrintId } from "~/lib/tokenArt";

// Every printed face is CONTAINED, never PROMOTED to its own compositor layer
// (issue #7590). `contain: paint` keeps the art clipped to the slot and makes
// the slot a stacking context (`card-ring.ts` relies on that); it is a hint,
// not a promotion.
//
// A promoted face (`will-change: transform` + `translateZ(0)`, the default
// until issue #7590) was meant to keep the compositor from shipping a low-res
// tile while ancestors move. Measured with `check:ui`'s rasterisation probe
// (`raster.js`), it does the opposite: Chrome rasterises a `will-change`
// layer ONCE, at the scale its ancestors have at that moment, and never
// re-rasters it when that scale changes. Inside a dialog opening with
// `zoom-in-95` the face was rastered mid-animation and upscaled for good —
// Blur Index 0.54–0.62 on the convoke picker; contained, 0.00–0.02. A
// contained face is rastered with its ancestor and re-rastered when the
// ancestor's animation ends.
//
// Over-promotion also costs memory (issue #6940): at ~240 cards Chrome
// exhausts its tile budget and EVICTS layers, which paints as blank slots.
// `unbounded-card-surfaces-contained-layer.test.tsx` holds the mode.
// Faces whose real art has loaded once in this page. A remount
// of the image — an Equipment moving into its host's cluster — starts with
// `loaded` unset and would flash the spinner over an already-cached source.
const loadedFaces = new Set<string>();

const CONTAINED_LAYER: React.CSSProperties = { contain: "paint" };

type CardImageProps = {
    card: CardInstance | { id: string };
    /**
     * Opt-in native lazy loading (`loading="lazy"`) for the art `<img>`.
     * Defaults to `false` so shared in-game usages — the battlefield mounts
     * CardImage thousands of times per render — keep fetching art eagerly and
     * their behavior is unchanged. The deck-builder search grid (ResultCard)
     * sets it so off-screen results only fetch art as they near the viewport.
     */
    lazy?: boolean;
    /**
     * Show a `Copy` badge on the hover/zoom preview (spell copy on the stack,
     * CR 707.10). Forwarded to CardPreview. Permanent copies show a second
     * printed face instead, driven by `cardInstance.copiedFrom`.
     */
    showCopyBadge?: boolean;
    /**
     * FALLBACK `sizes` hint, used only when the slot cannot be measured — a
     * zero-width box, or a test environment with no layout engine. A real
     * browser render derives the hint from the slot itself
     * (`useCardSlotFloor`), so this prop no longer decides the rendition and
     * a call site that omits it is no longer under-declaring (issue #3553).
     */
    sizes?: string;
    /**
     * FALLBACK for `thumb`'s presence in the srcset, on the same
     * cannot-measure path as `sizes`. Measured slots derive it from
     * `cardSlotFloor`: `thumb` is 146 real pixels, so it stays a candidate
     * exactly while the slot needs 146 device px or fewer.
     */
    includeThumb?: boolean;
    /**
     * Forwarded to {@link CardPreview}: pass `false` on an EDITING surface
     * (deckbuilder tile, draft pack card, search result) where a 250ms touch
     * hold is the DRAG, not a preview (PRD #2405 gesture model A, issue
     * #2583). Defaults to `true` — every board/pile/lobby usage is unchanged.
     */
    holdPreview?: boolean;
};

function isCardInstance(
    card: CardInstance | { id: string }
): card is CardInstance {
    return "controllerId" in card;
}

function getDefId(card: CardInstance | { id: string }): string {
    return getCardImageDefId(card);
}

function CardImageImpl({
    card,
    lazy = false,
    showCopyBadge = false,
    sizes = DEFAULT_CARD_IMAGE_SIZES,
    includeThumb = true,
    holdPreview = true,
}: CardImageProps) {
    const cardInstance = isCardInstance(card) ? card : undefined;
    const defId = getDefId(card);
    const [loadedHere, setLoaded] = useState(false);
    const tokenPrints = useTokenPrints();
    // A face-down object (CR 708.2 permanent/spell, CR 406.3 exiled card)
    // renders a FACE-DOWN FACE for every viewer, its controller included —
    // `getCardImageDefId` has already collapsed `defId` to the sentinel, which
    // has no Scryfall art of its own (issue #2904). WHICH face is a property of
    // the mechanic that hid it, resolved through the one producer-keyed table
    // (`~/lib/face-down.ts`); today every censused producer resolves to the
    // generic card back.
    //
    // This is NOT an early return any more: it used to `return <CardBack />`
    // before the `CardPreview` wrapper below, which left a face-down card the
    // only card on the board with no hover/hold/pin preview at all. The
    // affordance is now always present — for a non-entitled viewer it opens on
    // a single anonymous face, which leaks nothing.
    const faceDownFace = isFaceDownCard(card)
        ? resolveFaceDownFace(faceDownProducer(card))
        : null;
    const def = tryGetDefinition(defId);
    // CR 707.9b — a copy's "except its name is X" names the object it shows.
    const name =
        (cardInstance ? copyExceptName(cardInstance) : undefined) ??
        def?.name ??
        defId;
    // CR 613.1e — a layer-5 colour (`colorOverride` / `grantedColors`) rings
    // the card wherever it is drawn, not only on the battlefield: an
    // every-zone grant (Painter's Servant) colours hand, graveyard and exile
    // cards too. A face-down object is ringed as well: its face-down values
    // are copiable values (CR 708.2) and layer 5 still applies on top, so a
    // face-down 2/2 under Painter's Servant IS the chosen colour — and only
    // that colour, since the sentinel face has no mana cost.
    const colorRing = cardInstance
        ? getEffectiveColorDisplay(cardInstance)
        : null;
    // Tokens (CR 111, 707.1) prefer a printed token's Scryfall id for art
    // when the card defines one (e.g. The Hive → 10E Wasp print). Tokens
    // without a printed image render the in-app TokenPlaceholder.
    //
    // A token with no printed image of its own (every auto-resolved one since
    // issue #4120) gets the Token Print of the edition that created it, off
    // the instance's `sourcePrintId` and the Game-load rows (`tokenArt.ts`).
    //
    // An INSTANCE-level pin wins over both (CR 111 / 707.2): a token COPY
    // presents the copied card's definition, so a definition-keyed lookup would
    // render the creature's own printing — wrong for an Eternalize / Embalm
    // token, which has its own printed token card (a black Zombie frame).
    //
    // A face-down face overrides BOTH: the instance's `imagePrintId` is the
    // hidden card's own printing pin (a token copy's black Zombie frame), which
    // is exactly the identity that must not paint here.
    const imageId = faceDownFace
        ? faceDownFace.kind === "print"
            ? faceDownFace.imagePrintId
            : null
        : resolveArtPrintId(defId, cardInstance, tokenPrints);
    // A transformed permanent's `defId` is swapped to its registered
    // back-face definition (CR 712, `gre/transform.ts`); resolve which
    // Scryfall CDN face segment that definition renders (issue #1595). A
    // face-down face is never a transform back face.
    const face = faceDownFace ? "front" : resolveCardImageFace(defId);
    // The wrapper below IS the slot — the image fills it — so its measured
    // width is what the source must describe (issue #3553), and on a 1x
    // display the art is resampled to that slot's exact device box (issue
    // #8321). Until the source is settled the `<img>` carries none at all: a
    // hint applied after the browser has already picked a candidate cannot
    // un-pick it, and the whole defect is a candidate picked at first paint.
    // The hook owns the WebP → jpg fallback too, keyed to the image id so a
    // memo-retained component that switches identity re-tries for the new
    // card instead of inheriting the previous card's failure.
    const faceKey = imageId ? `${imageId}:${face}` : null;
    const loaded = loadedHere || (faceKey !== null && loadedFaces.has(faceKey));
    const { slotRef, attrs, onError, onLoad } =
        usePrintedFaceSource<HTMLDivElement>({
            imageId,
            face,
            fallbackSizes: sizes,
            fallbackIncludeThumb: includeThumb,
            // A lazy grid fetches art as it scrolls into view; its bitmap is
            // made on the same terms, once the slot nears the viewport.
            lazy,
            onLoad: () => {
                if (faceKey) loadedFaces.add(faceKey);
                setLoaded(true);
            },
            onExhausted: () => setLoaded(true),
        });
    return (
        <CardPreview
            cardId={defId}
            cardName={name}
            cardInstance={cardInstance}
            showCopyBadge={showCopyBadge}
            holdPreview={holdPreview}
        >
            <div
                ref={slotRef}
                className="relative w-full h-full card-corner overflow-hidden"
                style={CONTAINED_LAYER}
            >
                {faceDownFace?.kind === "back" ? (
                    <CardBack />
                ) : imageId ? (
                    // `attrs &&` INSIDE the `imageId` branch, never
                    // `imageId && attrs ?` — a card whose source is not
                    // settled yet must render nothing for that frame, never
                    // the token placeholder, which is the "this card has no
                    // printed art" face.
                    attrs && (
                        <img
                            data-card-face="printed"
                            {...attrs}
                            className="w-full h-full object-cover block select-none"
                            style={{
                                ...attrs.style,
                                WebkitTouchCallout: "none",
                            }}
                            alt={name}
                            decoding="async"
                            {...(lazy ? { loading: "lazy" as const } : {})}
                            draggable={false}
                            onLoad={onLoad}
                            onError={onError}
                        />
                    )
                ) : (
                    <TokenPlaceholder
                        name={name}
                        types={def?.types ?? []}
                        subtypes={def?.subtypes ?? []}
                        power={def?.power}
                        toughness={def?.toughness}
                        staticAbilities={def?.staticAbilities ?? []}
                    />
                )}
                {imageId && !loaded && <CardImageLoader />}
                {colorRing && <ColorRingOverlay display={colorRing} />}
            </div>
        </CardPreview>
    );
}

// Memo on a CHEAP derived signature of every live-instance field the zoom
// preview / badges render (#447) — CardImage is invoked thousands of times per
// render and repaints would re-trigger Chrome's compositor downsample, so the
// comparator stays a single string compare (never a deep object compare). The
// signature covers granted/lost keywords (landwalk AND every other keyword via
// `staticAbilities`), effective P/T inputs (base P/T, counters, temp mods),
// types/subtypes, granted activated/triggered abilities, and the layer-5
// colours (`colorOverride`, `grantedColors`) the colour ring paints.
// Any of those changing re-renders so the preview reflects the live instance;
// fields the preview ignores (tap/combat/summoning flags) are excluded so
// unrelated state churn doesn't repaint. See `card-image-signature.ts`.
const CardImage = memo(
    CardImageImpl,
    (prev, next) =>
        prev.lazy === next.lazy &&
        prev.showCopyBadge === next.showCopyBadge &&
        prev.sizes === next.sizes &&
        prev.includeThumb === next.includeThumb &&
        prev.holdPreview === next.holdPreview &&
        cardImageSignature(prev.card) === cardImageSignature(next.card)
);
export default CardImage;
