import { Minus, Plus } from "lucide-react";
import type { Color, ModeOption } from "@convex/cards/types";
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { formatOracleText } from "~/lib/oracle-text";

/** Pointer-token height (ADR 0101 §2): 44px on touch. */
const STEP = "min-w-[max(var(--control-h),40px)] px-0";

type MultiModeRowProps = {
    mode: ModeOption & { color?: Color };
    /** How many times this mode is picked so far. */
    count: number;
    /** CR 700.2d — the list allows the same mode more than once, so the row
     *  shows a counter instead of a toggle. */
    repeats: boolean;
    /** CR 700.2a — false for a mode that can't be chosen right now. */
    legal: boolean;
    /** Whether one more pick of this mode fits the declared count. */
    canAdd: boolean;
    /** CR 700.2i — the mode's {P} weight on a pawprint list, else absent. */
    pawprints?: number;
    onAdd: () => void;
    onRemove: () => void;
};

/** One mode of a multi-select mode list (ADR 0094, issue #2264). A distinct-
 *  modes list gives the row a switch; a repeats list gives it a `[−] N [+]` counter
 *  so Fiery Confluence's "the same mode +1 / +2 / +3" is one row, not three. */
export default function MultiModeRow({
    mode,
    count,
    repeats,
    legal,
    canAdd,
    pawprints,
    onAdd,
    onRemove,
}: MultiModeRowProps) {
    const picked = count > 0;
    const text = mode.oracleText || mode.label;
    // A switch in a label: the whole row toggles it, its text names it.
    const Row = repeats ? "div" : "label";
    return (
        <Row
            data-mode-id={mode.id}
            data-mode-count={count}
            className={`flex min-h-11 items-center gap-4 border-b border-[var(--hairline)] py-3 last:border-b-0 short-viewport:py-1.5 ${legal ? "" : "opacity-50"}`}
        >
            <span
                className={`flex-1 type-body ${picked ? "text-parchment" : "text-text-muted"}`}
            >
                {mode.color && (
                    <ManaSymbol
                        symbol={mode.color}
                        className="mr-1.5 inline-block size-4"
                    />
                )}
                {formatOracleText(text)}
                {pawprints !== undefined && (
                    <span
                        data-mode-pawprints={pawprints}
                        className="block type-secondary text-text-muted"
                    >
                        {pawprints === 1
                            ? "1 pawprint"
                            : `${pawprints} pawprints`}
                    </span>
                )}
            </span>
            {repeats ? (
                <span className="flex shrink-0 items-center gap-1.5">
                    <Button
                        size="large"
                        type="button"
                        variant="secondary"
                        className={STEP}
                        aria-label={`Remove ${mode.label}`}
                        disabled={count === 0}
                        onClick={onRemove}
                    >
                        <Minus />
                    </Button>
                    <span
                        className={`w-5 text-center type-panel-title tabular-nums ${picked ? "text-parchment" : "text-text-muted"}`}
                    >
                        {count}
                    </span>
                    <Button
                        size="large"
                        type="button"
                        variant="secondary"
                        className={STEP}
                        aria-label={`Add ${mode.label}`}
                        disabled={!canAdd}
                        onClick={onAdd}
                    >
                        <Plus />
                    </Button>
                </span>
            ) : (
                <Switch
                    checked={picked}
                    disabled={!legal || (!picked && !canAdd)}
                    onCheckedChange={picked ? onRemove : onAdd}
                />
            )}
        </Row>
    );
}
