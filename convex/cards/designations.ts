// State designations modeled like emblems (issue #1199, #1305). A designation
// is a game-state status a player holds — the Monarch (CR 725) and the City's
// Blessing (CR 702.131 Ascend) — rendered with a single canonical printed
// MARKER-card art, exactly the way an emblem carries `EmblemDefinition.
// imagePrintId` (resolved to a Scryfall image by `src/lib/images.ts`, with a
// text placeholder fallback).
//
// This registry holds each designation's GLOBAL fallback marker art, keyed by
// designation id — the direct analogue of the emblem registry
// (`convex/cards/emblems.ts`). On TOP of it, a designation may be themed
// per-source like a token (issue #1305): the card that grants it carries its
// own set-printing of the marker as a Token Print (Forth Eorlingas → the LTR
// "The Monarch", Palace Jailer → the Conspiracy one). The engine stamps the
// crowning card's Card ID as `StackItem.sourcePrintId` in
// `buildMonarchDrawStackItem` (ADR 0140 §6, issue #4120) and the client's
// token-art resolver picks the Token Print. When no themed source exists (a
// CR 725.2 combat-damage steal, or a card with no Token Print of that name),
// the tile falls back to the global `imagePrintId` here.
//
// This is pure display data (no closures / engine imports), so both the engine
// and the client import it freely. Monarch storage/behaviour lives in the GRE
// (`GameState.monarchId`); City's Blessing has no gameplay yet (the `ascend`
// keyword is unimplemented) — its entry is registered ahead of the mechanic so
// the art model is ready when Ascend ships.

export interface StateDesignationDefinition {
    /** Stable designation key (also the `CardPreview` cardId slot). */
    id: string;
    /** Marker-card display name. */
    name: string;
    /** Reminder text shown in the hover / zoom preview. */
    text: string;
    /** Scryfall print id of the marker card (layout `token`), resolved to an
     *  image URL by the shared `src/lib/images.ts` helpers. */
    imagePrintId: string;
    /** Which side of a double-faced marker the designation shows. Absent =
     *  the front. */
    imagePrintFace?: "back";
}

/** CR 725 — The Monarch. Art: the "The Monarch" marker (Commander Masters
 *  printing `tcmm`). */
export const MONARCH_DESIGNATION: StateDesignationDefinition = {
    id: "monarch",
    name: "The Monarch",
    text: "You are the monarch.\nAt the beginning of your end step, draw a card.\nWhenever a creature deals combat damage to you, its controller becomes the monarch.",
    imagePrintId: "0cd9c491-6ba0-4484-822c-73bcbe9b0c49",
};

/** CR 702.131 — City's Blessing. Art: the "City's Blessing" marker (Rivals of
 *  Ixalan printing `trix`). Registered ahead of the Ascend mechanic (no
 *  gameplay yet). */
export const CITY_BLESSING_DESIGNATION: StateDesignationDefinition = {
    id: "city-blessing",
    name: "City's Blessing",
    text: "You have the city's blessing for as long as you control ten or more permanents.",
    imagePrintId: "ba64ed3e-93c5-406f-a38d-65cc68472122",
};

/** CR 702.195 — Enduring Story (Storied). Art: the "Enduring Story" marker
 *  (The Hobbit tokens printing `thob`). */
export const ENDURING_STORY_DESIGNATION: StateDesignationDefinition = {
    id: "enduring-story",
    name: "Enduring Story",
    text: "You have an enduring story for the rest of the game.\nStoried: any time you control three or more artifacts, Sagas, and/or legendary permanents, you get an enduring story.",
    imagePrintId: "53bfaac7-07cf-4637-8f64-aba93ec7fd1a",
};

/** CR 702.179 — Speed. Art: the "Start Your Engines! // Max Speed" marker
 *  (Aetherdrift printing `tdft`). Keys the inherent trigger's stack tile. */
export const SPEED_DESIGNATION: StateDesignationDefinition = {
    id: "speed",
    name: "Start Your Engines!",
    text: "Whenever one or more opponents lose life during your turn, if your speed is less than 4, your speed increases by 1. This ability triggers only once each turn.",
    imagePrintId: "82613de6-ed37-48c1-8d2f-d91a3f496794",
};

/** CR 731 — Day and Night, the two faces of one marker card (Innistrad:
 *  Midnight Hunt printing `tmid`). A designation of the GAME, not of a player
 *  (`GameState.dayNight`): at most one tile on the board. */
export const DAY_DESIGNATION: StateDesignationDefinition = {
    id: "day",
    name: "Day",
    text: "As it becomes day, nightbound permanents transform.\nIf a player casts no spells during their own turn, it becomes night next turn.",
    imagePrintId: "9c0f7843-4cbb-4d0f-8887-ec823a9238da",
};
export const NIGHT_DESIGNATION: StateDesignationDefinition = {
    id: "night",
    name: "Night",
    text: "As it becomes night, daybound permanents transform. They enter the battlefield transformed.\nIf a player casts at least two spells during their own turn, it becomes day next turn.",
    imagePrintId: "9c0f7843-4cbb-4d0f-8887-ec823a9238da",
    imagePrintFace: "back",
};

/** Registry keyed by designation id — the analogue of the emblem registry.
 *  Read by the stack UI (`stack-row.tsx`) to render a source-less designation
 *  triggered ability (the Monarch's end-step draw) with its marker art. */
export const STATE_DESIGNATIONS: Record<string, StateDesignationDefinition> = {
    [MONARCH_DESIGNATION.id]: MONARCH_DESIGNATION,
    [CITY_BLESSING_DESIGNATION.id]: CITY_BLESSING_DESIGNATION,
    [ENDURING_STORY_DESIGNATION.id]: ENDURING_STORY_DESIGNATION,
    [SPEED_DESIGNATION.id]: SPEED_DESIGNATION,
    [DAY_DESIGNATION.id]: DAY_DESIGNATION,
    [NIGHT_DESIGNATION.id]: NIGHT_DESIGNATION,
};

/** Soft lookup of a state designation by id (undefined for an unknown key). */
export function tryGetStateDesignation(
    id: string | undefined
): StateDesignationDefinition | undefined {
    return id ? STATE_DESIGNATIONS[id] : undefined;
}
