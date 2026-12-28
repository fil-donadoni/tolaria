// One move's name, with the two marks the whole box shares: the yellow book on
// the Playbook's choice, the green star on what the Bot finally did.

import { BookOpen, Star } from "lucide-react";
import { withSymbols } from "~/lib/oracle-text";

export default function AiMoveLabel({
    label,
    suggested,
    played,
}: {
    label: string;
    suggested: boolean;
    played: boolean;
}) {
    return (
        <>
            {suggested && (
                <BookOpen
                    role="img"
                    aria-label="Playbook's choice"
                    className="mr-1 inline size-3 text-signal-pending"
                />
            )}
            {played && (
                <Star
                    role="img"
                    aria-label="Bot's decision"
                    className="mr-1 inline size-3 fill-current text-signal-self"
                />
            )}
            {withSymbols(label)}
        </>
    );
}
