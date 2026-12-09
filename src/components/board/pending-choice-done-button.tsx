import type { PendingChoicePrimaryAction } from "~/hooks/usePendingChoicePrimaryAction";
import { useSkipHotkey } from "~/hooks/useSkipHotkey";
import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";

/** The zone-pick footer of `PendingChoicePrompt`: the "N / max selected"
 *  counter and the Space-confirm Done button. Where that button reads "Skip"
 *  (a zero-minimum pick with nothing selected) N submits the same empty answer
 *  (issue #10458), so N means "skip" in every prompt. */
export default function PendingChoiceDoneButton({
    selected,
    min,
    max,
    remaining,
    label,
    primary,
}: {
    selected: number;
    min: number;
    max: number;
    remaining: number;
    label: string;
    primary: PendingChoicePrimaryAction | null;
}) {
    const canConfirm = primary?.canConfirm ?? false;
    const isSkip = label === "Skip";
    useSkipHotkey(isSkip && canConfirm ? () => primary?.confirm() : null);

    return (
        <>
            <p className="text-text-disabled text-xs">
                {selected} / {max} selected
                {min < max && remaining > 0
                    ? ` — click ${remaining === 1 ? "one more" : `up to ${remaining} more`}`
                    : ""}
            </p>
            <Button
                type="button"
                variant="primary"
                disabled={!canConfirm}
                className="mt-1"
                onClick={() => primary?.confirm()}
                aria-keyshortcuts={[
                    ariaKeyShortcuts(HOTKEYS.passPriority),
                    isSkip ? ariaKeyShortcuts(HOTKEYS.skip) : undefined,
                ]
                    .filter(Boolean)
                    .join(" ")}
            >
                {label}
                <Keycap
                    hotkey={HOTKEYS.passPriority}
                    className="hidden md:inline-flex"
                />
                {isSkip && (
                    <Keycap
                        hotkey={HOTKEYS.skip}
                        className="hidden md:inline-flex"
                    />
                )}
            </Button>
        </>
    );
}
