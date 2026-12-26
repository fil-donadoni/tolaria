import type { CardInstance, PendingChoice } from "~/types/game";
import { Button } from "~/components/ui/button";
import CardImage from "~/components/cards/card-image";
import { formatOracleText } from "~/lib/oracle-text";
import { replacementOptionSourceCard } from "~/lib/replacement-order-options";

/** The option row of a `replacement-order` pending choice (CR 616.1, ADR
 *  0190): one button per offered effect, submitted on click. An effect that
 *  acts from a graveyard card (dredge, CR 702.52a) shows that card and its N,
 *  so the player sees what returns to hand; the CR 616.1e "Draw normally"
 *  answer is a secondary button, set apart from the effects. Stateless — the
 *  parent owns the submit and the pending state. */
export default function ReplacementOrderOptions({
    options,
    graveyard,
    disabled,
    onPick,
}: {
    options: NonNullable<PendingChoice["options"]>;
    /** The chooser's graveyard, where a dredge option's card sits. */
    graveyard: readonly CardInstance[];
    disabled: boolean;
    onPick: (id: string) => void;
}) {
    return (
        <div className="flex flex-wrap items-end justify-center gap-2 mt-1">
            {options.map((opt) => {
                const card = replacementOptionSourceCard(opt, graveyard);
                if (card !== undefined)
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            disabled={disabled}
                            aria-label={opt.label}
                            onClick={() => onPick(opt.id)}
                            className="flex flex-col items-center gap-1 w-24 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            <span className="w-24 aspect-5/7 overflow-hidden">
                                <CardImage
                                    card={card}
                                    sizes="96px"
                                    includeThumb={false}
                                />
                            </span>
                            <span className="text-xs text-text">
                                Dredge {opt.dredge}
                            </span>
                        </button>
                    );
                return (
                    <Button
                        key={opt.id}
                        type="button"
                        variant={
                            opt.declinesReplacement ? "secondary" : "primary"
                        }
                        disabled={disabled}
                        onClick={() => onPick(opt.id)}
                    >
                        {formatOracleText(opt.label)}
                    </Button>
                );
            })}
        </div>
    );
}
