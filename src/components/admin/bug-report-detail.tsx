// Detail view for one `/admin/bug-reports` row — the whole `bugReports` row,
// read-only (issue #2250). `getBugReport` is `assertIsAdmin`-gated
// server-side (ADR 0033); the route gate above this component is the UI half
// of the same boundary, not a substitute for it.
import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@convex/_generated/dataModel";
import { Panel, PanelBody } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import JsonTreeView from "@/components/ui/json-tree-view";
import { copyText } from "@/lib/clipboard";
import BugReportSnapshotHeader from "./bug-report-snapshot-header";
import BugReportAttachment from "./bug-report-attachment";
import BugReportDecision from "./bug-report-decision";
import BugReportFault from "./bug-report-fault";
import BugReportStateBadge from "./bug-report-state-badge";
import { notificationLabel } from "./bug-report-state-labels";

export type BugReportDetailData = NonNullable<
    FunctionReturnType<typeof api.bugReports.getBugReport>
>;

export default function BugReportDetail({
    reportId,
}: {
    reportId: Id<"bugReports">;
}) {
    const report = useQuery(api.bugReports.getBugReport, { reportId });
    const [copied, setCopied] = useState(false);

    if (report === undefined) {
        return (
            <Panel>
                <PanelBody>
                    <span className="text-sm text-text-muted">Loading…</span>
                </PanelBody>
            </Panel>
        );
    }

    if (report === null) {
        return (
            <Panel>
                <PanelBody>
                    <span className="text-sm text-text-muted">
                        Report not found.
                    </span>
                </PanelBody>
            </Panel>
        );
    }

    const hasSnapshot =
        report.gameId !== undefined &&
        report.seq !== undefined &&
        report.state !== undefined;

    const handleCopyState = () => {
        if (report.state === undefined) return;
        void copyText(JSON.stringify(report.state, null, 2)).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    };

    return (
        <Panel>
            <PanelBody className="gap-4">
                <div>
                    <h3 className="text-base font-semibold text-text">
                        {report.name}
                    </h3>
                    {/* issue #9000 — a system row has no reporter to contact. */}
                    {report.source === "system" ? (
                        <span className="text-sm text-text-muted">
                            Filed automatically by the server
                        </span>
                    ) : (
                        <a
                            href={`mailto:${report.email}`}
                            className="text-sm text-accent-strong underline underline-offset-2 hover:text-accent"
                        >
                            {report.email}
                        </a>
                    )}
                </div>

                <p className="text-sm whitespace-pre-wrap text-text">
                    {report.description}
                </p>

                <div className="flex flex-col gap-1 text-xs text-text-muted">
                    {report.match && (
                        <Link
                            to="/admin/users"
                            search={{
                                user: report.match.userId,
                                tab: "matches",
                                match: report.match.recordId,
                            }}
                            className="self-start text-accent-strong underline underline-offset-2 hover:text-accent"
                        >
                            Open the match
                        </Link>
                    )}
                    {report.route && <span>Route: {report.route}</span>}
                    {report.userAgent && (
                        <span>User agent: {report.userAgent}</span>
                    )}
                    {/* issue #3255 — what the reporter was told, and what they
                        answered. A row with `diagnosticsConsent: false` is
                        missing its route/board/AI rings BY CHOICE; without this
                        line that reads as a bug in the collector. */}
                    {report.consentVersion !== undefined && (
                        <span>
                            Disclosure v{report.consentVersion} &mdash;
                            diagnostics{" "}
                            {report.diagnosticsConsent
                                ? "accepted"
                                : "declined"}
                        </span>
                    )}
                    <span className="flex items-center gap-2">
                        GitHub issue:{" "}
                        <BugReportStateBadge state={report.githubState} />
                        {report.issueClosedAt !== undefined && (
                            <span>
                                {new Date(
                                    report.issueClosedAt
                                ).toLocaleString()}
                            </span>
                        )}
                    </span>
                    {notificationLabel(report.notification) && (
                        <span data-testid="notification">
                            Admin email:{" "}
                            {notificationLabel(report.notification)}
                        </span>
                    )}
                    {report.issueUrl && (
                        <a
                            href={report.issueUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-accent-strong underline underline-offset-2 hover:text-accent"
                        >
                            Issue{" "}
                            {report.issueNumber !== undefined
                                ? `#${report.issueNumber}`
                                : ""}
                        </a>
                    )}
                </div>

                {report.fault && (
                    <BugReportFault
                        fault={report.fault}
                        fingerprint={report.fingerprint}
                        filingSkipped={report.filingSkipped}
                    />
                )}

                {report.botDecision && (
                    <BugReportDecision decision={report.botDecision} />
                )}

                {report.attachmentUrl && (
                    <BugReportAttachment
                        url={report.attachmentUrl}
                        name={report.attachmentName}
                    />
                )}

                {hasSnapshot && (
                    <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
                        <BugReportSnapshotHeader
                            snapshot={{
                                gameId: report.gameId as string,
                                seq: report.seq as number,
                                state: report.state as Record<string, unknown>,
                            }}
                        />
                        <div className="flex items-center justify-between">
                            <span className="text-label">Full state</span>
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={handleCopyState}
                            >
                                {copied ? "Copied!" : "Copy state JSON"}
                            </Button>
                        </div>
                        <div className="max-h-[60vh] overflow-auto rounded-sm border border-border-subtle p-2 font-mono text-xs">
                            <JsonTreeView data={report.state} />
                        </div>
                    </div>
                )}

                {/* issue #2470 / #3256 — everything the reporter's own tab
                    knew and the server cannot reconstruct: the bot's decision
                    and escalation rings (the play bot is client-hosted, ADR
                    0074), the build the bundle came from, the console ring, the
                    failed backend requests, the realtime connection state and
                    the allowlisted preferences. The board snapshot above shows
                    the POSITION; this shows the CLIENT that produced it. */}
                {report.clientDiagnostics !== undefined && (
                    <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
                        <span className="text-label">Client diagnostics</span>
                        <p className="text-xs text-text-muted">
                            Start at <code>build.commit</code> — it says which
                            bundle produced this.{" "}
                            <code>monitoring.traceId</code> is the join key to
                            the continuously collected Sentry session: search{" "}
                            <code>trace:&lt;id&gt;</code> there for the same
                            session, or open <code>monitoring.lastEventId</code>{" "}
                            directly when a crash is what was reported. Only
                            allowlisted <code>tolaria:</code> preferences travel
                            &mdash; auth tokens share that storage and are never
                            read.
                        </p>
                        <div className="max-h-[60vh] overflow-auto rounded-sm border border-border-subtle p-2 font-mono text-xs">
                            <JsonTreeView data={report.clientDiagnostics} />
                        </div>
                    </div>
                )}
            </PanelBody>
        </Panel>
    );
}
