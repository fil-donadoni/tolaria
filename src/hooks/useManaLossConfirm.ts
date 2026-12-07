import { useCallback, useState } from "react";
import { atRiskMana, type AtRiskMana } from "@convex/gre/atRiskMana";
import type { Phase } from "@convex/gre/types";
import type { Player } from "~/types/game";

/** The three presses that can walk a seat past a step boundary. */
export type ManaLossAction = "pass" | "pass-turn" | "pass-until-action";

/** What the controller surface renders the confirmation from. */
export type ManaLossConfirm = {
    open: boolean;
    /** The mana the confirmation is about to give up (CR 106.4b). */
    mana: AtRiskMana[];
    confirm: () => void;
    cancel: () => void;
};

/** Gates a manual pass behind a confirmation while the seat holds at-risk mana
 *  (CR 500.5). `guard` sends at once when nothing is at risk. */
export function useManaLossConfirm({
    player,
    phase,
    passEndsStep,
    send,
}: {
    player: Pick<Player, "manaPool" | "restrictedMana"> | undefined;
    phase: string;
    /** A single pass can end the step: priority held and the Stack empty. With
     *  an object on the Stack it only resolves that object. */
    passEndsStep: boolean;
    send: Record<ManaLossAction, () => void>;
}): {
    confirmState: ManaLossConfirm;
    guard: (action: ManaLossAction) => void;
} {
    const [pending, setPending] = useState<ManaLossAction | null>(null);
    const mana = player ? atRiskMana(player, phase as Phase) : [];
    const hasMana = mana.length > 0;
    const asks = useCallback(
        (action: ManaLossAction) =>
            hasMana && (action !== "pass" || passEndsStep),
        [hasMana, passEndsStep]
    );
    const { pass, "pass-turn": passTurn } = send;
    const passUntilAction = send["pass-until-action"];
    const guard = useCallback(
        (action: ManaLossAction) => {
            if (asks(action)) setPending(action);
            else if (action === "pass") pass();
            else if (action === "pass-turn") passTurn();
            else passUntilAction();
        },
        [asks, pass, passTurn, passUntilAction]
    );
    // The window the dialog asked about is gone (the step moved on): forget
    // the request, so it cannot reopen over later mana.
    if (pending !== null && !asks(pending)) setPending(null);

    return {
        guard,
        confirmState: {
            open: pending !== null && asks(pending),
            mana,
            confirm: () => {
                if (pending === null) return;
                setPending(null);
                send[pending]();
            },
            cancel: () => setPending(null),
        },
    };
}
