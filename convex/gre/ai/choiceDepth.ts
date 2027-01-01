// How deep a single resolution's MOVER-OWNED choices can nest (issue #3194).
//
// Two seams probe a move by RESOLVING it on a clone: the dominance proof
// (`dominance.ts`, which must answer every branch of every mid-resolution
// choice before it may call a move futile) and the search's payoff probes
// (`search.ts`, which must resolve THROUGH a choice or it scores the
// un-resolved state as the outcome). Both recurse per suspended choice, and
// both need the same bound — the deepest chain of resolution-time choices a
// SHIPPED card actually takes. It lives here, once, because the two seams
// disagreeing is exactly the bug issue #3194 reported: the bound was 1, its
// own comment named Vision Charm as "the shape that occurs", and Vision
// Charm's land-type mode takes TWO nested option choices (a land type, then a
// basic land type), so the recursion hit the cap on the second one and
// returned "not provably futile" — failing open on the case it was written
// for.
//
// The bound is MEASURED, not assumed: `catalogueChoiceDepth` walks every
// shipped definition and `choiceDepth.bot.test.ts` fails when one exceeds
// `MAX_CHOICE_DEPTH`. Raising it is not free — a probe opens up to
// `branches ^ depth` clones — so a card that needs more is a decision to
// make deliberately, not a constant to bump silently.

import type { ExpandedCardDefinition, EffectOp } from "../../cards/types";
import { childOpArrays } from "./effectOpChildren";

/** Bound on nested/chained mover-owned resolution choices one probe may answer.
 *
 *  MEASURED, not assumed: `catalogueChoiceDepth` over the shipped catalogue
 *  reports 6 (Word of Command's protocol closure: spell, face, mode, X,
 *  sacrifice, target), then 3 (8 cards: Ponder,
 *  Frantic Search, Sylvan Library, Transmute Artifact, Archon of Cruelty,
 *  Krovikan Sorcerer, Smuggler's Copter, Malcolm) and 2 (77 cards, Vision
 *  Charm's land-type mode among them). `choiceDepth.bot.test.ts` re-derives that number and fails when
 *  a card exceeds this bound.
 *
 *  The raise from 5 to 6 (issue #7929, the mini-cast's face announcement) is
 *  a cost decision taken here: it spends no extra work, because every probe
 *  stays capped by `MAX_CHOICE_BRANCH_WORK` below, which did not move. */
export const MAX_CHOICE_DEPTH = 6;

/** Bound on the branch expansions ONE probe may spend, across every depth.
 *
 *  The depth bound alone cannot bound the work: a probe opens up to
 *  `branches ^ depth` clones, so raising the depth from 1 to 5 without this
 *  would turn an 8-clone probe into a 32768-clone one. The two bounds are
 *  therefore separate questions — how deep a shipped card's choices CHAIN
 *  (a catalogue fact) versus how much work proving one move is worth (a cost
 *  decision) — and this is the second. A probe that spends the budget stops
 *  and answers "not provably futile"/"best of what was seen", which is the
 *  fail-open direction both callers already take at the cap. 128 keeps Vision
 *  Charm's 5 x 5 = 30-branch shape well inside the budget while leaving Word of
 *  Command's six-deep chain unproven, exactly as it was at depth 1. */
export const MAX_CHOICE_BRANCH_WORK = 128;

/** Does interpreting this Op suspend resolution on a player CHOICE?
 *
 *  A total `Record` over the Op union rather than a `Set`, so `tsc` reds on a
 *  new Op instead of silently classifying it as "raises nothing" — the same
 *  compiler-forced census `eval-term-labels.ts` uses.
 *
 *  The `true` rows are the Ops whose `OP_EXECUTORS` handler can
 *  `return "suspend"` (`effects/interpreter.ts`). That is the mechanism, and
 *  deriving the set from anything narrower gets it wrong: the first cut here
 *  read the `ctx.request*` call sites and so missed `scryReorder` and
 *  `explore`, which suspend through `ctx.orderTop` — 54 shipped card files use
 *  the first of them. The two structural constructs that also carry a
 *  `return "suspend"` (`if`, `forEach`) are propagating a nested Op's
 *  suspension, not raising one, and are counted through `childOpArrays`
 *  instead. */
export const RAISES_RESOLUTION_CHOICE: Record<EffectOp["op"], boolean> = {
    // --- raises a choice -------------------------------------------------
    bringFromOutsideGame: true,
    castDuringResolution: true,
    // CR 702.85a (issue #3216) — cascade runs `runCastDuringResolution` for
    // its middle clause, so it raises that Op's Cast/Decline (plus the cast
    // card's own mode/X/target picks) through its own executor.
    cascade: true,
    choice: true,
    chooseCategorized: true,
    // CR 205.3m (issue #3721) — enqueues an `option-pick` over the
    // creature-type table and suspends, exactly like `nameCard` below.
    chooseCreatureType: true,
    // CR 205.3i — the land-type sibling, same `option-pick` and suspend.
    chooseLandType: true,
    // CR 701.38 Vote (issue #2071) — one `choose-permanents` pick per voter.
    vote: true,
    coinFlip: true,
    // CR 705 (issue #5519) — the Flip Sequence reveal, like `coinFlip`.
    coinFlipSeries: true,
    divideIntoPiles: true,
    draw: true,
    hideaway: true,
    lookDistribute: true,
    // CR 701.62a (issue #2072) — waits on the look-distribute pick of
    // WHICH of the two cards to manifest.
    manifestDread: true,
    // CR 701.54a — waits on the Ring-bearer pick among several creatures.
    ringTempts: true,
    // CR 701.58a (issue #11962) — cloaks the top card blind: no pick.
    cloak: false,
    forage: true,
    mayPay: true,
    nameCard: true,
    // CR 701.34a (issue #10532) — waits on the choose-permanents pick of
    // which permanents and players to proliferate.
    proliferate: true,
    // CR 107.3f (issue #1701) — raises the `number-pick` nomination through
    // `ctx.requestNumberChoice` and returns "suspend", exactly like `mayPay`.
    payVariableMana: true,
    // CR 107.1c (issue #1421) — the bare nomination raises the SAME
    // `number-pick` choice, minus the payment, and suspends identically.
    chooseNumber: true,
    // A life bidding raises one `bidding` number-pick per round and suspends
    // on each (issue #15477).
    bidLife: true,
    optionChoice: true,
    putBack: true,
    rangedTopdeck: true,
    reduceSpellCostThisTurn: false,
    revealAndCategorize: true,
    // Both of these reach the same suspension through `ctx.orderTop` rather
    // than a `ctx.request*` method — the reason the first cut of this census
    // (derived from the `ctx.request*` call sites) had them on the wrong side.
    // The MECHANISM is `return "suspend"`, and that is what the rows below are
    // derived from.
    explore: true,
    scryReorder: true,
    // CR 106.1b — a tap that produced several types raises an option pick.
    addManaOfProducedType: true,
    // CR 122.1 — a permanent with several counter kinds raises an option pick.
    removeAnyCounter: true,
    // --- resolves without input -----------------------------------------
    addMana: false,
    drainManaPool: false,
    addPlayerCounter: false,
    addSubtype: false,
    animate: false,
    armGraveyardRedirect: false,
    attach: false,
    becomeMonarch: false,
    captureBinding: false,
    counter: false,
    counters: false,
    // CR 717.2a (issue #3234) — writes a field and emits an event; it asks the
    // controller nothing.
    setLevel: false,
    monstrosity: false,
    // CR 702.171a — stamps a designation; it asks the controller nothing.
    becomeSaddled: false,
    // CR 720.3a — likewise.
    becomeSolved: false,
    becomePrepared: false,
    createToken: false,
    createTokenCopy: false,
    becomeCopy: false,
    dealDamage: false,
    dealDamageDividedAsChosen: false,
    dealDamageToEach: false,
    distributeCountersAsChosen: false,
    delayedTrigger: false,
    destroy: false,
    digMatchingToHand: false,
    discard: false,
    discardAtRandom: false,
    emblem: false,
    exile: false,
    exileAndReturnTransformed: false,
    exileOnDeath: false,
    exileOnLeave: false,
    exileSelf: false,
    exileWithAttachments: false,
    airbend: false,
    extraCombat: false,
    extraTurn: false,
    controlNextTurn: false,
    forEach: false,
    gainControl: false,
    gainLife: false,
    grantAbility: false,
    grantCastFromExile: false,
    grantCastFromGraveyard: false,
    grantFlashback: false,
    grantCastTiming: false,
    grantGraveyardPlay: false,
    grantManaSubstitution: false,
    grantSpellManaSubstitution: false,
    if: false,
    libraryLook: false,
    lockDamage: false,
    lookHand: false,
    lookRandomHand: false,
    loseAbility: false,
    loseAllAbilities: false,
    loseAllAbilitiesWhileSourceRemains: false,
    loseLife: false,
    markAssignsNoCombatDamage: false,
    // CR 701.13 (issue #3235) — deterministic: it exiles the top N and
    // returns. No `ctx.request*`, no `return "suspend"`.
    exileTopOfLibrary: false,
    mill: false,
    moveSpellFromStack: false,
    retarget: false,
    gainControlOfSpell: false,
    // CR 707.10 — deterministic: `requestCopyRetarget` raises a pending target
    // for later, it never returns "suspend" from this executor.
    copyResolvingSpell: false,
    // CR 707.10 — deterministic, like `copyResolvingSpell`: the retarget offer
    // is a pending target raised for later, never a "suspend".
    copySpell: false,
    moveZone: false,
    preventDamage: false,
    redirectDamage: false,
    phaseOut: false,
    preventRegeneration: false,
    fight: false,
    pump: false,
    randomExileToHand: false,
    selectAtRandom: false,
    recallCapturedBinding: false,
    reflexiveTrigger: false,
    regenerate: false,
    replaceManaProductionColor: false,
    restrictActivation: false,
    restrictLandPlay: false,
    restrictLifeGain: false,
    grantExtraLandDrops: false,
    grantOutsideGamePlays: false,
    restrictCasting: false,
    restrictCombat: false,
    returnExiledForSource: false,
    reveal: false,
    revealTopAndRoute: false,
    revealUntilMatch: false,
    sacrifice: false,
    sacrificeAndReturn: false,
    meld: true,
    setBasePT: false,
    setCardTypes: false,
    addCardType: false,
    // Suspends for the replaced word (when several) and its replacement.
    addTextChange: true,
    setColor: false,
    restrictAttackers: false,
    setProtectionFromEverything: false,
    grantPlayerKeyword: false,
    grantSpellCounterImmunity: false,
    setSubtype: false,
    shuffleSelfIntoLibrary: false,
    returnSelfToHand: false,
    skipDrawStepThisTurn: false,
    skipNextTurn: false,
    skipNextUntap: false,
    returnToHandAtNextUntap: false,
    suppressDamagePrevention: false,
    tapUntap: false,
    transform: false,
    // CR 709.5f/5g — two candidate halves raise an option-pick.
    unlockHalf: true,
    lockHalf: true,
    unattach: false,
    winGame: false,
    loseGame: false,
    moveCounters: false,
};

/** Longest chain of resolution choices one execution path through `effects`
 *  raises. Sequential Ops ADD (each suspends in turn, and the probe answers
 *  them one after another); an Op's nested scripts take the DEEPEST branch,
 *  since `if`/`optionChoice`/`coinFlip` arms are alternatives, not a sequence.
 *
 *  A `forEach` body is counted ONCE, not once per member: the member count is a
 *  runtime fact of the position, not of the card, so a static walk cannot know
 *  it. That makes this a lower bound for a repeated-choice loop — the probe
 *  simply stops proving at the cap there, which is its fail-open direction. */
export function scriptChoiceDepth(effects: readonly EffectOp[]): number {
    let chain = 0;
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        const own = RAISES_RESOLUTION_CHOICE[op.op] ? 1 : 0;
        let nested = 0;
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const child = childList[j];
            nested = Math.max(nested, scriptChoiceDepth(child));
        }
        chain += own + nested;
    }
    return chain;
}

/** Every `ctx.request*` call a protocol-like closure makes (ADR 0045's escape
 *  hatch: `resolve` / `resolveSteps` / `effect`). Counted from the closure's own
 *  SOURCE, which is neither a clean upper nor lower bound and should not be
 *  read as one: it OVER-counts a closure whose calls sit on mutually exclusive
 *  branches (Word of Command's 6) and UNDER-counts one that delegates its
 *  request to a helper. It is a static approximation, deliberately on the
 *  loud side — there is no way to see a `resolve()` card's choices without
 *  running it, and running it needs a position. */
const REQUEST_CALL = /ctx\s*\.\s*request[A-Z][A-Za-z]*\s*\(/g;

function closureChoiceDepth(fn: unknown): number {
    if (typeof fn !== "function") return 0;
    return (fn.toString().match(REQUEST_CALL) ?? []).length;
}

/** The deepest chain of resolution choices any one resolution of `def` takes:
 *  its spell script, each of its modes, and each of its abilities' scripts —
 *  every site that resolves independently, so the MAX across them, never the
 *  sum. That is right for a "choose one" (CR 700.2), where exactly one mode
 *  resolves; a "choose two or three" charm resolves its chosen modes in
 *  sequence and their chains would ADD. Nothing shipped is one — every modal
 *  card in the catalogue is choose-one — so the max stands, and this is the
 *  line to revisit on the first choose-two card. */
export function definitionChoiceDepth(def: ExpandedCardDefinition): number {
    const sites: number[] = [];
    const script = (value: unknown): void => {
        if (Array.isArray(value))
            sites.push(scriptChoiceDepth(value as EffectOp[]));
    };
    const record = def as unknown as Record<string, unknown>;
    script(record.effects);
    sites.push(closureChoiceDepth(record.resolve));
    sites.push(closureChoiceDepth(record.effect));
    const stepList = (record.resolveSteps as unknown[]) ?? [];
    for (let i = 0; i < stepList.length; i++) {
        const step = stepList[i];
        sites.push(closureChoiceDepth(step));
        if (step && typeof step === "object") {
            script((step as Record<string, unknown>).effects);
        }
    }
    const modeList = (def.modes ?? []) as unknown as Record<string, unknown>[];
    for (let i = 0; i < modeList.length; i++) {
        const mode = modeList[i];
        script(mode.effects);
        sites.push(closureChoiceDepth(mode.resolve));
        sites.push(closureChoiceDepth(mode.effect));
    }
    const abilityList = def.activatedAbilities ?? [];
    for (let i = 0; i < abilityList.length; i++) {
        const ability = abilityList[i];
        const row = ability as unknown as Record<string, unknown>;
        script(row.effects);
        sites.push(closureChoiceDepth(row.resolve));
        sites.push(closureChoiceDepth(row.effect));
    }
    const abilityList2 = def.triggeredAbilities ?? [];
    for (let i = 0; i < abilityList2.length; i++) {
        const ability = abilityList2[i];
        const row = ability as unknown as Record<string, unknown>;
        script(row.effects);
        sites.push(closureChoiceDepth(row.resolve));
        sites.push(closureChoiceDepth(row.effect));
    }
    return Math.max(0, ...sites);
}

/** The deepest such chain in the whole shipped catalogue, with the card that
 *  sets it. The measurement `MAX_CHOICE_DEPTH` is read from — pinned by
 *  `choiceDepth.bot.test.ts`, which fails when a new card exceeds the bound. */
export function catalogueChoiceDepth(defs: readonly ExpandedCardDefinition[]): {
    depth: number;
    cards: string[];
} {
    let depth = 0;
    let cards: string[] = [];
    for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        const d = definitionChoiceDepth(def);
        if (d > depth) {
            depth = d;
            cards = [def.name];
        } else if (d === depth && d > 0) {
            cards.push(def.name);
        }
    }
    return { depth, cards };
}
