import type { PendingTarget } from "~/types/game";

const TARGET_LABEL: Record<string, string> = {
    Creature: "a creature",
    Artifact: "an artifact",
    Enchantment: "an enchantment",
    Land: "a land",
    Planeswalker: "a planeswalker",
    Battle: "a battle",
    player: "a player",
    any: "any target",
    spell: "a spell on the stack",
    "spell-or-permanent": "a spell or permanent",
    card: "a card",
};

// A `spell`-type requirement that opts into an ability kind (Stifle,
// Brown Ouphe — CR 113 / 701.5a) targets an ability on the stack, never a
// spell. Reword the generic "a spell on the stack" so the prompt matches
// what's actually clickable.
const STACK_KIND_LABEL: Record<
    Exclude<NonNullable<PendingTarget["spellStackKind"]>, "spell">,
    string
> = {
    ability: "an ability on the stack",
    "activated-ability": "an activated ability on the stack",
    // CR 702.21a (Ward) — "spell or ability", the unnarrowed kind. In
    // practice Ward's own target auto-resolves (spellTargetsSelfSource); this
    // label only surfaces in the rare multi-legal-target fallback prompt.
    any: "a spell or ability on the stack",
    // CR 113 — "triggered ability or colorless spell": the colorless
    // narrowing (`spellColorless`) applies to the spell half only.
    "spell-or-triggered-ability": "a spell or triggered ability on the stack",
    // CR 707.10 — "copy target triggered ability you control".
    "triggered-ability": "a triggered ability on the stack",
};

export function formatTargetLabel(
    targetType: string | string[],
    zone: PendingTarget["zone"],
    controller: PendingTarget["controller"],
    spellStackKind: PendingTarget["spellStackKind"],
    typeOrSubtypeFilter?: PendingTarget["typeOrSubtypeFilter"]
): string {
    // `targetType` of a union is widened to the subtype's card type, so
    // "creature or Vehicle" must not read as "a creature or an artifact".
    const types = typeOrSubtypeFilter?.types ?? targetType;
    const labels = (Array.isArray(types) ? types : [types])
        .map((t) =>
            t === "spell" && spellStackKind && spellStackKind !== "spell"
                ? STACK_KIND_LABEL[spellStackKind]
                : (TARGET_LABEL[t] ?? t.toLowerCase())
        )
        .filter(Boolean);
    for (const subtype of typeOrSubtypeFilter?.subtypes ?? []) {
        labels.push(`a${/^[AEIOU]/.test(subtype) ? "n" : ""} ${subtype}`);
    }
    // CR 700.6 — the supertype axis of the union ("historic": legendary,
    // artifact, or Saga); a bare supertype is an adjective, so it names the
    // object it qualifies.
    for (const supertype of typeOrSubtypeFilter?.supertypes ?? []) {
        const noun = zone === "graveyard" ? "card" : "permanent";
        labels.push(`a ${supertype.toLowerCase()} ${noun}`);
    }
    let head: string;
    if (labels.length === 0) head = "a target";
    else if (labels.length === 1) head = labels[0];
    else
        head =
            labels.slice(0, -1).join(", ") + " or " + labels[labels.length - 1];
    if (zone === "graveyard") {
        const owner =
            controller === "you"
                ? "your graveyard"
                : controller === "opponent"
                  ? "your opponent's graveyard"
                  : "a graveyard";
        return `${head} from ${owner}`;
    }
    return head;
}

export function describeTargetProgress(
    count: PendingTarget["count"],
    selected: number,
    label: string
): { hint: string; minReached: boolean; maxReached: boolean } {
    if (typeof count === "number") {
        const remaining = count - selected;
        return {
            hint:
                remaining > 1
                    ? `select ${remaining} targets`
                    : `select ${label}`,
            minReached: selected >= count,
            maxReached: selected >= count,
        };
    }
    const minReached = selected >= count.min;
    const maxReached = count.max !== undefined && selected >= count.max;
    const boundsLabel =
        count.max !== undefined ? `up to ${count.max}` : "any number of";
    const hint = minReached
        ? `add more targets or press Done (${selected} selected)`
        : `select ${boundsLabel} ${label} (min ${count.min})`;
    return { hint, minReached, maxReached };
}
