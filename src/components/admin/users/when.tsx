import { useState } from "react";
import { ControlTooltip } from "@/components/ui/control-tooltip";
import { ago, exactTime } from "@/lib/adminUsers";

/** "3 h ago", with the exact time on hover. */
export default function When({ at }: { at: number | null }) {
    const [now] = useState(() => Date.now());
    return (
        <ControlTooltip
            label={exactTime(at)}
            iconOnly={false}
            trigger={
                <span className={at === null ? "text-text-disabled" : ""}>
                    {ago(at, now)}
                </span>
            }
        />
    );
}
