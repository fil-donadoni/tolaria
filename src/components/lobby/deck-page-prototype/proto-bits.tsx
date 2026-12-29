// PROTOTYPE — throwaway. Small blocks more than one variant reads.
import { Banner } from "~/components/ui/banner";
import type { LobbyDeck } from "~/lib/deckTypes";

export function Illegal({ deck }: { deck: LobbyDeck }) {
    if (deck.isLegal) return null;
    return (
        <Banner tone="danger" role="status">
            <p className="font-semibold">
                This deck is not legal for its format.
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
                {deck.reasons.map((r) => (
                    <li key={`${r.code}:${r.message}`}>{r.message}</li>
                ))}
            </ul>
        </Banner>
    );
}
