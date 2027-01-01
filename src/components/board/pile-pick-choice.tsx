// surface-form: focused-choice
import { useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import FocusedChoice, {
    type FocusedChoiceAction,
} from "~/components/ui/focused-choice";
import { useGameContext } from "~/hooks/useGameContext";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { usePendingChoicePrimaryAction } from "~/hooks/usePendingChoicePrimaryAction";
import { useSkipHotkey } from "~/hooks/useSkipHotkey";
import { focusedChoiceHeading } from "~/lib/focused-choice";
import { HOTKEYS } from "~/lib/hotkeys";
import {
    pilePickConfirm,
    pilePickCounter,
    type PilePickAnswer,
} from "~/lib/pile-pick-footer";

/** A pick of cards from a pile, in the Focused Choice container (PRD issue
 *  #11621 § B, issue #11650): the search of a library, the cards looked at or
 *  revealed, another player's hand, a graveyard or exile pick. The cards are
 *  the body; the picks live in the shared choice buffer, so collapsing to look
 *  at the board keeps them, and the fixed footer submits them.
 *
 *  Mounted only while the choice is pending (the container itself stays
 *  mounted while collapsed). */
export default function PilePickChoice({
    collapsed,
    onCollapse,
    title,
    answer,
    children,
}: {
    collapsed: boolean;
    onCollapse: () => void;
    title: string;
    answer: PilePickAnswer;
    children: ReactNode;
}) {
    const { gameId, playerId } = useGameContext();
    const { buffer, submit, isPending } = usePendingChoiceBuffer();
    const primary = usePendingChoicePrimaryAction();
    const submitMayPay = useMutation(api.game.submitMayPay);
    const [isDeclining, setIsDeclining] = useState(false);
    const selected = buffer.length;

    async function decline() {
        if (isDeclining || (primary?.isPending ?? false)) return;
        setIsDeclining(true);
        try {
            await submitMayPay({ gameId, playerId, accept: false });
        } finally {
            setIsDeclining(false);
        }
    }

    let confirm: FocusedChoiceAction;
    let alternative: FocusedChoiceAction | undefined;
    let skipHotkey: (() => void) | null = null;
    if (answer.mode === "may-pay-return") {
        const busy = isDeclining || (primary?.isPending ?? false);
        // N declines (issue #10458, bound by the container); Space returns the buffered cards through
        // the same `submitMayPay` path as the prompt's Pay button.
        alternative = {
            label: "Decline",
            onClick: () => void decline(),
            disabled: busy,
            keycap: HOTKEYS.skip,
        };
        confirm = {
            label: "Return",
            onClick: () => primary?.confirm(),
            disabled: busy || !(primary?.canConfirm ?? false),
            keycap: HOTKEYS.passPriority,
        };
    } else if (answer.mode === "acknowledge") {
        confirm = {
            label: "Done",
            onClick: () => void submit(),
            disabled: isPending,
        };
    } else {
        const picked = pilePickConfirm(answer, selected);
        confirm = {
            label: picked.label,
            onClick: () => void submit(),
            disabled: picked.disabled || isPending,
            // Where the button reads "Skip", N submits the same empty answer
            // (issue #10458).
            keycap: picked.isSkip ? HOTKEYS.skip : undefined,
        };
        if (picked.isSkip && !confirm.disabled)
            skipHotkey = () => void submit();
    }
    // Collapsed, the player is looking at the board: N answers nothing.
    useSkipHotkey(collapsed ? null : skipHotkey);

    const heading = focusedChoiceHeading(title, "Choose cards");
    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={onCollapse}
            title={heading.title}
            subtitle={heading.subtitle}
            counter={pilePickCounter(answer, selected)}
            alternative={alternative}
            confirm={confirm}
        >
            {children}
        </FocusedChoice>
    );
}
