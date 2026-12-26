// Pure MTGJSON → Booster Config transform (ADR 0056). Takes an already
// `JSON.parse`d MTGJSON `data` object for one set and produces the checked-in
// `BoosterConfig` shape (`boosterTypes.ts`): MTGJSON UUIDs mapped to Scryfall
// ids, sheets of another set's cards dropped unless that set's card list is
// supplied too (a bonus sheet: Special Guests), foil print sheets dropped too
// unless every booster has a foil slot, any booster variant that references a
// dropped sheet dropped with it, and ADR-excluded cards stripped with sheet
// weights renormalized.
//
// No I/O here — `scripts/import-booster-config.ts` is the thin CLI wrapper
// that reads `data/json/<SET>.json`, calls `buildBoosterConfig`, and writes
// the result to `data/boosters/<code>.json`. Being pure and I/O-free is what
// lets this module double as the fixture builder for the "partial set is not
// Draftable" test (`draftable.test.ts`) without checking in a second data
// file for a set that isn't actually shipping as a Draftable Set yet.
import { ADR_EXCLUDED_SCRYFALL_IDS } from "./adrExclusions";
import { dropFromSheet } from "./sheetFiltering";
import type {
    BoosterConfig,
    BoosterSheet,
    BoosterVariant,
} from "./boosterTypes";

export interface MtgjsonCardIdentifiers {
    scryfallId?: string;
    scryfallOracleId?: string;
}

export interface MtgjsonCard {
    uuid: string;
    identifiers?: MtgjsonCardIdentifiers;
}

export interface MtgjsonSheet {
    cards: Record<string, number>;
    totalWeight: number;
    foil?: boolean;
    /** Absent on a duplicate-free sheet (every `draft`/`default` sheet of the
     *  imported sets); `true` only on MTGJSON's `*WithDuplicates` sheets. */
    allowDuplicates?: boolean;
}

export interface MtgjsonBoosterVariant {
    contents: Record<string, number>;
    weight: number;
}

export interface MtgjsonBoosterSection {
    boosters: MtgjsonBoosterVariant[];
    boostersTotalWeight: number;
    sheets: Record<string, MtgjsonSheet>;
    /** Every set the sheets' cards belong to, this one included. */
    sourceSetCodes?: string[];
}

export interface MtgjsonSetData {
    code: string;
    cards: MtgjsonCard[];
    booster?: Record<string, MtgjsonBoosterSection>;
}

/** The sets other than `raw`'s own that a booster section's sheets draw from,
 *  as MTGJSON lists them. */
export function bonusSetCodes(
    raw: MtgjsonSetData,
    boosterType: string
): string[] {
    const own = raw.code.toUpperCase();
    return (raw.booster?.[boosterType]?.sourceSetCodes ?? []).filter(
        (code) => code.toUpperCase() !== own
    );
}

export interface BuildBoosterConfigOptions {
    /** Which `booster.<key>` section to import (e.g. "default", "draft").
     *  MTGJSON has no single canonical key across sets — old sets like LEA
     *  use "default", others use "draft" — so this is required rather than
     *  guessed, keeping the transform explicit and re-runnable. */
    boosterType: string;
    /** Scryfall ids to strip from every sheet, weights renormalized.
     *  Defaults to the ADR 0010 exclusion list; overridable for tests. */
    excludedScryfallIds?: ReadonlySet<string>;
    /** Scryfall oracle id → the Card ID of the Card Definition for that card
     *  (`data/card-index.json`). When given, every sheet card that is a
     *  reprint of a definition lands in `BoosterConfig.printCardIds`. */
    definitionIdByOracleId?: ReadonlyMap<string, string>;
    /** The card lists of other sets this one's boosters draw a bonus sheet
     *  from (Special Guests in a Play Booster). A sheet of a set not listed
     *  here is dropped with every variant that draws from it. */
    bonusCards?: readonly MtgjsonCard[];
}

/** Builds a `BoosterConfig` from a parsed MTGJSON set `data` object. Pure and
 *  deterministic: the same `raw` + `options` always produce byte-identical
 *  output (object key order follows the source file's, since JS preserves
 *  string-key insertion order). */
export function buildBoosterConfig(
    raw: MtgjsonSetData,
    options: BuildBoosterConfigOptions
): BoosterConfig {
    const excluded = options.excludedScryfallIds ?? ADR_EXCLUDED_SCRYFALL_IDS;
    const section = raw.booster?.[options.boosterType];
    if (!section) {
        const available = Object.keys(raw.booster ?? {}).join(", ") || "(none)";
        throw new Error(
            `buildBoosterConfig: set "${raw.code}" has no booster."${options.boosterType}" section (available: ${available})`
        );
    }

    const cards = [...raw.cards, ...(options.bonusCards ?? [])];

    // MTGJSON UUID → Scryfall id, from the card lists (CR-agnostic: this is a
    // print-identity mapping, not game rules).
    const scryfallByUuid = new Map<string, string>();
    for (const card of cards) {
        const scryfallId = card.identifiers?.scryfallId;
        if (scryfallId) scryfallByUuid.set(card.uuid, scryfallId);
    }

    // A sheet of another set's cards (a bonus sheet: Special Guests in a Play
    // Booster) has its ids in another file. Without that file it is dropped,
    // and so is every variant that draws from it.
    const knownUuids = new Set(cards.map((card) => card.uuid));
    const isKnownSheet = (sheetName: string): boolean =>
        Object.keys(section.sheets[sheetName]?.cards ?? {}).some((uuid) =>
            knownUuids.has(uuid)
        );
    const knownVariants = section.boosters.filter((variant) =>
        Object.keys(variant.contents).every(isKnownSheet)
    );

    // Foil slots are dropped (ADR 0056) — unless every booster has one, as a
    // Play Booster does: the slot is then a card of the pack, and its sheet is
    // read as an ordinary one.
    const isFoilSheet = (sheetName: string): boolean =>
        section.sheets[sheetName]?.foil === true;
    const everyVariantHasFoil = knownVariants.every((variant) =>
        Object.keys(variant.contents).some(isFoilSheet)
    );

    const sheets: Record<string, BoosterSheet> = {};
    for (const [sheetName, sheet] of Object.entries(section.sheets)) {
        if (!isKnownSheet(sheetName)) continue;
        if (sheet.foil && !everyVariantHasFoil) continue;
        sheets[sheetName] = buildSheet(
            raw.code,
            sheetName,
            sheet,
            scryfallByUuid,
            excluded
        );
    }

    // Drop any booster variant that references a sheet we just dropped (e.g.
    // INV's "foilCommonOrBasic" packs) — a variant survives only if every slot
    // it draws from is a surviving sheet.
    const boosters: BoosterVariant[] = knownVariants
        .filter((variant) =>
            Object.keys(variant.contents).every(
                (sheetName) => sheetName in sheets
            )
        )
        .map((variant) => ({
            contents: { ...variant.contents },
            weight: variant.weight,
        }));

    if (boosters.length === 0) {
        throw new Error(
            `buildBoosterConfig: set "${raw.code}" booster."${options.boosterType}" has no booster variant left: each one draws from a sheet of another set`
        );
    }

    const boostersTotalWeight = boosters.reduce((sum, v) => sum + v.weight, 0);

    const printCardIds = buildPrintCardIds(
        cards,
        sheets,
        options.definitionIdByOracleId
    );
    return {
        setCode: raw.code.toLowerCase(),
        boostersTotalWeight,
        boosters,
        sheets,
        ...(printCardIds ? { printCardIds } : {}),
    };
}

/** Print ID → Card ID for the sheet cards that are a reprint of a Card
 *  Definition (its oracle id resolves to a Card ID other than the sheet id).
 *  `undefined` when there are none, so a config of first printings carries no
 *  empty map. Keys follow first appearance in the sheets — deterministic. */
function buildPrintCardIds(
    cards: readonly MtgjsonCard[],
    sheets: Record<string, BoosterSheet>,
    definitionIdByOracleId: ReadonlyMap<string, string> | undefined
): Record<string, string> | undefined {
    if (!definitionIdByOracleId) return undefined;
    const oracleByScryfall = new Map<string, string>();
    for (const card of cards) {
        const { scryfallId, scryfallOracleId } = card.identifiers ?? {};
        if (scryfallId && scryfallOracleId)
            oracleByScryfall.set(scryfallId, scryfallOracleId);
    }
    const printCardIds: Record<string, string> = {};
    for (const sheet of Object.values(sheets)) {
        for (const scryfallId of Object.keys(sheet.cards)) {
            const oracleId = oracleByScryfall.get(scryfallId);
            const cardId =
                oracleId === undefined
                    ? undefined
                    : definitionIdByOracleId.get(oracleId);
            if (cardId !== undefined && cardId !== scryfallId)
                printCardIds[scryfallId] = cardId;
        }
    }
    return Object.keys(printCardIds).length > 0 ? printCardIds : undefined;
}

function buildSheet(
    setCode: string,
    sheetName: string,
    sheet: MtgjsonSheet,
    scryfallByUuid: Map<string, string>,
    excluded: ReadonlySet<string>
): BoosterSheet {
    // MTGJSON UUID → Scryfall id first (merging any duplicate resulting id's
    // weight), then the shared drop+renormalize mechanism (`sheetFiltering.ts`,
    // ADR 0059) strips ADR-0010 exclusions — the SAME mechanism the runtime
    // missing-card drop (`draftable.ts`'s `dropUnimplementedCards`) reuses,
    // just with a different predicate.
    const rawCards: Record<string, number> = {};
    let rawTotalWeight = 0;
    for (const [uuid, weight] of Object.entries(sheet.cards)) {
        const scryfallId = scryfallByUuid.get(uuid);
        if (!scryfallId) {
            throw new Error(
                `buildBoosterConfig: set "${setCode}" sheet "${sheetName}" references MTGJSON uuid ${uuid} with no identifiers.scryfallId`
            );
        }
        rawCards[scryfallId] = (rawCards[scryfallId] ?? 0) + weight;
        rawTotalWeight += weight;
    }
    const { sheet: filtered } = dropFromSheet(
        {
            cards: rawCards,
            totalWeight: rawTotalWeight,
            ...(sheet.allowDuplicates === true
                ? { allowDuplicates: true }
                : {}),
        },
        (scryfallId) => excluded.has(scryfallId)
    );
    if (Object.keys(filtered.cards).length === 0) {
        throw new Error(
            `buildBoosterConfig: set "${setCode}" sheet "${sheetName}" is empty after stripping excluded cards`
        );
    }
    return filtered;
}
