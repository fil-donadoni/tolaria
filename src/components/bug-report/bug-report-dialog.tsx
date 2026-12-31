// surface-form: dialog
import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import { useMemo, useState } from "react";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import GameDialog from "@/components/ui/game-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { bugReportConsentIsCurrent } from "@convex/bugReportConsent";
import BugReportConsent from "./bug-report-consent";
import { collectDiagnosticPayload } from "./diagnostic-payload";
import { describeSubmitError } from "./describe-submit-error";
import { describeBugReportSubject } from "./describe-bug-report-subject";
import type { BugReportSubject } from "~/lib/bug-report-requests";

type BugReportDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** What the report is about (a card, from the preview), or none. */
    subject?: BugReportSubject | null;
};

// Upload cap for the optional attachment (5 MB) — keeps a stray large file from
// stalling the report. GitHub only ever receives a link to the Convex blob.
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * In-app bug-report form. Collects reporter name/email (prefilled from the
 * signed-in account, editable), a required description and an optional single
 * file, then files a GitHub issue via the `bugReports` Convex functions. The
 * attachment is uploaded to Convex storage first; only its storageId is passed
 * to the issue-creating action.
 */
export default function BugReportDialog({
    open,
    onOpenChange,
    subject,
}: BugReportDialogProps) {
    const currentUser = useQuery(api.users.currentUser);
    const generateUploadUrl = useMutation(api.bugReports.generateUploadUrl);
    const submitBugReport = useAction(api.bugReports.submitBugReport);

    // Prefill once from the account; `undefined` lets the fields fall back to
    // account values on each render until the user types (tracked via `dirty`).
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [nameDirty, setNameDirty] = useState(false);
    const [emailDirty, setEmailDirty] = useState(false);
    const [description, setDescription] = useState("");
    const [file, setFile] = useState<File | null>(null);

    // The diagnostic payload, captured when the dialog OPENS. One value per
    // render: the gate previews it and the submission spreads it, so the two
    // cannot disagree (issue #3255) — the reporter consents to exactly what
    // they were shown. Keyed on `open` rather than read at submit time because
    // this dialog is mounted at the router root for the whole session, so a
    // value captured once would go stale the moment the user starts a
    // different game.
    const convex = useConvex();
    const payload = useMemo(
        () =>
            open
                ? collectDiagnosticPayload({
                      // The realtime subscription's state, read from the live
                      // client (issue #3256): a dropped subscription and a
                      // frozen bot are indistinguishable from a board snapshot.
                      connection: convex.connectionState(),
                  })
                : null,
        [open, convex]
    );

    // Consent follows the same prefill idiom as name/email: the stored decision
    // rules until the reporter touches the box. It is read from the USER RECORD
    // — clearing browser storage, which is what a reporter with a broken client
    // does first, must not silently un-consent an account.
    const [consentDirty, setConsentDirty] = useState(false);
    const [consentChoice, setConsentChoice] = useState(false);
    const consentIsCurrent = bugReportConsentIsCurrent(
        currentUser?.bugReportConsentVersion
    );
    const accepted = consentDirty ? consentChoice : consentIsCurrent;

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [issueUrl, setIssueUrl] = useState<string | null>(null);

    const nameValue = nameDirty ? name : (currentUser?.nickname ?? "");
    const emailValue = emailDirty ? email : (currentUser?.email ?? "");
    const canSubmit = description.trim().length > 0 && !submitting;

    function resetForm() {
        setDescription("");
        setFile(null);
        setError(null);
        setIssueUrl(null);
        setNameDirty(false);
        setEmailDirty(false);
        setName("");
        setEmail("");
        setConsentDirty(false);
        setConsentChoice(false);
    }

    function handleOpenChange(next: boolean) {
        // Reset on close so a reopened dialog starts fresh (and drops a stale
        // success/error state).
        if (!next) resetForm();
        onOpenChange(next);
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!canSubmit) return;
        setSubmitting(true);
        setError(null);
        try {
            let attachmentId: Id<"_storage"> | undefined;
            let attachmentName: string | undefined;
            if (file) {
                if (file.size > MAX_FILE_BYTES) {
                    throw new Error("File too large (max 5 MB)");
                }
                const uploadUrl = await generateUploadUrl();
                const res = await fetch(uploadUrl, {
                    method: "POST",
                    headers: { "Content-Type": file.type },
                    body: file,
                });
                if (!res.ok) throw new Error("File upload failed");
                const { storageId } = (await res.json()) as {
                    storageId: Id<"_storage">;
                };
                attachmentId = storageId;
                attachmentName = file.name;
            }

            const result = await submitBugReport({
                name: nameValue,
                email: emailValue,
                description: subject
                    ? `${describeBugReportSubject(subject)}\n\n${description}`
                    : description,
                attachmentId,
                attachmentName,
                // The gate's answer, and — only when it is yes — the payload it
                // previewed, SPREAD verbatim (issue #3255). Spreading the same
                // object the preview rendered is what makes "the preview shows
                // what is sent" a property of the code rather than a promise:
                // a field added to `BugReportDiagnostics` travels and is
                // previewed in one edit, and a decline sends none of them.
                // The server re-derives this cut regardless.
                diagnosticsConsent: accepted,
                ...(accepted && payload ? payload : {}),
            });
            setIssueUrl(result.issueUrl);
        } catch (err) {
            reportHandledError(err, "bug-report-submit");
            setError(describeSubmitError(err));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <GameDialog
            open={open}
            onOpenChange={handleOpenChange}
            title="Report a bug"
            subtitle="Describe the problem. It is filed directly as a GitHub issue for the maintainers."
            showCloseButton
            footer={
                issueUrl ? (
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={() => handleOpenChange(false)}
                    >
                        Done
                    </Button>
                ) : (
                    <>
                        <Button
                            size="large"
                            variant="secondary"
                            type="button"
                            onClick={() => handleOpenChange(false)}
                            disabled={submitting}
                        >
                            Cancel
                        </Button>
                        <Button
                            size="large"
                            type="submit"
                            form="bug-report-form"
                            disabled={!canSubmit}
                        >
                            {submitting && <Loader2 className="animate-spin" />}
                            {submitting ? "Filing…" : "Submit"}
                        </Button>
                    </>
                )
            }
        >
            {issueUrl ? (
                <div className="flex flex-col items-center gap-3 py-4 text-center">
                    <CheckCircle2 className="size-5 text-primary" />
                    <p className="text-sm">Thanks — your report was filed.</p>
                    <a
                        href={issueUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm text-primary underline underline-offset-4"
                    >
                        View issue on GitHub
                    </a>
                </div>
            ) : (
                <form
                    id="bug-report-form"
                    onSubmit={handleSubmit}
                    className="flex flex-col gap-3"
                >
                    {subject && (
                        <p
                            data-bug-report-subject
                            className="rounded-sm bg-surface-elevated/60 px-2 py-1 text-sm text-text-muted"
                        >
                            About the card{" "}
                            <span className="font-semibold text-parchment">
                                {subject.cardName}
                            </span>
                        </p>
                    )}
                    <label className="flex flex-col gap-1 text-sm font-medium">
                        Name
                        <Input
                            value={nameValue}
                            onChange={(e) => {
                                setNameDirty(true);
                                setName(e.target.value);
                            }}
                            placeholder="Your name"
                            disabled={submitting}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium">
                        Email
                        <Input
                            type="email"
                            value={emailValue}
                            onChange={(e) => {
                                setEmailDirty(true);
                                setEmail(e.target.value);
                            }}
                            placeholder="you@example.com"
                            disabled={submitting}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium">
                        Description
                        <Textarea
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="What happened? What did you expect?"
                            rows={5}
                            required
                            disabled={submitting}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium">
                        Attachment (optional)
                        <Input
                            type="file"
                            onChange={(e) =>
                                setFile(e.target.files?.[0] ?? null)
                            }
                            disabled={submitting}
                        />
                    </label>

                    {payload && (
                        <BugReportConsent
                            payload={payload}
                            accepted={accepted}
                            onAcceptedChange={(next) => {
                                setConsentDirty(true);
                                setConsentChoice(next);
                            }}
                            disabled={submitting}
                        />
                    )}

                    {error && (
                        <Banner tone="danger" role="alert">
                            {error}
                        </Banner>
                    )}
                </form>
            )}
        </GameDialog>
    );
}
