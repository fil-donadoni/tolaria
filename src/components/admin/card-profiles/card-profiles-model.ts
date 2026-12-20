// The Card Profiles tool's pure view model (PRD #8772, issue #8903): one row
// per card of a scope, its status, the filter algebra, the sort keys and the
// rail's catalogue counts. No React, so it is unit-testable on the real wire
// shape (`listScopeCardProfilesForEditor`).
import {
    activeRows,
    colourSignature,
    type ArchetypeCatalogueRow,
    type ColourSignature,
} from "@convex/limited/archetypeCatalogueCore";
import type { Color } from "@convex/cards/types";
import {
    CAPABILITY_REGISTRY,
    capabilityGoal,
    familyQuestion,
    meetingSide,
    sampleQuestionOf,
    storedRowOfGoal,
    type CapabilityRow,
} from "@convex/cards/capabilityRegistry";
import {
    capabilitySampleId,
    derivedAnswer,
    sampleCardIds,
    type CapabilitySampleFile,
} from "@convex/gre/ai/capabilities/sample";
import type { ScopeCardProfile } from "~/hooks/useCardProfiles";
import { matchesAny, sortRows, type SortState } from "~/lib/adminTableSort";

export type ProfileStatus = "unprofiled" | "unreviewed" | "reviewed";

export const STATUS_LABEL: Record<ProfileStatus, string> = {
    unprofiled: "Unprofiled",
    unreviewed: "Unreviewed",
    reviewed: "Reviewed",
};

/** Worst-first, so an ascending Status sort is the review queue. */
const STATUS_RANK: Record<ProfileStatus, number> = {
    unprofiled: 0,
    unreviewed: 1,
    reviewed: 2,
};

export type ProfileTab = "capabilities" | "archetypes";

export type ProfileSortKey =
    | "card"
    | "status"
    | "archetypes"
    | "enabler"
    | "payoff";

/** The columns each tab shows, in order. */
export const TAB_COLUMNS: Record<ProfileTab, readonly ProfileSortKey[]> = {
    capabilities: ["card", "status", "enabler", "payoff"],
    archetypes: ["card", "status", "archetypes"],
};

export const COLUMN_LABEL: Record<ProfileSortKey, string> = {
    card: "Card",
    status: "Status",
    archetypes: "Archetypes",
    enabler: "Enabler",
    payoff: "Payoff",
};

export function effectiveProfile(card: ScopeCardProfile) {
    return card.dbProfile ?? card.seedProfile;
}

/** The review flag of `tab`'s layer (ADR 0167: each layer is reviewed on
 *  its own), `null` when the card has no row in that layer. */
export function layerReviewed(
    card: ScopeCardProfile,
    tab: ProfileTab
): boolean | null {
    const effective = effectiveProfile(card);
    if (effective === null) return null;
    return tab === "capabilities"
        ? effective.capabilitiesReviewed
        : effective.archetypesReviewed;
}

/** The census's one-line reason for `tab`'s layer, if it gave one. */
export function layerRationale(
    card: ScopeCardProfile,
    tab: ProfileTab
): string | undefined {
    const effective = effectiveProfile(card);
    return tab === "capabilities"
        ? effective?.capabilitiesRationale
        : effective?.archetypesRationale;
}

/** A card's status IN `tab`'s layer — the tab's table, filter and progress
 *  all read the layer on screen, never the other one. */
export function profileStatus(
    card: ScopeCardProfile,
    tab: ProfileTab
): ProfileStatus {
    const reviewed = layerReviewed(card, tab);
    if (reviewed === null) return "unprofiled";
    return reviewed ? "reviewed" : "unreviewed";
}

export interface ProfileFilters {
    search: string;
    status: string[];
    archetype: string[];
    enabler: string[];
    payoff: string[];
    /** "YES" / "NO": the Capability Sample's precision / recall half, by
     *  `sampleVerdictText`'s answer. Meaningful only while a sample is chosen. */
    derivator: string[];
}

export const EMPTY_FILTERS: ProfileFilters = {
    search: "",
    status: [],
    archetype: [],
    enabler: [],
    payoff: [],
    derivator: [],
};

/** OR within a filter, AND across filters (and the name search). */
export function filterCards(
    cards: readonly ScopeCardProfile[],
    filters: ProfileFilters,
    tab: ProfileTab,
    sample: CapabilitySampleFile | null = null
): ScopeCardProfile[] {
    const query = filters.search.trim().toLowerCase();
    return cards.filter((card) => {
        if (query && !card.name.toLowerCase().includes(query)) return false;
        const effective = effectiveProfile(card);
        return (
            matchesAny(filters.status, [profileStatus(card, tab)]) &&
            matchesAny(filters.archetype, effective?.archetypes ?? []) &&
            matchesAny(filters.enabler, effective?.enabler ?? []) &&
            matchesAny(filters.payoff, effective?.payoff ?? []) &&
            (sample === null ||
                matchesAny(filters.derivator, [
                    sampleVerdictText(sample, card.cardId)?.answer ?? "",
                ]))
        );
    });
}

function sortValue(
    card: ScopeCardProfile,
    key: ProfileSortKey,
    tab: ProfileTab
) {
    const effective = effectiveProfile(card);
    switch (key) {
        case "card":
            return card.name;
        case "status":
            return STATUS_RANK[profileStatus(card, tab)];
        case "archetypes":
            return (effective?.archetypes ?? []).join(", ");
        case "enabler":
            return (effective?.enabler ?? []).join(", ");
        case "payoff":
            return (effective?.payoff ?? []).join(", ");
    }
}

export function sortCards(
    cards: readonly ScopeCardProfile[],
    sort: SortState<ProfileSortKey>,
    tab: ProfileTab
): ScopeCardProfile[] {
    return sortRows(cards, sort, (card, key) => sortValue(card, key, tab));
}

/** Reviewed / profiled over the WHOLE scope — never the filtered view, or
 *  the denominator would shrink with the filter that hides what is done. */
export function reviewProgress(
    cards: readonly ScopeCardProfile[] | undefined,
    tab: ProfileTab
) {
    let profiled = 0;
    let reviewed = 0;
    for (const card of cards ?? []) {
        const status = profileStatus(card, tab);
        if (status === "unprofiled") continue;
        profiled++;
        if (status === "reviewed") reviewed++;
    }
    return { profiled, reviewed };
}

export interface CatalogueCount {
    row: ArchetypeCatalogueRow;
    /** Cards a human REVIEWED as carrying the row. */
    tagged: number;
    /** Cards the census proposed the row for (unreviewed seed or DB rows). */
    proposed: number;
    signature: ColourSignature;
}

/** The rail's catalogue rows for one scope — those a card tags — with their
 *  tagged / proposed counts and the colour signature computed from ALL the
 *  cards tagged (`colourSignature`, never authored). */
export function catalogueCounts(
    cards: readonly ScopeCardProfile[],
    catalogue: readonly ArchetypeCatalogueRow[]
): CatalogueCount[] {
    const scoped = cards.map((card) => {
        const effective = effectiveProfile(card);
        return {
            archetypes: effective?.archetypes ?? [],
            colours: card.colours as Color[],
            reviewed: layerReviewed(card, "archetypes") === true,
        };
    });
    return activeRows(scoped, catalogue).map((row) => {
        const carrying = scoped.filter((card) =>
            card.archetypes.includes(row.id)
        );
        const tagged = carrying.filter((card) => card.reviewed).length;
        return {
            row,
            tagged,
            proposed: carrying.length - tagged,
            signature: colourSignature(scoped, row.id),
        };
    });
}

/** A registry description's two halves, split on its two markers
 *  (`TAG WHEN:` / `NOT:` for an Archetype row, `ENABLER:` / `PAYOFF:`
 *  for a Capability row) — the focus dialog's `?` tooltip shows them apart.
 *  A missing second marker leaves the whole text in the first half. */
export function descriptionHalves(
    description: string,
    first: string,
    second: string
): [string, string] {
    const firstAt = description.indexOf(first);
    const body =
        firstAt === -1
            ? description
            : description.slice(firstAt + first.length);
    const secondAt = body.indexOf(second);
    if (secondAt === -1) return [body.trim(), ""];
    return [
        body.slice(0, secondAt).trim(),
        body.slice(secondAt + second.length).trim(),
    ];
}

export type ProfileField = "archetypes" | "enabler" | "payoff";

/** What the focus dialog hands the page on a save: the toggles of both
 *  families and the review flag. The page writes ONLY the tab's layer from
 *  it (`setCardCapabilities` / `setCardArchetypes`, ADR 0167). */
export interface LayerSave {
    archetypes: string[];
    enabler: string[];
    payoff: string[];
    reviewed: boolean;
    /** The yes or no to a question on a whole family, when one was asked
     *  (`sampleQuestion` with no registry row). */
    affirmed?: boolean;
}

/** The cards of the scope that carry `id` in `field` — the dialog line's
 *  related cards — the open card excluded, reviewed ones first (in the
 *  field's layer), then by name; at most `limit`. */
export function relatedCards(
    cards: readonly ScopeCardProfile[],
    field: ProfileField,
    id: string,
    excludeCardId: string,
    limit: number
): ScopeCardProfile[] {
    const tab: ProfileTab =
        field === "archetypes" ? "archetypes" : "capabilities";
    return cards
        .filter(
            (card) =>
                card.cardId !== excludeCardId &&
                (effectiveProfile(card)?.[field] ?? []).includes(id)
        )
        .sort(
            (a, b) =>
                Number(layerReviewed(b, tab) === true) -
                    Number(layerReviewed(a, tab) === true) ||
                a.name.localeCompare(b.name)
        )
        .slice(0, limit);
}

const BLANK_DESCRIPTION = "TAG WHEN: \nNOT: ";

/** Blank row a create form starts from: the description pre-seeded with the
 *  two clauses every row must carry. */
export const BLANK_CATALOGUE_ROW: ArchetypeCatalogueRow = {
    id: "",
    description: BLANK_DESCRIPTION,
    gloss: { when: "", not: "" },
    example: "",
};

/** The registry row a sample's question is judged on: the row its goal is
 *  stored as (`storedRowOfGoal`: `in-graveyard.land` is `lands-in-graveyard`,
 *  ADR 0192 Amendment I) — undefined for a goal no row stores, or a derived
 *  row on the side no card is set on by hand (no checkbox to judge). */
export function sampleRegistryRow(
    sample: CapabilitySampleFile
): CapabilityRow | undefined {
    const stored = storedRowOfGoal(sample.capability);
    return CAPABILITY_REGISTRY.find(
        (row) =>
            row.id === stored &&
            !(row.bound !== null && sample.relation === meetingSide(row.id))
    );
}

/** What the dialog asks while `sample` is judged: the words for its side, a
 *  plain yes, and the registry row the answer is stored on — null for a family
 *  sampled whole, whose yes is the question's own (`affirmed`). Undefined when
 *  nothing can be asked. */
export interface SampleQuestion {
    readonly id: string;
    readonly text: string;
    readonly example: string | null;
    readonly row: CapabilityRow | null;
}

export function sampleQuestion(
    sample: CapabilitySampleFile
): SampleQuestion | undefined {
    // A hate question is the family's own, its yes kept in `affirmed`.
    if (sample.relation === "hate") {
        const asked = sampleQuestionOf(sample.capability, sample.relation);
        return asked === null
            ? undefined
            : { id: sample.capability, ...asked, row: null };
    }
    const whole = familyQuestion(sample.capability);
    if (whole !== null) {
        const asked = whole[sample.relation];
        // A family of one role (removal) asks nothing on its other side.
        return asked === null
            ? undefined
            : { id: sample.capability, ...asked, row: null };
    }
    const row = sampleRegistryRow(sample);
    if (row === undefined) return undefined;
    const [enablerText, payoffText] = descriptionHalves(
        row.description,
        "ENABLER:",
        "PAYOFF:"
    );
    return {
        id: row.id,
        text: sample.relation === "enabler" ? enablerText : payoffText,
        example: row.example[sample.relation],
        row,
    };
}

/** Whether the card's stored answer to `sample`'s family question is yes. */
export function sampleAffirmed(
    card: ScopeCardProfile,
    sample: CapabilitySampleFile
): boolean {
    return (effectiveProfile(card)?.affirmed ?? []).includes(
        capabilitySampleId(sample)
    );
}

/** The Sample filter's options: one per drawn Capability Sample. */
export function sampleOptions(
    samples: readonly CapabilitySampleFile[]
): { value: string; label: string }[] {
    return samples.map((sample) => ({
        value: capabilitySampleId(sample),
        label: `${sample.capability} · ${sample.relation} (${sampleCardIds(sample).length} cards)`,
    }));
}

function withCapabilitiesReviewed(
    profile: ScopeCardProfile["dbProfile"],
    question: string
): ScopeCardProfile["dbProfile"] {
    if (profile === null || profile.capabilitiesReviewed === null) {
        return profile;
    }
    return {
        ...profile,
        capabilitiesReviewed:
            profile.capabilitiesReviewed &&
            (profile.judged ?? []).includes(question),
    };
}

/** The sample's cards as its queue shows them: "reviewed" means judged on THIS
 *  sample's question. A card judged on another question, or on this
 *  Capability's other side, is still to be judged here. */
export function sampleView(
    cards: readonly ScopeCardProfile[],
    sample: CapabilitySampleFile
): ScopeCardProfile[] {
    const question = capabilitySampleId(sample);
    return cards.map((card) => ({
        ...card,
        dbProfile: withCapabilitiesReviewed(card.dbProfile, question),
        seedProfile: withCapabilitiesReviewed(card.seedProfile, question),
    }));
}

/** What a save made in `sample`'s queue writes beside the toggles: the
 *  question added to the card's answered ones, or withdrawn, and the row's own
 *  review flag, which an answer to another question keeps. The answers of a row
 *  no longer reviewed were withdrawn with it, so they are dropped. `yes` is
 *  the answer to a question on a whole family, undefined for one stored on a
 *  registry row. `card` is the row as stored, not `sampleView`'s. */
export function sampleSave(
    card: ScopeCardProfile,
    sample: CapabilitySampleFile,
    answered: boolean,
    yes?: boolean
): { reviewed: boolean; judged: string[]; affirmed?: string[] } {
    const question = capabilitySampleId(sample);
    const rowReviewed = layerReviewed(card, "capabilities") === true;
    const stored = rowReviewed ? effectiveProfile(card) : null;
    const before = stored?.judged ?? [];
    const others = before.filter((entry) => entry !== question);
    const kept = (stored?.affirmed ?? []).filter((entry) =>
        others.includes(entry)
    );
    // Sent only when there is a yes to keep, to write or to withdraw.
    const affirmed = answered && yes === true ? [...kept, question] : kept;
    const yeses =
        yes !== undefined || effectiveProfile(card)?.affirmed !== undefined
            ? { affirmed }
            : {};
    if (answered) {
        return { reviewed: true, judged: [...others, question], ...yeses };
    }
    const reviewed = before.includes(question)
        ? others.length > 0
        : rowReviewed;
    return { reviewed, judged: others, ...yeses };
}

/** How many of the sample's cards (`sampleView`) are judged, over every drawn
 *  card. */
export function sampleJudged(cards: readonly ScopeCardProfile[] | undefined) {
    const total = cards?.length ?? 0;
    const judged = (cards ?? []).filter(
        (card) => layerReviewed(card, "capabilities") === true
    ).length;
    return { judged, total };
}

/** The derivator's answer for one card of a sample, as the dialog shows it:
 *  YES or NO, for a tagged card of a whole family the goals it was tagged with
 *  (a variant by its own name), and for a model's nominee the nominators. `null` when the card
 *  is not in the sample. */
export function sampleVerdictText(
    sample: CapabilitySampleFile,
    cardId: string
): { answer: "YES" | "NO"; detail: string | null } | null {
    const answer = derivedAnswer(sample, cardId);
    if (answer === null) return null;
    if (answer) {
        const tagged = sample.precision.find((card) => card.cardId === cardId);
        const variants = (tagged?.goals ?? []).flatMap(
            (goal) => capabilityGoal(goal)?.variant?.id ?? []
        );
        return {
            answer: "YES",
            detail: variants.length === 0 ? null : variants.join(", "),
        };
    }
    const nominee = sample.recall.find((card) => card.cardId === cardId);
    const by = (nominee?.nominatedBy ?? []).join(" and ");
    return {
        answer: "NO",
        detail: by === "" ? null : `nominated by ${by}`,
    };
}
