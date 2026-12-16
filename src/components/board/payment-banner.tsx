import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { PendingActivation, PendingCast, Player } from "~/types/game";
import { usePromptBannerPosition } from "~/hooks/usePromptBannerPosition";
import { Panel } from "~/components/ui/panel";
import { usePromptCollapsed } from "~/hooks/usePromptCollapsed";
import CollapsedPromptPill from "./collapsed-prompt-pill";
import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";
import { describePaymentRequest } from "~/lib/payment-request";

type Props = {
    gameId: Id<"games">;
    playerId: string;
} & (
    | {
          kind: "cast";
          pendingCast: PendingCast;
          me: Player | undefined;
      }
    | {
          kind: "activation";
          pendingActivation: PendingActivation;
          me: Player | undefined;
      }
);

export default function PaymentBanner(props: Props) {
    // Issue #1813 — always pinned: paying this cost routes clicks to the
    // battlefield (lands to tap for mana, `tapOtherChoice`/`additionalCost`
    // permanent picks — `useBattlefieldVisualState`), so a vertically
    // centered panel would sit directly on top of what the player must tap.
    const { outerClassName, outerStyle, innerClassName, dragHandlers } =
        usePromptBannerPosition({ pinned: true });
    const autoTap = useMutation(api.game.autoTapForPayment);
    const declineSubstitution = useMutation(
        api.game.declineGenericSubstitution
    );
    const finishAssistMana = useMutation(api.game.finishAssistCasterMana);
    const [busy, setBusy] = useState(false);
    const promptCollapse = usePromptCollapsed();

    const {
        cardName,
        subtitle,
        manaOwed,
        awaitingAssistHandoff,
        substitutionOffered,
    } = describePaymentRequest(props);

    async function handleAutoTap() {
        if (busy) return;
        setBusy(true);
        try {
            await autoTap({ gameId: props.gameId, playerId: props.playerId });
        } catch {
            // No valid combination (server-side guard) — leave the banner up so
            // the player can tap manually. The validation toast surfaces nothing
            // here by design; manual tapping remains available.
        } finally {
            setBusy(false);
        }
    }

    async function handleFinishAssistMana() {
        if (busy) return;
        setBusy(true);
        try {
            await finishAssistMana({
                gameId: props.gameId,
                playerId: props.playerId,
            });
        } catch {
            // A double click: the banner follows the server's next state.
        } finally {
            setBusy(false);
        }
    }

    async function handleDeclineSubstitution() {
        if (busy) return;
        setBusy(true);
        try {
            await declineSubstitution({
                gameId: props.gameId,
                playerId: props.playerId,
            });
        } catch {
            // The offer already lapsed (a double click): the banner follows the
            // server's next state.
        } finally {
            setBusy(false);
        }
    }

    // Issue #7425 — `C` folds the banner to a pill (view-only flag).
    if (promptCollapse?.collapsed) {
        return (
            <div className={outerClassName} style={outerStyle}>
                <CollapsedPromptPill
                    title={cardName}
                    onExpand={promptCollapse.expand}
                    className={innerClassName}
                />
            </div>
        );
    }

    return (
        <div className={outerClassName} style={outerStyle}>
            {/* Drag chrome stays on a plain wrapper — Panel forwards no
                handlers, so the frame lives inside it. */}
            <div
                {...dragHandlers}
                className={`cursor-move select-none ${innerClassName}`.trim()}
            >
                <Panel density="compact" className="px-5 py-3">
                    {/* v4 (ADR 0103 §4, issue #2730): source name off Beleren
                        onto the chrome display face; the rule below is the
                        shared `.panel-rule` hairline (Panel's own header
                        rule) rather than the repeated gold-gradient divider
                        recipe six prompt bars carried independently. */}
                    <p className="text-display text-sm text-text">{cardName}</p>
                    <div className="panel-rule my-1.5 h-px w-full" />
                    <p className="text-text-muted text-xs">{subtitle}</p>
                    {manaOwed && (
                        <Button
                            type="button"
                            variant="primary"
                            onClick={handleAutoTap}
                            aria-keyshortcuts={ariaKeyShortcuts(
                                HOTKEYS.autoTap
                            )}
                            onPointerDown={(e) => e.stopPropagation()}
                            disabled={busy}
                            className="mt-2 w-full"
                        >
                            Auto-tap
                            <Keycap
                                hotkey={HOTKEYS.autoTap}
                                className="ml-2 hidden md:inline-flex"
                            />
                        </Button>
                    )}
                    {awaitingAssistHandoff && (
                        <Button
                            type="button"
                            variant="primary"
                            onClick={handleFinishAssistMana}
                            onPointerDown={(e) => e.stopPropagation()}
                            disabled={busy}
                            className="mt-2 w-full"
                        >
                            Done, let them pay
                        </Button>
                    )}
                    {substitutionOffered && (
                        <Button
                            type="button"
                            variant="primary"
                            onClick={handleDeclineSubstitution}
                            aria-keyshortcuts={ariaKeyShortcuts(
                                HOTKEYS.passPriority
                            )}
                            onPointerDown={(e) => e.stopPropagation()}
                            disabled={busy}
                            className="mt-2 w-full"
                        >
                            Pay with mana
                            <Keycap
                                hotkey={HOTKEYS.passPriority}
                                className="ml-2 hidden md:inline-flex"
                            />
                        </Button>
                    )}
                </Panel>
            </div>
        </div>
    );
}
