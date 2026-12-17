import { useCanViewCapabilities } from "~/hooks/capabilitiesAccessContext";
import CardPreviewCapabilityGoals from "./card-preview-capability-goals";
import type { PreviewCapabilities } from "~/lib/preview-capabilities";

// The Capabilities section of the Live text view (issue #13164, ADR 0192): the
// goals the card is an enabler or a payoff of, each marked admitted into the
// Generated Vector or only derived, then the shapes the derivator could not
// read, each with its cause. Testers only; renders nothing for a card that
// derives and reports nothing.
export default function CardPreviewCapabilities({
    capabilities,
    compact = false,
}: {
    capabilities?: PreviewCapabilities | null;
    /** The docked preview is transient and short: same behaviour as the Engine
     *  View's compact form — a one-line summary, no rows. */
    compact?: boolean;
}) {
    const canView = useCanViewCapabilities();
    if (!capabilities || !canView) return null;
    const { enabler, payoff, unread } = capabilities;

    if (compact) {
        return (
            <div
                data-capabilities-slot
                className="border-t border-border-subtle pt-2 text-xs text-text-muted"
            >
                Capabilities: {enabler.length} enabler · {payoff.length} payoff
                {unread.length > 0 && ` · ${unread.length} unread`}
            </div>
        );
    }

    return (
        <div
            data-capabilities-slot
            className="border-t border-border-subtle pt-2 space-y-1.5"
        >
            <div className="type-label text-text-disabled">Capabilities</div>
            <CardPreviewCapabilityGoals label="Enabler" rows={enabler} />
            <CardPreviewCapabilityGoals label="Payoff" rows={payoff} />
            {unread.length > 0 && (
                <div data-capabilities-unread>
                    <div className="text-text-muted">Not read</div>
                    <ul className="space-y-0.5">
                        {unread.map((u, i) => (
                            <li key={`${u.site}-${i}`} data-capability-unread>
                                <span className="font-mono">{u.site}</span>
                                {u.family && (
                                    <span className="text-text-muted">
                                        {" "}
                                        ({u.family})
                                    </span>
                                )}
                                : {u.reason}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
