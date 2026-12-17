import { Button } from "~/components/ui/button";
import { useSeatYields } from "~/hooks/useYieldPreferences";

/** "Clear all yields (N)" — the **Yield** reset (issue #3556 §5). It also
 *  turns **Auto-order** off and forgets every remembered trigger order and
 *  every **Auto-answer**, so N counts all three, and
 *  the control stays reachable while the seat holds remembered orders or
 *  answers but zero yields. Renders NOTHING while there is
 *  nothing of either to undo, and always names the count.
 *
 *  Mounted twice on purpose: in the **Stack** panel header, and in the in-game
 *  Game Menu so it stays reachable while the panel is collapsed. `variant`
 *  is the only difference between the two. `ManageYieldsButton` sits beside
 *  it in both homes and reads the same `resetCount` (issue #3629). */
export default function ClearYieldsButton({
    variant = "panel",
}: {
    variant?: "panel" | "menu";
}) {
    const seat = useSeatYields();
    const count = seat.resetCount;
    if (count === 0) return null;

    return (
        <Button
            type="button"
            data-clear-yields={variant}
            onClick={() => seat.clearAll()}
            variant="secondary"
            size={variant === "menu" ? "large" : "small"}
            className={variant === "menu" ? "w-full" : "flex-1"}
        >
            Clear all yields ({count})
        </Button>
    );
}
