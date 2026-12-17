import { Button } from "~/components/ui/button";
import { useState } from "react";
import { useSeatYields } from "~/hooks/useYieldPreferences";
import ManageYieldsDialog from "./manage-yields-dialog";

/** "Manage yields (N)" — opens the box that removes ONE **Yield** or ONE
 *  remembered **Auto-order** at a time (issue #3629). Mounted beside
 *  `ClearYieldsButton` in both of its homes (the **Stack** panel and the Game
 *  Menu) and counted by the same rule, `SeatYields.resetCount`, so the two
 *  controls appear and disappear together.
 *
 *  The dialog sits OUTSIDE the count gate: removing the last entry hides this
 *  control but leaves the open box on its empty state, instead of unmounting
 *  it under the player's finger. */
export default function ManageYieldsButton({
    variant = "panel",
}: {
    variant?: "panel" | "menu";
}) {
    const seat = useSeatYields();
    const [open, setOpen] = useState(false);

    return (
        <>
            {seat.resetCount > 0 && (
                <Button
                    type="button"
                    data-manage-yields={variant}
                    onClick={() => setOpen(true)}
                    variant="secondary"
                    size={variant === "menu" ? "large" : "small"}
                    className={variant === "menu" ? "w-full" : "flex-1"}
                >
                    Manage yields ({seat.resetCount})
                </Button>
            )}
            <ManageYieldsDialog open={open} onOpenChange={setOpen} />
        </>
    );
}
