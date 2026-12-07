import type { ManaLossConfirm } from "~/hooks/useManaLossConfirm";
import GameDialog from "~/components/ui/game-dialog";
import { Button } from "~/components/ui/button";

/** Confirmation for a manual pass that would empty the viewer's mana pool
 *  (CR 500.5). Lists the mana, as CR 106.4b has the player announce it.
 *  Cancel holds focus: the pass key must not give the mana up by reflex.
 *
 *  Rendered by whichever controller surface is mounted.
 *  surface-form: dialog */
export default function ManaLossConfirmDialog({
    confirm: state,
}: {
    confirm: ManaLossConfirm;
}) {
    return (
        <GameDialog
            open={state.open}
            onOpenChange={(open) => {
                if (!open) state.cancel();
            }}
            title="Unspent mana"
            subtitle="This mana is lost when the step ends."
        >
            <ul className="mt-3 flex justify-center gap-4">
                {state.mana.map(({ color, amount }) => (
                    <li key={color} className="flex items-center gap-1">
                        <img
                            src={`/img/symbols/${color}.svg`}
                            alt={`{${color}}`}
                            className="size-5 shrink-0"
                        />
                        <span className="font-bold">{amount}</span>
                    </li>
                ))}
            </ul>
            <div className="mt-3 flex justify-end gap-2">
                <Button
                    type="button"
                    variant="secondary"
                    autoFocus
                    onClick={() => state.cancel()}
                >
                    Cancel
                </Button>
                <Button
                    type="button"
                    variant="primary"
                    onClick={() => state.confirm()}
                >
                    Pass and lose mana
                </Button>
            </div>
        </GameDialog>
    );
}
