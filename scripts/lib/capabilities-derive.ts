// `bun run capabilities:derive` (ADR 0192, Decision 2): the generated file of
// derived Capabilities — for every playable card, the Capabilities the
// derivator (`convex/gre/ai/capabilities/derive.ts`) tags it with, and per
// rule how many cards it fires on and the shapes it could not read.
//
// It is a review surface and the population a Capability Sample is drawn
// from, never what the Bot reads: the Bot derives in memory, per definition.
//
// Beside the tags: the shapes each rule could not read (`unread`, counted
// per rule so a rule shrinking to one card shows), the bodies no rule can
// read (`opaque`, an imperative closure with no script, named once per card),
// and where the Card Capabilities layer disagrees with a rule (`layer`). The
// layer is unreviewed, so a disagreement is information for the Capability
// Samples, never a failure (ADR 0192, Decision 6).
//
// ONE CATALOGUE, ONE FILE. Rows are sorted by card name, then id, and every
// list in them is in rule order, so the order the catalogue is walked in
// cannot move a byte. One row per line, so a rule or a card that changes is
// a readable line of difference.
import {
    layerDisagreements,
    type CapabilityLayerRow,
} from "../../convex/gre/ai/capabilities/agreement";
import {
    capabilitiesOf,
    capabilityRuleKey,
    capabilityRules,
} from "../../convex/gre/ai/capabilities/derive";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import capabilityLayer from "../../data/card-profiles/capabilities.json";

/** One card that carries a tag or an unread shape. */
export type CapabilityCardRow = {
    id: string;
    name: string;
    provides: string[];
    requires: string[];
};

/** One shape a rule could not read, on one card. */
export type CapabilityUnreadRow = {
    rule: string;
    id: string;
    name: string;
    site: string;
    reason: string;
};

/** One rule's census: the cards it tags, and the cards it could not read. */
export type CapabilityRuleRow = {
    rule: string;
    fires: number;
    unread: number;
};

/** One body no rule can read, on one card. */
export type CapabilityOpaqueRow = {
    id: string;
    name: string;
    site: string;
    reason: string;
};

/** One ruled Capability on which the Card Capabilities layer and the
 *  derivator differ. */
export type CapabilityLayerDisagreementRow = {
    rule: string;
    id: string;
    name: string;
    derived: boolean;
    layer: boolean;
};

export type CapabilitiesFile = {
    /** How many playable cards were read. */
    cardsRead: number;
    rules: CapabilityRuleRow[];
    /** Only the cards with a tag; every other card read derives nothing. */
    cards: CapabilityCardRow[];
    unread: CapabilityUnreadRow[];
    opaque: CapabilityOpaqueRow[];
    layer: CapabilityLayerDisagreementRow[];
};

/** Code-unit order: the same on every machine, whatever its locale. */
function byCode(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function byCard(
    a: { name: string; id: string },
    b: { name: string; id: string }
): number {
    return byCode(a.name, b.name) || byCode(a.id, b.id);
}

/** A playable card: a catalogue definition, never a derived face (`#` twin)
 *  — the face is read with the card it belongs to. */
export function isPlayableDefinition(def: ExpandedCardDefinition): boolean {
    return !def.id.includes("#");
}

/** The checked-in Card Capabilities layer, as rows. */
export function checkedInLayerRows(): CapabilityLayerRow[] {
    const rows: Record<
        string,
        { provides: string[]; requires: string[]; reviewed: boolean }
    > = capabilityLayer.capabilities;
    return Object.entries(rows).map(([cardId, row]) => ({
        cardId,
        provides: row.provides,
        requires: row.requires,
        reviewed: row.reviewed,
    }));
}

/** The file's content for `definitions`, its `layer` report read against
 *  the Card Capabilities rows `layerRows` (the checked-in layer unless a
 *  caller names others). */
export function deriveCapabilitiesFile(
    definitions: Iterable<ExpandedCardDefinition>,
    layerRows: readonly CapabilityLayerRow[] = checkedInLayerRows()
): CapabilitiesFile {
    const fires = new Map<string, number>();
    const unreadCount = new Map<string, number>();
    const cards: CapabilityCardRow[] = [];
    const unread: CapabilityUnreadRow[] = [];
    const opaque: CapabilityOpaqueRow[] = [];
    const read = new Map<string, ExpandedCardDefinition>();
    for (const def of definitions) {
        if (!isPlayableDefinition(def)) continue;
        read.set(def.id, def);
        const derived = capabilitiesOf(def);
        for (const id of derived.provides) {
            const rule = capabilityRuleKey(id, "provides");
            fires.set(rule, (fires.get(rule) ?? 0) + 1);
        }
        for (const id of derived.requires) {
            const rule = capabilityRuleKey(id, "requires");
            fires.set(rule, (fires.get(rule) ?? 0) + 1);
        }
        if (derived.provides.length > 0 || derived.requires.length > 0) {
            cards.push({
                id: def.id,
                name: def.name,
                provides: [...derived.provides],
                requires: [...derived.requires],
            });
        }
        for (const shape of derived.unread) {
            const rule = capabilityRuleKey(shape.capability, shape.relation);
            unreadCount.set(rule, (unreadCount.get(rule) ?? 0) + 1);
            unread.push({
                rule,
                id: def.id,
                name: def.name,
                site: shape.site,
                reason: shape.reason,
            });
        }
        for (const shape of derived.opaque) {
            opaque.push({
                id: def.id,
                name: def.name,
                site: shape.site,
                reason: shape.reason,
            });
        }
    }
    const layer = layerDisagreements(
        layerRows,
        (id) => read.get(id) ?? null,
        capabilityRules()
    ).map((d) => ({
        rule: d.rule,
        id: d.cardId,
        name: (read.get(d.cardId) as ExpandedCardDefinition).name,
        derived: d.derived,
        layer: d.layer,
    }));
    const rules = capabilityRules().map((r) => {
        const rule = capabilityRuleKey(r.capability, r.relation);
        return {
            rule,
            fires: fires.get(rule) ?? 0,
            unread: unreadCount.get(rule) ?? 0,
        };
    });
    cards.sort(byCard);
    unread.sort(
        (a, b) =>
            byCard(a, b) || byCode(a.rule, b.rule) || byCode(a.site, b.site)
    );
    opaque.sort((a, b) => byCard(a, b) || byCode(a.site, b.site));
    layer.sort((a, b) => byCard(a, b) || byCode(a.rule, b.rule));
    return { cardsRead: read.size, rules, cards, unread, opaque, layer };
}

/** The file's bytes: one row per line, a trailing newline. */
export function serializeCapabilitiesFile(file: CapabilitiesFile): string {
    const block = (rows: readonly unknown[]): string =>
        rows.length === 0
            ? "[]"
            : `[\n${rows.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]`;
    return [
        "{",
        `  "cardsRead": ${file.cardsRead},`,
        `  "rules": ${block(file.rules)},`,
        `  "cards": ${block(file.cards)},`,
        `  "unread": ${block(file.unread)},`,
        `  "opaque": ${block(file.opaque)},`,
        `  "layer": ${block(file.layer)}`,
        "}",
        "",
    ].join("\n");
}

export const CAPABILITIES_DERIVE_USAGE =
    "usage: bun run capabilities:derive -- [--out <file.json>]";

export function parseCapabilitiesDeriveArgs(argv: readonly string[]): {
    out?: string;
} {
    const args: { out?: string } = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag !== "--out") {
            throw new Error(
                `unknown flag ${flag}\n${CAPABILITIES_DERIVE_USAGE}`
            );
        }
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${CAPABILITIES_DERIVE_USAGE}`
            );
        }
        args.out = v;
        i++;
    }
    return args;
}
