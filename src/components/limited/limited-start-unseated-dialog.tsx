// surface-form: dialog
import GameDialog from "~/components/ui/game-dialog";
import { Button } from "~/components/ui/button";

/** Confirmation before a creator starts a Limited Event without a Seat
 *  (issue #5665): they will neither draft nor play, and bots fill every free
 *  Seat, including the one they could have taken. Cancelling leaves the event
 *  untouched. */
export default function LimitedStartUnseatedDialog({
    open,
    onOpenChange,
    onConfirm,
    pending,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onConfirm: () => void;
    pending: boolean;
}) {
    return (
        <GameDialog
            open={open}
            onOpenChange={onOpenChange}
            title="Start without playing?"
            subtitle="You are NOT in this event, so you will not play or draft. Every free Seat, including yours, will be filled by bots."
        >
            <div className="mt-4 flex justify-end gap-2">
                <Button
                    size="large"
                    variant="secondary"
                    onClick={() => onOpenChange(false)}
                >
                    Join first
                </Button>
                <Button
                    size="large"
                    variant="primary"
                    disabled={pending}
                    onClick={onConfirm}
                >
                    Start without playing
                </Button>
            </div>
        </GameDialog>
    );
}
