import type { AbilityCostChange } from "~/lib/preview-live-cost";
import { formatOracleText } from "~/lib/oracle-text";
import CardPreviewManaCost from "./card-preview-mana-cost";

/** Activated abilities whose cost right now differs from the printed one
 *  (CR 601.2f / 602.2b): the ability's own text, then live cost (printed). */
export default function CardPreviewAbilityCosts({
    changes,
}: {
    changes: AbilityCostChange[];
}) {
    if (changes.length === 0) return null;
    return (
        <div
            className="border-t border-border-subtle pt-2 space-y-1"
            data-ability-live-costs
        >
            {changes.map((c) => (
                <div
                    key={c.abilityId}
                    className="flex items-baseline justify-between gap-2"
                >
                    <span className="text-text-muted text-xs truncate">
                        {formatOracleText(c.oracleText.split(":")[0])}
                    </span>
                    <CardPreviewManaCost printed={c.printed} live={c.live} />
                </div>
            ))}
        </div>
    );
}
