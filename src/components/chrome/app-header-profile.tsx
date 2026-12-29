// The header's right-hand side: avatar, inline-editable nickname, email, and
// sign-out. Extracted verbatim from the old `DashboardTopBar` (PRD #589, issue
// #600) when the lobby's app-bar became the app-wide header — the profile block
// is the half that has its own state (edit mode, validation, in-flight saves),
// so it lives in its own file and `AppHeader` stays layout.
import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useNavigate } from "@tanstack/react-router";
import { LogOut, Settings } from "lucide-react";
import { api } from "@convex/_generated/api";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { Button, buttonVariants } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import ProfileMedallion from "./profile-medallion";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import BugReportButton from "~/components/bug-report/bug-report-button";
import { useViewportMode } from "~/hooks/useViewportMode";

const NICKNAME_MIN = 1;
const NICKNAME_MAX = 32;

export default function AppHeaderProfile() {
    const user = useCurrentUser();
    const navigate = useNavigate();
    // Icon-only buttons on a landscape phone: with the bug-report entry the
    // row has no width left for two labels at 667px (issue #12679).
    const compact = useViewportMode() === "landscape-compact";
    const { signOut } = useAuthActions();
    const updateNickname = useMutation(api.users.updateNickname);
    const [editing, setEditing] = useState(false);
    const [nickname, setNickname] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [signingOut, setSigningOut] = useState(false);

    if (!user) return null;

    const startEdit = () => {
        setNickname(user.nickname);
        setError(null);
        setEditing(true);
    };

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        const trimmed = nickname.trim();
        if (trimmed.length < NICKNAME_MIN || trimmed.length > NICKNAME_MAX) {
            setError(
                `Nickname must be ${NICKNAME_MIN}-${NICKNAME_MAX} characters`
            );
            return;
        }
        if (trimmed === user.nickname) {
            setEditing(false);
            return;
        }
        setSaving(true);
        try {
            await updateNickname({ nickname: trimmed });
            setEditing(false);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to update nickname"
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSignOut = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            await signOut();
        } finally {
            setSigningOut(false);
        }
    };

    return (
        <div className="flex items-center gap-3 short-viewport:gap-2">
            <ProfileMedallion nickname={user.nickname} avatar={user.avatar} />
            {editing ? (
                <form onSubmit={submit} className="flex items-center gap-2">
                    <Input
                        value={nickname}
                        onChange={(e) => setNickname(e.currentTarget.value)}
                        maxLength={NICKNAME_MAX}
                        autoFocus
                        className="h-8 w-48"
                    />
                    <Button type="submit" variant="primary" disabled={saving}>
                        {saving ? "Saving…" : "Save"}
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setEditing(false)}
                    >
                        Cancel
                    </Button>
                    {error && (
                        <span className="text-xs text-danger-strong">
                            {error}
                        </span>
                    )}
                </form>
            ) : (
                <div className="flex flex-col leading-tight">
                    <ControlTooltip
                        label="Edit nickname"
                        trigger={
                            <Button
                                type="button"
                                variant="ghost"
                                size="small"
                                // The profile entry point's stable seam, carried here
                                // AND on the bottom nav's `Me` trigger
                                // (`app-bottom-nav-me.tsx`): the shell renders exactly
                                // one of the two bands per viewport, so one locator
                                // names the profile affordance at every viewport the
                                // ui-gate walks (`scripts/ui-gate/surfaces.ts`, lobby).
                                data-profile-entry
                                onClick={startEdit}
                                className="text-left text-sm short-viewport:text-xs font-semibold text-parchment"
                            >
                                {user.nickname}
                            </Button>
                        }
                    />
                    {/* short-viewport:hidden (issue #2056 defect 3
                        amplification): the "two-line identity block" the
                        browser measurement called out — with the avatar
                        shrunk to 24px, a still-two-line nickname+email
                        column would become the row's height driver instead.
                        Dropping the second line keeps the row single-line. */}
                    <span className="text-xs text-text-muted short-viewport:hidden">
                        {user.email}
                    </span>
                </div>
            )}
            {/* The bug-report trigger's home on a landscape phone (issue
                #12679). In portrait this block sits in the bottom nav's "Me"
                popover, which carries its own row; on desktop it floats. */}
            {compact && (
                <BugReportButton
                    iconClassName="size-3.5"
                    className={buttonVariants({
                        variant: "secondary",
                        size: "icon-large",
                    })}
                />
            )}
            {/* Settings entry point (issue #2595) — density, motion, phase
                stops, preview default. Kept as a minimal, additive icon-only
                link here rather than a full nav item: #2582's AppShell owns
                `src/components/chrome/**` and is expected to relocate the
                real entry point (bottom nav "Me" on phone, profile menu on
                desktop) once it lands. */}
            {/* min-h-[var(--control-h)] (issue #2595 round-3 fixup): `size="sm"`
                resolves its height off `--control-h-sm`, the DELIBERATELY
                dense rung (`--control-h` minus 4px — 40px on a coarse pointer,
                see `.segment-pill` in index.css) meant for pills and
                secondary controls that are not themselves the touch target.
                Settings and Sign out ARE the touch target here, so they need
                the full pointer-aware rung. EditingActionButton
                (`src/components/editing/editing-action-button.tsx`) makes the
                same WCAG 2.5.8 call, though by a different mechanism — an
                inline style on a bare button with no rung to beat. `--control-h`
                is still the token, not a hardcoded 44px, so it stays 32px on a
                fine pointer and only becomes 44px under `@media (pointer:
                coarse)`; the min-height utility below wins over the `sm`
                variant's via `cn()`'s `twMerge` (last conflicting utility
                wins), so the padding/text-size stay at the `sm` rung.
                Written without the bracket literal on purpose: Tailwind scans
                comments too, and spelling the utility here emitted a junk rule
                into the shipped CSS. */}
            <ControlTooltip
                label="Settings"
                trigger={
                    <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[var(--control-h)] max-lg:min-w-[var(--touch-min)] short-viewport:min-w-[var(--touch-min)] short-viewport:px-1.5 short-viewport:py-0.5"
                        aria-label="Settings"
                        onClick={() => void navigate({ to: "/settings" })}
                    >
                        <Settings className="size-3.5" />
                        {!compact && (
                            <span className="hidden lg:inline">Settings</span>
                        )}
                    </Button>
                }
            />
            <ControlTooltip
                label="Sign out"
                trigger={
                    <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[var(--control-h)] max-lg:min-w-[var(--touch-min)] short-viewport:min-w-[var(--touch-min)] short-viewport:px-1.5 short-viewport:py-0.5"
                        aria-label={signingOut ? "Signing out…" : "Sign out"}
                        onClick={() => void handleSignOut()}
                        disabled={signingOut}
                    >
                        <LogOut className="size-3.5" />
                        {!compact && (
                            <span className="hidden lg:inline">
                                {signingOut ? "Signing out…" : "Sign out"}
                            </span>
                        )}
                    </Button>
                }
            />
        </div>
    );
}
