/**
 * Shared sub-grammar: TRIGGER HEAD — the clause before the comma on a
 * triggered ability (CR 113.3c, CR 603.2).
 *
 * ── An exact table, not a pattern ──────────────────────────────────────────
 *
 * Every head below is an EXACT phrase looked up in a table (`atom`, the safest
 * leaf there is — the span must BE a key, so residue is impossible without a
 * regex being involved at all). That is a deliberate refusal of the obvious
 * design, which is to match `/^When(ever)? (.+) (enters|dies)$/` and read the
 * middle as a subject: the middle of a trigger head is where "another creature
 * you control", "a creature an opponent controls" and "equipped creature" all
 * live, three different scopes that a subject rule reading only the noun would
 * collapse into one. A collapsed scope is not a parse failure — it is a card
 * that triggers on the wrong events, which is the defect class ADR 0105 exists
 * to prevent.
 *
 * The table therefore grows one row per phrase the corpus actually prints, and
 * a phrase outside it is `unparsed` with the phrase as the fragment — which is
 * precisely the backlog signal that ranks the next row.
 *
 * ── The shared trigger subject (ADR 0182) ──────────────────────────────────
 *
 * Past the table, "when[ever] <subject> <verb>" is read by ONE subject
 * sub-grammar offered to every verb (`triggerSubjectHeads.ts`). It answers
 * the collapse above by keeping the scope: "another", the noun's narrowings
 * and the controller words are each read into the scope and filter, never
 * skipped, and a verb takes the subject only when its engine head can carry
 * every narrowing it printed.
 *
 * ── Self phrases ───────────────────────────────────────────────────────────
 *
 * "When this creature enters" and "When {self} enters" are the same head:
 * modern templating writes the noun, older wordings name the card and
 * `normalize.ts` has already substituted `{self}` (CR 201.5). Both go through
 * `isSelfPhrase`, the same predicate the cost grammar uses, so the two
 * grammars cannot disagree about what "this" means.
 */

import type { CardsExiledFromZone } from "../../../cards/abilities/triggers/cardsExiledTrigger";
import type { PlayerRelationScope } from "../../../cards/abilities/triggers/shared";
import type { PermanentFilter, SpellFilter } from "../../../cards/filters";
import type { CardType, Color } from "../../../cards/types";
import type { Phase } from "../../../gre/types";
import type { ParseContext } from "../../types";
import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { isSelfPhrase } from "./cost";
import { readCastSpellFilter } from "./spellClass";
import { CREATURE_SUBTYPES, singularOfPermanentSubtype } from "./subtypes";
import { COLOR_WORDS } from "./targetFilter";
import {
    readTriggerSubject,
    type SubjectCardType,
    type SubjectFilterIR,
    type SubjectScope,
} from "./triggerSubject";
import { matchSubjectHead, matchUnionHead } from "./triggerSubjectHeads";
import { matchDealtDamageHead, type DamageKindIR } from "./dealtDamageHead";
import { matchCardDrawnHead } from "./drawnHead";
import { matchCardMilledHead } from "./milledHead";
import {
    matchTappedForManaHead,
    type TappedForManaHeadIR,
} from "./tappedForManaHead";
import {
    type ChosenColorNotMostCommonIR,
    type ControlsAtMostIR,
    type ControlsNoneAndEmptyHandIR,
    readChosenColorNotMostCommonClause,
    readControlsNoneClause,
} from "./condition";

// CR 201.5 + CR 109.2 — "<self> or another <subject>" is a class of the
// shared trigger subject; re-exported for the tests that sweep it.
export { matchSelfOrAnotherHead } from "./triggerSubjectHeads";

export const TRIGGER_HEAD = "trigger head";

// CR 603.8 — "when <self>'s power is N or greater" (state trigger).
const POWER_REACHED = /^when (.+)'s power is (\d+) or greater$/i;

// CR 717.2a — the level a bar sets is printed on it, so the head names a number
// and `compile.ts` holds it to the section it is printed in.
const CLASS_LEVEL_GAINED = /^when this class becomes level (\d+)$/i;

/** CR 122.1 + CR 113.6b — "when the last <counter> counter is removed from
 *  <self>[ while it's exiled]". */
const LAST_COUNTER_REMOVED =
    /^when the last (\S+) counter is removed from (.+?)( while it['’]s exiled)?$/i;

/** CR 603.1 — the three words a trigger condition begins with. */
const TRIGGER_OPENER = /^(when|whenever|at) /i;

/**
 * Which permanents' events fire the ability, relative to the source
 * (CR 109.2). The names are the engine's `PermanentScope` vocabulary
 * deliberately: unlike a duration or a zone, a scope has exactly one meaning
 * on both sides and inventing a parallel spelling for it would buy nothing but
 * a mapping table to get wrong.
 */
export type TriggerSubjectScope =
    | "self"
    | "yours"
    | "opponents"
    | "any"
    | "another-yours"
    | "any-other"
    /** CR 303.4b — the Aura's host: "when ENCHANTED creature dies". */
    | "host";

/**
 * CR 509.3 — the subject and object every block head shares: whose creature
 * blocks or is blocked (`scope`, with the subject's `filter`), and whether the
 * head names the object "a creature", which counts per creature on the other
 * side of the block (`perPair`, CR 509.3b / 509.3d).
 */
export interface BlockHeadIR {
    readonly scope: TriggerSubjectScope;
    readonly filter?: SubjectFilterIR;
    readonly perPair?: true;
    /** CR 509.3b / 509.3d — the object's narrowing ("becomes blocked by A
     *  WALL"): the creature on the other side of the pair. Per pair only. */
    readonly objectFilter?: SubjectFilterIR;
    /** CR 603.2c — "by ONE OR MORE <creatures>": one firing for the pairs
     *  one declaration confirms. Per pair only. */
    readonly oneOrMore?: true;
}

export type TriggerHeadIR =
    /** CR 603.6a — "when [this / a creature] enters the battlefield". */
    | {
          readonly kind: "enters";
          readonly scope: TriggerSubjectScope;
          /** CR 603.6a — narrows the entering permanent by card type. */
          readonly creaturesOnly: boolean;
          /** CR 111.1 — "one or more TOKENS you control enter": the entering
           *  permanent is a token. Lowers to `PermanentFilter.isToken: true`. */
          readonly token?: true;
          /** CR 603.6a + CR 603.2c — "ONE OR MORE … enter": one event putting
           *  several permanents onto the battlefield triggers the ability once.
           *  Lowers to the compiled head's `oncePerEventBatch`. */
          readonly oneOrMore?: true;
          /**
           * CR 205.3 — "a Forest you control", "another Frog, Rabbit, Raccoon,
           * or Squirrel you control": narrows the entering permanent by
           * SUBTYPE rather than card type, any of the listed (a Forest is any
           * permanent with that land type, Dryad Arbor included, CR 305.6).
           * Lowers to `PermanentFilter.subtypes`.
           */
          readonly subtypes?: readonly string[];
          /** CR 111.1 — "another NONTOKEN Bird": the entering permanent is
           *  not a token. Lowers to `PermanentFilter.isToken: false`. */
          readonly nontoken?: true;
          /** CR 205.2a — "whenever a LAND enters": narrows the entering
           *  permanent by the land card type. Lowers to
           *  `PermanentFilter.types`. */
          readonly permanentType?: "Land";
          /** "THIS CREATURE OR another … you control enters": the source
           *  is one of the entering permanents the head names, under scope
           *  `yours` (see `readSelfOrAnotherSubject`). */
          readonly orSelf?: true;
          /** CR 603.6a + CR 110.5b — "when this land enters UNTAPPED": the
           *  entering permanent's tapped status as it entered. Lowers to
           *  `PermanentFilter.tapped: false`, read off the event's
           *  `enteredTapped` snapshot. */
          readonly untapped?: true;
          /** CR 603.6a — the shared trigger subject's narrowings
           *  (`triggerSubject.ts`), lowered whole to the entered filter. */
          readonly filter?: SubjectFilterIR;
      }
    /** CR 603.6 — "when [this / a creature] dies". `filter` is the shared
     *  trigger subject's narrowing, the creature type already the event's. */
    | {
          readonly kind: "dies";
          readonly scope: TriggerSubjectScope;
          readonly filter?: SubjectFilterIR;
          /** "THIS CREATURE OR another creature you control dies": the
           *  source is one of the dying creatures the head names
           *  (`readSelfOrAnotherSubject`). */
          readonly orSelf?: true;
          /** CR 603.2c — "ONE OR MORE creatures … die": one firing per event
           *  batch. Lowers to the compiled head's `oncePerEventBatch`. */
          readonly oneOrMore?: true;
          /** CR 603.2 + CR 120.1 — "a creature dealt damage by THIS creature
           *  this turn dies": the source is one of the dying creature's
           *  damage sources this turn. Lowers to the compiled head's
           *  `damagedBySourceThisTurn`. */
          readonly damagedBySourceThisTurn?: true;
      }
    /**
     * CR 603.6c + CR 700.4 — "whenever this creature or another creature you
     * control leaves the battlefield without dying": a creature of `scope`
     * moving from the battlefield to any zone but a graveyard ("dies" is
     * exactly the graveyard move). Under `orSelf` the source's own departure
     * is one of them (see `readSelfOrAnotherSubject`).
     */
    | {
          readonly kind: "leaves-without-dying";
          readonly scope: SubjectScope;
          readonly orSelf?: true;
          /** CR 603.2c — "ONE OR MORE <creatures> leave the battlefield
           *  without dying": one firing per event batch. Lowers to the
           *  compiled head's `oncePerEventBatch`. */
          readonly oneOrMore?: true;
      }
    /**
     * CR 603.2 + CR 603.6a + CR 701.21a — "when this artifact enters and when
     * you sacrifice it": ONE Oracle line over the source's own entry and its
     * own sacrifice (a departure to the graveyard by its controller as a
     * sacrifice, never a destroy). Self only.
     */
    | { readonly kind: "enters-or-sacrificed" }
    /**
     * CR 603.6c — "when this <permanent> leaves the battlefield": the source
     * moving from the battlefield to ANY zone, whatever the body does
     * (Thragtusk's token, Phyrexian Bloodstock's targeted destroy). `yours`
     * is "whenever a creature you control leaves the battlefield" (issue
     * #11428, The Ozolith): a CREATURE of the controller's, to any zone.
     * "Another creature … leaves" is a different scope, unread.
     * `linked-token` is "when the token leaves the battlefield": the token
     * another ability of this card creates, which the card pass
     * (`linkToken.ts`) checks there is exactly one of.
     */
    | {
          readonly kind: "leaves";
          readonly scope: "self" | "linked-token" | SubjectScope;
          /** CR 603.10a — the shared trigger subject's narrowing, read off
           *  the departing permanent's last-known types. */
          readonly filter?: SubjectFilterIR;
          /** CR 205.2a — "a noncreature permanent": the card types the
           *  departing permanent did not have. */
          readonly excludeTypes?: readonly CardType[];
          /** CR 701.8a — "a spell or ability an opponent controls destroys":
           *  the departure was a destruction an opponent caused. */
          readonly destroyedBy?: "opponent";
      }
    /**
     * CR 603.2 + CR 603.6a + CR 603.6c — "when this <permanent> enters or
     * leaves the battlefield": ONE Oracle line over the source's own entry
     * and its own departure to any zone. Self only.
     */
    | { readonly kind: "enters-or-leaves" }
    /**
     * CR 701.21a + CR 603.10a — "whenever you sacrifice a land": a permanent
     * of the named type moved by its controller (the ability's) from the
     * battlefield to its owner's graveyard as a sacrifice, never a destroy.
     * `permanentType` absent is "a permanent": every sacrifice of yours.
     */
    | {
          readonly kind: "sacrificed";
          /** CR 109.2 — "another": any permanent of yours but the source. */
          readonly scope: "yours" | "another-yours";
          readonly permanentType?: "Land" | "Artifact";
          /** CR 701.21a — the sacrificed permanent narrowed by the shared
           *  trigger subject: its type line and token status, as the
           *  departure event snapshots them (CR 603.10a). */
          readonly filter?: SacrificedFilterIR;
          /** CR 205.3g — "a Food" / "one or more Foods". */
          readonly subtype?: string;
          /** CR 111.1 — "a token": the sacrificed permanent was a token. */
          readonly token?: true;
          /** CR 603.2c — "one or more": one firing per event batch. */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 701.23a — "whenever an opponent searches their library": the act of
     * searching, whatever it finds; the searcher is "that player".
     */
    | { readonly kind: "library-searched"; readonly scope: "opponents" }
    /**
     * CR 121.1 — "whenever [you / an opponent / a player] draws a card":
     * one firing per card drawn (`drawnHead.ts`). CR 504.1 — "… except the
     * first one they draw in each of their draw steps": the draw step's
     * turn-based draw excepted. CR 603.2 + CR 121.2 — "… draws their second
     * card each turn": the draw's ordinal is part of the trigger event, so
     * only the drawing player's Nth draw this turn fires it.
     */
    | {
          readonly kind: "card-drawn";
          readonly scope: "you" | "opponents" | "any";
          readonly exceptTurnBasedDraw?: true;
          readonly nthDrawThisTurn?: number;
      }
    /** CR 702.174c — "whenever you give a gift". */
    | { readonly kind: "gift-given"; readonly scope: "you" }
    /**
     * CR 702.33d — "whenever [you / an opponent / a player] kicks a spell":
     * one firing per kick (a Multikicker spell kicked N times fires N times).
     */
    | {
          readonly kind: "spell-kicked";
          readonly scope: "you" | "opponents" | "any";
          readonly filter?: SpellFilter;
      }
    /**
     * CR 701.17a — "whenever [you / an opponent / a player] mills a <type>
     * card", "whenever one or more <type> cards are milled": the miller is
     * the milled card's owner (`milledHead.ts`).
     */
    | {
          readonly kind: "card-milled";
          readonly scope: "yours" | "opponents" | "any";
          readonly filter?:
              | { readonly types: readonly CardType[] }
              | { readonly excludeTypes: readonly CardType[] };
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 406.2 + CR 603.2 — "whenever one or more cards are put into exile
     * [from <zones>] during your turn": one firing per exile occurrence of any
     * owner's cards, from the zones named (every zone when none is), narrowed
     * to the controller's own turn as the exile happens.
     */
    | {
          readonly kind: "cards-exiled";
          readonly scope: "any";
          readonly fromZones: readonly CardsExiledFromZone[];
          readonly duringYourTurn: true;
      }
    /** CR 700.14 — "whenever you expend N": the mana the controller spent to
     *  cast spells this turn reaching N with a cost paid. */
    | {
          readonly kind: "expend";
          readonly scope: "you";
          readonly amount: number;
      }
    /** CR 701.61a — "whenever you forage": the controller exiled three
     *  cards from their graveyard or sacrificed a Food. */
    | { readonly kind: "foraged"; readonly scope: "you" }
    | { readonly kind: "crime-committed"; readonly scope: "you" }
    /** CR 606.2 + CR 606.3 — "whenever you activate a loyalty ability": an
     *  activated ability with a loyalty symbol in its cost, of a permanent the
     *  controller controls (only they may activate it). */
    | { readonly kind: "loyalty-ability-activated"; readonly scope: "you" }
    /** CR 119.9 — "whenever [you / an opponent / a player] gains life": one
     *  life-gain event of the player the scope names, relative to the
     *  ability's controller (a gain of 0 is no event). */
    | { readonly kind: "life-gained"; readonly scope: PlayerRelationScope }
    /**
     * CR 119.3 + CR 603.2 — "whenever you gain or lose life during your
     * turn": ONE Oracle line over both events of the controller's life total,
     * narrowed to the controller's own turn as the event happens.
     */
    | {
          readonly kind: "life-gained-or-lost";
          readonly scope: "your";
          readonly duringYourTurn: true;
      }
    /**
     * CR 603.6c — "when this <permanent> is put into a graveyard from the
     * battlefield": the battlefield exit that ends in a graveyard, for ANY
     * permanent type (CR 700.4 defines "dies" the same way, but the engine's
     * `CREATURE_DIED` is creature-only, so a non-creature rides
     * `PERMANENT_LEFT`). The Aura's "return it to its owner's hand" (Rancor) rides it.
     * `any` is the non-self form the corpus prints only with the other
     * narrowings below (Sacred Ground): the permanent's type, the graveyard's
     * OWNER (CR 404.1 — "your graveyard", which is not the controller) and who
     * caused the departure (CR 603.2 — "a spell or ability an opponent
     * controls causes").
     */
    | {
          readonly kind: "left-to-graveyard";
          readonly scope: "self" | SubjectScope;
          /** CR 603.10a — the shared trigger subject's narrowing. */
          readonly filter?: SubjectFilterIR;
          readonly permanentType?: "Land";
          readonly ownedBy?: "you";
          readonly causedBy?: "opponent";
      }
    /**
     * CR 603.6c / 113.6k — "when this card is put into your graveyard from your
     * library": the source is the card that moved (the mill, CR 701.17) and
     * the head fires from the graveyard it reached. Self only.
     */
    | { readonly kind: "library-to-graveyard" }
    /**
     * CR 603.2 / 603.6c — "whenever [another / a black] card is put into [a /
     * an opponent's] graveyard from anywhere": a card reaching a graveyard by
     * ANY route (battlefield, hand, library, stack), read from the graveyard
     * it landed in. `colors` is CR 105.2's narrowing, `excludeSelf` the
     * "another" (the source's own entry does not fire it).
     */
    | {
          readonly kind: "graveyard-entry";
          readonly scope?: undefined;
          readonly graveyard: "any" | "yours" | "opponents";
          readonly excludeSelf?: true;
          readonly colors?: readonly Color[];
      }
    /**
     * CR 603.6c / 113.6k — "when <this> is put into a graveyard from
     * anywhere": the source is the card that moved, by any route, and the
     * head fires from the graveyard it reached.
     */
    | { readonly kind: "graveyard-entry"; readonly scope: "self" }
    /**
     * CR 508.3a — "whenever [this creature / a creature you control] attacks".
     * The rule counts PER CREATURE: the ability triggers once for each
     * creature declared as an attacker that `scope` admits, and each firing
     * names its own ("…, IT gets +2/+2"). Under `self` that is one firing
     * either way, which is why the head shipped without a scope at all.
     */
    | {
          readonly kind: "attacks";
          readonly scope: TriggerSubjectScope;
          /** CR 508.3a — the attacking subject's characteristics ("a Samurai
           *  or Warrior you control"), the creature type the event's own.
           *  Lowers to the compiled head's `filter`. */
          readonly filter?: SubjectFilterIR;
          /** CR 508.3d + CR 603.2c — "whenever YOU attack", "whenever ONE OR
           *  MORE creatures you control attack": one firing for the whole
           *  declaration, naming no one attacker. Lowers to the compiled
           *  head's `oncePerEventBatch`. Scoped heads only. */
          readonly oneOrMore?: true;
          /** CR 702.171b — "attacks while saddled": the source must be saddled
           *  as it is declared an attacker (a trigger condition, read when the
           *  event fires — not an intervening-if). Self only. */
          readonly whileSaddled?: true;
          /** CR 506.5 — "attacks alone": the subject is the only creature
           *  declared as an attacker. A trigger condition on the declaration,
           *  not an intervening-if. Any subject the shared grammar reads —
           *  the source, its host, or a creature of a scope and filter. */
          readonly alone?: true;
          /** CR 122.1 + CR 508.3a — "a creature you control with a +1/+1
           *  counter on it attacks": the attacker must have at least one
           *  counter of this kind as it is declared an attacker (a trigger
           *  condition on the creature the firing names, never an
           *  intervening-if). Scoped heads only. */
          readonly withCounter?: string;
          /** CR 508.3a + CR 603.2 — "attacks while you control a TOKEN": the
           *  ability's controller controls a permanent this filter matches as
           *  the source is declared an attacker (a trigger condition, read
           *  when the event fires — not an intervening-if, CR 603.4). Self
           *  only. */
          readonly whileYouControl?: PermanentFilter;
      }
    /**
     * CR 122.1 + CR 603.2 — "when the last <counter> counter is removed from
     * <self>": the removal that leaves none of that kind on the source.
     * CR 113.6b — "while it's exiled" names the zone the ability functions
     * from (`fromExile`).
     */
    | {
          readonly kind: "counter-removed";
          readonly counterType: string;
          readonly fromExile?: true;
      }
    /**
     * CR 122.6 + CR 603.2 — "whenever you put one or more +1/+1 counters on a
     * creature you control": each placement of counters of `counterType` on
     * one creature the controller controls, put there by the controller.
     */
    | {
          readonly kind: "counters-put";
          readonly scope: "yours";
          readonly counterType: string;
      }
    /**
     * CR 603.2 + CR 603.6a + CR 508.3a — "whenever this permanent enters or
     * attacks": ONE Oracle line over the source's own entry and its own
     * declaration as an attacker. Self only (CR 201.5).
     */
    | { readonly kind: "enters-or-attacks" }
    /**
     * CR 603.2 + CR 603.6a + CR 603.2b — "when this permanent enters and at
     * the beginning of your upkeep": ONE Oracle line over the source's own
     * entry and the beginning of its controller's upkeep. Self only
     * (CR 201.5).
     */
    | { readonly kind: "enters-or-upkeep" }
    /**
     * CR 508.3a + CR 509.3a — "whenever a creature attacks or blocks": ONE
     * Oracle line (CR 603.2) over two per-creature trigger conditions. Both
     * halves count per creature, so the head does too, and "it" names whichever
     * creature the firing was for.
     */
    | {
          readonly kind: "attacks-or-blocks";
          readonly scope: TriggerSubjectScope;
      }
    /**
     * CR 509.3a — "whenever <subject> blocks": the subject declared as a
     * blocker, once each combat however many creatures it blocks. CR 509.3b —
     * "blocks A CREATURE" (`perPair`): once for each attacker it blocks.
     */
    | ({ readonly kind: "blocks" } & BlockHeadIR)
    /**
     * CR 509.3c — "whenever <subject> becomes blocked": once each combat for
     * that creature, however many creatures block it. CR 509.3d — "becomes
     * blocked BY A CREATURE" (`perPair`): once for each blocker.
     */
    | ({ readonly kind: "becomes-blocked" } & BlockHeadIR)
    /**
     * CR 509.3a / 509.3c — "whenever <subject> blocks or becomes blocked": ONE
     * Oracle line (CR 603.2) over both sides of the block; with "by a
     * creature" (`perPair`, CR 509.3b / 509.3d), once per pair.
     */
    | ({ readonly kind: "blocks-or-becomes-blocked" } & BlockHeadIR)
    /** CR 510.1 — "whenever this creature deals combat damage to a player". */
    | { readonly kind: "combat-damage-to-player" }
    /**
     * CR 120.3 — "whenever [this / enchanted] creature deals damage
     * [to an opponent / to a creature]": damage of ANY kind (the words do not
     * say "combat"), to the recipient the words name. `source: "host"` is
     * CR 303.4b's Aura host; `"creature-yours"` is "a creature you control":
     * each creature of the controller's that deals the damage fires it once
     * (CR 510.2 — combat damage is dealt simultaneously, one event per
     * source), naming that creature.
     */
    | {
          readonly kind: "damage-dealt";
          readonly source: "self" | "host" | "creature-yours";
          readonly recipient: "any" | "opponent" | "creature" | "player";
          /** CR 510.2 — "deals COMBAT damage": the narrowing the words add. */
          readonly combat?: true;
          /** CR 603.10 — under `creature-yours`, the shared trigger
           *  subject's narrowing of the creature dealing it ("a Goblin you
           *  control"), beyond the creature type. */
          readonly sourceFilter?: SubjectFilterIR;
          /** CR 510.2 + CR 603.2c — "ONE OR MORE creatures you control deal
           *  combat damage": the creatures deal it simultaneously, one firing
           *  per combat damage step. Lowers to the compiled head's
           *  `oncePerEventBatch`. Under `creature-yours` only. */
          readonly oneOrMore?: true;
      }
    /**
     * CR 120.3 / 303.4b — "whenever [enchanted / this] creature is dealt
     * damage": the receiver is the source's host (`host`) or the source
     * itself (`self`, CR 109.2). CR 120.2a / 120.2b — `damage` narrows to
     * combat or noncombat damage (`dealtDamageHead.ts`).
     */
    | {
          readonly kind: "damage-taken";
          readonly scope: "host" | "self";
          readonly damage?: DamageKindIR;
      }
    /**
     * CR 120.3 + CR 603.10 — "whenever a creature you control is dealt
     * damage": a permanent group as the recipient, by the shared trigger
     * subject's scope (`any`, `yours`, `opponents`) and its type-line
     * narrowing, read off the damage event's snapshot of the recipient.
     */
    | {
          readonly kind: "damage-taken";
          readonly scope: "any" | "yours" | "opponents";
          readonly filter?: SubjectFilterIR;
          readonly damage?: DamageKindIR;
      }
    /**
     * CR 120.3 + CR 102.2 — "whenever you're / an opponent is dealt damage":
     * a player receiver. CR 603.2c — "ONE OR MORE opponents are": one firing
     * for damage dealt at once (`oncePerEventBatch`).
     */
    | {
          readonly kind: "damage-taken";
          readonly scope: "player";
          readonly player: "you" | "opponent";
          readonly damage?: DamageKindIR;
          readonly oneOrMore?: true;
      }
    /**
     * CR 508.3a + CR 509.1h — "whenever this creature attacks and isn't
     * blocked": ONE Oracle line over the `ATTACKER_UNBLOCKED` event, emitted
     * once per unblocked attacker when the block graph is final. A different
     * moment from "attacks" (declaration), so a distinct head, never a flag.
     */
    | {
          readonly kind: "attacks-unblocked";
          /** CR 102.2 — "creatures AN OPPONENT CONTROLS"; CR 508.3a — "a
           *  creature YOU control" (`yours`, the one creature per firing):
           *  absent is the source itself, the head as it shipped. */
          readonly scope?: "opponents" | "yours";
          /** CR 508.3a — "attack YOU": a player, never a planeswalker. */
          readonly attacking?: "player";
          /** CR 603.2c — "ONE OR MORE creatures": one firing for the block
           *  declaration. Lowers to the compiled head's `oncePerEventBatch`. */
          readonly oneOrMore?: true;
      }
    /**
     * CR 708.8 — "when this creature is turned face up": the source, a
     * face-down permanent, turned face up on the battlefield (the morph
     * special action, CR 702.37e). Self only: the event names the one
     * permanent turned up.
     */
    | { readonly kind: "turned-face-up" }
    /**
     * CR 701.37a — "when this creature becomes monstrous": the source's own
     * transition to monstrous, never a monstrosity on a permanent that
     * already is. Self only: the corpus prints no other subject.
     */
    | { readonly kind: "became-monstrous" }
    /**
     * CR 603.2 — "when this creature enters or dies": ONE Oracle line whose
     * trigger event is either of two events, each a head this grammar already
     * reads over the SAME subject (`matchUnionHead`). Lowers to one union
     * head and one ability, never two.
     */
    | {
          readonly kind: "union";
          readonly heads: readonly [TriggerHeadIR, TriggerHeadIR];
      }
    | { readonly kind: "transforms" }
    /**
     * CR 709.5h — "when you unlock this door": the permanent split card
     * carrying the ability is given the unlocked designation of the half the
     * ability is printed on. Which half that is, the head does not know: the
     * split derivation names it when it merges the half's text
     * (`cards/splitCard.ts`).
     */
    | { readonly kind: "door-unlocked" }
    /**
     * CR 701.3a — "whenever this Equipment becomes attached to a creature":
     * the source itself became attached to a host that is a creature (Equip,
     * Reconfigure, an attach effect, or an entry already attached). Self only;
     * "that creature" is the host the event names.
     */
    | { readonly kind: "becomes-attached"; readonly hostType: "Creature" }
    /**
     * CR 701.26a — "whenever this land becomes tapped": the source itself
     * going from untapped to tapped, however it was tapped (a {T} cost, a
     * mana ability, an effect). `host` (CR 303.4b) — "whenever enchanted
     * creature becomes tapped": the Aura's host, however it was tapped.
     */
    | {
          readonly kind: "becomes-tapped";
          readonly scope: "self" | "host" | SubjectScope;
          /** The shared trigger subject's narrowing (types, subtypes). */
          readonly filter?: SubjectFilterIR;
      }
    /**
     * CR 701.43a — "whenever you exert a creature": a permanent of `scope`
     * matching `filter` exerted, by either payment site (the attack cost,
     * CR 701.43d, or an activation cost, CR 602.1a). Only a permanent's
     * controller chooses to exert it, so "you exert" is `yours`.
     */
    | {
          readonly kind: "exerted";
          readonly scope: "self" | SubjectScope;
          readonly filter?: SubjectFilterIR;
      }
    /**
     * CR 603.2 + CR 115.1 — "whenever this creature becomes the target of a
     * spell or ability": the source named as a target by any spell or ability,
     * its controller's or not (Ward's opponent narrowing is CR 702.21a's own).
     * `scope: "host"` (CR 303.4b) — "when enchanted creature becomes the
     * target of a spell or ability": the Aura's host is the one targeted.
     * `scope: "yours"` — "whenever a creature you control becomes the target
     * of …": any creature the source's controller controls, the source
     * included.
     *
     * `by` (CR 109.4 — a spell or ability on the stack has a controller)
     * narrows WHOSE spell or ability did the targeting: "… you control" or
     * "… an opponent controls". Absent, any spell or ability's.
     *
     * `firstTimeEachTurn` (CR 603.2) — "… for the first time each turn": the
     * ability triggers on the first such event each turn and never again
     * that turn, read as a once-per-turn cap on the ability counted on its
     * source object (`TriggeredAbility.maxTriggersPerTurn: 1`). The two agree
     * because every event the cap counts is one the head names.
     */
    | {
          readonly kind: "becomes-target";
          readonly scope?: "host" | "yours" | "you-or-yours";
          readonly by?: "you" | "opponent";
          readonly firstTimeEachTurn?: true;
      }
    /** CR 106.12 — "whenever <a permanent> is tapped for mana", every
     *  position of its tapped permanent (`tappedForManaHead.ts`). */
    | TappedForManaHeadIR
    /**
     * CR 702.29c — "when you cycle this card": the source discarded to pay a
     * cycling cost. Fires from the zone the card lands in, so the pronoun "it"
     * of the body names the card itself.
     */
    | { readonly kind: "cycled" }
    /**
     * CR 603.8 — "when this creature's power is N or greater": a STATE trigger,
     * not an event one. It fires whenever the source's power is at least
     * `atLeast` at a checkpoint, once per time the state becomes true.
     */
    | { readonly kind: "power-reached"; readonly atLeast: number }
    /**
     * CR 603.8 — "when the chosen player controls no nontoken permanents of
     * the chosen color", "when you control no Islands": a STATE trigger whose
     * state is a `controls` count, that count beside an empty hand ("… and
     * have no cards in hand"), or a comparison of the chosen player's colour
     * tallies ("when the chosen color isn't the most common color among …").
     * The state IS the trigger, so the head carries it and lowering installs
     * it as the descriptor's condition.
     */
    | {
          readonly kind: "state";
          readonly condition:
              | ControlsAtMostIR
              | ControlsNoneAndEmptyHandIR
              | ChosenColorNotMostCommonIR;
      }
    /** CR 717.2a — "when this Class becomes level N". */
    | { readonly kind: "class-level-gained"; readonly level: number }
    /** CR 603.6a — "at the beginning of [your/each] <step>". */
    | {
          readonly kind: "phase";
          readonly phase: Phase;
          readonly scope:
              | "your"
              | "each"
              | "opponents"
              | "host-controller"
              | "enchanted-player"
              | "chosen-player";
          /**
           * CR 603.2b — the head NAMES the player whose step it is ("each
           * PLAYER'S upkeep"), which is what gives a later "that player" its
           * antecedent. "At the beginning of each upkeep" fires on exactly
           * the same events but names no one, so it binds nothing: the flag
           * is a fact about the WORDS, and lowering reads it, never the
           * event.
           */
          readonly namesPlayer?: true;
          /**
           * CR 500.1 — a head naming SEVERAL steps ("each of your main
           * phases"): one ability that fires at the beginning of each, so
           * `phase` is the first and this lists all of them.
           */
          readonly phases?: readonly Phase[];
      }
    /**
     * CR 603.2 — "whenever [you / an opponent / a player] casts a spell", with
     * the colour narrowing of CR 105.2 when the words carry one ("a black
     * spell" / "a nonred spell"). Absent = every spell. `self` is "when you
     * cast this spell": the spell cast IS the source, so the trigger
     * condition functions from the stack (CR 113.6k).
     */
    | {
          readonly kind: "spell-cast";
          readonly scope: "you" | "opponent" | "any" | "self";
          readonly filter?: SpellFilter;
          /** CR 601.2i — only the caster's Nth spell this turn fires it. */
          readonly nthSpellThisTurn?: number;
          /** CR 601.2a — "… a spell from exile / from your hand": only a
           *  spell moved to the stack from this zone fires it. */
          readonly castFromZone?: CastFromZoneWord;
          /** CR 202.3e — "… with mana value equal to the number of <kind>
           *  counters on this <permanent>": the counter kind whose tally on
           *  the source the spell's mana value must equal. */
          readonly manaValueEqualsSourceCounters?: string;
          /** CR 603.2 + 102.1 — "… during your turn / an opponent's turn /
           *  their turn": whose turn it must be (the active player) as the
           *  spell is cast — the ability's controller, an opponent of theirs,
           *  or the caster. Part of the trigger event, never re-checked. */
          readonly duringTurnOf?: CastTurnWindow;
      };

/** Whose turn a cast head's "during … turn" names (CR 102.1). */
export type CastTurnWindow = "you" | "opponent" | "caster";

/**
 * CR 603.2 + 105.2 — "whenever <caster> casts a <colour> spell" and its
 * negative "a non<colour> spell": one row per (caster, colour word, polarity),
 * generated from the ONE colour vocabulary the target grammar already reads
 * (`COLOR_WORDS`, CR 105.1), so the two grammars cannot disagree about what
 * "blue" is. The row set is still an exact table — the span must BE a key — so
 * a neighbour the rows do not spell ("a multicolored spell", "a black spell
 * from your hand", "a blue spell or an Island you control enters") stays
 * `unparsed`. "Nonred" excludes the colour (CR 105.2): a colourless spell
 * (CR 105.2c) is a nonred spell, which is why the negative is `excludeColors`
 * and never "any of the other four".
 */
function colourSpellCastHeads(): [string, TriggerHeadIR][] {
    const casters = [
        ["you cast", "you"],
        ["an opponent casts", "opponent"],
        ["a player casts", "any"],
    ] as const;
    const rows: [string, TriggerHeadIR][] = [];
    for (const [phrase, scope] of casters)
        for (const [word, color] of COLOR_WORDS) {
            rows.push([
                `whenever ${phrase} a ${word} spell`,
                { kind: "spell-cast", scope, filter: { colors: [color] } },
            ]);
            rows.push([
                `whenever ${phrase} a non${word} spell`,
                {
                    kind: "spell-cast",
                    scope,
                    filter: { excludeColors: [color] },
                },
            ]);
        }
    return rows;
}

/**
 * CR 603.2 + 205.2a — "when[ever] <caster> casts a <type> spell": one row per
 * (opener, caster, card type). Exact rows over the three type words the corpus
 * prints on a cast head (CR 205.2a: creature, enchantment, instant); a
 * neighbour the rows do not spell ("an artifact spell", "a creature spell with
 * flying") stays `unparsed`. The type narrows the SAME `spell-cast` head the
 * colour rows narrow (`SpellFilter.types`), so the event, the scope and the
 * lowering are shared.
 */
function typeSpellCastHeads(): [string, TriggerHeadIR][] {
    const casters = [
        ["you cast", "you"],
        ["an opponent casts", "opponent"],
        ["a player casts", "any"],
    ] as const;
    const types: readonly (readonly [string, readonly CardType[]])[] = [
        ["a creature spell", ["Creature"]],
        ["an enchantment spell", ["Enchantment"]],
        ["an instant spell", ["Instant"]],
        // `SpellFilter.types` is any-of (`matchesSpellFilter`), so "or" is the
        // filter's own semantics, as the colour list below it.
        ["an instant or sorcery spell", ["Instant", "Sorcery"]],
    ];
    const rows: [string, TriggerHeadIR][] = [];
    for (const opener of ["when", "whenever"])
        for (const [phrase, scope] of casters)
            for (const [noun, wanted] of types)
                rows.push([
                    `${opener} ${phrase} ${noun}`,
                    {
                        kind: "spell-cast",
                        scope,
                        filter: { types: [...wanted] },
                    },
                ]);
    return rows;
}

/**
 * Heads whose subject is NOT the source. Exact phrases, lowercase.
 *
 * "the end step" is deliberately absent while "your end step" and "each end
 * step" are present: CR 500.1 gives every turn an end step, so the unqualified
 * phrase means EACH player's — and reading it as the controller's would make a
 * symmetric ability one-sided, which is the shape of bug that survives a whole
 * playtest. It is spelled out as `each` below rather than left to a default.
 */
export const OTHER_HEADS: ReadonlyMap<string, TriggerHeadIR> = new Map<
    string,
    TriggerHeadIR
>([
    // CR 603.6a — entering permanents, by controller relation.
    [
        "whenever another creature enters",
        { kind: "enters", scope: "any-other", creaturesOnly: true },
    ],
    [
        "whenever another creature you control enters",
        { kind: "enters", scope: "another-yours", creaturesOnly: true },
    ],
    // CR 603.6a + CR 111.1 — the same head narrowed to a NONTOKEN creature:
    // a token entering does not fire it.
    [
        "whenever another nontoken creature you control enters",
        {
            kind: "enters",
            scope: "another-yours",
            creaturesOnly: true,
            nontoken: true,
        },
    ],
    [
        "whenever a creature enters",
        { kind: "enters", scope: "any", creaturesOnly: true },
    ],
    [
        "whenever a creature you control enters",
        { kind: "enters", scope: "yours", creaturesOnly: true },
    ],
    [
        "whenever a creature an opponent controls enters",
        { kind: "enters", scope: "opponents", creaturesOnly: true },
    ],
    // CR 603.6a + CR 205.3i — an entering permanent of yours narrowed by a
    // land subtype. The one subtype the corpus prints on this head; another
    // land type, "a land you control" or "an opponent controls" is a
    // neighbour that earns its own row and fixture.
    [
        "whenever a forest you control enters",
        {
            kind: "enters",
            scope: "yours",
            creaturesOnly: false,
            subtypes: ["Forest"],
        },
    ],
    // CR 603.6a + CR 205.2a — a land entering, whoever controls it. "A land
    // you control" and "an opponent controls" are neighbours that earn their
    // own row and fixture.
    [
        "whenever a land enters",
        {
            kind: "enters",
            scope: "any",
            creaturesOnly: false,
            permanentType: "Land",
        },
    ],
    // CR 603.6 — a creature dying. The event is `CREATURE_DIED`, so the type
    // narrowing is the EVENT's, not a filter's — a "creaturesOnly" flag here
    // would be a second, redundant authority on the same fact.
    // CR 508.3a — an attack declaration, read per attacking creature. Only the
    // two scopes the corpus prints: "a creature you control attacks" and the
    // symmetric "a creature attacks or blocks". Every neighbouring phrase
    // ("attacks a player", "attacks or enters attacking", "attacks this turn")
    // narrows the condition further and stays refused under its own gap key —
    // a head that swallowed the narrowing would fire on attacks the card does
    // not mean.
    [
        "whenever a creature you control attacks",
        { kind: "attacks", scope: "yours" },
    ],
    // CR 508.3d — "whenever [a player] attacks" triggers if one or more
    // creatures that player controls are declared as attackers: ONE firing
    // for the declaration, naming no attacker. "with one or more creatures"
    // spells the same condition out. "you attack a player", "with one or
    // more <subtype>" and "with two or more creatures" narrow it and stay
    // refused under their own keys.
    [
        "whenever you attack",
        { kind: "attacks", scope: "yours", oneOrMore: true },
    ],
    // CR 709.5h — a door of the Room printing the ability was given its
    // unlocked designation: the entry with a cast door, the unlock special
    // action or an unlock effect alike.
    ["when you unlock this door", { kind: "door-unlocked" }],
    [
        "whenever you attack with one or more creatures",
        { kind: "attacks", scope: "yours", oneOrMore: true },
    ],
    // CR 510.2 + CR 120.3 — combat damage to a player, dealt by any creature
    // the controller controls: one event per creature dealing it, so the
    // ability fires once for each and names that creature ("it", "that
    // creature") and the player dealt the damage ("that player"). "a creature
    // you control deals combat damage to a player or planeswalker", "to an
    // opponent" and "one or more creatures you control deal" are neighbours
    // that earn their own row and fixture.
    [
        "whenever a creature you control deals combat damage to a player",
        {
            kind: "damage-dealt",
            source: "creature-yours",
            recipient: "player",
            combat: true,
        },
    ],
    // CR 603.6a + CR 603.2c + CR 111.1 — tokens of yours entering, any
    // number at once: one event that puts several onto the battlefield
    // triggers the ability once. "one or more tokens enter" (any controller),
    // "one or more creature tokens" and "another token" are neighbours that
    // earn their own row and fixture.
    [
        "whenever one or more tokens you control enter",
        {
            kind: "enters",
            scope: "yours",
            creaturesOnly: false,
            token: true,
            oneOrMore: true,
        },
    ],
    // CR 509.1h + CR 508.3f + CR 603.2c — an opponent's creatures attacking the
    // controller, any number of them unblocked: the block declaration triggers
    // the ability once, naming no creature. "attack" without "you" (a
    // planeswalker's attacker too), the singular "a creature … attacks you and
    // isn't blocked" and a narrowed subject are neighbours no card prints.
    [
        "whenever one or more creatures an opponent controls attack you and aren't blocked",
        {
            kind: "attacks-unblocked",
            scope: "opponents",
            attacking: "player",
            oneOrMore: true,
        },
    ],
    // CR 509.1h + CR 508.3f — "a creature you control attacks and isn't
    // blocked": one firing per unblocked attacker the controller controls.
    // Printed behind "Until end of turn," on a spell (Gaze of Pain).
    [
        "whenever a creature you control attacks and isn't blocked",
        { kind: "attacks-unblocked", scope: "yours" },
    ],
    // CR 122.6 + CR 603.2 — counters the controller puts on one of their
    // creatures. The one counter kind the corpus prints on this head; "one or
    // more counters" (any kind), "are put on" (any placer) and "a permanent
    // you control" are neighbours that earn their own row and fixture.
    [
        "whenever you put one or more +1/+1 counters on a creature you control",
        { kind: "counters-put", scope: "yours", counterType: "+1/+1" },
    ],
    // CR 122.1 + CR 508.3a — the same per-creature head narrowed to an
    // attacker carrying a +1/+1 counter. The one counter kind the corpus
    // prints here; another kind, "another creature …" or "one or more
    // creatures … attack" earns its own row and fixture.
    [
        "whenever a creature you control with a +1/+1 counter on it attacks",
        { kind: "attacks", scope: "yours", withCounter: "+1/+1" },
    ],
    // CR 509.3a — the blocking half is symmetric too ("a creature", not "a
    // creature you control"): Powerstone Minefield hits either player's.
    [
        "whenever a creature attacks or blocks",
        { kind: "attacks-or-blocks", scope: "any" },
    ],
    // CR 603.6c + 400.7e — a card reaching a graveyard from ANYWHERE. Exact
    // rows over the two forms the corpus prints; "a creature card", "from the
    // battlefield" and the other owners are separate heads that earn their own
    // row and fixture.
    [
        "whenever another card is put into a graveyard from anywhere",
        { kind: "graveyard-entry", graveyard: "any", excludeSelf: true },
    ],
    [
        "whenever a black card is put into an opponent's graveyard from anywhere",
        { kind: "graveyard-entry", graveyard: "opponents", colors: ["B"] },
    ],
    // CR 603.6c + 404.1 + 603.2 — Sacred Ground's one printed phrase: a LAND
    // put into YOUR graveyard from the battlefield by an opponent's spell or
    // ability (a state-based action or a cost is no such cause).
    [
        "whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield",
        {
            kind: "left-to-graveyard",
            scope: "any",
            permanentType: "Land",
            ownedBy: "you",
            causedBy: "opponent",
        },
    ],
    // CR 603.6c + CR 603.10a — a creature of yours moving from the
    // battlefield to ANY zone (issue #11428, The Ozolith).
    [
        "whenever a creature you control leaves the battlefield",
        { kind: "leaves", scope: "yours", filter: { types: ["Creature"] } },
    ],
    // CR 603.6c + CR 603.10a — the token this permanent created, moving from
    // the battlefield to ANY zone. "that token" is a delayed trigger's
    // antecedent (CR 603.7) and stays unread here.
    [
        "when the token leaves the battlefield",
        { kind: "leaves", scope: "linked-token" },
    ],
    // CR 701.8a + CR 603.2 — Karmic Justice's one printed phrase: a
    // noncreature permanent of yours destroyed by an opponent's spell or
    // ability (a state-based action is no such cause, CR 704.5g). "a creature
    // you control", "another noncreature permanent" and a spell or ability of
    // any other controller are neighbours that earn their own row and fixture.
    [
        "whenever a spell or ability an opponent controls destroys a noncreature permanent you control",
        {
            kind: "leaves",
            scope: "yours",
            excludeTypes: ["Creature"],
            destroyedBy: "opponent",
        },
    ],
    ["whenever a creature dies", { kind: "dies", scope: "any" }],
    ["whenever another creature dies", { kind: "dies", scope: "any-other" }],
    ["whenever a creature you control dies", { kind: "dies", scope: "yours" }],
    [
        "whenever another creature you control dies",
        { kind: "dies", scope: "another-yours" },
    ],
    [
        "whenever a creature an opponent controls dies",
        { kind: "dies", scope: "opponents" },
    ],
    // CR 603.2 + CR 120.1 — the death's damage record this turn names the
    // source. "A creature" is any creature, the source included: a death
    // trigger looks back (CR 603.10a).
    [
        "whenever a creature dealt damage by this creature this turn dies",
        { kind: "dies", scope: "any", damagedBySourceThisTurn: true },
    ],
    // CR 303.4b / 603.10a — the Aura's host dying. A leaves-the-battlefield
    // trigger looks back in time, so the Aura (put into the graveyard by the
    // SBA only afterwards, CR 704.5m) still sees what it enchanted.
    ["when enchanted creature dies", { kind: "dies", scope: "host" }],
    // CR 701.26a + CR 303.4b — the Aura's host becoming tapped, by any means.
    [
        "whenever enchanted creature becomes tapped",
        { kind: "becomes-tapped", scope: "host" },
    ],
    // CR 603.2 + CR 303.4b — the Aura's host becoming the target of a spell
    // or ability. The corpus prints "when", and only "when", for it.
    [
        "when enchanted creature becomes the target of a spell or ability",
        { kind: "becomes-target", scope: "host" },
    ],
    // CR 603.2 + CR 109.4 — any creature the source's controller controls
    // becoming the target of a spell or ability an opponent controls.
    [
        "whenever a creature you control becomes the target of a spell or ability an opponent controls",
        { kind: "becomes-target", scope: "yours", by: "opponent" },
    ],
    // CR 115.1 + CR 109.5 — the source's controller, a player target, or any
    // permanent they control becoming that target: one firing per target the
    // spell or ability names (CR 603.2c).
    [
        "whenever you or a permanent you control becomes the target of a spell or ability an opponent controls",
        { kind: "becomes-target", scope: "you-or-yours", by: "opponent" },
    ],
    // CR 120.3 / 303.4b — the Aura host dealing or being dealt damage. Only the
    // forms the corpus prints: "…deals damage to an opponent" on an Aura is a
    // different recipient scope and earns its own row when a card needs it.
    [
        "whenever enchanted creature deals damage",
        { kind: "damage-dealt", source: "host", recipient: "any" },
    ],
    [
        "whenever enchanted creature is dealt damage",
        { kind: "damage-taken", scope: "host" },
    ],
    // CR 508.3a + CR 509.3a + CR 303.4b — the Aura host declared as an
    // attacker or as a blocker, one line; "it" names that host.
    [
        "whenever enchanted creature attacks or blocks",
        { kind: "attacks-or-blocks", scope: "host" },
    ],
    // CR 603.1 — the "when" opener reads the same events as "whenever".
    [
        "when enchanted creature attacks or blocks",
        { kind: "attacks-or-blocks", scope: "host" },
    ],
    // CR 603.6a — step boundaries (CR 500.1).
    [
        "at the beginning of your upkeep",
        { kind: "phase", phase: "UPKEEP", scope: "your" },
    ],
    [
        "at the beginning of each upkeep",
        { kind: "phase", phase: "UPKEEP", scope: "each" },
    ],
    [
        "at the beginning of each player's upkeep",
        { kind: "phase", phase: "UPKEEP", scope: "each", namesPlayer: true },
    ],
    // CR 603.2b — the upkeep of each player other than the controller; the
    // head names that player ("that player"), as an opponent.
    [
        "at the beginning of each opponent's upkeep",
        {
            kind: "phase",
            phase: "UPKEEP",
            scope: "opponents",
            namesPlayer: true,
        },
    ],
    // CR 614.12 + CR 603.2b — the player the source chose as it entered ("As
    // this artifact enters, choose an opponent"): the head fires on THAT
    // player's upkeep and names them, so "that player" has its antecedent.
    [
        "at the beginning of the chosen player's upkeep",
        {
            kind: "phase",
            phase: "UPKEEP",
            scope: "chosen-player",
            namesPlayer: true,
        },
    ],
    [
        "at the beginning of your draw step",
        { kind: "phase", phase: "DRAW", scope: "your" },
    ],
    [
        "at the beginning of your end step",
        { kind: "phase", phase: "END_STEP", scope: "your" },
    ],
    [
        "at the beginning of each end step",
        { kind: "phase", phase: "END_STEP", scope: "each" },
    ],
    // CR 513.1 + CR 603.2b — the same events as "each end step", but the
    // head NAMES the player whose end step it is: "that player".
    [
        "at the beginning of each player's end step",
        { kind: "phase", phase: "END_STEP", scope: "each", namesPlayer: true },
    ],
    // CR 500.1 — every turn has an end step, and the unqualified phrase names
    // each player's (see the header note above): the same event as "each end
    // step", so the same descriptor.
    [
        "at the beginning of the end step",
        { kind: "phase", phase: "END_STEP", scope: "each" },
    ],
    // CR 303.4b + CR 603.2b — an Aura's upkeep trigger fires on the upkeep of
    // the player controlling the enchanted creature, who is "that player".
    [
        "at the beginning of the upkeep of enchanted creature's controller",
        {
            kind: "phase",
            phase: "UPKEEP",
            scope: "host-controller",
            namesPlayer: true,
        },
    ],
    // CR 702.5d + CR 603.2b — the step of the player an Aura with enchant
    // player is attached to; the head names that player ("that player").
    // "Enchanted opponent" is the same player: the Aura's "Enchant opponent"
    // already guarantees the word.
    [
        "at the beginning of enchanted player's upkeep",
        {
            kind: "phase",
            phase: "UPKEEP",
            scope: "enchanted-player",
            namesPlayer: true,
        },
    ],
    [
        "at the beginning of enchanted player's draw step",
        {
            kind: "phase",
            phase: "DRAW",
            scope: "enchanted-player",
            namesPlayer: true,
        },
    ],
    [
        "at the beginning of enchanted player's end step",
        {
            kind: "phase",
            phase: "END_STEP",
            scope: "enchanted-player",
            namesPlayer: true,
        },
    ],
    [
        "at the beginning of enchanted opponent's end step",
        {
            kind: "phase",
            phase: "END_STEP",
            scope: "enchanted-player",
            namesPlayer: true,
        },
    ],
    [
        "at the beginning of combat on enchanted opponent's turn",
        {
            kind: "phase",
            phase: "BEGINNING_OF_COMBAT",
            scope: "enchanted-player",
            namesPlayer: true,
        },
    ],
    // CR 505.1 — the first main phase is the precombat main phase.
    [
        "at the beginning of each player's first main phase",
        {
            kind: "phase",
            phase: "PRECOMBAT_MAIN",
            scope: "each",
            namesPlayer: true,
        },
    ],
    // CR 505.1 + CR 505.1a — a turn has a precombat and a postcombat main
    // phase; "each of your main phases" is ONE ability firing at the
    // beginning of both (CR 603.2), not two.
    [
        "at the beginning of each of your main phases",
        {
            kind: "phase",
            phase: "PRECOMBAT_MAIN",
            phases: ["PRECOMBAT_MAIN", "POSTCOMBAT_MAIN"],
            scope: "your",
        },
    ],
    // CR 511.2 — "at end of combat" triggers as the end of combat step
    // begins, in every combat of every player's turn.
    [
        "at end of combat",
        { kind: "phase", phase: "END_OF_COMBAT", scope: "each" },
    ],
    [
        "at the beginning of combat on your turn",
        { kind: "phase", phase: "BEGINNING_OF_COMBAT", scope: "your" },
    ],
    // CR 603.2b — the combat of a player other than the
    // controller; the head names that player ("that player", "that opponent").
    [
        "at the beginning of combat on each opponent's turn",
        {
            kind: "phase",
            phase: "BEGINNING_OF_COMBAT",
            scope: "opponents",
            namesPlayer: true,
        },
    ],
    // CR 603.2 — casting.
    ["whenever you cast a spell", { kind: "spell-cast", scope: "you" }],
    // CR 601.2i — the caster's own tally of spells this turn.
    [
        "whenever you cast your second spell each turn",
        { kind: "spell-cast", scope: "you", nthSpellThisTurn: 2 },
    ],
    [
        "whenever an opponent casts a spell",
        { kind: "spell-cast", scope: "opponent" },
    ],
    // CR 601.2i — the same tally, kept by whichever player casts: each
    // caster's own second spell fires it.
    [
        "whenever a player casts their second spell each turn",
        { kind: "spell-cast", scope: "any", nthSpellThisTurn: 2 },
    ],
    [
        "whenever an opponent casts their second spell each turn",
        { kind: "spell-cast", scope: "opponent", nthSpellThisTurn: 2 },
    ],
    // CR 601.2i + CR 205.2b — "their first noncreature spell each turn": the
    // ordinal counts the caster's spells WITHOUT the creature type, so the
    // head's Nth gate is scoped by its own `excludeTypes` filter.
    [
        "whenever an opponent casts their first noncreature spell each turn",
        {
            kind: "spell-cast",
            scope: "opponent",
            filter: { excludeTypes: ["Creature"] },
            nthSpellThisTurn: 1,
        },
    ],
    ["whenever a player casts a spell", { kind: "spell-cast", scope: "any" }],
    // The "when" opener reads the same event as "whenever" (CR 603.1): only
    // the plain "a player casts a spell" is printed with it.
    ["when a player casts a spell", { kind: "spell-cast", scope: "any" }],
    ...colourSpellCastHeads(),
    // CR 105.2 — a colour LIST: any-of, which is `SpellFilter.colors`' own
    // semantics (`matchesSpellFilter` — "some wanted colour is on the spell").
    [
        "whenever you cast a spell that's white, blue, black, or red",
        {
            kind: "spell-cast",
            scope: "you",
            filter: { colors: ["W", "U", "B", "R"] },
        },
    ],
    // CR 105.2b — "a multicolored spell" names no colour: two or more of the
    // five, a COUNT bound (`SpellFilter.colorCountAtLeast`), never an OR over
    // the colours (that reading admits every monocolored spell). Colourless
    // fails it (CR 105.2c). Only "you" and "an opponent" are printed with it.
    [
        "whenever you cast a multicolored spell",
        { kind: "spell-cast", scope: "you", filter: { colorCountAtLeast: 2 } },
    ],
    [
        "whenever an opponent casts a multicolored spell",
        {
            kind: "spell-cast",
            scope: "opponent",
            filter: { colorCountAtLeast: 2 },
        },
    ],
    ...typeSpellCastHeads(),
    // CR 603.2 + 205.2a — "a noncreature spell" is a spell without the
    // creature card type: the negative of the type rows above, the same
    // `SpellFilter.excludeTypes` a hand-written "noncreature" cast trigger
    // declares. Only the "you" caster is printed on a cast head with it.
    [
        "whenever you cast a noncreature spell",
        {
            kind: "spell-cast",
            scope: "you",
            filter: { excludeTypes: ["Creature"] },
        },
    ],
    // CR 603.2 + CR 113.6k — the spell being cast is the source itself; the
    // condition cannot trigger from the battlefield, so it functions from the
    // stack.
    ["when you cast this spell", { kind: "spell-cast", scope: "self" }],
    // CR 505.1 + CR 505.1a — the first main phase is the precombat main
    // phase, and a turn has only one.
    [
        "at the beginning of your first main phase",
        { kind: "phase", phase: "PRECOMBAT_MAIN", scope: "your" },
    ],
    // CR 505.1 + CR 505.1b — "second main phase" counts the main phases of
    // the current turn, and the second is the postcombat main phase. Every
    // main phase after the first is postcombat (CR 505.1a), so a third one
    // would read POSTCOMBAT_MAIN too — but this engine adds combat phases
    // only, never a main phase (`ExtraPhase` is `{ kind: "combat" }`), so a
    // turn has exactly one postcombat main phase and it is the second.
    [
        "at the beginning of your second main phase",
        { kind: "phase", phase: "POSTCOMBAT_MAIN", scope: "your" },
    ],
    // CR 701.21a — only a permanent's controller can sacrifice it, so "you
    // sacrifice" is a land YOU control moved to its owner's graveyard by a
    // sacrifice.
    [
        "whenever you sacrifice a land",
        { kind: "sacrificed", scope: "yours", permanentType: "Land" },
    ],
    // CR 701.21a — the same head over artifacts.
    [
        "whenever you sacrifice an artifact",
        { kind: "sacrificed", scope: "yours", permanentType: "Artifact" },
    ],
    // CR 701.21a + CR 111.1 — the same head over tokens: a token sacrificed
    // still leaves the battlefield (CR 111.7 ceases it only afterwards).
    [
        "whenever you sacrifice a token",
        { kind: "sacrificed", scope: "yours", token: true },
    ],
    // CR 701.21a + CR 603.10a — the same head over every permanent type: any
    // sacrifice the controller makes, the source's own included (it looks
    // back in time, so the source leaving with the others still sees them).
    [
        "whenever you sacrifice a permanent",
        { kind: "sacrificed", scope: "yours" },
    ],
    // CR 701.43a — only a permanent's controller chooses to exert it, so
    // "you exert" is a creature YOU control exerted, by either payment site
    // (the attack cost, CR 701.43d, or an activation cost, CR 602.1a). A land
    // exerted (Arena of Glory) is no creature.
    [
        "whenever you exert a creature",
        { kind: "exerted", scope: "yours", filter: { types: ["Creature"] } },
    ],
    // CR 701.23a — the act of searching triggers it, found or not; "their
    // library" is the searcher's own.
    [
        "whenever an opponent searches their library",
        { kind: "library-searched", scope: "opponents" },
    ],
    // CR 504.1 — "the first one they draw in each of their draw steps" is the
    // draw step's turn-based draw; every other draw of an opponent's counts.
    [
        "whenever an opponent draws a card except the first one they draw in each of their draw steps",
        { kind: "card-drawn", scope: "opponents", exceptTurnBasedDraw: true },
    ],
    // CR 702.174c — a gift-paid instant or sorcery of yours, or a gift
    // trigger of a permanent you control, resolving.
    ["whenever you give a gift", { kind: "gift-given", scope: "you" }],
    // CR 702.33d — a spell's controller declared the intention to pay a
    // kicker cost: "kicks" is that declaration, once per kicker paid.
    ["whenever you kick a spell", { kind: "spell-kicked", scope: "you" }],
    [
        "whenever an opponent kicks a spell",
        { kind: "spell-kicked", scope: "opponents" },
    ],
    ["whenever a player kicks a spell", { kind: "spell-kicked", scope: "any" }],
    // CR 701.61a — the controller performed either half of forage.
    ["whenever you forage", { kind: "foraged", scope: "you" }],
    // CR 700.13 — the controller cast a spell, activated an ability or put a
    // triggered ability on the stack that targets an opponent, something an
    // opponent controls, or a card in an opponent's graveyard.
    ["whenever you commit a crime", { kind: "crime-committed", scope: "you" }],
    // CR 606.2 + CR 606.3 — any loyalty ability the controller activates, of
    // any permanent of theirs; "of a Chandra planeswalker" / "of enchanted
    // planeswalker" narrow the source and are other heads.
    [
        "whenever you activate a loyalty ability",
        { kind: "loyalty-ability-activated", scope: "you" },
    ],
    // CR 119.9 — "whenever [a player] gains life": "you" is the ability's
    // controller, "an opponent" any other player (CR 102.2), "a player"
    // either.
    ["whenever you gain life", { kind: "life-gained", scope: "your" }],
    [
        "whenever an opponent gains life",
        { kind: "life-gained", scope: "opponents" },
    ],
    ["whenever a player gains life", { kind: "life-gained", scope: "each" }],
    // CR 119.3 + CR 603.2 — either change of the controller's life total,
    // only while it is the controller's turn.
    [
        "whenever you gain or lose life during your turn",
        { kind: "life-gained-or-lost", scope: "your", duringYourTurn: true },
    ],
    // CR 406.2 + CR 603.2 — cards of any owner put into exile in one
    // occurrence, only while it is the controller's turn. "graveyards and/or
    // the battlefield" names the zones they left; no zone named is every zone
    // the engine's event reports.
    [
        "whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn",
        {
            kind: "cards-exiled",
            scope: "any",
            fromZones: ["graveyard", "battlefield"],
            duringYourTurn: true,
        },
    ],
    [
        "whenever one or more cards are put into exile during your turn",
        {
            kind: "cards-exiled",
            scope: "any",
            fromZones: ["library", "graveyard", "battlefield", "hand", "stack"],
            duringYourTurn: true,
        },
    ],
]);

/** Self-subject heads: `<opener> <self phrase> <tail>` (CR 109.2). */
export const SELF_HEADS: readonly {
    readonly opener: string;
    readonly tail: string;
    readonly ir: TriggerHeadIR;
}[] = [
    {
        opener: "when ",
        tail: " enters",
        ir: { kind: "enters", scope: "self", creaturesOnly: false },
    },
    // CR 603.6a + CR 110.5b — "when this land enters untapped": the same
    // self-entry, narrowed to an entry no effect tapped.
    {
        opener: "when ",
        tail: " enters untapped",
        ir: {
            kind: "enters",
            scope: "self",
            creaturesOnly: false,
            untapped: true,
        },
    },
    { opener: "when ", tail: " dies", ir: { kind: "dies", scope: "self" } },
    {
        opener: "when ",
        tail: " leaves the battlefield",
        ir: { kind: "leaves", scope: "self" },
    },
    // CR 603.2 + 603.6a + 603.6c — the source's own entry OR its own
    // departure, one line.
    {
        opener: "when ",
        tail: " enters or leaves the battlefield",
        ir: { kind: "enters-or-leaves" },
    },
    // CR 603.6c — a battlefield exit that ends in a graveyard, any permanent.
    {
        opener: "when ",
        tail: " is put into a graveyard from the battlefield",
        ir: { kind: "left-to-graveyard", scope: "self" },
    },
    // CR 603.6c / 113.6k — the card's own trip from your library to your
    // graveyard (the mill).
    {
        opener: "when ",
        tail: " is put into your graveyard from your library",
        ir: { kind: "library-to-graveyard" },
    },
    // CR 603.6c / 113.6k — the same card's trip from any zone. "your
    // graveyard" and "from anywhere other than the battlefield" are
    // neighbours with no fixture here and stay refused.
    {
        opener: "when ",
        tail: " is put into a graveyard from anywhere",
        ir: { kind: "graveyard-entry", scope: "self" },
    },
    {
        opener: "whenever ",
        tail: " attacks",
        ir: { kind: "attacks", scope: "self" },
    },
    // CR 603.1 — the "when" opener reads the same event as "whenever".
    {
        opener: "when ",
        tail: " attacks",
        ir: { kind: "attacks", scope: "self" },
    },
    // CR 702.171b — the Mount's "attacks while saddled": the source's own
    // attack, triggering only while it carries the saddled designation.
    {
        opener: "whenever ",
        tail: " attacks while saddled",
        ir: { kind: "attacks", scope: "self", whileSaddled: true },
    },
    // CR 508.3a + CR 603.2 + CR 111.1 — the source's own attack, triggering
    // only while its controller controls a token as it is declared. "while
    // you control a creature token", "another token" and the other self
    // events are neighbours with no fixture here and stay refused.
    {
        opener: "whenever ",
        tail: " attacks while you control a token",
        ir: {
            kind: "attacks",
            scope: "self",
            whileYouControl: { isToken: true },
        },
    },
    // CR 506.5 — the source is the only creature declared as an attacker.
    {
        opener: "whenever ",
        tail: " attacks alone",
        ir: { kind: "attacks", scope: "self", alone: true },
    },
    // CR 508.3a + CR 509.3a — the source's own attack OR its own block, one
    // line.
    {
        opener: "whenever ",
        tail: " attacks or blocks",
        ir: { kind: "attacks-or-blocks", scope: "self" },
    },
    // CR 509.3c — the source becoming a blocked creature, by any number of
    // blockers.
    {
        opener: "whenever ",
        tail: " becomes blocked",
        ir: { kind: "becomes-blocked", scope: "self" },
    },
    // CR 509.3d — the source becoming blocked, once for each creature that
    // blocks it.
    {
        opener: "whenever ",
        tail: " becomes blocked by a creature",
        ir: { kind: "becomes-blocked", scope: "self", perPair: true },
    },
    // CR 509.3a + CR 509.3c — the source's own block OR its becoming blocked,
    // one line (CR 603.2).
    {
        opener: "whenever ",
        tail: " blocks or becomes blocked",
        ir: { kind: "blocks-or-becomes-blocked", scope: "self" },
    },
    // CR 509.3b + CR 509.3d — the same, once for each creature on the other
    // side of the block.
    {
        opener: "whenever ",
        tail: " blocks or becomes blocked by a creature",
        ir: {
            kind: "blocks-or-becomes-blocked",
            scope: "self",
            perPair: true,
        },
    },
    // CR 603.2 — the source's own entry OR its own attack, one line.
    {
        opener: "whenever ",
        tail: " enters or attacks",
        ir: { kind: "enters-or-attacks" },
    },
    // CR 603.2 + CR 603.6a + CR 603.2b — the source's own entry AND its
    // controller's every upkeep, one line. The corpus prints only "your".
    {
        opener: "when ",
        tail: " enters and at the beginning of your upkeep",
        ir: { kind: "enters-or-upkeep" },
    },
    // CR 603.2 + CR 603.6a + CR 701.21a — the source's own entry AND its own
    // sacrifice, one line. "When you sacrifice it" names the source, which
    // only its controller can sacrifice.
    {
        opener: "when ",
        tail: " enters and when you sacrifice it",
        ir: { kind: "enters-or-sacrificed" },
    },
    // CR 509.3a — the source's own declaration as a blocker, once each
    // combat. CR 603.1 — "when" and "whenever" read the same event.
    {
        opener: "when ",
        tail: " blocks",
        ir: { kind: "blocks", scope: "self" },
    },
    {
        opener: "whenever ",
        tail: " blocks",
        ir: { kind: "blocks", scope: "self" },
    },
    // CR 509.3b — "blocks a creature": once for each attacker the source
    // blocks.
    {
        opener: "when ",
        tail: " blocks a creature",
        ir: { kind: "blocks", scope: "self", perPair: true },
    },
    {
        opener: "whenever ",
        tail: " blocks a creature",
        ir: { kind: "blocks", scope: "self", perPair: true },
    },
    {
        opener: "whenever ",
        tail: " deals combat damage to a player",
        ir: { kind: "combat-damage-to-player" },
    },
    // CR 120.3 — damage of any kind, to the recipient the tail names.
    {
        opener: "whenever ",
        tail: " deals damage",
        ir: { kind: "damage-dealt", source: "self", recipient: "any" },
    },
    {
        opener: "whenever ",
        tail: " deals damage to an opponent",
        ir: { kind: "damage-dealt", source: "self", recipient: "opponent" },
    },
    {
        opener: "whenever ",
        tail: " deals damage to a creature",
        ir: { kind: "damage-dealt", source: "self", recipient: "creature" },
    },
    // CR 510.2 + CR 120.3 — the combat damage alone, to a creature.
    {
        opener: "whenever ",
        tail: " deals combat damage to a creature",
        ir: {
            kind: "damage-dealt",
            source: "self",
            recipient: "creature",
            combat: true,
        },
    },
    // CR 120.3 + CR 102.1 — damage of any kind to a PLAYER (either one: "a
    // player" is symmetric, unlike "an opponent").
    {
        opener: "whenever ",
        tail: " deals damage to a player",
        ir: { kind: "damage-dealt", source: "self", recipient: "player" },
    },
    // CR 120.3 — the source as the receiver; "that much" is the amount dealt.
    {
        opener: "whenever ",
        tail: " is dealt damage",
        ir: { kind: "damage-taken", scope: "self" },
    },
    // CR 509.1h — the block graph is final and this attacker has no blocker.
    {
        opener: "whenever ",
        tail: " attacks and isn't blocked",
        ir: { kind: "attacks-unblocked" },
    },
    // CR 708.8 — the source itself turned face up on the battlefield.
    {
        opener: "when ",
        tail: " is turned face up",
        ir: { kind: "turned-face-up" },
    },
    // CR 701.37a — the source itself became monstrous.
    {
        opener: "when ",
        tail: " becomes monstrous",
        ir: { kind: "became-monstrous" },
    },
    // CR 701.27f — the source transformed and has the named characteristic
    // right after. `{self}` names the face now up, and only that face carries
    // the ability, so the two openers read the same event (CR 603.1).
    {
        opener: "when ",
        tail: " transforms into {self}",
        ir: { kind: "transforms" },
    },
    {
        opener: "whenever ",
        tail: " transforms into {self}",
        ir: { kind: "transforms" },
    },
    // CR 701.26a — the source itself becoming tapped, by any means.
    {
        opener: "whenever ",
        tail: " becomes tapped",
        ir: { kind: "becomes-tapped", scope: "self" },
    },
    // CR 701.3a — the source itself becoming attached to a creature.
    {
        opener: "whenever ",
        tail: " becomes attached to a creature",
        ir: { kind: "becomes-attached", hostType: "Creature" },
    },
    // CR 603.2 — the source becoming the target of a spell or ability.
    {
        opener: "whenever ",
        tail: " becomes the target of a spell or ability",
        ir: { kind: "becomes-target" },
    },
    // CR 603.2 + CR 109.4 — the source becoming the target of a spell or
    // ability its own controller controls, the first time each turn (the
    // Valiant ability word, CR 207.2c, is dropped by the triggered slot).
    {
        opener: "whenever ",
        tail: " becomes the target of a spell or ability you control for the first time each turn",
        ir: { kind: "becomes-target", by: "you", firstTimeEachTurn: true },
    },
    // CR 702.29c — "when you cycle this card" (the subject is "you cycle X").
    {
        opener: "when you cycle ",
        tail: "",
        ir: { kind: "cycled" },
    },
];

/**
 * CR 201.5 — text naming the object it is on means just that object. A plural
 * name ("Gert and Old Lace", "The Neutrinos") prints the plural verb, nothing
 * more: the same self head, spelled for the name alone, so the
 * key is the literal `{self}` and "this creature attack" (no English) stays
 * unread. One row per phrase the corpus prints, each the IR of its singular row
 * in `SELF_HEADS`; a plural with no singular head ("attack or block", "become
 * untapped") has nothing to be the spelling of and stays refused.
 */
const PLURAL_NAME_HEADS: ReadonlyMap<string, TriggerHeadIR> = new Map<
    string,
    TriggerHeadIR
>([
    [
        "when {self} enter",
        { kind: "enters", scope: "self", creaturesOnly: false },
    ],
    ["when {self} die", { kind: "dies", scope: "self" }],
    ["whenever {self} attack", { kind: "attacks", scope: "self" }],
    ["whenever {self} enter or attack", { kind: "enters-or-attacks" }],
    [
        "whenever {self} deal combat damage to a player",
        { kind: "combat-damage-to-player" },
    ],
    [
        "whenever {self} become tapped",
        { kind: "becomes-tapped", scope: "self" },
    ],
]);

/**
 * The SELF-subject branch, on its own, so the disjointness claim below is
 * testable rather than asserted in prose (review of PR #3024).
 *
 * Returns the head when the span is `<opener><self phrase><tail>`, else null.
 */
export function matchSelfHead(span: string): TriggerHeadIR | null {
    const probe = span.toLowerCase();
    // CR 603.8 — the one self head with a number in its tail, so it is a
    // pattern rather than a table row.
    const power = POWER_REACHED.exec(span);
    if (power !== null && isSelfPhrase(power[1]!))
        return { kind: "power-reached", atLeast: Number(power[2]) };
    const gained = CLASS_LEVEL_GAINED.exec(span);
    if (gained !== null)
        return { kind: "class-level-gained", level: Number(gained[1]) };
    const lastRemoved = LAST_COUNTER_REMOVED.exec(span);
    if (lastRemoved !== null && isSelfPhrase(lastRemoved[2]!)) {
        // CR 113.6b — "this card" is the source off the battlefield, read
        // only where the line names that zone; a permanent's own counters
        // are read on the battlefield, never "while it's exiled".
        const fromExile = lastRemoved[3] !== undefined;
        if ((lastRemoved[2]!.toLowerCase() === "this card") !== fromExile)
            return null;
        return {
            kind: "counter-removed",
            counterType: lastRemoved[1]!.toLowerCase(),
            ...(fromExile ? { fromExile: true } : {}),
        };
    }
    const pluralName = PLURAL_NAME_HEADS.get(probe);
    if (pluralName !== undefined) return pluralName;
    for (const head of SELF_HEADS) {
        if (!probe.startsWith(head.opener)) continue;
        if (!probe.endsWith(head.tail)) continue;
        const subject = span.slice(
            head.opener.length,
            span.length - head.tail.length
        );
        if (!isSelfPhrase(subject)) continue;
        return head.ir;
    }
    return null;
}

/**
 * CR 608.2h — what a sentence-leading "it" names behind this head, or null
 * when the head names no object at all and the pronoun must stay unread.
 *
 * ONE authority for a fact two layers need: the GRAMMAR asks only whether the
 * pronoun has a referent (a head that names none refuses the line rather than
 * pointing it at a guess), and the LOWERING turns the answer into the selector
 * the Effect Script carries. Splitting them would let the two disagree — a
 * line the grammar accepts and the lowering then binds to the wrong object is
 * exactly the silent misread this compiler exists to prevent.
 *
 *  - `"source"` — the head's subject IS the object the ability is printed on
 *    ("Whenever {self} attacks, IT gets …", CR 109.2).
 *  - `"combatant"` — the head fires per attacking or blocking CREATURE and
 *    names that creature (CR 508.3a / 509.3a), which is not the source.
 *  - `"sole-attacker"` — the head fires on a declaration of ONE attacker
 *    ("attacks alone", CR 506.5) and names it, which is not the source.
 *  - `"entering-creature"` — the head fires per creature entering the
 *    battlefield (CR 603.6a) and names it, which is not the source.
 *  - `"damage-source"` — the head fires per creature dealing the damage and
 *    names that creature (CR 510.2), which is not the source either.
 *  - `"tapped-permanent"` — the head fires per permanent becoming tapped
 *    (CR 701.26a) and names it, which is not the source.
 */
export function headPronounReferent(
    head: TriggerHeadIR
):
    | "source"
    | "combatant"
    | "sole-attacker"
    | "host"
    | "damage-source"
    | "entering-creature"
    | "tapped-permanent"
    | null {
    // CR 603.2c — a "one or more" head names a set, never one object.
    if ("oneOrMore" in head && head.oneOrMore === true) return null;
    switch (head.kind) {
        // CR 603.6a — "a creature enters" names the creature that entered, on
        // the heads whose "that creature" is it (`headAntecedents`). A head
        // on any other permanent keeps the pronoun unread.
        case "enters":
            if (head.scope === "self") return "source";
            return head.creaturesOnly ? "entering-creature" : null;
        case "dies":
            return head.scope === "self" ? "source" : null;
        // CR 508.3a / 509.3a — under `self` the creature the firing names is
        // the source.
        case "attacks":
            if (head.scope === "self") return "source";
            // CR 506.5 — the one creature declared as an attacker.
            return head.alone === true ? "sole-attacker" : "combatant";
        case "attacks-or-blocks":
            return head.scope === "self" ? "source" : "combatant";
        // CR 201.5 — both halves name the source itself.
        case "enters-or-attacks":
        case "enters-or-upkeep":
        case "combat-damage-to-player":
            return "source";
        // CR 509.1h — the source's own attack names the source; "a creature
        // you control" names the one unblocked attacker the firing is about
        // (`$event.combatant`, CR 508.3a). The opponents' scope names a set.
        case "attacks-unblocked":
            if (head.scope === undefined) return "source";
            return head.scope === "yours" ? "combatant" : null;
        // CR 509.3 — the creature the head names: the source under `self`,
        // the host under `host`; else the one blocking or blocked creature a
        // per-creature firing names (`$event.combatant`). A per-pair firing
        // names TWO creatures, so behind any subject but the source "it" is
        // a guess between them.
        case "blocks":
        case "becomes-blocked":
        case "blocks-or-becomes-blocked":
            if (head.scope === "self") return "source";
            if (head.perPair === true) return null;
            return head.scope === "host" ? "host" : "combatant";
        // CR 708.8 — the permanent turned face up is the source itself.
        case "turned-face-up":
            return "source";
        // CR 701.37a — the permanent that became monstrous is the source.
        case "became-monstrous":
            return "source";
        // CR 701.27f — the permanent that transformed is the source itself.
        case "transforms":
            return "source";
        // CR 709.5h — the head names the Room, but a door's body says "this
        // Room" for it; an "it" there names something the body introduced.
        case "door-unlocked":
            return null;
        // CR 701.3a — the head names two objects, the attachment (the source)
        // and the creature it became attached to; "it" would be a guess
        // between them, so it stays unread ("that creature" names the host).
        case "becomes-attached":
            return null;
        // CR 303.4b — "enchanted creature" names the Aura's host, not the Aura.
        // CR 608.2h — "deals damage to a creature" names a second creature,
        // nearer than the source, so "it" is a guess between the two.
        // CR 510.2 — "a creature you control deals combat damage": the firing
        // names the creature that dealt it, not the source.
        case "damage-dealt":
            if (head.source === "creature-yours")
                return head.recipient === "player" ? "damage-source" : null;
            return head.source === "self" && head.recipient !== "creature"
                ? "source"
                : null;
        // CR 603.6c — the source has LEFT; "it" would name a new object in
        // whatever zone it went to (CR 400.7), which no selector here reads.
        // An enters-or-leaves firing may be either, so "it" stays unread too.
        // CR 603.2 + CR 608.2h — "it" names one object whichever event
        // fired the line, so only a referent both halves name.
        case "union": {
            const first = headPronounReferent(head.heads[0]);
            return first === headPronounReferent(head.heads[1]) ? first : null;
        }
        case "leaves":
        case "enters-or-leaves":
        case "enters-or-sacrificed":
        case "leaves-without-dying":
            return null;
        // CR 400.7 — the source went to a graveyard and is the object "it"
        // names there; the engine recovers `$source` from that graveyard
        // (`moveZone`). Only the self form: the non-self ones name another card.
        case "left-to-graveyard":
            return head.scope === "self" ? "source" : null;
        // CR 400.7 — the source is the card that moved and sits in the graveyard
        // it reached; `$source` finds it there (`moveZone`).
        case "library-to-graveyard":
            return "source";
        // The self form is that card too; any other names a card the event
        // picks, which is "that card", never "it".
        case "graveyard-entry":
            return head.scope === "self" ? "source" : null;
        // CR 120.3 — `self`: the source is the receiver and is still the
        // object "it" names; `host`: the receiver is the creature the source
        // is attached to (CR 303.4b), not the source. A player receiver is
        // no object.
        case "damage-taken":
            return head.scope === "self"
                ? "source"
                : head.scope === "host"
                  ? "host"
                  : null;
        // CR 701.26a — the tapped permanent: the source itself, the Aura's
        // host (CR 303.4b), or behind a subject ("whenever a creature or land
        // becomes tapped, put a counter on it") the one permanent the firing
        // names.
        case "becomes-tapped":
            return head.scope === "host"
                ? "host"
                : head.scope === "self"
                  ? "source"
                  : "tapped-permanent";
        // CR 701.43a — the exerted permanent: the source itself; behind any
        // other subject a permanent the event picks, which "it" never names.
        case "exerted":
            return head.scope === "self" ? "source" : null;
        // CR 603.2 — the targeted permanent: the source itself, or the
        // Aura's host (CR 303.4b).
        // `yours` names a creature the event picks, which "it" never does;
        // `you-or-yours` may name a player, no object at all.
        case "becomes-target":
            return head.scope === "host"
                ? "host"
                : head.scope === undefined
                  ? "source"
                  : null;
        // "you tap this creature for mana, it …" is the source.
        // Behind any other subject "its controller" is the tapped permanent's
        // (CR 303.4b) and no sentence-leading "it" is printed.
        case "tapped-for-mana":
            return head.scope === "self" ? "source" : null;
        // CR 702.29c — "it" is the cycled card, i.e. the source.
        case "cycled":
            return "source";
        // CR 603.8 — the state belongs to the source itself.
        case "power-reached":
            return "source";
        // CR 717.2a — so does the level.
        case "class-level-gained":
            return "source";
        // CR 122.1 — the counters were removed from the source itself.
        case "counter-removed":
            return "source";
        // CR 119.3 — a life-change head names a player, never an object.
        // CR 603.2c — a cards-exiled head names a set of cards, never one.
        case "phase":
        case "spell-cast":
        case "sacrificed":
        case "library-searched":
        case "card-drawn":
        case "gift-given":
        case "spell-kicked":
        case "card-milled":
        case "cards-exiled":
        case "expend":
        case "foraged":
        case "crime-committed":
        case "loyalty-ability-activated":
        case "counters-put":
        case "life-gained":
        case "life-gained-or-lost":
            return null;
        // CR 603.8 — a state names no object: it counts a player's
        // permanents, none of them singled out.
        case "state":
            return null;
    }
}

/**
 * CR 102.2 — true when the head's own words name ONE player who is an opponent
 * of the ability's controller, so "that player controls" / "that opponent
 * controls" in the body is that opponent's side of the battlefield: the
 * opponent whose step it is, or the one whose spell or ability destroyed the
 * permanent.
 */
export function headNamesOpponent(head: TriggerHeadIR): boolean {
    return (
        (head.kind === "phase" && head.scope === "opponents") ||
        (head.kind === "leaves" && head.destroyedBy === "opponent")
    );
}

/**
 * CR 506.2 — true behind "whenever <the source> deals combat damage to a
 * player": the source is a creature its controller attacks with, so in a
 * two-player game (ADR 0010) the damaged player is that controller's one
 * opponent — the collapse "defending player controls" makes. Every other
 * damage head stays out: noncombat damage can be dealt to either player.
 *
 * Known limit: combat damage REDIRECTED to the attacker's own controller
 * (Captain's Maneuver) still reads as the opponent, because
 * `TargetRequirement.controller` has no value for "the damaged player".
 */
export function headNamesCombatDamagedPlayer(head: TriggerHeadIR): boolean {
    return head.kind === "combat-damage-to-player";
}

/**
 * CR 603.2 — true when the head watches ONE permanent of yours become a
 * target, so "that creature" in "other than that creature" is that permanent.
 */
export function headNamesTargeted(head: TriggerHeadIR): boolean {
    return head.kind === "becomes-target" && head.scope === "yours";
}

/**
 * CR 603.2 — true when the head watches ONE permanent enter or die, the object
 * an unnamed comparison in the body ("with lesser mana value") is made with. A
 * "one or more" head names a set (CR 603.2c), so it stays out.
 */
export function headNamesMovedPermanent(head: TriggerHeadIR): boolean {
    return (
        (head.kind === "dies" || head.kind === "enters") &&
        head.oneOrMore !== true
    );
}

/** CR 700.14 — "whenever you expend N": the numeral is the threshold. Only
 *  "you" is printed; the leading-zero and multi-digit-zero forms are no
 *  printed N and stay refused. */
const YOU_EXPEND = /^whenever you expend ([1-9]\d*)$/;

/**
 * CR 603.2 + 205.2a + 202.3 — "whenever you cast a creature spell with mana
 * value N or greater": the type row narrowed by a mana-value floor on the
 * spell as cast (CR 202.3e — X at its announced value). "a noncreature spell
 * with …", "a spell with …" and the other casters are neighbours with no
 * fixture here and stay refused.
 */
const YOU_CAST_CREATURE_MANA_VALUE_FLOOR =
    /^whenever you cast a creature spell with mana value (\d+) or greater$/;

/**
 * CR 603.2 + 205.3m — "whenever you cast a <creature type> spell": ONE creature
 * subtype narrowing the cast spell (`SpellFilter.subtypes`). A spell subtype
 * ("a Spirit or Arcane spell", "an Adventure spell"), a list and the other
 * casters are neighbours with no fixture here and stay refused.
 */
const YOU_CAST_SUBTYPE_SPELL = /^whenever you cast an? (\S+) spell$/i;

/**
 * CR 603.2 + 205.2a + 205.3m — "whenever you cast a noncreature or <creature
 * type> spell": a union over two filter dimensions, so it is `SpellFilter.any`
 * (a creature spell of the type qualifies, a noncreature spell of any type).
 */
const YOU_CAST_NONCREATURE_OR_SUBTYPE_SPELL =
    /^whenever you cast a noncreature or (\S+) spell$/i;

/**
 * CR 701.21a + 603.2c — "whenever you sacrifice one or more Foods": the
 * subtype-narrowed twin of the sacrifice heads, firing once per event batch.
 */
const YOU_SACRIFICE_ONE_OR_MORE = /^whenever you sacrifice one or more (\S+)$/i;

/** The subtype-narrowed sacrifice and cast heads above, or null when the span is none of
 *  them. A subtype-narrowed SUBJECT ("another Elf you control enters") is the
 *  shared trigger subject's (`triggerSubjectHeads.ts`). */
function matchSubtypeHead(span: string): TriggerHeadIR | null {
    const sacrificed = YOU_SACRIFICE_ONE_OR_MORE.exec(span);
    if (sacrificed !== null) {
        const subtype = singularOfPermanentSubtype(sacrificed[1]!);
        return subtype === null
            ? null
            : {
                  kind: "sacrificed",
                  scope: "yours",
                  subtype,
                  oncePerEventBatch: true,
              };
    }
    const union = YOU_CAST_NONCREATURE_OR_SUBTYPE_SPELL.exec(span);
    if (union !== null)
        return CREATURE_SUBTYPES.has(union[1]!)
            ? {
                  kind: "spell-cast",
                  scope: "you",
                  filter: {
                      any: [
                          { excludeTypes: ["Creature"] },
                          { subtypes: [union[1]!] },
                      ],
                  },
              }
            : null;
    const cast = YOU_CAST_SUBTYPE_SPELL.exec(span);
    if (cast !== null)
        return CREATURE_SUBTYPES.has(cast[1]!)
            ? {
                  kind: "spell-cast",
                  scope: "you",
                  filter: { subtypes: [cast[1]!] },
              }
            : null;
    return null;
}

/**
 * CR 603.2 + CR 109.2b — "when[ever] <caster> casts a <class> spell [with mana
 * value N or greater|less]": the caster read as the exact rows read it, the
 * spell by the shared spell-class reader (`readCastSpellFilter`), so every
 * type, subtype and colour word the class grammar knows narrows the SAME
 * `spell-cast` head the exact rows build. Tried after those rows, so a phrase
 * they spell keeps the descriptor it always compiled to.
 */
const CAST_CLASS_HEAD =
    /^(when|whenever) (you cast|an opponent casts|a player casts) (?:a|an) (.+)$/i;

const CAST_CLASS_SCOPES: ReadonlyMap<string, "you" | "opponent" | "any"> =
    new Map([
        ["you cast", "you"],
        ["an opponent casts", "opponent"],
        ["a player casts", "any"],
    ]);

function matchSpellClassCastHead(span: string): TriggerHeadIR | null {
    const m = CAST_CLASS_HEAD.exec(span);
    if (m === null) return null;
    const scope = CAST_CLASS_SCOPES.get(m[2]!.toLowerCase());
    if (scope === undefined) return null;
    const filter = readCastSpellFilter(m[3]!);
    return filter.ok
        ? { kind: "spell-cast", scope, filter: filter.value }
        : null;
}

/** The subject narrowings a sacrifice head carries: what `PERMANENT_LEFT`
 *  snapshots of the sacrificed permanent (CR 603.10a). */
export interface SacrificedFilterIR {
    readonly types?: readonly SubjectCardType[];
    readonly subtypes?: readonly string[];
    readonly isToken?: boolean;
}

const SACRIFICED_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
    "isToken",
]);

/**
 * CR 701.21a + CR 109.2 — "whenever you sacrifice <subject>": the object of
 * the verb read by the shared trigger subject (`readTriggerSubject`), so
 * "another Eldrazi", "a nontoken creature" or "another permanent" narrow the
 * one sacrifice head. Only a permanent its controller controls can be
 * sacrificed, so a controller word ("an opponent controls") names nothing and
 * is refused; "another" excludes the source. A narrowing the departure event
 * does not snapshot (colour, power, a keyword) is refused, never dropped.
 * Tried after the exact rows, which keep their descriptors.
 */
const YOU_SACRIFICE_SUBJECT = /^whenever you sacrifice ((?:a|an|another) .+)$/i;

function matchSacrificeSubjectHead(span: string): TriggerHeadIR | null {
    const m = YOU_SACRIFICE_SUBJECT.exec(span);
    if (m === null) return null;
    const subject = readTriggerSubject(m[1]!);
    if (subject === null) return null;
    const scope =
        subject.scope === "any"
            ? "yours"
            : subject.scope === "any-other"
              ? "another-yours"
              : null;
    if (scope === null) return null;
    if (!Object.keys(subject.filter).every((k) => SACRIFICED_FIELDS.has(k)))
        return null;
    const { types, subtypes, isToken } = subject.filter;
    const filter: SacrificedFilterIR = {
        ...(types !== undefined ? { types } : {}),
        ...(subtypes !== undefined ? { subtypes } : {}),
        ...(isToken !== undefined ? { isToken } : {}),
    };
    return {
        kind: "sacrificed",
        scope,
        ...(Object.keys(filter).length > 0 ? { filter } : {}),
    };
}

/** The zones a cast head's "from <zone>" names (CR 601.2a). */
type CastFromZoneWord = "exile" | "hand";

/**
 * CR 601.2a — "<cast head> from exile" / "from your hand" / "from their
 * hand": the zone the spell was moved to the stack from, a fact of the cast,
 * narrowing whichever caster-scoped cast head the rest of the span reads. A
 * card only ever goes to its owner's hand (CR 400.3), so "your hand" is read
 * only behind the "you" caster and "their hand" only behind another caster.
 * "From your graveyard" stays unread: the cast's zone does not say whose
 * graveyard it was.
 */
const CAST_FROM_ZONE_SUFFIXES: readonly (readonly [
    string,
    CastFromZoneWord,
    readonly ("you" | "opponent" | "any")[],
])[] = [
    [" from exile", "exile", ["you", "opponent", "any"]],
    [" from your hand", "hand", ["you"]],
    [" from their hand", "hand", ["opponent", "any"]],
];

function matchCastFromZoneHead(span: string): TriggerHeadIR | null {
    const lower = span.toLowerCase();
    for (const [suffix, zone, scopes] of CAST_FROM_ZONE_SUFFIXES) {
        if (!lower.endsWith(suffix)) continue;
        const head = readHead(span.slice(0, -suffix.length));
        if (
            head === null ||
            head.kind !== "spell-cast" ||
            head.scope === "self" ||
            !scopes.includes(head.scope) ||
            head.castFromZone !== undefined ||
            head.nthSpellThisTurn !== undefined
        )
            return null;
        return { ...head, castFromZone: zone };
    }
    return null;
}

/**
 * CR 202.3e + 603.2 — "<cast head> with mana value equal to the number of
 * <kind> counters on this <permanent>": the spell's mana value on the stack
 * against the SOURCE's own tally of one counter kind, a fact of the cast,
 * narrowing whichever caster-scoped cast head the rest of the span reads. The
 * counted permanent must be the source (`isSelfPhrase`): "target artifact" or
 * "an artifact you control" name no single tally and stay unread, as do an
 * ordinal (no per-count tally), the self scope (the spell cast IS the source,
 * with no counters of its own) and a second mana-value clause.
 */
const MANA_VALUE_EQUALS_COUNTERS =
    / with mana value equal to the number of ([a-z][a-z-]*) counters on (this [a-z]+)$/;

function matchManaValueEqualsCountersHead(span: string): TriggerHeadIR | null {
    const lower = span.toLowerCase();
    const clause = MANA_VALUE_EQUALS_COUNTERS.exec(lower);
    if (clause === null || !isSelfPhrase(clause[2]!)) return null;
    const head = readHead(span.slice(0, clause.index));
    if (
        head === null ||
        head.kind !== "spell-cast" ||
        head.scope === "self" ||
        head.nthSpellThisTurn !== undefined ||
        head.manaValueEqualsSourceCounters !== undefined
    )
        return null;
    return { ...head, manaValueEqualsSourceCounters: clause[1]! };
}

/**
 * CR 603.2 + 102.1 — "<cast head> during your turn" / "during an opponent's
 * turn" / "during their turn": the active player as the spell is cast, a fact
 * of the trigger event read once and never re-checked, narrowing whichever
 * caster-scoped cast head the rest of the span reads (caster, colour, type,
 * zone cast from). Each window is read only behind the callers the corpus
 * prints it with: "your turn" behind "you cast" and "an opponent casts", "an
 * opponent's turn" behind "you cast", and "their turn" — the caster's own —
 * behind "an opponent casts". The self scope (the spell cast IS the source), an ordinal ("their
 * second spell during their turn" counts within a window this head does not
 * keep) and a second window stay unread.
 */
const CAST_TURN_WINDOW_SUFFIXES: readonly (readonly [
    string,
    CastTurnWindow,
    readonly ("you" | "opponent" | "any")[],
])[] = [
    [" during your turn", "you", ["you", "opponent"]],
    [" during an opponent's turn", "opponent", ["you"]],
    [" during their turn", "caster", ["opponent"]],
];

function matchCastTurnWindowHead(span: string): TriggerHeadIR | null {
    const lower = span.toLowerCase();
    for (const [suffix, window, scopes] of CAST_TURN_WINDOW_SUFFIXES) {
        if (!lower.endsWith(suffix)) continue;
        const head = readHead(span.slice(0, -suffix.length));
        if (
            head === null ||
            head.kind !== "spell-cast" ||
            head.scope === "self" ||
            !scopes.includes(head.scope) ||
            head.duringTurnOf !== undefined ||
            head.nthSpellThisTurn !== undefined
        )
            return null;
        return { ...head, duringTurnOf: window };
    }
    return null;
}

/**
 * One trigger condition, read whole: the exact rows, then the shared subject,
 * then the one-subject event union. `null` when no reading accepts the span.
 *
 * The self branch is tried first and returns immediately, but that is NOT a
 * priority ladder: the two tables are disjoint by construction — every
 * `OTHER_HEADS` key names a subject `isSelfPhrase` rejects ("a creature",
 * "another creature you control"), and every `SELF_HEADS` match requires a
 * subject it accepts. `__tests__/triggered.test.ts` sweeps BOTH tables against
 * the other branch and asserts no phrase is read by both, so an overlap
 * introduced later reds the suite instead of silently making the reading order
 * load-bearing.
 */
function readHead(span: string): TriggerHeadIR | null {
    const self = matchSelfHead(span);
    if (self !== null) return self;
    const other = OTHER_HEADS.get(span.toLowerCase());
    if (other !== undefined) return other;
    // CR 700.14 — "whenever you expend N": the numeral is read, not
    // enumerated.
    const expend = YOU_EXPEND.exec(span.toLowerCase());
    if (expend !== null)
        return {
            kind: "expend",
            scope: "you",
            amount: Number(expend[1]),
        };
    // CR 106.12 — a permanent tapped for mana, in every position.
    const tappedForMana = matchTappedForManaHead(span);
    if (tappedForMana !== null) return tappedForMana;
    // CR 205.3 — a head narrowed by subtype words.
    const subtyped = matchSubtypeHead(span);
    if (subtyped !== null) return subtyped;
    // CR 603.2 + 202.3 — the creature cast row with a mana-value floor.
    const castFloor = YOU_CAST_CREATURE_MANA_VALUE_FLOOR.exec(
        span.toLowerCase()
    );
    if (castFloor !== null)
        return {
            kind: "spell-cast",
            scope: "you",
            filter: {
                types: ["Creature"],
                manaValueAtLeast: Number(castFloor[1]),
            },
        };
    // CR 603.2 + 109.2b — a cast head narrowed by the spell's class.
    const castClass = matchSpellClassCastHead(span);
    if (castClass !== null) return castClass;
    // CR 701.21a — a sacrifice head narrowed by the shared subject.
    const sacrificed = matchSacrificeSubjectHead(span);
    if (sacrificed !== null) return sacrificed;
    // CR 603.2 — a cast head narrowed by whose turn it is.
    const turnWindow = matchCastTurnWindowHead(span);
    if (turnWindow !== null) return turnWindow;
    // CR 601.2a — a cast head narrowed by the zone the spell was cast from.
    const fromZone = matchCastFromZoneHead(span);
    if (fromZone !== null) return fromZone;
    // CR 202.3e — a cast head narrowed by the source's own counter tally.
    const equalsCounters = matchManaValueEqualsCountersHead(span);
    if (equalsCounters !== null) return equalsCounters;
    // CR 701.17a — "whenever <a player> mills a <type> card": the miller
    // and the card type are read, not enumerated.
    const milled = matchCardMilledHead(span);
    if (milled !== null) return milled;
    // CR 121.1 — "whenever <a player> draws a card", or their Nth card
    // this turn: the drawer and the ordinal are read, not enumerated.
    const drawn = matchCardDrawnHead(span);
    if (drawn !== null) return drawn;
    // CR 120.3 — "<recipient> is dealt [combat | noncombat] damage".
    const dealt = matchDealtDamageHead(span);
    if (dealt !== null) return dealt;
    // ADR 0182 — "when[ever] <subject> <verb>": the shared trigger
    // subject offered to every verb whose head can carry it, after every
    // exact row above so their descriptors never move.
    const subject = matchSubjectHead(span);
    if (subject !== null) return subject;
    // CR 603.2 — "<subject> <verb> or <verb>": one subject, two heads
    // this grammar reads, one union head.
    const union = matchUnionHead(span);
    if (union !== null) return union;
    return null;
}

/**
 * Where a second trigger condition opens inside a head: " and " followed by
 * one of the three openers (CR 603.1).
 */
const SECOND_CONDITION = / and (?=(?:when|whenever|at) )/gi;

/**
 * CR 603.1b — "When this creature enters and whenever an opponent draws a
 * card": ONE triggered ability with two trigger conditions, each printed with
 * its own opener and, possibly, its own subject. Each half is read by
 * {@link readHead} exactly as the lone condition would be; the pair is one
 * union head (CR 603.2 — the ability triggers when either event occurs).
 *
 * Fail-closed: exactly one split point (three conditions are not two), and a
 * half that is itself a union is refused — the union's halves are two heads
 * of their own kinds.
 */
function readHeadConjunction(span: string): TriggerHeadIR | null {
    const splits = [...span.matchAll(SECOND_CONDITION)];
    if (splits.length !== 1) return null;
    const split = splits[0]!;
    const first = readHead(span.slice(0, split.index));
    const second = readHead(span.slice(split.index + split[0].length));
    if (first === null || second === null) return null;
    if (first.kind === "union" || second.kind === "union") return null;
    return { kind: "union", heads: [first, second] };
}

/**
 * CR 603.8 — "when <player> controls no <descriptor>": a state head over the
 * ability controller's own permanents ("you", CR 109.5), those of every
 * opponent at once (CR 102.2) or the chosen player's. "You" may add a second
 * state, "… and have no cards in hand".
 */
const STATE_HEAD =
    /^when ((?:you control|your opponents control|the chosen player controls) no .+)$/i;

/** CR 603.8 — "when the chosen color isn't the most common color among …": a
 *  state head comparing the chosen player's colour tallies. */
const COLOR_STATE_HEAD = /^when (the chosen color isn't .+)$/i;

/** The state a colour-comparison head names. */
function readColorStateHead(
    clause: string,
    span: string,
    ctx: RuleContext
): RuleResult<TriggerHeadIR> {
    const state = readChosenColorNotMostCommonClause(clause, ctx);
    if (!state.ok) return fail(state.reason, span);
    return ok({ kind: "state" as const, condition: state.value });
}

/** The `controls` count a state head names, read by the condition grammar's
 *  own "controls no" reader so the head and an intervening "if" never
 *  disagree on what a clause means. */
function readStateHead(
    clause: string,
    span: string,
    ctx: RuleContext
): RuleResult<TriggerHeadIR> {
    const count = readControlsNoneClause(clause, ctx);
    if (!count.ok) return fail(count.reason, span);
    return ok({ kind: "state" as const, condition: count.value });
}

/** The head of the triggered ability linked to an exert offer. */
const LINKED_EXERT_HEAD = "When you do";

/**
 * The head of a triggered ability, consumed whole: one trigger condition, or
 * two joined by "and" (CR 603.1b).
 */
export const triggerHeadRule: Rule<TriggerHeadIR> = subGrammar(
    TRIGGER_HEAD,
    rule<TriggerHeadIR>(TRIGGER_HEAD, (span, ctx) => {
        // CR 701.43d + CR 607.2h — "When you do" behind the offer to exert the
        // source as it attacks: that one exert, and no other action.
        if (
            span === LINKED_EXERT_HEAD &&
            (ctx as ParseContext).linkedToExertOffer === true
        )
            return ok({ kind: "exerted" as const, scope: "self" as const });
        const head = readHead(span) ?? readHeadConjunction(span);
        if (head !== null) return ok(head);
        const stateHead = STATE_HEAD.exec(span);
        if (stateHead !== null) return readStateHead(stateHead[1]!, span, ctx);
        const colorState = COLOR_STATE_HEAD.exec(span);
        if (colorState !== null)
            return readColorStateHead(colorState[1]!, span, ctx);
        return fail("not a trigger head this grammar knows", span);
    }),
    // CR 603.1 — a triggered ability opens with "when", "whenever" or "at".
    (span) => TRIGGER_OPENER.test(span)
);
