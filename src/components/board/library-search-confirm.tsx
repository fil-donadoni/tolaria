import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { useSkipHotkey } from "~/hooks/useSkipHotkey";
import { Button } from "~/components/ui/button";
import { HOTKEYS } from "~/lib/hotkeys";

/** Confirm control for the `search-library` picker, rendered inside the
 *  library dialog. The dialog opens as a modal (`forceOpen`) and covers the
 *  board-level PendingChoicePrompt, so the chooser needs a reachable Done
 *  button here to commit the buffered selection (ADR 0007). Disabled until
 *  the buffer holds at least `min` cards; the picker caps it at `max`. */
export default function LibrarySearchConfirm({
    min,
    max,
}: {
    min: number;
    max: number;
}) {
    const { buffer, submit, isPending } = usePendingChoiceBuffer();
    const selected = buffer.length;
    const canSubmit = selected >= min && selected <= max;
    // `max === 0` is the no-hit library search (CR 401.4 / 701.19a): the filter
    // matched nothing, so the chooser gets the look they are entitled to with
    // every card inert, and the only thing left to do is shuffle. Naming the
    // button for that beats a bare "Skip", which reads as if a pick were
    // available and being declined.
    const label =
        max === 0
            ? "Shuffle"
            : min === 0 && selected === 0
              ? "Skip"
              : `Done (${selected}/${max})`;

    // Where the button reads "Skip", N submits the same empty answer
    // (issue #10458).
    const isSkip = label === "Skip";
    useSkipHotkey(isSkip && canSubmit && !isPending ? () => submit() : null);

    return (
        <Button
            type="button"
            variant="primary"
            disabled={!canSubmit || isPending}
            keycap={isSkip ? HOTKEYS.skip : undefined}
            onClick={() => submit()}
        >
            {label}
        </Button>
    );
}
