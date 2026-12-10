import { CommandInput } from "@/components/ui/command";

/** The overlay's one input: the deck builder search field's placeholder and
 *  typing hygiene. Escape needs no handler here — the dialog closes on it. */
export default function CardSearchInput({
    value,
    onChange,
}: {
    value: string;
    onChange: (value: string) => void;
}) {
    return (
        <CommandInput
            value={value}
            onValueChange={onChange}
            placeholder="Search cards by name, type or rules text…"
            aria-label="Search cards"
            autoFocus
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="pr-9"
        />
    );
}
