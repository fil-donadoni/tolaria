import type {
    Combat,
    PendingActivation,
    PendingCast,
    SacrificeRequirement,
    SacrificeSelection,
} from "~/types/game";
import type { PermanentFilter } from "@convex/cards/filters";

/** Minimal noun phrase for a permanent filter, e.g. "a creature" (types:
 *  "Creature") or "a Swamp" (subtypes: ["Swamp"]). Subtypes win over types
 *  when both are present (more specific). Deliberately terse — the exact legal
 *  set is already visible via battlefield highlighting
 *  (`useBattlefieldVisualState`). Shared by the payment and sacrifice banners. */
export function formatFilterLabel(filter: PermanentFilter): string {
    const subtypes = filter.subtypes
        ? Array.isArray(filter.subtypes)
            ? filter.subtypes
            : [filter.subtypes]
        : [];
    if (subtypes.length > 0) return withArticle(subtypes.join(" or "));
    const types = filter.types
        ? Array.isArray(filter.types)
            ? filter.types
            : [filter.types]
        : [];
    if (types.length > 0) {
        const noun = types.join(" or ").toLowerCase();
        // CR 110.5 — a cost that takes only TAPPED permanents (web-slinging,
        // CR 702.188a) says so: an untapped one is not clickable.
        return withArticle(filter.tapped === true ? `tapped ${noun}` : noun);
    }
    return "a permanent";
}

/** "a creature" / "an artifact" — the indefinite article agrees with the
 *  noun's first sound. Every shipped `tapOtherFilter` / `sacrificeFilter` cost
 *  happened to name a consonant-initial type until Urza, Lord High Artificer's
 *  "Tap an untapped ARTIFACT you control" (issue #2371), which rendered "tap a
 *  artifact" in the picker prompt. Approximated by first letter, which is
 *  correct for every MTG card type, subtype and supertype (there is no
 *  "a unicorn"-style silent-consonant case in the type line). */
function withArticle(noun: string): string {
    return `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;
}

/** Subtitle for an outstanding permanent-cost choice (CR 701.21a / 118.9) —
 *  names the next unmet requirement's filter, with progress when more than one
 *  is owed. The verb matches the terminal action: "sacrifice" (default),
 *  "return" (the return-N-lands alternative cost, Gush / Thwart), "tap" (the
 *  CR 702.78a conspire cost) or "blight N: choose" (CR 701.68a).
 *  Shared by the payment banner (cast/activation) and the sacrifice banner
 *  (attack-declaration land tax). */
export function describeSacrificeChoice(sel: SacrificeSelection): string {
    const req = nextSacrificeRequirement(sel);
    // CR 702.49a — the verb belongs to the REQUIREMENT being answered, not to
    // the selection: one payment can return a ninjutsu attacker and then
    // sacrifice a static tax's victim, and the banner must say which one it is
    // asking for right now.
    const action = req?.action ?? sel.action ?? "sacrifice";
    if (!req) return `${action} a permanent`;
    const label = formatFilterLabel(req.filter);
    // CR 701.68a — "blight N" names its N: the pick takes N -1/-1 counters.
    const verb =
        action === "blight" ? `blight ${req.counters ?? 1}: choose` : action;
    const total = sel.requirements.reduce((a, r) => a + r.count, 0);
    if (total > 1) {
        return `${verb} ${label} (${sel.picked.length}/${total})`;
    }
    return `${verb} ${label}`;
}

/** The next requirement still awaiting picks (greedy in-order allocation —
 *  mirror of the server's nextUnmetRequirement). CR 701.21a. */
export function nextSacrificeRequirement(
    sel: SacrificeSelection
): SacrificeRequirement | undefined {
    let remaining = sel.picked.length;
    for (const req of sel.requirements) {
        if (remaining < req.count) return req;
        remaining -= req.count;
    }
    return undefined;
}

export function isSacrificeComplete(sel: SacrificeSelection): boolean {
    return nextSacrificeRequirement(sel) === undefined;
}

/** The single sacrifice selection currently awaiting `playerId`'s choice, across
 *  the three in-flight containers (cast / activation / attack tax). Mirrors the
 *  server's findActiveSacrificeSelection so the board lights up the same picker.
 *  CR 701.21a. */
export function activeSacrificeSelection(
    pendingCast: PendingCast | null | undefined,
    pendingActivation: PendingActivation | null | undefined,
    combat: Combat | null | undefined,
    playerId: string
): SacrificeSelection | undefined {
    const cast = pendingCast?.sacrificeSelection;
    if (
        cast &&
        pendingCast!.playerId === playerId &&
        !isSacrificeComplete(cast)
    ) {
        return cast;
    }
    const act = pendingActivation?.sacrificeSelection;
    if (
        act &&
        pendingActivation!.playerId === playerId &&
        !isSacrificeComplete(act)
    ) {
        return act;
    }
    const atk = combat?.pendingAttackSacrifice;
    if (atk && atk.playerId === playerId && !isSacrificeComplete(atk)) {
        return atk;
    }
    return undefined;
}
