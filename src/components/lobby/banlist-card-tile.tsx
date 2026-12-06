import { tryGetCardByName } from "@convex/cards/catalogue";
import CardTile from "~/components/cards/card-tile";

interface BanlistCardTileProps {
    cardName: string;
    status: "banned" | "restricted";
    /** Scryfall id captured at sync (PRD #1138 follow-up). Used only when the
     *  card has no `CardDefinition` in our engine, to still show its image. */
    scryfallId?: string;
}

/**
 * One card in a `BanlistCardsDialog` pile (PRD #1138), the banlist's caller of
 * the one `CardTile` (issue #11638). The banlist is keyed by NAME and
 * deliberately includes cards with no `CardDefinition` (the point of the
 * DB-backed list — it reads as complete, unlike the built-pool-intersected
 * code lists): our own art when the name resolves via `tryGetCardByName`, else
 * the synced Scryfall face, else a name-only frame (`card-tile-face.tsx`). A
 * corner tag tints banned (danger) vs restricted (accent), the tints the
 * sibling `DeckBanlistPanel` uses.
 */
export default function BanlistCardTile({
    cardName,
    status,
    scryfallId,
}: BanlistCardTileProps) {
    const def = tryGetCardByName(cardName);
    return (
        <CardTile
            cardId={def?.id ?? null}
            fallback={{ name: cardName, scryfallId }}
            size="small"
            context="preview"
            label={cardName}
            title={cardName}
            tag={{
                label: status,
                tone: status === "banned" ? "danger" : "accent",
            }}
        />
    );
}
