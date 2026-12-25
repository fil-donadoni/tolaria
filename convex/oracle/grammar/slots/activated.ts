/**
 * Slot: non-mana activated abilities (CR 113.3b, CR 602.1a).
 *
 * "[Cost]: [Effect.]" — the cost half is the shared activation-cost
 * sub-grammar, the effect half is one or more shared effect SENTENCES, and the
 * full stop belongs to the ability rather than to the last sentence.
 *
 * ── The boundary with the mana-ability slot ────────────────────────────────
 *
 * `{T}: Add {G}.` is BOTH a "cost: effect" line and a mana ability, and the
 * router requires exactly one slot to consume a line (`grammar/router.ts`) — so
 * a grammar here that accepted "Add" would turn every mana ability in the
 * corpus into an AMBIGUITY and lose 1,000+ already-compiling cards. The
 * boundary is therefore structural, not a priority: the effect sentence grammar
 * has no "Add" verb at all, so this slot cannot accept a line whose effect is
 * adding mana, and the mana slot's `addEffect` cannot accept anything else.
 * Both directions are asserted in `grammar.test.ts`.
 *
 * A line that adds mana AND does something else ("Add {C}{C}. Draw a card.")
 * is accepted by NEITHER — the mana slot's production rule cannot consume the
 * second sentence and this slot has no verb for the first. That is the correct
 * outcome for grammar v0: CR 605.1a would still make it a mana ability, and a
 * mana ability lowered here would get `useStack: true` and start using the
 * stack (CR 605.3a).
 *
 * ── Restrictions are sentences, not riders ─────────────────────────────────
 *
 * "Activate only as a sorcery." is a sentence of the ability's text (CR 602.5),
 * so it is parsed as one and lowered onto the ability's own restriction fields.
 * Reading it as prose to be ignored is how an ability that may only be
 * activated at sorcery speed ships activatable at instant speed — a rules
 * error with no visible symptom until an opponent does it.
 */

import { PERMANENT_TYPES } from "../../../cards/types";
import {
    disowning,
    fail,
    listOf,
    ok,
    pair,
    rule,
    terminated,
    type Rule,
    type RuleResult,
} from "../../rule";
import type { ParseContext } from "../../types";
import {
    activationCostRule,
    type ActivationCostIR,
    type CostAtomIR,
} from "../shared/cost";
import {
    assembleSentences,
    assemblyTrace,
    optionalHandDropSentenceRule,
    sentenceRule,
    pronounFollowerPart,
    sourcePronounListRule,
    withoutAbilityWord,
    type SentenceIR,
} from "../shared/effectClause";
import type { SelfActivationReductionIR, SlotIR } from "../ir";
import { conditionalSentenceRule } from "../shared/conditionalSentence";
import {
    abilityControlsGateRule,
    selfIsGateRule,
    thatCreatureGateRule,
} from "../shared/verbFrames";
import { descriptorRule } from "../shared/targetFilter";

export const ACTIVATED_SLOT = "activated";

/**
 * A sentence of the ability. One that opens "Add " is a mana ability's
 * (CR 605.1a), whose form is the mana slot's to own — refused here exactly as
 * before, but never blamed here (`disowning`, issue #3822).
 */
const plainActivatedSentence: Rule<SentenceIR> = disowning(
    rule(sentenceRule.label, (span, ctx) =>
        // The shared sentence grammar reads "Add {B}." for the spell and
        // trigger slots (CR 106.1); here it stays the mana slot's alone, or
        // every mana ability would become an ambiguity (module header).
        span.startsWith("Add ")
            ? fail('"Add" opens a mana ability (CR 605.1a)', span)
            : conditionalSentenceRule(sentenceRule).run(span, ctx)
    ),
    (span) => span.startsWith("Add ")
);

/**
 * CR 608.2d — "You may put a multicolored creature card from your hand onto
 * the battlefield" (Dragon Arch): the one optional sentence this site reads,
 * the resolving controller's pick (`optionalHandDropSentenceRule`). CR 608.2c
 * — a level ladder's rung is gated on the source's own creature type ("If
 * this creature is a Spirit, …", `selfIsGateRule`), and a rider on what the
 * announced creature is ("If it's a Vampire, it also gains …",
 * `thatCreatureGateRule`), or on what the controller controls
 * (`abilityControlsGateRule`).
 */
const activatedSentence: Rule<SentenceIR> = optionalHandDropSentenceRule(
    thatCreatureGateRule(
        selfIsGateRule(abilityControlsGateRule(plainActivatedSentence))
    )
);

/**
 * CR 602.2b + CR 601.2f — "This ability costs {1} less to activate for each
 * legendary creature you control." (the Channel lands): a sentence of the
 * ability that lowers ITS OWN cost by a count of permanents the activator
 * controls. Peeled off the tail before the effect sentences are read, so the
 * effect grammar never sees a cost sentence. Only the "for each <permanent
 * class you control>" census is read; any other tail stays refused.
 */
const SELF_ACTIVATION_REDUCTION =
    /^(.+)\. This ability costs \{(\d+)\} less to activate for each (.+)$/;

type PeeledReduction = {
    readonly head: string;
    readonly reduction?: SelfActivationReductionIR;
};

function peelSelfReduction(
    span: string,
    ctx: unknown
): RuleResult<PeeledReduction> {
    const match = span.match(SELF_ACTIVATION_REDUCTION);
    if (match === null) return ok({ head: span });
    const census = descriptorRule.run(match[3]!, ctx);
    if (!census.ok) return census;
    if (census.value.controller !== "you")
        return fail(
            'the census of "costs {N} less to activate for each" must be permanents "you control"',
            match[3]!
        );
    return ok({
        head: match[1]!,
        reduction: { generic: Number(match[2]), census: census.value },
    });
}

/**
 * Where one effect sentence ends and the next begins: ". ", or the space after
 * a quotation that closes its sentence with its own full stop ("… with
 * \"Whenever this creature attacks, … attacking.\" It's still a land") —
 * Oracle text prints no second full stop after the closing mark, and the
 * capital letter opens the next sentence.
 */
const EFFECT_SENTENCE_BREAK = /\. |(?<=\.") (?=[A-Z])/;

const activatedBody: Rule<SlotIR> = rule("activated body", (span, ctx) => {
    const peeled = peelSelfReduction(span, ctx);
    if (!peeled.ok) return peeled;
    const parsed = pair(
        ACTIVATED_SLOT,
        ": ",
        activationCostRule,
        sourcePronounListRule(
            listOf(
                "effect sentences",
                EFFECT_SENTENCE_BREAK,
                activatedSentence,
                { partAfter: pronounFollowerPart(activatedSentence) }
            )
        ),
        (
            cost,
            body
        ): {
            cost: ActivationCostIR;
            sentences: SentenceIR[];
            boundPronoun: boolean;
        } => ({
            cost,
            sentences: body.value,
            boundPronoun: body.boundPronoun,
        })
    ).run(peeled.value.head, ctx);
    if (!parsed.ok) return parsed;
    // CR 608.2h — "Sacrifice this creature: It deals 1 damage …". The pronoun
    // opening the effect names the object the COST named; a cost that names
    // no object of its own leaves it without an antecedent here.
    if (parsed.value.boundPronoun && !parsed.value.cost.atoms.some(namesSource))
        return fail(
            '"It" opens the effect but the cost names no source to bind it to',
            span
        );
    // CR 602.5 — an activated ability is the ONE site that may carry an
    // activation restriction, so it is the one caller that accepts them.
    const assembled = assembleSentences(parsed.value.sentences, {
        site: "ability",
    });
    if (!assembled.ok)
        return fail(
            assembled.reason,
            span,
            assemblyTrace(span, parsed.value.sentences.length)
        );
    return ok({
        kind: "activated" as const,
        cost: parsed.value.cost,
        effects: assembled.effects,
        restrictions: assembled.restrictions,
        ...(peeled.value.reduction !== undefined
            ? { selfReduction: peeled.value.reduction }
            : {}),
    });
});

/**
 * A cost atom that names the source object itself ("Sacrifice this creature",
 * "Remove a charge counter from this artifact") — the printed antecedent of
 * an effect's leading "It". `{T}` is the source's symbol, not its name, and
 * no corpus line binds a pronoun to it.
 */
function namesSource(atom: CostAtomIR): boolean {
    switch (atom.kind) {
        case "sacrifice-self":
        case "exile-self":
        case "exile-self-from-hand":
        case "discard-self":
        case "return-self":
        case "remove-counter":
            return true;
        default:
            return false;
    }
}

const PERMANENT_TYPE_SET = new Set<string>(PERMANENT_TYPES);

/**
 * CR 702.178a — "Max speed" looks like an ability word and is not one: it is
 * a keyword, "As long as your speed is 4, this object has '[Ability]'", so
 * the head survives as the ability's gate rather than being dropped.
 */
export const MAX_SPEED_HEAD = /^Max speed \u2014 (.+)$/;

/**
 * CR 702.178a — "Max speed — {T}: Target creature gains haste until end of
 * turn.": the ability, gated on "your" speed being 4. CR 702.178b — "Max speed
 * — {3}, Exile this card from your graveyard: Draw a card." (the Surveyor
 * cycle): the granted ability functions from the graveyard (CR 113.6m, its
 * cost moves the card out of it), so the max speed ability granting it
 * functions there too, and "your" is the card's owner (CR 109.5). Both lower
 * to the one `requiresMaxSpeed` gate, which reads whichever player that is.
 */
const maxSpeedActivated: Rule<SlotIR> = rule(
    "max speed activated",
    (span, ctx) => {
        const body = terminated(".", activatedBody).run(span, ctx);
        if (!body.ok) return body;
        if (body.value.kind !== "activated")
            return fail("max speed behind a non-activated body", span);
        return ok({ ...body.value, maxSpeed: true as const });
    }
);

/**
 * CR 702.177a — "Exhaust — [Cost]: [Effect]" is the activated ability with
 * "Activate only once": a keyword, not an ability word, so the head survives
 * as the ability's gate rather than being dropped.
 */
export const EXHAUST_HEAD = /^Exhaust \u2014 (.+)$/;

const exhaustActivated: Rule<SlotIR> = rule(
    "exhaust activated",
    (span, ctx) => {
        const body = terminated(".", activatedBody).run(span, ctx);
        if (!body.ok) return body;
        if (body.value.kind !== "activated")
            return fail("exhaust heads a non-activated body", span);
        return ok({ ...body.value, exhaust: true as const });
    }
);

/**
 * CR 113.3b — the sentence ends in a full stop, which belongs to the ability.
 *
 * Restricted to permanents for the same reason the mana slot is: a cost that
 * taps or sacrifices the source has no meaning on an instant or sorcery. An
 * ability a card activates from the hand or graveyard is read on a permanent
 * card only ("Discard this card", "Exile this card from your graveyard").
 */
export const activatedSlot: Rule<SlotIR> = rule(ACTIVATED_SLOT, (span, ctx) => {
    const context = ctx as ParseContext;
    if (!context.typeLine.types.some((t) => PERMANENT_TYPE_SET.has(t))) {
        return fail(
            "an activated ability on a non-permanent is not in grammar v0 (CR 602.1a)",
            span
        );
    }
    // CR 303.4b — on an Aura, "enchanted creature" in the effect names the
    // permanent the Aura is attached to. A granted ability is read under the
    // HOST's type line (`hostTypeOnly`, no subtypes), so it never names an
    // Aura and never raises the flag.
    const auraHost = context.typeLine.subtypes.includes("Aura");
    const maxSpeed = span.match(MAX_SPEED_HEAD);
    if (maxSpeed !== null)
        return maxSpeedActivated.run(
            maxSpeed[1]!,
            auraHost ? { ...context, auraHost: true as const } : ctx
        );
    const exhaust = span.match(EXHAUST_HEAD);
    if (exhaust !== null)
        return exhaustActivated.run(
            exhaust[1]!,
            auraHost ? { ...context, auraHost: true as const } : ctx
        );
    // CR 207.2c (issue #3685) — an ability word heading the ability
    // ("Threshold — {R}, {T}, …") has no rules meaning; the condition it names
    // is spelled out in the ability's own text, so it is dropped before the
    // cost is read, exactly as the effect-clause grammar drops it.
    // CR 113.3b — a line whose last word is a QUOTED ability ends inside the
    // quotation marks ('… and gains "Whenever this creature becomes tapped,
    // surveil 2."'): the full stop belongs to the quoted ability, so the
    // whole span goes to the body, as the static slot does. Only a frame
    // that reads a quoted grant accepts a span ending in a quotation mark.
    // A span the body refuses keeps the terminator's refusal, so a line no
    // reader takes is attributed exactly as before.
    const body = withoutAbilityWord(span);
    const bodyCtx = auraHost ? { ...context, auraHost: true as const } : ctx;
    if (body.endsWith(QUOTED_FULL_STOP)) {
        const quoted = activatedBody.run(body, bodyCtx);
        if (quoted.ok) return quoted;
    }
    return terminated(".", activatedBody).run(body, bodyCtx);
});

const QUOTED_FULL_STOP = '."';
