// Open-issue counts by label family — the pure half of `bun run issues:count`
// (issue #13707, the owner's `/count-issues`).
//
// Four families, read off docs/agents/triage-labels.md:
//   area   — every `area:*` label (derived from the labels present, so a new
//            area shows up without an edit here);
//   model  — every `model:*` label (an unlabelled issue may still route by
//            area, `tolaria.config.json` `modelRouting.areas`);
//   type   — the filing types (`bug`, `enhancement`, `prd`, `user-report`)
//            and the issue sources the queue treats as types;
//   status — triage roles, claim labels and `needs-design`.
// Each family also counts the issues carrying none of its labels, so a column
// always sums to the open total (or above it, where an issue carries two).

export const ISSUE_FAMILIES = ["area", "model", "type", "status"] as const;
export type IssueFamily = (typeof ISSUE_FAMILIES)[number];

const TYPE_LABELS = [
    "bug",
    "enhancement",
    "prd",
    "user-report",
    "health-red",
    "hand-tail",
    "migration",
] as const;

const STATUS_LABELS = [
    "needs-triage",
    "needs-info",
    "needs-design",
    "ready-for-agent",
    "in-progress",
    "pr-open",
    "ready-for-human",
    "wontfix",
] as const;

/** The `none` row's label in each family. */
export const NONE_ROW: Record<IssueFamily, string> = {
    area: "(no area)",
    model: "(no model:* label)",
    type: "(no type)",
    status: "(no status)",
};

export type CountRow = { label: string; count: number };
export type FamilyCounts = { family: IssueFamily; rows: CountRow[] };

function familyLabels(family: IssueFamily, present: Set<string>): string[] {
    switch (family) {
        case "area":
            return [...present].filter((l) => l.startsWith("area:")).sort();
        case "model":
            return [...present].filter((l) => l.startsWith("model:")).sort();
        case "type":
            return [...TYPE_LABELS];
        case "status":
            return [...STATUS_LABELS];
    }
}

/** Counts for one family over each open issue's label list. Rows with a zero
 *  count are kept for the fixed families (a zero is an answer) and absent for
 *  the derived ones (a label nobody wears is not in `present`). */
export function countFamily(
    family: IssueFamily,
    issues: readonly (readonly string[])[]
): FamilyCounts {
    const present = new Set(issues.flat());
    const labels = familyLabels(family, present);
    const rows = labels.map((label) => ({
        label,
        count: issues.filter((ls) => ls.includes(label)).length,
    }));
    rows.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    const none = issues.filter((ls) => !ls.some((l) => labels.includes(l)));
    rows.push({ label: NONE_ROW[family], count: none.length });
    return { family, rows };
}

export type CountQuery =
    | { kind: "all" }
    | { kind: "family"; family: IssueFamily }
    | { kind: "label"; label: string };

/** `""` → all; a family name → that family; anything else → one label, tried
 *  as written and then with each family prefix (`game-bot` → `area:game-bot`,
 *  `opus` → `model:opus`). `null` when no open issue wears any candidate. */
export function parseQuery(
    arg: string,
    issues: readonly (readonly string[])[]
): CountQuery | null {
    const q = arg.trim().toLowerCase();
    if (q === "") return { kind: "all" };
    if ((ISSUE_FAMILIES as readonly string[]).includes(q))
        return { kind: "family", family: q as IssueFamily };
    const known = new Set([...issues.flat(), ...TYPE_LABELS, ...STATUS_LABELS]);
    const hit = [q, `area:${q}`, `model:${q}`].find((c) => known.has(c));
    return hit ? { kind: "label", label: hit } : null;
}

export function countLabel(
    label: string,
    issues: readonly (readonly string[])[]
): number {
    return issues.filter((ls) => ls.includes(label)).length;
}

/** Plain-text table: one block per family, label left, count right. */
export function renderFamilies(
    families: readonly FamilyCounts[],
    total: number
): string {
    const width = Math.max(
        ...families.flatMap((f) => f.rows.map((r) => r.label.length))
    );
    const blocks = families.map(
        (f) =>
            `${f.family.toUpperCase()}\n` +
            f.rows
                .map(
                    (r) =>
                        `  ${r.label.padEnd(width)}  ${String(r.count).padStart(4)}`
                )
                .join("\n")
    );
    return [`open issues: ${total}`, ...blocks].join("\n\n");
}
