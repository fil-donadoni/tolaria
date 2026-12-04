import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** One collapsible group of the disagreement list — the ones still to rule,
 *  or the ruled ones — with its count; open or shut by default as the
 *  caller says. */
export default function VerdictDisagreementGroup({
    title,
    count,
    tone,
    defaultOpen,
    children,
}: {
    title: string;
    count: number;
    tone: "open" | "ruled";
    defaultOpen: boolean;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <section
            data-testid={`verdict-disagreement-group-${tone}`}
            className="flex flex-col gap-2"
        >
            <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={open}
                onClick={() => setOpen((was) => !was)}
                className="self-start text-left font-semibold"
            >
                <ChevronRight
                    aria-hidden
                    className={`size-4 shrink-0 text-text-muted transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
                />
                <span
                    className={
                        tone === "open"
                            ? "text-danger-strong"
                            : "text-signal-self"
                    }
                >
                    {title}
                </span>
                <span className="text-xs font-normal text-text-muted">
                    {count}
                </span>
            </Button>
            {open && <ul className="flex flex-col gap-2">{children}</ul>}
        </section>
    );
}
