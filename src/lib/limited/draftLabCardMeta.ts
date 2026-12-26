// Client-side card-registry adapters for the Draft Lab (issue #1612, ADR
// 0074, PRD #1607 slice 5).
//
// `draftEngine.ts`/`botDrafter.ts` are deliberately decoupled from the card
// registry — they take `ResolveCardMeta`/`GetCardEvalMeta` as INJECTED
// dependencies so the pure engine never touches it directly. Both adapters
// are built from the same pure primitives — `tryGetDefinition`
// (`convex/cards/index.ts`), `resolveSheetCardMeta` (`convex/limitedCardMeta.ts`), `getCardColorIdentity`
// (`convex/cards/colors.ts`), `manaValue` (`convex/gre/constants.ts`) — all
// synchronous, in-memory, no Convex `ctx`, so they run identically in the
// browser.
//
// `resolveCardMeta` is now SHARED outright (`convex/limitedCardMeta.ts`,
// issue #2507) rather than copied; `getCardEvalMeta` is still a private
// closure in `convex/limitedEvents.ts` and therefore still mirrored below.
// Neither is a reimplementation of pack generation, passing, or scoring —
// those stay entirely inside the shared `draftEngine.ts`/`botDrafter.ts`
// modules this file's exports are injected into.
import {
    fetchTargetsOf,
    landTypesOf,
    limitedSourceColors,
    oneShotSourceColors,
} from "@convex/limited/manaSourceColors";
import { reducesOwnCost } from "@convex/limited/ownCostReduction";
import { tryGetDefinition } from "@convex/cards";
import { resolveSheetCardMeta } from "@convex/limitedCardMeta";
import {
    getCardColorIdentity,
    getPipCountsFromCost,
} from "@convex/cards/colors";
import { manaValue } from "@convex/gre/constants";
import type { GetAutoBuildCardMeta } from "@convex/limited/autoBuild";
import type { GetCardEvalMeta } from "@convex/limited/botDrafter";

/** The server's `resolveCardMeta`, re-exported under the Lab's name.
 *
 *  It used to be a hand-copied twin of a private closure in
 *  `convex/limitedEvents.ts`. It stopped being safe to copy in issue #2507:
 *  the same lookup now also decides what a STORED `limitedSeats` card means
 *  (`convex/limitedSeatStore.ts` resolves `cardId`/`cardName` from the
 *  persisted `scryfallId`), so a divergence between the two copies would no
 *  longer be a Lab-only cosmetic drift. `convex/limitedCardMeta.ts` is pure
 *  and Convex-`ctx`-free, so the browser runs the identical function (ADR
 *  0074 — shared module, no shared authority). */
export { resolveCardMeta as draftLabResolveCardMeta } from "@convex/limitedCardMeta";

/** Mirrors `convex/limitedEvents.ts`'s private `getCardEvalMeta` — resolves a
 *  drawn card's Scryfall id to the printed characteristics the Pick Heuristic
 *  (`botDrafter.ts`) scores on. */
export const draftLabGetCardEvalMeta: GetCardEvalMeta = (scryfallId) => {
    // Not `resolveDeckCardMeta`: a sheet's reprint is a Print ID the registry
    // does not know, and a card without meta is the Bot's last pick.
    const meta = resolveSheetCardMeta(scryfallId);
    if (!meta) return null;
    const def = tryGetDefinition(meta.cardId);
    if (!def) return null;
    return {
        cardId: meta.cardId,
        colors: getCardColorIdentity(def),
        manaValue: manaValue(def.manaCost),
        rarity: meta.rarity,
        pips: getPipCountsFromCost(def.manaCost),
        producedColors: limitedSourceColors(def),
        oneShotColors: oneShotSourceColors(def),
        landTypes: landTypesOf(def),
        fetch: fetchTargetsOf(def) ?? undefined,
    };
};

/** Mirrors `convex/limitedEvents.ts`'s private `makeAutoBuildCardMeta` — the
 *  Pick Heuristic's `CardEvalMeta` plus the two builder-only facts Auto-Build
 *  reads: `isLand`, `isBasicLand` and `reducesOwnCost`
 *  (`autoBuild.ts#AutoBuildCardMeta`). */
export const draftLabGetAutoBuildCardMeta: GetAutoBuildCardMeta = (
    scryfallId
) => {
    const meta = draftLabGetCardEvalMeta(scryfallId);
    if (!meta) return null;
    const def = tryGetDefinition(meta.cardId);
    if (!def) return null;
    const isLand = def.types.includes("Land");
    return {
        ...meta,
        isLand,
        isBasicLand: isLand && (def.supertypes?.includes("Basic") ?? false),
        reducesOwnCost: reducesOwnCost(def),
    };
};
