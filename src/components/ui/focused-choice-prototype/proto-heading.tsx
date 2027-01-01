// PROTOTYPE (issue #15260).
import { DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { withSymbols } from "~/lib/oracle-text";
import type { LayoutProps } from "./layout-props";

export default function ProtoHeading({
    titleRef,
    title,
    subtitle,
    status,
    className = "",
}: Pick<LayoutProps, "titleRef" | "title" | "subtitle" | "status"> & {
    className?: string;
}) {
    return (
        <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
            <DialogTitle
                ref={titleRef}
                tabIndex={-1}
                style={{ outline: "none" }}
                className="type-section-title text-parchment sm:type-page-title short-viewport:type-section-title"
            >
                {withSymbols(title)}
            </DialogTitle>
            <DialogDescription
                className={subtitle ? "type-body text-text-muted" : "sr-only"}
            >
                {withSymbols(subtitle ?? title)}
            </DialogDescription>
            {status && (
                <p role="status" className="type-body text-text-muted">
                    {status}
                </p>
            )}
        </div>
    );
}
