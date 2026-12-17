// How many tokens a creation would actually yield on a board (issue #11273).
//
// CR 614.1a / 111.1 — "If an effect would create one or more tokens under your
// control, it creates twice that many of those tokens instead" (Anointed
// Procession, Parallel Lives, Elspeth, Storm Slayer). The engine applies it
// at the one token chokepoint, `createTokenPermanents` (`gre/state.ts`), so a
// searched line that creates tokens lands on a state already holding them.
// A VALUER reading a token Op before it resolves does not: it prices the
// Op's own `count`. This module answers the valuer's question through the
// engine's own replacement loop on a hypothetical event, never a
// re-implementation of the match — the doubler's scope (CR 111.2, the tokens'
// prospective controller), a name/type filter and the CR 616.1 order of
// several are all the engine's.
//
// The loop reads the board and writes nothing: the replacement's `replace` is
// a pure event rewrite, and outside a decision session (the Bot never runs
// inside one) no CR 616.1e choice is recorded.

import { withChangelingSubtypes } from "../../cards/abilities/changeling";
import type { TokenSpec } from "../../cards/types";

/** What a creation event reads off a token spec: an Op's `EffectTokenSpec`
 *  and the engine's `TokenSpec` agree on these. */
export type TokenYieldSpec = Pick<
    TokenSpec,
    "name" | "types" | "subtypes" | "staticAbilities"
>;
import { applyTokenCreatedReplacements } from "../replacements";
import type { GameState } from "../state";

/** The token a creation probes with: a `createToken` spec, or the
 *  placeholder `createTokenCopy` creates each copy as (CR 707.5 — the copied
 *  characteristics are stamped after the creation event). */
export type TokenYieldProbe =
    | { readonly kind: "spec"; readonly spec: TokenYieldSpec }
    | { readonly kind: "copy" };

/** The placeholder every token copy is created as, the same one
 *  `createTokenCopyOf` (`gre/state.ts`) hands the chokepoint. */
const COPY_PLACEHOLDER_NAME = "Copy";

/** How many tokens `count` requested tokens of `probe` would be under
 *  `controllerId` on `state`, after its CR 614 token-creation replacements.
 *  A copy creation fires one event per copy (`createTokenCopy` loops its
 *  count), so it is probed per copy and summed. A count of zero or less is
 *  not a creation at all ("one or more tokens", CR 614.1a): returned as is. */
export function tokenCreationYield(
    state: GameState,
    controllerId: string,
    probe: TokenYieldProbe,
    count: number
): number {
    if (count <= 0) return count;
    if (probe.kind === "copy") {
        const each = applyTokenCreatedReplacements(state, {
            kind: "token-created",
            controllerId,
            tokenName: COPY_PLACEHOLDER_NAME,
            types: ["Creature"],
            subtypes: [],
            isCopy: true,
            count: 1,
        }).count;
        return each * count;
    }
    const { spec } = probe;
    return applyTokenCreatedReplacements(state, {
        kind: "token-created",
        controllerId,
        tokenName: spec.name,
        types: spec.types.slice(),
        subtypes: (
            withChangelingSubtypes(spec.subtypes, spec.staticAbilities) ?? []
        ).slice(),
        isCopy: false,
        count,
    }).count;
}

/** `tokenCreationYield` from `casterId`'s seat: the tokens created under the
 *  caster (`toCaster`) or under their opponent — the `LatentLens.tokenYield`
 *  reading every board-attached lens answers with. */
export function seatTokenYield(
    state: GameState,
    casterId: string
): (toCaster: boolean, probe: TokenYieldProbe, count: number) => number {
    return (toCaster, probe, count) => {
        const controllerId = toCaster
            ? casterId
            : state.players.find((p) => p.id !== casterId)?.id;
        if (controllerId === undefined) return count;
        return tokenCreationYield(state, controllerId, probe, count);
    };
}
