// CR 709 — the SPLIT CARD, as ONE definition whose combined characteristics are
// DERIVED and whose two halves are registered TWINS (ADR 0121).
//
// CR 709.4: "in every zone except the stack, the characteristics of a split
// card are those of its two halves COMBINED." So the combination is a FUNCTION
// of the halves, and the whole design follows from refusing to hand-author it:
//
//   * the definition's `name`, `manaCost` and `types` come from
//     `defineSplitCard` and nowhere else, so a card whose author typed a wrong
//     summed cost cannot exist (`cardDataConformance.test.ts` re-derives every
//     shipped split card and compares);
//   * 755 files name `CardDefinition` and every one of them keeps reading a
//     FLAT definition with one name, one cost, one type list — deck legality,
//     the Limited pool, `check:index`, the card-index lockfile, tutors and the
//     Bot's valuation are untouched, because 709.4 is satisfied by
//     construction rather than by a conditional at each reader (ADR 0121 §1).
//
// CR 709.3b — "while on the stack, only the characteristics of the half being
// cast exist" — is the other half of the design, and it is ADR 0120's twin
// mechanism unchanged: each half is a real `CardDefinition` under
// `${parentId}#left` / `${parentId}#right`, registered in the id-resolvable
// registry (`registry.ts`) and NEVER in `catalogue.ts`'s enumerable `allCards`
// (CR 709.2 — "each split card is only one card").
//
// What split does NOT share with Adventure: an adventurer card offers a normal
// cast AND an inset one, whereas CR 709.3 has the half chosen BEFORE the card
// is put onto the stack — so a split card offers two half options and no
// printed cast at all. That is `offersPrintedCast` below, read by every
// offering surface.

import type { CardDefinition, CardType, ManaCost, SplitHalf } from "./types";
import { PERMANENT_TYPES } from "./types";
import { isTwinDefinitionId, parentIdOfTwin, twinDefinitionId } from "./twinId";

/** Printed left, printed right — the order CR 709 speaks in, and the order the
 *  combined name is built in ("Wax // Wane", never "Wane // Wax"). */
export const SPLIT_HALF_SIDES = ["left", "right"] as const;
export type SplitHalfSide = (typeof SPLIT_HALF_SIDES)[number];

/** CR 709.3 / 702.102a — what a split card's cast announces: one half, or —
 *  for a split card with fuse cast from its owner's hand — both halves as ONE
 *  fused split spell (`cards/fusedSplit.ts`). */
export type SplitCastSide = SplitHalfSide | "fused";

/** CR 709.4a — the separator Wizards prints and Scryfall records between a
 *  split card's two names. Shared with the corpus, so a combined name derived
 *  here matches the one the Oracle pipeline reads. */
export const SPLIT_NAME_SEPARATOR = " // ";

/** `true` when `def` is a split card — i.e. when its top-level characteristics
 *  are a CR 709.4 combination rather than something printed.
 *
 *  THE predicate every surface asks, and the reason it exists rather than each
 *  site testing `def.splitHalves !== undefined`: the question "is this card's
 *  name a combination?" has consequences at the name-choice seam (709.4a), at
 *  the cast-option list (709.3) and in the compiler, and one named predicate is
 *  what keeps those three agreeing. */
export function isSplitCard(def: CardDefinition | undefined): boolean {
    return def?.splitHalves !== undefined;
}

/** CR 709.3 — whether playing `def` offers a cast of the PRINTED card.
 *
 *  False for exactly one shape: a split card, because "a player chooses which
 *  half of a split card they are casting BEFORE putting it onto the stack" —
 *  there is no cast that ever puts the combined object there, and 709.4b's
 *  summed cost is a characteristic of the card in a zone, never a price anyone
 *  pays. True for every other card, including an adventurer card (CR 716.3
 *  offers the normal cast alongside the Adventure).
 *
 *  Read by every surface that offers or accepts a printed cast — the "cast"
 *  legality gate (`gre/rules.ts`), the cast-option list, `announceCast`
 *  (`game.ts`), `enumerateCastMoves` (`gre/moves.ts`) and the client picker.
 *  A surface that skipped it would offer a cast for {G}{W} that resolves to
 *  neither half. */
export function offersPrintedCast(def: CardDefinition | undefined): boolean {
    return !isSplitCard(def);
}

/** The registry id of `parentId`'s `side` half. */
export function splitHalfDefinitionId(
    parentId: string,
    side: SplitHalfSide
): string {
    return twinDefinitionId(parentId, side);
}

/** The side a twin id names, or `undefined` when `cardId` is not a split half's
 *  id. Keyed on the SUFFIX alone, so an inset spell's `#adventure` answers
 *  `undefined` — the two rules share the namespace, never the vocabulary. */
export function splitSideOfDefinitionId(
    cardId: string
): SplitHalfSide | undefined {
    if (!isTwinDefinitionId(cardId)) return undefined;
    const parent = parentIdOfTwin(cardId);
    if (parent === undefined) return undefined;
    const suffix = cardId.slice(parent.length + 1);
    return SPLIT_HALF_SIDES.find((s) => s === suffix);
}

/** CR 709.4b — "the mana cost of a split card is the combined mana costs of its
 *  two halves. A split card's colours and mana value are determined from its
 *  combined mana cost."
 *
 *  Addition, because `ManaCost` is counts per colour plus `generic`
 *  (`types.ts`): Stand `{W}` + Deliver `{2}{U}` = `{2}{W}{U}`, a white and blue
 *  card with mana value 4. Phyrexian pips and guild-hybrid pips concatenate,
 *  for the same reason — each entry is one printed symbol and the combined cost
 *  has both halves' symbols.
 *
 *  709.4b's third sentence — "an effect that refers specifically to the SYMBOLS
 *  in a split card's mana cost sees the separate symbols rather than the whole
 *  mana cost" (the Jegantha example: Fire // Ice contains `{1}` twice, not
 *  `{2}`) — is the one clause a summed record cannot answer, and it needs no
 *  new field: the halves stay declared on the definition, so a symbol-level
 *  reader reads `splitHalves`. Nothing in the shipped pool asks today.
 *
 *  A VARIABLE `{X}` (CR 107.3) is carried, never summed: a cost has one
 *  announced X, so a card printing a variable `{X}` on BOTH halves would need
 *  a rule this engine has no reading for, and it throws rather than inventing
 *  one. No printed split card does (measured against the vendored corpus: 6 of
 *  the 84 admitted have an `{X}` half, all of them on ONE side). */
export function combineSplitManaCosts(
    left: ManaCost | undefined,
    right: ManaCost | undefined
): ManaCost | undefined {
    if (!left && !right) return undefined;
    const a = left ?? {};
    const b = right ?? {};
    const combined: ManaCost = {};
    const keyList = ["W", "U", "B", "R", "G", "C"] as const;
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const sum = (a[key] ?? 0) + (b[key] ?? 0);
        if (sum > 0) combined[key] = sum;
    }
    // `X` DOUBLES as the generic slot when it is a number (`types.ts`), so
    // generic mana arrives in two fields and both are summed: Fire `{1}{R}`
    // (`{ X: 1, R: 1 }`) + Ice `{1}{U}` = `{2}{U}{R}`. Reading only `generic`
    // here would have combined those two into `{U}{R}`.
    const numericGeneric =
        (typeof a.X === "number" ? a.X : 0) +
        (typeof b.X === "number" ? b.X : 0) +
        (a.generic ?? 0) +
        (b.generic ?? 0);
    const variable = [a, b].filter((c) => typeof c.X === "string");
    if (variable.length > 1) {
        throw new Error(
            "combineSplitManaCosts: both halves declare a variable {X} — CR 709.4b has no reading for two announced values"
        );
    }
    if (variable.length === 1) {
        combined.X = variable[0].X;
        if (variable[0].xFactor !== undefined) {
            combined.xFactor = variable[0].xFactor;
        }
        if (numericGeneric > 0) combined.generic = numericGeneric;
    } else if (numericGeneric > 0) {
        combined.X = numericGeneric;
    }
    const phyrexian: Record<string, number> = {};
    const sourceList = [a.phyrexian, b.phyrexian];
    for (let i = 0; i < sourceList.length; i++) {
        const source = sourceList[i];
        const entries2 = Object.entries(source ?? {});
        for (let j = 0; j < entries2.length; j++) {
            const [color, count] = entries2[j];
            phyrexian[color] = (phyrexian[color] ?? 0) + (count ?? 0);
        }
    }
    if (Object.keys(phyrexian).length > 0) {
        combined.phyrexian = phyrexian as ManaCost["phyrexian"];
    }
    const hybrid = (a.hybrid ?? []).concat(b.hybrid ?? []);
    if (hybrid.length > 0) combined.hybrid = hybrid;
    const hybridGeneric = (a.hybridGeneric ?? []).concat(b.hybridGeneric ?? []);
    if (hybridGeneric.length > 0) combined.hybridGeneric = hybridGeneric;
    return combined;
}

/** CR 709.4a — "each split card has two names", printed left then right and
 *  joined by the separator Wizards prints. */
export function combineSplitNames(
    halves: readonly [SplitHalf, SplitHalf]
): string {
    return `${halves[0].name}${SPLIT_NAME_SEPARATOR}${halves[1].name}`;
}

/** CR 709.4c — "a split card has each card type specified on either of its
 *  halves". A union, in left-then-right declaration order and deduplicated:
 *  Life // Death is an Instant AND a Sorcery, Wax // Wane is just an Instant. */
export function combineSplitTypes(
    halves: readonly [SplitHalf, SplitHalf]
): CardType[] {
    return [...new Set(halves[0].types.concat(halves[1].types))];
}

/** THE authoring seam for a split card: everything a `CardDefinition` normally
 *  declares, minus the three fields CR 709.4 says are a FUNCTION of the halves.
 *
 *  A set file exports `defineSplitCard({...})`'s result and never types a
 *  combined name, a summed cost or a merged type line — an authored combination
 *  can disagree with the rule in a way nothing detects, the same argument that
 *  keeps morph's `{3}` out of card data (ADR 0120 §3). The Oracle compiler's
 *  lowering calls this same function, so Guard C round-trips THROUGH the
 *  derivation rather than around it (ADR 0121 §5). */
export function defineSplitCard(
    spec: Omit<
        CardDefinition,
        "name" | "manaCost" | "types" | "splitHalves"
    > & {
        halves: readonly [SplitHalf, SplitHalf];
    }
): CardDefinition {
    const { halves, ...rest } = spec;
    return { ...rest, ...deriveSplitCombination(halves) };
}

/** THE derivation, as a spreadable record: the fields CR 709.4 makes a
 *  function of the halves, plus the halves themselves.
 *
 *  Split out of {@link defineSplitCard} so the Oracle compiler's lowering can
 *  reach it too. `CompiledDefinition` (`oracle/types.ts`) is `CardDefinition`
 *  minus `id`, `rarity` and every closure field, so the compiler cannot call
 *  the authoring helper — and a second copy of the combination in the lowering
 *  is exactly what would let Guard C round-trip AROUND the derivation rather
 *  than through it (ADR 0121 §5).
 *
 *  It is {@link deriveUnlockedCharacteristics} with BOTH halves unlocked: with
 *  neither of CR 709.5's two static abilities applying, a permanent split card
 *  has both names, the combined cost and both text boxes — the printed card
 *  (ADR 0123 §1). The rules text stays the AUTHORED `oracleText` (a fuse
 *  line lives on the card and on neither half), so it is not returned. */
export function deriveSplitCombination<H extends SplitHalf>(
    halves: readonly [H, H]
): Pick<CardDefinition, "name" | "types"> &
    Pick<H, keyof HalfBattlefieldFields> & {
        manaCost?: ManaCost;
        subtypes?: string[];
        splitHalves: readonly [H, H];
    } {
    const all = deriveUnlockedCharacteristics(halves, SPLIT_HALF_SIDES);
    const shared = hasSharedTypeLine(halves);
    return {
        name: all.name,
        ...(all.manaCost ? { manaCost: all.manaCost } : {}),
        // CR 709.4c — without a shared type line, the card types are the
        // union over the halves, and no subtype is the card's.
        types: shared ? all.types : combineSplitTypes(halves),
        ...(shared && all.subtypes ? { subtypes: all.subtypes } : {}),
        ...mergeBattlefieldFields<H>(halves, SPLIT_HALF_SIDES),
        splitHalves: halves,
    };
}

/** CR 709.5 — "some split cards are permanent cards with a single shared type
 *  line." `true` when `halves` are such a card's: a half carries a permanent
 *  type (CR 110.4). Keyed on permanence, the rule's own word, never on the
 *  `Room` subtype — 30 of 30 in the vendored corpus, with no list to rot. */
export function hasSharedTypeLine(
    halves: readonly [SplitHalf, SplitHalf] | undefined
): boolean {
    if (!halves) return false;
    return halves.some((half) =>
        half.types.some((t) =>
            (PERMANENT_TYPES as readonly string[]).includes(t)
        )
    );
}

/** `true` when `def` is a PERMANENT split card (CR 709.5) — the class whose
 *  battlefield object presents a lock-state definition. */
export function isPermanentSplitCard(def: CardDefinition | undefined): boolean {
    return hasSharedTypeLine(def?.splitHalves);
}

/** The battlefield fields a half contributes while unlocked (CR 709.5 / 709.4c
 *  — "each ability in the text box of each half"). */
type HalfBattlefieldFields = Pick<
    SplitHalf,
    | "staticAbilities"
    | "staticEffects"
    | "compiledStaticEffects"
    | "triggerDescriptors"
    | "activatedAbilities"
    | "graveyardPlayPermission"
>;

/** The list fields of {@link HalfBattlefieldFields} (every one but the
 *  scalar `graveyardPlayPermission`), in one place: the merge
 *  below and the twin builder iterate it rather than naming each a second
 *  time. */
const HALF_BATTLEFIELD_FIELDS = [
    "staticAbilities",
    "staticEffects",
    "compiledStaticEffects",
    "triggerDescriptors",
    "activatedAbilities",
] as const satisfies readonly (keyof HalfBattlefieldFields)[];

function mergeBattlefieldFields<H extends SplitHalf>(
    halves: readonly H[],
    sides: readonly SplitHalfSide[]
): Pick<H, keyof HalfBattlefieldFields> {
    const out: Record<string, unknown[]> = {};
    for (let i = 0; i < HALF_BATTLEFIELD_FIELDS.length; i++) {
        const key = HALF_BATTLEFIELD_FIELDS[i];
        const merged = halves.flatMap((h, j) => {
            const values = (h[key] ?? []) as unknown[];
            return key === "triggerDescriptors"
                ? values.map((d) => withDoor(d, sides[j]))
                : values;
        });
        if (merged.length > 0) out[key] = merged;
    }
    // ADR 0093 — one permission record per definition: the unlocked half
    // carrying one lends it. Two halves carrying one have no single record
    // to merge into, and the compiler refuses that card before it gets here.
    const permissions = halves.flatMap((h) =>
        h.graveyardPlayPermission ? [h.graveyardPlayPermission] : []
    );
    if (permissions.length > 1)
        throw new Error(
            "split card: both halves carry a graveyardPlayPermission (ADR 0093 holds one)"
        );
    const result: Record<string, unknown> = out;
    if (permissions.length === 1)
        result.graveyardPlayPermission = permissions[0];
    return result as Pick<H, keyof HalfBattlefieldFields>;
}

/** CR 709.5h — "this door" is the half the ability is printed on. A
 *  `door-unlocked` head on a half's descriptor does not know which half that
 *  is; the merge does, so it names it here, once, for every presented
 *  definition (the printed card and each lock state alike). Any other
 *  descriptor passes through unchanged. */
function withDoor(
    descriptor: unknown,
    side: SplitHalfSide | undefined
): unknown {
    const head = (descriptor as { head?: { kind?: string; door?: string } })
        .head;
    if (head?.kind !== "door-unlocked" || side === undefined) return descriptor;
    if (head.door !== undefined) return descriptor;
    return {
        ...(descriptor as object),
        head: { ...head, door: side },
    };
}

/** CR 709.5a — "each half of a split card with a shared type line shares the
 *  types and subtypes listed on that card's shared type line." Read off the
 *  halves (each records the shared line), deduplicated in declaration order. */
function sharedTypeLine(halves: readonly [SplitHalf, SplitHalf]): {
    types: CardType[];
    subtypes: string[];
} {
    return {
        types: [...new Set(halves[0].types.concat(halves[1].types))],
        subtypes: [
            ...new Set(
                (halves[0].subtypes ?? []).concat(halves[1].subtypes ?? [])
            ),
        ],
    };
}

/** The sides in `unlocked`, in printed order and deduplicated — so
 *  `["right", "left"]` and `["left", "right"]` name one lock state. */
function normalizeSides(unlocked: Iterable<SplitHalfSide>): SplitHalfSide[] {
    const set = new Set(unlocked);
    return SPLIT_HALF_SIDES.filter((side) => set.has(side));
}

/** CR 709.5 — the characteristics of a split card given its UNLOCKED set.
 *
 *  The shared type line "represents two static abilities": as long as the
 *  permanent lacks a half's unlocked designation, "it doesn't have the name,
 *  mana cost, or rules text of" that half. So the unlocked halves alone
 *  contribute the name (CR 709.4a's two names, or one, or none), the mana cost
 *  (CR 709.4b's combination, a half's own, or none) and the rules text and its
 *  abilities; the types and subtypes are the SHARED type line whatever the lock
 *  state (CR 709.5a), never CR 709.4c's union.
 *
 *  Zero unlocked halves is CR 709.5d's "neither half was cast" — a permanent
 *  with the shared type line and no name, no mana cost and no rules text. It
 *  is what the rule says the object is, not a degenerate case.
 *
 *  These abilities are layer 1 (CR 613.1a — "which half of that permanent a
 *  characteristic is in" is a copiable value), so this is the INPUT to the
 *  layer series and the layer system does not change (ADR 0123 §2). */
export function deriveUnlockedCharacteristics(
    halves: readonly [SplitHalf, SplitHalf],
    unlocked: Iterable<SplitHalfSide>
): Pick<CardDefinition, "name" | "types"> &
    HalfBattlefieldFields & {
        manaCost?: ManaCost;
        subtypes?: string[];
        oracleText: string;
    } {
    const sides = normalizeSides(unlocked);
    const chosen = sides.map((side) => halves[side === "left" ? 0 : 1]);
    const manaCost =
        chosen.length === 2
            ? combineSplitManaCosts(chosen[0].manaCost, chosen[1].manaCost)
            : chosen[0]?.manaCost;
    const line = sharedTypeLine(halves);
    return {
        name: chosen.map((h) => h.name).join(SPLIT_NAME_SEPARATOR),
        ...(manaCost ? { manaCost } : {}),
        types: line.types,
        ...(line.subtypes.length > 0 ? { subtypes: line.subtypes } : {}),
        oracleText: chosen.map((h) => h.oracleText).join("\n"),
        ...mergeBattlefieldFields(chosen, sides),
    };
}

/** The twin suffix naming a permanent split card's LOCK STATE (ADR 0123 §1).
 *  Joins the twin namespace without joining its vocabulary:
 *  {@link splitSideOfDefinitionId} keys on the whole suffix and answers
 *  `undefined` for it, as it does for `#adventure`. */
export const LOCK_STATE_SUFFIX_PREFIX = "room:";

/** CR 709.5c — the definition id a permanent split card with `unlocked`
 *  presents. Both unlocked is the PARENT id: neither of CR 709.5's static
 *  abilities applies, so the object is the printed card (ADR 0123 §1).
 *
 *  ```
 *  neither → `${parent}#room:`
 *  left    → `${parent}#room:left`
 *  right   → `${parent}#room:right`
 *  both    → `${parent}`
 *  ``` */
export function lockStateDefinitionId(
    parentId: string,
    unlocked: Iterable<SplitHalfSide>
): string {
    const sides = normalizeSides(unlocked);
    if (sides.length === SPLIT_HALF_SIDES.length) return parentId;
    return twinDefinitionId(
        parentId,
        `${LOCK_STATE_SUFFIX_PREFIX}${sides.join("")}`
    );
}

/** The parent and unlocked set a LOCK-STATE id names, or `undefined` for
 *  every other id — the parent id itself included, so a caller asks
 *  {@link unlockedSidesOfPresentedId} when "both" must count. */
export function lockStateOfDefinitionId(
    cardId: string
): { parentId: string; unlocked: SplitHalfSide[] } | undefined {
    if (!isTwinDefinitionId(cardId)) return undefined;
    const parentId = parentIdOfTwin(cardId);
    if (parentId === undefined) return undefined;
    const suffix = cardId.slice(parentId.length + 1);
    if (!suffix.startsWith(LOCK_STATE_SUFFIX_PREFIX)) return undefined;
    const rest = suffix.slice(LOCK_STATE_SUFFIX_PREFIX.length);
    const unlocked = SPLIT_HALF_SIDES.filter((side) => side === rest);
    if (rest !== "" && unlocked.length === 0) return undefined;
    return { parentId, unlocked };
}

/** The parent and unlocked set of an id a PERMANENT split card can present:
 *  a lock-state id, or the parent's own id (both unlocked). `undefined` for
 *  any id that is not a permanent split card's — `def` is the definition the
 *  id resolves to, passed in because this module never reads the registry. */
export function unlockedSidesOfPresentedId(
    cardId: string,
    def: CardDefinition | undefined
): { parentId: string; unlocked: SplitHalfSide[] } | undefined {
    const lockState = lockStateOfDefinitionId(cardId);
    if (lockState) return lockState;
    if (!isPermanentSplitCard(def)) return undefined;
    return { parentId: cardId, unlocked: [...SPLIT_HALF_SIDES] };
}

/** CR 709.5 — the definition a PERMANENT split card presents with `unlocked`,
 *  or `undefined` when `parent` has no shared type line. Both unlocked is
 *  `parent` itself (ADR 0123 §1); otherwise a definition SYNTHESIZED from the
 *  derivation, never registered — 30 Rooms put no 90 entries into the
 *  catalogue, the card index or any census.
 *
 *  It carries no `splitHalves`: a locked half's name is not the object's
 *  (CR 709.5), so CR 709.4a's "choose one of those names" reader must not
 *  offer it. `rarity` and `imagePrintId` are the PRINT's, as for the stack
 *  twin, and `?? parent.id` keeps the `#`-bearing id out of the Scryfall URL
 *  builder (the fragment would truncate it into a 404). */
export function lockStateDefinition(
    parent: CardDefinition,
    unlocked: Iterable<SplitHalfSide>
): CardDefinition | undefined {
    const halves = parent.splitHalves;
    if (!halves || !hasSharedTypeLine(halves)) return undefined;
    const sides = normalizeSides(unlocked);
    if (sides.length === SPLIT_HALF_SIDES.length) return parent;
    return {
        id: lockStateDefinitionId(parent.id, sides),
        rarity: parent.rarity,
        ...deriveUnlockedCharacteristics(halves, sides),
        imagePrintId: parent.imagePrintId ?? parent.id,
    };
}

/** CR 709.3b — the twin `CardDefinition` for one half, or `undefined` when
 *  `parent` is not a split card.
 *
 *  Built from the half's record ALONE: "while on the stack, only the
 *  characteristics of the half being cast exist. The other half's
 *  characteristics are treated as though they didn't exist." So the parent's
 *  combined name, combined cost and combined type line are all absent by
 *  construction — casting Deliver puts a `{2}{U}` Instant named "Deliver" on
 *  the stack, not a `{2}{W}{U}` anything.
 *
 *  It carries the parent's `rarity` and `imagePrintId` because neither is a
 *  characteristic (CR 206.1 / 111.1) — they are the PRINT's, and one split card
 *  is one printing with one illustration. `?? parent.id` is load-bearing: a
 *  hand-written card's `id` IS its home printing's Scryfall id, and without the
 *  fallback the twin's own `#`-bearing id reaches the Scryfall URL builder and
 *  truncates at the fragment delimiter into a 404 (issue #3321, the same trap
 *  the inset twin fell into). */
export function splitHalfTwinDefinition(
    parent: CardDefinition,
    side: SplitHalfSide
): CardDefinition | undefined {
    const half = parent.splitHalves?.[side === "left" ? 0 : 1];
    if (!half) return undefined;
    return {
        id: splitHalfDefinitionId(parent.id, side),
        name: half.name,
        rarity: parent.rarity,
        types: half.types.slice(),
        ...(half.subtypes ? { subtypes: half.subtypes.slice() } : {}),
        ...(half.manaCost ? { manaCost: half.manaCost } : {}),
        oracleText: half.oracleText,
        ...(half.effects ? { effects: half.effects } : {}),
        ...(half.targetRequirement
            ? { targetRequirement: half.targetRequirement }
            : {}),
        imagePrintId: parent.imagePrintId ?? parent.id,
    };
}

/** CR 709.4a — every card name a player may CHOOSE for `def`.
 *
 *  "If an effect instructs a player to choose a card name and the player wants
 *  to choose a split card's name, the player must choose ONE of those names and
 *  NOT BOTH." So a split card contributes its two HALF names and never the
 *  combined string — which is the one place where this differs from CR 716.5's
 *  adventurer card, whose printed name is a real name a player may choose.
 *
 *  Union with the inset half's names, so a single predicate serves both rules
 *  ({@link hasName}). */
export function chooseableSplitNames(
    def: CardDefinition
): string[] | undefined {
    const halves = def.splitHalves;
    if (!halves) return undefined;
    return [halves[0].name, halves[1].name];
}
