import type { ControllerActionTone } from "~/hooks/useControllerActions";
import type { Button } from "~/components/ui/button";

/** The shared-button tone a controller command surface wears (PRD #11621
 *  § I, issue #11627). The portrait command row, the landscape strip and the
 *  desktop pod render the same slot roles at different places; the tone is
 *  not per-surface, so it lives here.
 *
 *  The morphing primary call-to-action takes the descriptor's tone as is:
 *  `primary` is the ivory plate, `destructive` the quieter danger edge (a
 *  Cancel / Pass Turn that wins the slot never reads as the recommended
 *  move), `pending` the amber plate that reopens a collapsed choice.
 *  `danger*` is reserved for anything that ends the player's turn or
 *  cancels their own spell. */
type ButtonVariant = NonNullable<
    React.ComponentProps<typeof Button>["variant"]
>;

/** Side pills — everything the centre slot did not take. Never the plate: a
 *  side action is never the recommended move, so a `primary` tone shows as the
 *  hairline-edged `secondary`; `destructive` stays destructive. */
export function controllerSecondaryVariant(
    tone: ControllerActionTone
): ButtonVariant {
    return tone === "destructive" ? "destructive" : "secondary";
}
