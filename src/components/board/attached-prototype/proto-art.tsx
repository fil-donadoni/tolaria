// PROTOTYPE — an attachment's art crop, filling its box.
import { getArtCropImageUrl, resolveCardImageFace } from "~/lib/images";
import { useTokenPrints } from "~/hooks/useTokenPrints";
import { resolveArtPrintId } from "~/lib/tokenArt";
import { displayCardId } from "~/lib/card-utils";
import type { CardInstance } from "~/types/game";

export default function ProtoArt({ card }: { card: CardInstance }) {
    const id = displayCardId(card);
    const print = resolveArtPrintId(id, card, useTokenPrints());
    if (!print) return null;
    return (
        <img
            src={getArtCropImageUrl(print, resolveCardImageFace(id))}
            alt=""
            draggable={false}
            className={`absolute inset-0 size-full object-cover ${card.isTapped ? "rotate-90" : ""}`}
        />
    );
}
