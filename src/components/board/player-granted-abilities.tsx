import { Button } from "~/components/ui/button";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Player, GrantedAbility } from "~/types/game";
import { splitSecondSpellOnStack } from "@convex/cards/abilities/splitSecond";
import { useGameContext } from "~/hooks/useGameContext";
import { formatOracleText } from "~/lib/oracle-text";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Whether the viewer may activate `grant` right now, mirroring the gates
 *  `activatePlayerAbility` (convex/game.ts) enforces server-side.
 *
 *  CR 605.3a — "A player may activate an activated mana ability whenever they
 *  have priority, whenever they are casting a spell or activating an ability
 *  that requires a mana payment...". So a `useStack: false` grant (Channel's
 *  "Pay 1 life: Add {C}") is legal mid-payment as well as at priority; a
 *  stack-using grant needs priority AND a clear pendingCast/pendingActivation
 *  slot, exactly like the mutation's `else` branch.
 *
 *  A queued resolution choice blocks BOTH shapes, with ONE exception the
 *  mutation now carries (issue #2911): CR 608.2g — "If an effect gives a player
 *  the option to pay mana, they may activate mana abilities before taking that
 *  action." So while the HEAD pending choice is a `may-pay` owed to the viewer
 *  themselves, a `useStack: false` grant stays enabled, exactly as tapping a
 *  land for the same mana does (`tapUntap` / `tapForPayment` pass
 *  `allowManaForMayPay`; `activatePlayerAbility` now does too, for its mana
 *  branch only). Every other pending-choice kind, a may-pay owed to the
 *  OPPONENT, and a stack-using grant all keep the blanket block — the mutation
 *  rejects them, and an enabled button whose click rejects server-side is the
 *  affordance bug this mirror exists to prevent. Priority is not a fallback
 *  here: `computeExpectedInput` (convex/gre/expectedInput.ts) hands the
 *  projected priority to the chooser while a choice is outstanding, but
 *  `priorityPlayerId` on the wire is the raw frozen value, so the may-pay
 *  window must be its own sufficient condition.
 *
 *  The client never has authority (ADR 0074): this only decides whether the
 *  button reads enabled, and the server re-validates every click. Two gates it
 *  deliberately does NOT mirror are `ability.activationPhaseRestriction` and
 *  mana-cost affordability — `PublicGrantedAbility` (convex/gameProjections.ts)
 *  carries neither on the wire, and widening the projection is out of scope for
 *  issue #2691. Channel, the only card in the catalogue that reaches
 *  `grantAbility`, has neither, so today the two sets coincide; a future
 *  player-scoped grant with a phase restriction or a mana cost would show an
 *  enabled button the server rejects — which `handleClick` swallows below. */
function canActivateGrant(
    grant: GrantedAbility,
    args: {
        playerId: string;
        priorityPlayerId?: string;
        pendingCastPlayerId?: string;
        pendingActivationPlayerId?: string;
        /** The HEAD pending choice's kind and chooser, or `undefined` when the
         *  queue is empty — the mutation's `assertNoPendingChoices` reads the
         *  head only, so this mirror does too. */
        pendingChoiceHead?: { kind?: string; playerId?: string };
        /** CR 702.61a — a spell with split second is on the stack. */
        splitSecondLock: boolean;
    }
): boolean {
    const isManaGrant = !grant.useStack;
    // CR 608.2g — the viewer's OWN may-pay window is a mana-payment window for
    // a mana grant, and nothing else.
    const isMayPayWindow =
        isManaGrant &&
        args.pendingChoiceHead?.kind === "may-pay" &&
        args.pendingChoiceHead.playerId === args.playerId;
    if (args.pendingChoiceHead && !isMayPayWindow) return false;
    const hasPriority = args.priorityPlayerId === args.playerId;
    if (grant.useStack) {
        return (
            hasPriority &&
            !args.splitSecondLock &&
            args.pendingCastPlayerId === undefined &&
            args.pendingActivationPlayerId === undefined
        );
    }
    return (
        hasPriority ||
        isMayPayWindow ||
        args.pendingCastPlayerId === args.playerId ||
        args.pendingActivationPlayerId === args.playerId
    );
}

/** Activation controls for abilities granted to a PLAYER rather than to a
 *  permanent (`PlayerState.grantedAbilities`, e.g. Channel's "Pay 1 life:
 *  Add {C}." for the turn). Mounted by {@link BoardPlayer} in the viewer seat's
 *  above-plate stack, directly under the mana pool — the ability feeds the
 *  pool, so they read together.
 *
 *  Issue #2691: this component existed but had ZERO render sites. Its previous
 *  mount, `PlayerSideRow`, was deleted in `d2b1d2fe0` during the board rewrite
 *  and it was never re-mounted, so every player-level grant — the whole class,
 *  not just Channel — was unreachable until it silently expired at cleanup.
 *  The old `absolute left-full` positioning belonged to that deleted side row
 *  and is gone with it; `BoardPlayer` now owns the placement (see the comment
 *  at its mount for why that stack is zero-height).
 *
 *  Each control is ONE line, `max-w-full truncate`, so it can never exceed the
 *  seat's own width — which at landscape-compact is the ~48px
 *  `LANDSCAPE_SIDE_GUTTER` rail, the one place seat chrome is guaranteed not to
 *  overlap a card. Wrapping instead would grow the stack by a line per word;
 *  the full oracle text stays reachable as the button's `title`.
 *
 *  Renders nothing for the opponent's grants: a grant is public information
 *  (the projection hydrates it for both viewers) but only its holder may
 *  activate it, and a permanently-disabled opponent button is noise. */
export default function PlayerGrantedAbilities({ player }: { player: Player }) {
    const {
        gameId,
        playerId,
        priorityPlayerId,
        pendingCast,
        pendingActivation,
        pendingChoices,
        stackItems,
    } = useGameContext();
    const activate = useMutation(api.game.activatePlayerAbility);
    const [busy, setBusy] = useState(false);

    const grants = player.grantedAbilities;
    const isMe = player.id === playerId;
    if (!isMe || !grants?.length) return null;

    const timing = {
        playerId,
        priorityPlayerId,
        pendingCastPlayerId: pendingCast?.playerId,
        pendingActivationPlayerId: pendingActivation?.playerId,
        pendingChoiceHead: pendingChoices?.[0],
        splitSecondLock: splitSecondSpellOnStack({ stack: stackItems }),
    };

    const affordable = (grant: GrantedAbility) =>
        grant.cost.life === undefined || player.life >= grant.cost.life;

    const handleClick = async (grant: GrantedAbility) => {
        if (busy || !canActivateGrant(grant, timing) || !affordable(grant)) {
            return;
        }
        setBusy(true);
        try {
            await activate({
                gameId,
                playerId,
                grantedAbilityInstanceId: grant.id,
            });
        } catch {
            // Server-side guard rejected (priority shifted, the grant expired,
            // a choice queued up between render and click) — the next state
            // update re-derives the affordance.
        } finally {
            setBusy(false);
        }
    };

    return (
        <div
            data-testid="player-granted-abilities"
            className="flex w-full flex-col items-center gap-1"
        >
            {grants.map((grant) => {
                // Disabled, never hidden: the player should see that the
                // ability exists (and that it is unaffordable / mistimed)
                // rather than watch it vanish.
                const disabled =
                    busy ||
                    !canActivateGrant(grant, timing) ||
                    !affordable(grant);
                return (
                    <ControlTooltip
                        disabledHost={
                            disabled
                                ? "pointer-events-auto inline-flex max-w-full"
                                : undefined
                        }
                        key={grant.id}
                        label={grant.oracleText}
                        trigger={
                            <Button
                                type="button"
                                data-granted-ability={grant.id}
                                onClick={() => void handleClick(grant)}
                                disabled={disabled}
                                variant="secondary"
                                size="small"
                                className="pointer-events-auto max-w-full"
                            >
                                <span className="min-w-0 truncate">
                                    {formatOracleText(grant.oracleText)}
                                </span>
                            </Button>
                        }
                    />
                );
            })}
        </div>
    );
}
