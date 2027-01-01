// Graveyard stack-order helpers (CR 404.1, 113.6m / 603.4). A graveyard is an
// ordered pile: index 0 = bottom, last = top, so a card is "above" another when
// it sits at a higher index. Shared by the graveyard-recursion cards that gate
// on "N or more creature cards above this card" — Nether Shadow (a graveyard-
// zone triggered ability) and Ashen Ghoul (a graveyard-source activated
// ability, issue #737). Structurally typed so it accepts both the card-facing
// `TriggerStateView` (trigger / canActivate path) and the raw engine
// `GameState` (the activateAbility mutation), and both `PermanentView` and a
// raw `CardInstanceState` as the self object.

import type { CardDefinition, CardType } from "./types";

/** Number of Creature cards stacked ABOVE `self` in its owner's graveyard
 *  (CR 404.2 — the pile keeps its order, so "above" is a higher index; read by
 *  "three or more creature cards above this card"). Returns 0 when
 *  the state is absent or `self` isn't found in its owner's graveyard. */
export function creatureCardsAboveInGraveyard(
    state:
        | {
              players: ReadonlyArray<{
                  id: string;
                  graveyard?: ReadonlyArray<{
                      id: string;
                      types: ReadonlyArray<string>;
                  }>;
              }>;
          }
        | undefined,
    self: { id: string; ownerId: string }
): number {
    const graveyard = state?.players.find(
        (p) => p.id === self.ownerId
    )?.graveyard;
    if (!graveyard) return 0;
    const idx = graveyard.findIndex((c) => c.id === self.id);
    if (idx === -1) return 0;
    let count = 0;
    for (let i = idx + 1; i < graveyard.length; i++) {
        if (graveyard[i].types.includes("Creature")) count++;
    }
    return count;
}

/** Whether `self` is still sitting in its owner's graveyard — the predicate
 *  behind the "if this card is in your graveyard" intervening-if clause
 *  (CR 603.4) shared by the graveyard-recursion upkeep triggers (Pyre Zombie,
 *  Master of Death).
 *
 *  The `zone: "graveyard"` scan in `collectTriggers` gates only the moment the
 *  ability FIRES; CR 603.4 requires the same condition re-checked as the
 *  ability RESOLVES, and only a declared `interveningIf` reaches that second
 *  check (`gre/state.ts:resolveTopOfStack`). Without it an opponent who exiles
 *  the card off the graveyard in response still gets the payment prompt, and
 *  the cost buys a no-op.
 *
 *  Structurally typed like `creatureCardsAboveInGraveyard` above, so it accepts
 *  both the card-facing `TriggerStateView` and the raw engine `GameState`. */
export function cardIsInOwnerGraveyard(
    state:
        | {
              players: ReadonlyArray<{
                  id: string;
                  graveyard?: ReadonlyArray<{ id: string }>;
              }>;
          }
        | undefined,
    self: { id: string; ownerId: string }
): boolean {
    const graveyard = state?.players.find(
        (p) => p.id === self.ownerId
    )?.graveyard;
    return graveyard?.some((c) => c.id === self.id) === true;
}

/** Whether the card DIRECTLY above `self` in its owner's graveyard (the next
 *  higher index, CR 404.2) is a Creature card — the predicate behind "a
 *  creature card directly above it". False when `self` is absent from the pile
 *  or sits on top (nothing above it). Structurally typed like
 *  `creatureCardsAboveInGraveyard`. */
export function creatureCardDirectlyAboveInGraveyard(
    state:
        | {
              players: ReadonlyArray<{
                  id: string;
                  graveyard?: ReadonlyArray<{
                      id: string;
                      types: ReadonlyArray<string>;
                  }>;
              }>;
          }
        | undefined,
    self: { id: string; ownerId: string }
): boolean {
    const graveyard = state?.players.find(
        (p) => p.id === self.ownerId
    )?.graveyard;
    if (!graveyard) return false;
    const idx = graveyard.findIndex((c) => c.id === self.id);
    if (idx === -1) return false;
    return graveyard[idx + 1]?.types.includes("Creature") === true;
}

/** How many cards are in `playerId`'s graveyard (CR 404.1) — the count behind
 *  "if there are seven or more cards in your graveyard", an intervening-if
 *  (CR 603.4) checked when the ability triggers and again as it resolves.
 *  Structurally typed like the helpers above; an absent state or graveyard
 *  counts 0. */
export function graveyardSize(
    state:
        | {
              players: ReadonlyArray<{
                  id: string;
                  graveyard?: ReadonlyArray<unknown>;
              }>;
          }
        | undefined,
    playerId: string
): number {
    return (
        state?.players.find((p) => p.id === playerId)?.graveyard?.length ?? 0
    );
}

// ---------------------------------------------------------------------------
// Order readers (CR 404.2)
// ---------------------------------------------------------------------------

/** One way a card's text depends on WHERE a card sits in a graveyard pile
 *  (CR 404.2 — the pile keeps its order), as read off its structured
 *  definition:
 *   - `top-full-text`: "as long as the top card of your graveyard is a
 *     <type> card, this has its full text" (`fullText`, CR 612.6);
 *   - `position-selector`: an effect or cost acting on the top or bottom
 *     card(s) of a graveyard (`zone: "graveyard"` + `position`, the
 *     alternative cost's `graveyard.position`);
 *   - `cards-above`: a condition counting the creature cards above the card
 *     itself (`graveyard-creature-above`, `graveyard-creature-cards-above`);
 *   - `declared`: `readsGraveyardOrder` — the read hides in code (a
 *     `canActivate` closure) the walk cannot see.
 *  Counting, targeting or choosing cards in a graveyard (threshold, delirium,
 *  flashback, delve) reads no position and yields nothing. */
export type GraveyardOrderRead =
    | { kind: "top-full-text"; requiresType: CardType }
    | { kind: "position-selector" }
    | { kind: "cards-above" }
    | { kind: "declared" };

/** The trigger conditions that count creature cards above the card itself. */
const CARDS_ABOVE_CONDITION_KINDS: ReadonlySet<unknown> = new Set([
    "graveyard-creature-above",
    "graveyard-creature-cards-above",
]);

function isGraveyardPosition(value: unknown): boolean {
    return value === "top" || value === "bottom";
}

/** The reads one node of definition data carries by itself. */
function readsAt(node: Record<string, unknown>): GraveyardOrderRead[] {
    const out: GraveyardOrderRead[] = [];
    if (node.zone === "graveyard" && isGraveyardPosition(node.position))
        out.push({ kind: "position-selector" });
    const leg = node.graveyard;
    if (
        leg !== null &&
        typeof leg === "object" &&
        isGraveyardPosition((leg as Record<string, unknown>).position)
    )
        out.push({ kind: "position-selector" });
    if (CARDS_ABOVE_CONDITION_KINDS.has(node.kind))
        out.push({ kind: "cards-above" });
    return out;
}

/** Every order read in `value`, a walk of plain definition data (functions
 *  are skipped: what a closure reads is what `readsGraveyardOrder`
 *  declares). */
function collectReads(
    value: unknown,
    seen: Set<object>,
    out: GraveyardOrderRead[]
): void {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++)
            collectReads(value[i], seen, out);
        return;
    }
    const node = value as Record<string, unknown>;
    out.push(...readsAt(node));
    for (const key in node) collectReads(node[key], seen, out);
}

const readsByDefinition = new WeakMap<object, readonly GraveyardOrderRead[]>();

/** CR 404.2 — every way `def`'s text reads graveyard position; empty when it
 *  reads none. The ONE definition of an order reader: the CR 404.3 prompt
 *  gate (`gre/graveyardOrder.ts`) and the Bot's top-of-graveyard detector
 *  (`gre/ai/graveyardPositionReaders.ts`) both ask it. Memoised per
 *  definition object. */
export function graveyardOrderReadsOf(
    def: CardDefinition
): readonly GraveyardOrderRead[] {
    const cached = readsByDefinition.get(def);
    if (cached) return cached;
    const out: GraveyardOrderRead[] = [];
    if (def.fullText?.from === "controller-graveyard-top")
        out.push({
            kind: "top-full-text",
            requiresType: def.fullText.requiresType,
        });
    if (def.readsGraveyardOrder === true) out.push({ kind: "declared" });
    collectReads(def, new Set(), out);
    readsByDefinition.set(def, out);
    return out;
}

/** Whether `def` is an order reader: its text depends on graveyard position
 *  (see {@link graveyardOrderReadsOf}). */
export function isGraveyardOrderReader(def: CardDefinition): boolean {
    return graveyardOrderReadsOf(def).length > 0;
}
