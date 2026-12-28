// One named figure of a bot decision: its name, its value, and what it means
// on hover. Rendered inside a `<dl>`.

import { ControlTooltip } from "~/components/ui/control-tooltip";

export default function AiFigure({
    name,
    value,
    hint,
}: {
    name: string;
    value: string;
    hint?: string;
}) {
    return (
        <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0">
                <ControlTooltip label={hint} trigger={<span>{name}</span>} />
            </dt>
            <dd className="min-w-0 text-right break-words text-text tabular-nums">
                {value}
            </dd>
        </div>
    );
}
