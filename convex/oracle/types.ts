/**
 * Oracle compiler — shared types.
 *
 * PURE MODULE: no Convex, no `node:fs`, no network. Scripts and the client both
 * import it (ADR 0074 — the frontend may share engine modules; it never gains
 * authority). Everything here is JSON-shaped so the output can be a lockfile.
 */

import type {
    CardDefinition,
    CardSupertype,
    CardType,
    TriggerDescriptor,
} from "../cards/types";

/** One printed FACE of a multi-faced card, as Scryfall reports it in
 *  `card_faces` and `scripts/oracle-corpus.ts` already reduces it.
 *
 *  Every field is the face's own — an adventurer card's two faces carry two
 *  names, two mana costs and two type lines (CR 716.2), and CR 716.3a makes the
 *  second face's the ONLY ones evaluated when it is cast. */
export interface OracleFace {
    readonly name: string;
    readonly manaCost: string;
    readonly typeLine: string;
    readonly oracleText: string;
    readonly power?: string;
    readonly toughness?: string;
    readonly loyalty?: string;
    /** CR 202.2e / 204.1 — Scryfall `card_faces[].colors`: a back face's
     *  colour indicator (it has no mana cost). Absent = UNKNOWN, never
     *  colourless. */
    readonly colors?: readonly string[];
}

/** A card as the compiler receives it: Scryfall's oracle row, nothing more. */
export interface OracleCard {
    readonly oracleId: string;
    readonly name: string;
    /** Printed mana cost string, e.g. `"{1}{G}"`. Empty for lands. */
    readonly manaCost: string;
    /** Printed type line, e.g. `"Creature — Bear"`. */
    readonly typeLine: string;
    /** Printed rules text, newline-separated, reminder text included. */
    readonly oracleText: string;
    readonly power?: string;
    readonly toughness?: string;
    readonly loyalty?: string;
    /** CR 202.2e / 204.2 — Scryfall's top-level `color_indicator`: the colours
     *  a front face's colour indicator denotes (Living End). No rules text
     *  states them, so the lowering copies them onto
     *  `CardDefinition.colorIndicator`. Absent = no indicator. */
    readonly colorIndicator?: readonly string[];
    readonly layout?: string;
    /** Scryfall's `card_faces`, for a layout that has them. Ignored for
     *  `"normal"`, and REQUIRED (exactly two) for an inset-spell layout — see
     *  `SUPPORTED_INSET_LAYOUTS` in `compile.ts`. The corpus reducer has
     *  produced this since before any layout consumed it. */
    readonly faces?: readonly OracleFace[];
    /** CR 713.1 — layout `"meld"` only: the combined back face of the pair
     *  this front card belongs to. Scryfall reports each meld card as its own
     *  row, so this is stamped at corpus level (`withMeldPairs`,
     *  `meldPairs.ts`), never read from the row itself. */
    readonly meldBack?: OracleFace;
    /** CR 713.1b — layout `"meld"` only: this row IS a pair's combined back
     *  face, which determines a melded permanent's characteristics and is
     *  never a card of its own. Stamped by `withMeldPairs`. */
    readonly meldResult?: boolean;
}

/**
 * The compiler's output definition. `id` and `rarity` are printing/catalogue
 * metadata that no amount of grammar can derive from rules text, so they are
 * not the compiler's to emit; everything else is.
 *
 * The type excludes every function-valued escape hatch on `CardDefinition`
 * (`resolve`, `resolveSteps`, `effect`, `entersTappedUnless`) — not as a policy
 * that is checked later, but so that a compiler that tried to emit a closure
 * would not type-check. A compiled card is JSON by construction (ADR 0045).
 */
export type CompiledDefinition = Omit<
    CardDefinition,
    | "id"
    | "rarity"
    | "resolve"
    | "resolveSteps"
    | "effect"
    | "entersTappedUnless"
    | "triggerDescriptors"
> & {
    /** The JSON Trigger Descriptor only: a card file's declared escapes
     *  (`AuthoredTriggerDescriptor`, ADR 0182 §4) are closures. */
    triggerDescriptors?: TriggerDescriptor[];
};

/** The three lockfile states. Computed, never assigned by hand (PRD #2693). */
export type CompileState = "ready" | "quarantine" | "unparsed";

/**
 * Where the grammar refused a line — the attribution diagnostic (issue #3822,
 * ADR 0137). Of every slot's deepest failing path, the deepest one: the slot
 * that got furthest, the chain of shared sub-grammars it had entered
 * (outermost first), and the span the innermost of them could not consume.
 *
 * This is how a Fragment is attributed to a Grammar Gap mechanically: two
 * lines that fail in the same sub-grammar on the same span are the same
 * missing rule, whatever the rest of their text says. It sits BESIDE the
 * refusal and carries no parsed value — fail-closed is untouched.
 */
export interface Attribution {
    readonly slot: string;
    /** Sub-grammar labels, outermost → innermost. Never empty. */
    readonly path: readonly string[];
    /** The span the innermost sub-grammar could not consume. */
    readonly span: string;
}

/** A fragment the grammar could not consume. This is the ONLY failure payload. */
export interface Gap {
    /** The normalised line the fragment came from. */
    readonly line: string;
    /** The exact span that was not consumed (equal to `line` at slot level). */
    readonly fragment: string;
    /** Why it was not consumed, in one clause. */
    readonly reason: string;
    /** The slot that came closest, when exactly one slot was even attempted. */
    readonly slot?: string;
    /**
     * Present iff no slot consumed the line AND at least one slot entered a
     * sub-grammar before refusing it. Absent for a line every slot refused at
     * its own frame, for an ambiguity, and for every card-level refusal
     * (layout, type line, lowering) — none of those is a missing rule inside
     * a sub-grammar.
     */
    readonly attribution?: Attribution;
}

/** Why a fully-parsed card did not reach `ready`. */
export interface QuarantineReason {
    readonly kind:
        | "planned-op"
        | "planned-mechanic"
        /**
         * CR 702.1 — the keyword is implemented, but only as a PRINTED one:
         * its behaviour comes from a definition-level ADR 0054 expander, and a
         * `keyword-grant` writes the target INSTANCE's `staticAbilities`,
         * which that expander never reads. The line was understood; the engine
         * has no encoding for it (issue #2700).
         */
        | "ungrantable-keyword"
        | "validate-effect-script"
        | "smoke-scenario"
        | "wire-projection"
        | "not-json"
        /**
         * ADR 0105 § 7.2 (issue #3830) — the Bot-play sweep found the card
         * `frozen`: no legal move uses it in its generated position, or the
         * follow-through owes an input the driver cannot answer. Stamped by
         * `oracle:compile` (`scripts/lib/oracle-bot-reach.ts`), never by the
         * gates here — they read the definition, the sweep plays it.
         */
        | "bot-unreachable";
    readonly detail: string;
}

/**
 * The result of compiling one card.
 *
 * Note what is NOT representable: there is no `definition` on `unparsed`, and
 * no `gaps` on `ready`. A partially-compiled card has no shape in this union,
 * so no consumer can accidentally read a half-built definition. That is the
 * fail-closed invariant expressed as a type rather than as a check.
 */
export type CompileOutcome =
    | {
          readonly state: "ready";
          readonly definition: CompiledDefinition;
          readonly opsUsed: readonly string[];
          readonly slots: readonly string[];
      }
    | {
          readonly state: "quarantine";
          readonly definition: CompiledDefinition;
          readonly opsUsed: readonly string[];
          readonly slots: readonly string[];
          readonly reasons: readonly QuarantineReason[];
      }
    | { readonly state: "unparsed"; readonly gaps: readonly Gap[] };

/**
 * One Oracle line of the PARTIAL compile (`compileCardLines`): the body the
 * compiler reads the line into on its own, the gap that refused it, or the
 * refusal lowering it alone met. `line` is the normalised line — the same
 * string a `Gap.line` carries. Never a card: no consumer assembles these.
 */
export type LineCompile =
    | {
          readonly state: "compiled";
          readonly line: string;
          readonly definition: CompiledDefinition;
      }
    | { readonly state: "gap"; readonly line: string; readonly gap: Gap }
    | {
          readonly state: "unlowered";
          readonly line: string;
          readonly reason: string;
      };

/** The parsed type line (CR 205.1) — structured data, not grammar. */
export interface ParsedTypeLine {
    readonly types: readonly CardType[];
    readonly supertypes: readonly CardSupertype[];
    readonly subtypes: readonly string[];
    /** True when ONLY `types` is known: a granted ability's host is named by
     *  its type alone ("Enchanted creature"), so an empty `supertypes` /
     *  `subtypes` means "unknown", not "none". */
    readonly hostTypeOnly?: true;
}

/**
 * What a grammar rule may consult beyond its own span. Deliberately tiny: a
 * rule that needs more context than this is reaching across a seam.
 */
export interface ParseContext {
    readonly card: OracleCard;
    readonly typeLine: ParsedTypeLine;
    /** Canonical marker that `normalize` substituted for the card's own name. */
    readonly selfMarker: string;
    /**
     * CR 303.4b — set by the activated slot, and ONLY there, on an Aura's own
     * ability: "enchanted creature" in its effect names the permanent the
     * source is attached to, which lowering reads as `$host`. Absent at every
     * other site, so each of them keeps refusing the phrase under the gap key
     * it already sits in.
     */
    readonly auraHost?: true;
    /**
     * CR 303.4b — the triggered twin of `auraHost`: set by the triggered slot,
     * and ONLY there, on an Aura's own triggered ability. Read by the verbs
     * that declare the triggered site among those they have been shown
     * "enchanted creature" at (`hostSubject`'s `sites`).
     */
    readonly auraTriggerHost?: true;
    /**
     * CR 301.5a — set by the triggered slot, and ONLY there, on a
     * non-creature Equipment's own ability: "equipped creature" in its effect
     * names the creature the source is attached to, lowered as `$host`. Read
     * by the counters verb only — the form a golden fixture pins.
     */
    readonly equipmentHost?: true;
    /**
     * CR 102.2 — set by the triggered slot, and ONLY behind a head that names
     * one opponent (`headNamesOpponent`): "that player controls" / "that
     * opponent controls" in its body narrows to that opponent's permanents.
     * Absent at every other site, so each of them keeps refusing the phrase.
     */
    readonly headNamesOpponent?: true;
    /**
     * CR 506.2 — set by the triggered slot, and ONLY behind "deals combat
     * damage to a player" (`headNamesCombatDamagedPlayer`): "that player
     * controls" in its body narrows to the damaged player's permanents. "That
     * opponent controls" stays unread: the head's words name no opponent.
     */
    readonly headNamesCombatDamagedPlayer?: true;
    /**
     * CR 603.2 — set by the triggered slot, and ONLY behind a head watching a
     * permanent become a target (`headNamesTargeted`): "other than that
     * creature" in its body excludes that permanent.
     */
    readonly headNamesTargeted?: true;
    /**
     * CR 603.2 — set by the triggered slot, and ONLY behind a head watching ONE
     * permanent enter or die (`headNamesMovedPermanent`): "with lesser mana
     * value" in its body compares with that permanent.
     */
    readonly headNamesMovedPermanent?: true;
    /**
     * CR 607.2h — set by the exert-offer slot, and ONLY for the sentences
     * printed behind "You may exert this creature as it attacks": there "When
     * you do" is the head of the ability linked to that offer.
     */
    readonly linkedToExertOffer?: true;
    /**
     * CR 603.12 — set for the sentence behind "When you do," / "When you
     * discard a card this way,", and ONLY there: "that creature's power" and
     * "the discarded card's mana value" name the object the triggering action
     * was performed on.
     */
    readonly reflexiveBody?: true;
}
