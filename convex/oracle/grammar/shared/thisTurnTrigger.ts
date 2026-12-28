// A triggered ability a resolving effect creates for the rest of the turn.
//
// Two printed forms, read once here and reached from every slot that reads
// effect sentences (spell, activated, loyalty, chapter, triggered):
//
//  - CR 603.7b — "Whenever <event> this turn, <effect>": the stated duration
//    makes it fire on EVERY such event. The event is any head the trigger-head
//    grammar reads and the effect any body the triggered slot reads, so the
//    sentence minus "this turn" is handed to that slot whole.
//  - CR 603.7a + CR 700.4 — "When <that | target creature> dies this turn,
//    <effect>": a watch on ONE object, which dies once. The object is anaphora
//    or a target of the CREATING ability, never of the created one, so it is
//    read apart and the body is read behind "a creature dies", the head whose
//    referents are the dead creature's.
//
// Every other "When <event> this turn" is a neighbour, refused: it does not
// say "whenever", so reading it as repeating would be a guess.

import { fail, ok, type RuleResult } from "../../rule";
import type { ParseContext } from "../../types";
import type { TriggeredAbilityIR } from "../ir";
import { subjectRule, type SubjectIR } from "./effectClause";
import { readTriggeredAbility } from "./quotedAbilityReader";

/** The Verb Frame of the created ability. Built by `sentenceRule` over a whole
 *  sentence, never read from a chain member, so it has no `VERB_FRAMES`
 *  opener. */
export interface ThisTurnTriggerIR {
    readonly frame: "createThisTurnTrigger";
    /** The creature whose death fires it. Absent = the repeating form. */
    readonly watched?: SubjectIR;
    readonly ability: TriggeredAbilityIR;
    /** The sentence as printed, without its full stop. */
    readonly text: string;
}

const WHENEVER_THIS_TURN = /^(Whenever [^".,]+?) this turn, (.+)$/;
const DIES_THIS_TURN = /^When ([^".,]+) dies this turn, (.+)$/;

/** CR 608.2h — the anaphora for the one creature an earlier sentence named. */
const WATCHED_ANAPHORA: ReadonlyMap<string, SubjectIR> = new Map<
    string,
    SubjectIR
>([
    ["that creature", { kind: "that-creature" }],
    ["the creature", { kind: "that-creature" }],
    ["it", { kind: "announced-pronoun" }],
]);

function readWatched(phrase: string, ctx: ParseContext): RuleResult<SubjectIR> {
    const anaphora = WATCHED_ANAPHORA.get(phrase);
    if (anaphora !== undefined) return ok(anaphora);
    if (!phrase.startsWith("target "))
        return fail(
            `"${phrase}" is not one creature a dies watch names`,
            phrase
        );
    const subject = subjectRule.run(phrase, ctx);
    if (!subject.ok) return subject;
    if (
        subject.value.kind !== "target" ||
        subject.value.requirement.type !== "Creature" ||
        subject.value.requirement.count !== 1
    )
        return fail(`"${phrase}" is not one target creature`, phrase);
    return subject;
}

/** What the created ability is read under: the card, and nothing the sentences
 *  or the head around it named. */
const onOwn = ({ card, selfMarker, typeLine }: ParseContext): ParseContext => ({
    card,
    selfMarker,
    typeLine,
});

/** The sentence as a this-turn trigger, or `null` when it is not printed as
 *  one. */
export function readThisTurnTrigger(
    span: string,
    ctx: ParseContext
): RuleResult<ThisTurnTriggerIR> | null {
    const repeating = WHENEVER_THIS_TURN.exec(span);
    if (repeating !== null) {
        const ability = readTriggeredAbility(
            `${repeating[1]}, ${repeating[2]}.`,
            onOwn(ctx)
        );
        return ability.ok
            ? ok({
                  frame: "createThisTurnTrigger",
                  ability: ability.value,
                  text: span,
              })
            : ability;
    }
    const dies = DIES_THIS_TURN.exec(span);
    if (dies === null) return null;
    const watched = readWatched(dies[1]!, ctx);
    if (!watched.ok) return watched;
    const ability = readTriggeredAbility(
        `Whenever a creature dies, ${dies[2]}.`,
        onOwn(ctx)
    );
    return ability.ok
        ? ok({
              frame: "createThisTurnTrigger",
              watched: watched.value,
              ability: ability.value,
              text: span,
          })
        : ability;
}
