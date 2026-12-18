// `bun run capabilities:derive` (ADR 0192, Decision 2): the generated file of
// derived Capabilities — for every playable card, the goals the derivator
// (`convex/gre/ai/capabilities/derive.ts`) tags it with (a family, or
// `<family>.<variant>`, ADR 0192 Amendment I), and per goal and side how many
// cards its family's rule fires on and the shapes it could not read.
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
    HATE_ROLE,
    capabilitiesOf,
    capabilityHateKeys,
    capabilityRuleKey,
    capabilityRuleKeys,
    capabilityRules,
    derivedSides,
} from "../../convex/gre/ai/capabilities/derive";
import { capabilityGoal } from "../../convex/cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import type { CapabilityReadingRole } from "../../convex/gre/ai/capabilities/types";
import capabilityLayer from "../../data/card-profiles/capabilities.json";

/** One card that carries a tag or an unread shape. */
export type CapabilityCardRow = {
    id: string;
    name: string;
    enabler: string[];
    payoff: string[];
    /** The goals it denies to the other deck (the hate role); absent when
     *  none. */
    hate?: string[];
};

/** One shape a rule could not read, on one card. */
export type CapabilityUnreadRow = {
    rule: string;
    id: string;
    name: string;
    site: string;
    reason: string;
};

/** One goal's census on one side, or on its hate role: the cards its
 *  family's rule tags with it, and the cards that rule could not read —
 *  counted for the family and side, so every variant of a family carries the
 *  same `unread`. */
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
        { enabler: string[]; payoff: string[]; reviewed: boolean }
    > = capabilityLayer.capabilities;
    return Object.entries(rows).map(([cardId, row]) => ({
        cardId,
        enabler: row.enabler,
        payoff: row.payoff,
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
        const sides = derivedSides(derived);
        for (const id of sides.enabler) {
            const rule = capabilityRuleKey(id, "enabler");
            fires.set(rule, (fires.get(rule) ?? 0) + 1);
        }
        for (const id of sides.payoff) {
            const rule = capabilityRuleKey(id, "payoff");
            fires.set(rule, (fires.get(rule) ?? 0) + 1);
        }
        for (const id of derived.hates) {
            const rule = `${id}.${HATE_ROLE}`;
            fires.set(rule, (fires.get(rule) ?? 0) + 1);
        }
        if (derived.hates.length > 0) {
            cards.push({
                id: def.id,
                name: def.name,
                ...sides,
                hate: [...derived.hates],
            });
        } else if (sides.enabler.length > 0 || sides.payoff.length > 0) {
            cards.push({ id: def.id, name: def.name, ...sides });
        }
        for (const shape of derived.unread) {
            const rule = `${shape.family}.${shape.relation}`;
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
    const rules = [...capabilityRuleKeys(), ...capabilityHateKeys()].map(
        (rule) => {
            const dot = rule.lastIndexOf(".");
            const goal = rule.slice(0, dot);
            const family = capabilityGoal(goal)?.family.id ?? goal;
            return {
                rule,
                fires: fires.get(rule) ?? 0,
                unread:
                    unreadCount.get(
                        `${family}.${rule.slice(dot + 1) as CapabilityReadingRole}`
                    ) ?? 0,
            };
        }
    );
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
