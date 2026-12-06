import CardImage from "~/components/cards/card-image";
import { getImageUrl, getImageSrcSet } from "~/lib/images";

interface CardTileFaceProps {
    /** Registry Card ID or print id to render; `null` when the card has no
     *  `CardDefinition` (a banlist entry the engine never built). */
    cardId: string | null;
    /** What to show when `cardId` is `null`: the synced Scryfall face when
     *  known, else the name in a placeholder frame (PRD #1138). */
    fallback?: { name: string; scryfallId?: string };
    sizes?: string;
    lazy: boolean;
    holdPreview: boolean;
}

/** The printed face inside a `CardTile`. Our own art when the card resolves;
 *  else the Scryfall image through the project's image authority
 *  (`~/lib/images`, the source `CardImage` uses too); else a name-only frame,
 *  so a list keyed by NAME (the banlist) still reads as complete. */
export default function CardTileFace({
    cardId,
    fallback,
    sizes,
    lazy,
    holdPreview,
}: CardTileFaceProps) {
    if (cardId !== null) {
        return (
            <CardImage
                card={{ id: cardId }}
                lazy={lazy}
                sizes={sizes}
                holdPreview={holdPreview}
            />
        );
    }
    if (fallback?.scryfallId) {
        return (
            <img
                data-card-face="printed"
                src={getImageUrl(fallback.scryfallId)}
                srcSet={getImageSrcSet(fallback.scryfallId)}
                sizes={sizes}
                alt={fallback.name}
                loading={lazy ? "lazy" : undefined}
                className="h-full w-full card-corner object-cover"
            />
        );
    }
    return (
        <div className="flex h-full w-full items-center justify-center card-corner border border-border-subtle/40 bg-surface-elevated p-2 text-center text-xs leading-tight text-text-muted">
            {fallback?.name}
        </div>
    );
}
