import { colors } from "~/types/cards";
import type { ManaCost } from "~/types/cards";
import ManaSymbol from "../cards/mana-symbol";
import { expandPips } from "~/lib/mana-option-label";

/** Above this many, the pips of one option are counted instead of drawn: a
 *  storage land's "{B} x7" stays one readable group. */
const MAX_DRAWN_PIPS = 4;

/** What one mana option produces, as overlapping symbols. */
export default function ManaPips({
    mana,
    className,
}: {
    mana: ManaCost;
    /** The size of one symbol. */
    className: string;
}) {
    const pips = expandPips(mana);
    if (pips.length === 0)
        return <ManaSymbol symbol="0" className={className} />;
    if (pips.length > MAX_DRAWN_PIPS) {
        return (
            <>
                {colors
                    .filter((c) => (mana[c] ?? 0) > 0)
                    .map((c) => (
                        <span
                            key={c}
                            className="inline-flex items-center gap-1"
                        >
                            <ManaSymbol symbol={c} className={className} />
                            <span className="type-secondary font-semibold text-parchment">
                                ×{mana[c]}
                            </span>
                        </span>
                    ))}
            </>
        );
    }
    return (
        <span className="inline-flex -space-x-2">
            {pips.map((c, i) => (
                <ManaSymbol key={i} symbol={c} className={className} />
            ))}
        </span>
    );
}
