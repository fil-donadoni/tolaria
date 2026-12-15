/**
 * Catalogue of every token shape the card pool can create (CR 111 / 707.2).
 *
 * A token is NOT a card: it has no `CardDefinition` in the registry, so it is
 * unreachable by name through `getCardByName`. Its characteristics live in a
 * `TokenSpec` that only exists inside the producing card's effect — a DSL
 * `createToken` Op (ADR 0045) or a shared spec in `sharedTokens.ts`. That is
 * what stops a debug scenario from staging a board WITH tokens on it (issue:
 * "can't put a token on the battlefield in a scenario").
 *
 * This module derives that missing catalogue STATICALLY: it walks every
 * `createToken` Op on every card in the pool (through every nesting construct
 * of the DSL, as `childOpArrays` enumerates them), plus the shared token specs, resolves
 * each spec's art the same way `SpellContext.createToken` does at runtime, and
 * dedupes by the content-derived `tokenDefinitionId` so two producers of the
 * identical 1/1 white Soldier collapse to ONE catalogue entry.
 *
 * **Known blind spot:** a token created imperatively inside a `resolve()`
 * closure (`ctx.createToken({...})`) is invisible to a static walk — the spec
 * is built at runtime. Those shapes are reachable only if they ALSO exist as a
 * shared spec. Accepted: the DSL is the authoring default (ADR 0045), so the
 * catalogue covers the overwhelming majority and grows automatically as cards
 * migrate.
 */

import {
    getAllCards,
    tokenDefinitionId,
    tokenSpecFromDefinitionId,
} from "./index";
import * as SHARED_TOKENS from "./sharedTokens";
import { literalTokenPT } from "./sharedTokens";
import { resolveTokenTriggeredAbilities } from "./tokenTriggeredAbilities";
import { childOpArrays } from "../gre/ai/effectOpChildren";
import type {
    ExpandedCardDefinition,
    EffectOp,
    EffectTokenSpec,
    TokenSpec,
} from "./types";

/** One distinct token SHAPE the pool can create. */
export type TokenCatalogueEntry = {
    /** Unique, user-typeable key — what a scenario spec stores in
     *  `ScenarioCard.name` alongside `token: true`. The plain token name when
     *  that name identifies exactly one shape in the pool; otherwise the name
     *  plus a disambiguating suffix (see `tokenCatalogueKey`). */
    key: string;
    /** The token's display name (CR 707.2) — may repeat across entries. */
    name: string;
    /** The spec to hand to `createTokenPermanents`; carries the producer's
     *  `sourcePrintId` so the client picks the same Token Print a real
     *  creation would. */
    spec: TokenSpec;
    /** Content-derived definition id (`tokenDefinitionId`) — the identity this
     *  entry is deduped by. */
    defId: string;
    /** Name of a card that produces this token, for the editor's label. Empty
     *  for a shared spec with no DSL producer in the pool. */
    producedBy: string;
};

// ---- Static walk -----------------------------------------------------------

/** Recursively collect every `createToken` Op's spec out of an Op list,
 *  descending into every nested script through `childOpArrays` — the ONE
 *  enumeration of the DSL's nesting constructs (issue #4442: the hand-written
 *  copy this replaced had never learned `reflexiveTrigger` or
 *  `divideIntoPiles`). */
export function collectTokenSpecs(ops: readonly EffectOp[]): EffectTokenSpec[] {
    const specs: EffectTokenSpec[] = [];
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op === "createToken") specs.push(op.token);
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const child = childList[j];
            specs.push(...collectTokenSpecs(child));
        }
    }
    return specs;
}

/** Every `effects[]` site on a card that can carry a `createToken` Op. */
export function allTokenSpecsFor(
    card: ExpandedCardDefinition
): EffectTokenSpec[] {
    const sites: (EffectOp[] | undefined)[] = [card.effects].concat(
        (card.activatedAbilities ?? []).map((a) => a.effects),
        (card.triggeredAbilities ?? []).map((a) => a.effects),
        (card.grantTemplates ?? []).map((a) => a.effects),
        (card.triggeredGrantTemplates ?? []).map((a) => a.effects)
    );
    return sites
        .filter((effects): effects is EffectOp[] => effects !== undefined)
        .flatMap(collectTokenSpecs);
}

// ---- Spec normalization ----------------------------------------------------

/** Turn a JSON-pure `EffectTokenSpec` into the `TokenSpec` the engine
 *  primitive takes, naming its source printing and collapsing `entersWith`
 *  counts.
 *
 *  `EffectTokenSpec.entersWith.counters[].count` is an `EffectValue` resolved
 *  at execution time against the script's bindings (`createToken` in
 *  `gre/effects/interpreter.ts`). A catalogue entry has no such runtime
 *  context, so only LITERAL counts survive — a dynamic count (Incubate N)
 *  degrades to "no entry counters", which is the right default for a staged
 *  debug board (the scenario's own `counters` field can set any amount). */
function toTokenSpec(
    spec: EffectTokenSpec,
    producerCardId: string | undefined
): TokenSpec {
    const {
        entersWith,
        backFace,
        triggeredAbilities,
        power,
        toughness,
        ...rest
    } = spec;
    const counters = entersWith?.counters
        ?.map((c) =>
            typeof c.count === "number" && c.count > 0
                ? { type: c.type, count: c.count }
                : undefined
        )
        .filter((c): c is { type: string; count: number } => c !== undefined);
    return {
        ...rest,
        // CR 208.2 (issue #2384) — the DSL spec's P/T is an `EffectValue` so a
        // token can be sized at RESOLUTION off a ref. A catalogue entry has no
        // runtime bindings, so only a LITERAL size survives — the same
        // degradation the dynamic `entersWith` count above takes, and the right
        // default for a staged debug board (the scenario sets P/T itself).
        ...(literalTokenPT(power) === undefined
            ? {}
            : { power: literalTokenPT(power) }),
        ...(literalTokenPT(toughness) === undefined
            ? {}
            : { toughness: literalTokenPT(toughness) }),
        // CR 111 / ADR 0140 §6 (issue #4120) — mirrors
        // `SpellContext.createToken`: an explicit `imagePrintId` stays on the
        // spec, and the PRODUCING card's Card ID rides as the opaque
        // `sourcePrintId` the client resolves a Token Print from.
        ...(producerCardId !== undefined
            ? { sourcePrintId: producerCardId }
            : {}),
        ...(counters && counters.length > 0
            ? { entersWith: { counters } }
            : {}),
        // CR 712 — the JSON-pure back face is structurally the `CardBackFace`
        // subset `TokenSpec` declares.
        ...(backFace ? { backFace: backFace as TokenSpec["backFace"] } : {}),
        // CR 707.2 (issue #2364) — same conversion the `createToken` Op
        // executor does (`gre/effects/interpreter.ts`): the JSON-pure
        // `TokenTriggeredAbility[]` descriptor is NOT a `TriggeredAbility[]`
        // itself (`matches` is a required closure), so it must be synthesized
        // through the SAME shared factory before it can satisfy `TokenSpec`.
        ...(triggeredAbilities && triggeredAbilities.length > 0
            ? {
                  triggeredAbilities:
                      resolveTokenTriggeredAbilities(triggeredAbilities),
              }
            : {}),
    };
}

// ---- Key derivation --------------------------------------------------------

/** A short, human-readable characteristics suffix used to disambiguate two
 *  token shapes that share a name (e.g. a 1/1 white Soldier vs a 1/1 black
 *  Soldier): `"Soldier (1/1 W)"`, `"Clue (Artifact)"`. Stable and derived
 *  purely from the spec, so a saved scenario key survives a rebuild. */
function characteristicsSuffix(spec: TokenSpec): string {
    const parts: string[] = [];
    if (spec.power !== undefined || spec.toughness !== undefined) {
        parts.push(`${spec.power ?? 0}/${spec.toughness ?? 0}`);
    }
    const colors = (spec.colors ?? []).join("");
    parts.push(colors === "" ? "C" : colors);
    if (spec.staticAbilities && spec.staticAbilities.length > 0) {
        parts.push(spec.staticAbilities.join(","));
    }
    if (spec.activatedAbilities && spec.activatedAbilities.length > 0) {
        parts.push("ability");
    }
    return parts.join(" ");
}

// ---- Catalogue -------------------------------------------------------------

type RawEntry = { spec: TokenSpec; defId: string; producedBy: string };

function collectRawEntries(): RawEntry[] {
    const byShape = new Map<string, RawEntry>();
    const add = (spec: TokenSpec, producedBy: string) => {
        // Dedupe by the shape's CHARACTERISTICS, i.e. the content-derived id
        // with the art segment stripped: the same 1/1 white Spirit created by
        // two different cards is ONE catalogue entry even though each carries
        // its own producer's `sourcePrintId`. An explicit `imagePrintId` pin then
        // upgrades the entry in place, so the surviving entry is the one that
        // renders pinned art (a spec with no pin loses to a producer with one).
        const shapeKey = tokenDefinitionId({
            ...spec,
            imagePrintId: undefined,
        });
        const existing = byShape.get(shapeKey);
        if (!existing) {
            byShape.set(shapeKey, {
                spec,
                defId: tokenDefinitionId(spec),
                producedBy,
            });
            return;
        }
        if (
            existing.spec.imagePrintId === undefined &&
            spec.imagePrintId !== undefined
        ) {
            byShape.set(shapeKey, {
                spec,
                defId: tokenDefinitionId(spec),
                producedBy,
            });
        }
    };

    const cardList = getAllCards();
    for (let j = 0; j < cardList.length; j++) {
        const card = cardList[j];
        const rawList = allTokenSpecsFor(card);
        for (let k = 0; k < rawList.length; k++) {
            const raw = rawList[k];
            add(toTokenSpec(raw, card.id), card.name);
        }
    }
    // Shared specs (`sharedTokens.ts`) — included explicitly so a token whose
    // only producer is a `resolve()` closure (invisible to the static walk) is
    // still stageable, as long as it uses the shared spec.
    const valueList = Object.values(SHARED_TOKENS);
    for (let j = 0; j < valueList.length; j++) {
        const value = valueList[j];
        if (isTokenSpecLike(value)) add(toTokenSpec(value, undefined), "");
    }

    return [...byShape.values()].sort(
        (a, b) =>
            a.spec.name.localeCompare(b.spec.name) ||
            a.defId.localeCompare(b.defId)
    );
}

/** Structural guard for the `sharedTokens` module scan — every export there is
 *  a token spec today, but the check keeps a future non-spec export (a helper,
 *  a constant) from being pulled into the catalogue. */
function isTokenSpecLike(value: unknown): value is EffectTokenSpec {
    if (typeof value !== "object" || value === null) return false;
    const v = value as { name?: unknown; types?: unknown };
    return typeof v.name === "string" && Array.isArray(v.types);
}

let cached: TokenCatalogueEntry[] | undefined;

/**
 * Every distinct token shape the pool can create, keyed uniquely and sorted by
 * name. Memoized: the walk is over the whole catalogue and the pool is static
 * for the life of the process.
 */
export function listTokenCatalogue(): TokenCatalogueEntry[] {
    if (cached) return cached;
    const raw = collectRawEntries();
    // A name that identifies exactly one shape stays a bare name (the common
    // case, and what a human types); a name shared by several shapes gets a
    // characteristics suffix so every shape stays reachable.
    const nameCounts = new Map<string, number>();
    for (let i = 0; i < raw.length; i++) {
        const entry = raw[i];
        nameCounts.set(
            entry.spec.name,
            (nameCounts.get(entry.spec.name) ?? 0) + 1
        );
    }
    const used = new Set<string>();
    cached = raw.map((entry) => {
        const bare = entry.spec.name;
        let key =
            (nameCounts.get(bare) ?? 0) > 1
                ? `${bare} (${characteristicsSuffix(entry.spec)})`
                : bare;
        // Last-resort uniqueness: two shapes sharing name AND characteristics
        // suffix (they differ only in a field the suffix doesn't show) get a
        // numeric tail, so `key` is ALWAYS unique across the catalogue.
        if (used.has(key)) {
            let n = 2;
            while (used.has(`${key} #${n}`)) n++;
            key = `${key} #${n}`;
        }
        used.add(key);
        return {
            key,
            name: bare,
            spec: entry.spec,
            defId: entry.defId,
            producedBy: entry.producedBy,
        };
    });
    return cached;
}

/** Every catalogue key, sorted — the autocomplete source for the debug
 *  scenario editor (the token counterpart of `getAllCardNames`). */
export function getAllTokenKeys(): string[] {
    return listTokenCatalogue().map((e) => e.key);
}

/**
 * Resolve a scenario's token reference to the spec to create. Matches the
 * unique catalogue key first (case-insensitive), then falls back to a bare
 * token NAME — so a spec authored as `{ name: "Treasure", token: true }` keeps
 * working even if a later card introduces a second "Treasure" shape and the
 * canonical key gains a suffix (the first shape by sort order wins). The
 * reverse drift is read too: a SUFFIXED key written while the name was
 * ambiguous (`Food (C ability)`, `Food (C ability) #2`) names the one live
 * shape with that name and that characteristics suffix, once the pool no
 * longer needs the suffix — see {@link findBySuffixedKey}. Returns undefined
 * when nothing matches; the caller decides whether that is an error. A
 * `token:` definition id is decoded instead of looked up.
 */
export function findTokenSpec(reference: string): TokenSpec | undefined {
    // A raw content-derived definition id (`token:…`) — what `specFromState`
    // writes for a token no catalogue entry names (a spec built inside a
    // `resolve()` closure, the blind spot above) — decodes through the token
    // codec itself, so it re-creates the identical definition.
    const trimmed = reference.trim();
    if (trimmed.startsWith("token:")) {
        return tokenSpecFromDefinitionId(trimmed);
    }
    const wanted = trimmed.toLowerCase();
    if (wanted === "") return undefined;
    const catalogue = listTokenCatalogue();
    return (
        catalogue.find((e) => e.key.toLowerCase() === wanted)?.spec ??
        catalogue.find((e) => e.name.toLowerCase() === wanted)?.spec ??
        findBySuffixedKey(catalogue, wanted)
    );
}

/** A key of the `<name> (<suffix>)[ #N]` form `listTokenCatalogue` mints for
 *  an ambiguous name. */
const SUFFIXED_KEY = /^(.+) \((.+)\)(?: #\d+)?$/;

/**
 * A stale suffixed key → the spec of the ONE live shape sharing its name and
 * its characteristics suffix. A key is only unique within the pool it was
 * minted from: a stored scenario (a Verdict's position is immutable) keeps the
 * key its capture wrote after the pool changes, and the suffix — what the
 * shape IS — outlives the `#N` tail, which only ordered shapes the suffix
 * could not tell apart. Several live matches is ambiguous and a different
 * suffix is a different shape: both answer undefined rather than guess.
 */
function findBySuffixedKey(
    catalogue: readonly TokenCatalogueEntry[],
    wanted: string
): TokenSpec | undefined {
    const parsed = SUFFIXED_KEY.exec(wanted);
    if (!parsed) return undefined;
    const [, name, suffix] = parsed;
    const matches = catalogue.filter(
        (e) =>
            e.name.toLowerCase() === name &&
            characteristicsSuffix(e.spec).toLowerCase() === suffix
    );
    return matches.length === 1 ? matches[0].spec : undefined;
}
