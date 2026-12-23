// TRK set barrel — re-exports every colour module so the registry's
// `import * as trk from "./sets/trk/index.cards"` resolves here (ADR 0043).

export * from "./colorless.cards";
export * from "./green.cards";
export * from "./red.cards";
