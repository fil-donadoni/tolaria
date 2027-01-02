/**
 * Known noise-pinned blade `must` entries (issue #4875) — the robustness
 * audit's shrink-only baseline (`robustness.ts`, `bun run blade:robustness`).
 *
 * An entry listed here passes its own seeds but fails some run of the audit's
 * wide seed list or jittered weight vectors: it is green by rollout order, and
 * the next refit may flip it. Each row names the follow-up issue that owns
 * rewriting or re-budgeting it.
 *
 * SHRINK-ONLY. The audit fails on an entry that is noise-pinned and NOT listed
 * (a new pin — rewrite the entry, or add its row) and on a listed entry that
 * has become robust (delete its row). A label is matched verbatim, so
 * retitling a listed entry is a delete plus an add. In `health` either is
 * DRIFT, filed as an issue with the tip left green (issue #5016,
 * `scripts/lib/health-robustness-drift.ts`) by an audit that runs AFTER the
 * health verdict (issue #5079); only an entry failing its own seeds is a
 * `wrong`, and `test:blade` reds the tip for that. The baseline's SHAPE (names
 * a `must` entry, once, with an issue) is gated in `test:bot`
 * (`robustness.bot.test.ts`).
 *
 * `land` refuses a PR that closes a row's owning issue while the row is still
 * here (issue #4980): delete it, or re-point it to its next owner.
 */

import type { RobustnessBaselineRow } from "./robustness";

// A row follows the audit of the tree it lands on: the audit is deterministic
// per tree, and a fragile entry flips between ROBUST and NOISE-PINNED as
// unrelated Bot changes move its root visits. History of each row lives in
// git and in its owning issue.
export const ROBUSTNESS_BASELINE: readonly RobustnessBaselineRow[] = [
    {
        label: "Library-dug name: names the four-of removal, not the single sweeper",
        issue: 15702,
    },
    {
        label: "untap: pays Magnetic Mountain for the flyer that wins, not for the ground body or the next spell",
        issue: 15702,
    },
    {
        label: "oath: accepts the reveal while its Serra Angels are still in the library",
        issue: 15702,
    },
    {
        label: "temporary exile: casts Flickerwisp onto a vanilla board",
        issue: 15702,
    },
    {
        label: "does not attack into a blocker while the opponent's revealed hand holds the trick and its mana is up",
        issue: 15702,
    },
];
