import { useEffect } from "react";
import { useUserPreferences } from "~/hooks/useUserPreferences";
import { applyDocumentPreferences } from "~/lib/user-preferences";
import { setPreviewPreferenceDefault } from "~/lib/preview-preference-store";
import { setHotkeyOverrides } from "~/lib/hotkeys";
import { setMotionPreference } from "~/lib/motion-allowed";
import { setEffectsPreference } from "~/lib/effects-allowed";

/**
 * Renders nothing. Publishes the signed-in user's Settings (issue #2595) to
 * the two mechanisms their consumers read:
 *  - density/motion/effects onto `<html>` as `[data-density]`/`[data-motion]`/
 *    `[data-effects]` (issue #7428) — the
 *    CSS layer `src/index.css` reads (`applyDocumentPreferences`).
 *  - the motion preference into `~/lib/motion-allowed`, which
 *    `useMotionAllowed` (issue #11672) combines with the OS setting — the
 *    one answer to "may this animate?" for JS-driven animation.
 *  - the card-preview default into `~/lib/preview-preference-store` — the
 *    module-level seed `CardPreviewBody` reads at mount
 *    (`getPreviewPreferenceDefault`, `src/components/cards/card-preview-body.tsx`).
 *    A getter rather than a second Convex subscription because
 *    `CardPreviewBody` mounts deep in the tree, in tests that render it with
 *    no `ConvexProvider` in scope — see the store module's docblock.
 * Mounted once at the router root, alongside `AppShell`, inside
 * `<AuthGate>`'s `<Authenticated>` branch (`src/router.tsx`) — so it only
 * ever runs for a signed-in user and never races the sign-in screen.
 *
 * A bare Panel that renders no explicit `density` prop inherits whatever
 * this sets, via ordinary CSS custom-property inheritance — no React context
 * needed for that half, per ADR 0101 §2 and the `[data-density]` rules this
 * writes into.
 */
export default function UserPreferencesEffect() {
    const { density, motion, effects, previewPreference, hotkeys } =
        useUserPreferences();

    useEffect(() => {
        applyDocumentPreferences(
            document.documentElement,
            density,
            motion,
            effects
        );
        setMotionPreference(motion);
        setEffectsPreference(effects);
    }, [density, motion, effects]);

    useEffect(() => {
        setPreviewPreferenceDefault(previewPreference);
    }, [previewPreference]);

    useEffect(() => {
        setHotkeyOverrides(hotkeys);
    }, [hotkeys]);

    return null;
}
