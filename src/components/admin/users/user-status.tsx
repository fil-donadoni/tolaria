import type { ActivityStatus } from "@convex/lib/userActivity";
import { ControlTooltip } from "@/components/ui/control-tooltip";
import { STATUS_LABEL } from "@/lib/adminUsers";

const TONE: Record<ActivityStatus, string> = {
    new: "text-accent-strong",
    active: "text-success-strong",
    fading: "text-text-muted",
    gone: "text-text-disabled",
};
const MEANING: Record<ActivityStatus, string> = {
    new: "Joined in the last 14 days",
    active: "Seen in the last 7 days",
    fading: "Last seen 8 to 30 days ago",
    gone: "Not seen for more than 30 days",
};

/** Growing or leaving, in one word. */
export default function UserStatus({ status }: { status: ActivityStatus }) {
    return (
        <ControlTooltip
            label={MEANING[status]}
            iconOnly={false}
            trigger={
                <span className={`type-secondary font-medium ${TONE[status]}`}>
                    {STATUS_LABEL[status]}
                </span>
            }
        />
    );
}
