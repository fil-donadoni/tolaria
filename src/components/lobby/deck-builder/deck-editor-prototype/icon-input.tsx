// PROTOTYPE — the app's Input with an icon in front.
import type { ComponentProps, ComponentType } from "react";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

export default function IconInput({
    icon: Icon,
    className,
    ...props
}: ComponentProps<typeof Input> & {
    icon: ComponentType<{ className?: string }>;
}) {
    return (
        <div className="relative min-w-0 flex-1">
            <Icon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-text-muted" />
            <Input {...props} className={cn("pl-9", className)} />
        </div>
    );
}
