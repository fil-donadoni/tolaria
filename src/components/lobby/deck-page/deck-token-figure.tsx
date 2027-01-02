import TokenPlaceholder from "~/components/cards/token-placeholder";
import { tokenSizeLabel, type DeckToken } from "~/lib/deck-page/deckTokens";
import { getImageUrl } from "~/lib/images";
import { resolveTokenPrintId, type TokenPrintIndex } from "~/lib/tokenArt";

/** One token the deck makes: its art, its name, the cards that make it. */
export default function DeckTokenFigure({
    token: { spec, sourceId, makers },
    prints,
}: {
    token: DeckToken;
    prints: TokenPrintIndex;
}) {
    const print =
        spec.imagePrintId ?? resolveTokenPrintId(sourceId, spec.name, prints);
    return (
        <figure>
            <div className="relative aspect-5/7 w-full overflow-hidden card-corner">
                {print ? (
                    <img
                        src={getImageUrl(print)}
                        alt={`${spec.name} token`}
                        loading="lazy"
                        className="size-full object-cover"
                    />
                ) : (
                    <TokenPlaceholder
                        name={spec.name}
                        types={spec.types}
                        subtypes={spec.subtypes}
                        power={tokenSizeLabel(spec.power)}
                        toughness={tokenSizeLabel(spec.toughness)}
                    />
                )}
            </div>
            <figcaption className="mt-1 type-secondary text-text-muted">
                <span className="text-text">{spec.name}</span> from{" "}
                {makers.join(", ")}
            </figcaption>
        </figure>
    );
}
