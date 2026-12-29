import type { ScenarioCard, ScenarioSpec } from "@convex/debugScenarioSpec";

/** One counter row in the card editor — kept as strings while editing. */
export type CounterDraft = { type: string; count: string };

/** Editable form representation of a `ScenarioCard`. Numeric fields live as raw
 *  strings so a field can be transiently empty; `counters` is an ordered list
 *  (a `Record` is awkward to edit key-by-key). `draftToCard` collapses it back
 *  to a clean `ScenarioCard`, omitting empty/default fields so the saved spec
 *  stays minimal. */
export type CardDraft = {
    name: string;
    owner: "me" | "opp";
    /** CR 111 / 707.2 — this row places a TOKEN: `name` is then a token
     *  catalogue key, and the placement is battlefield-only. */
    token: boolean;
    zone: NonNullable<ScenarioCard["zone"]>;
    count: string;
    tapped: boolean;
    summoningSick: boolean;
    counters: CounterDraft[];
    damageMarked: string;
    attachedTo: string;
    copyOf: string;
    position: string;
    faceDown: boolean;
    faceDownExile: boolean;
    castableFromExile: boolean;
    /** CR 305.9 (issue #1689) — only meaningful alongside `castableFromExile`;
     *  true stages the LAND-INCLUSIVE grant shape (Headliner Scarlett /
     *  Expressive Iteration: "you may PLAY that card"), false/omitted stages
     *  the cast-only shape (Ice Cauldron / Robber of the Rich / Ragavan)
     *  under which a land in exile gets no play (or cast) affordance. */
    castableFromExileIncludesLand: boolean;
    attackedLastTurn: boolean;
    /** CR 106.4 / 603.3 (issue #3451) — the two tap-irreversibility markers:
     *  the source's mana is already spent, or its tap put a triggered ability
     *  on the stack. Either makes the untap-to-refund toggle refuse it. */
    manaCommitted: boolean;
    tapTriggerCommitted: boolean;
    /** CR 502.1 (issue #3451) — the untap-step snapshot an "if ~ started the
     *  turn untapped" upkeep trigger reads (Rasputin Dreamweaver). */
    startedTurnUntapped: boolean;
    /** CR 602.5 (issue #3448) — carried OPAQUELY, with no input of its own:
     *  the per-turn activation tally is keyed by internal ability id and
     *  exists for `specFromState` to lower a captured position, not for
     *  someone to type. It still has to live on the draft, because the save
     *  path re-emits the card array WHOLESALE from the drafts — a card field
     *  the draft does not carry is a field an edit silently deletes (issue
     *  #3462's class, at card level: `assembleScenarioSpec`'s `preserved`
     *  mechanism is spec-level and has no card-level analogue). */
    activations?: Record<string, number>;
    /** CR 608.2 (issue #3453) — carried OPAQUELY for the same reason as
     *  `activations` above: the per-turn triggered-ability resolution tally is
     *  keyed by internal ability id and exists for `specFromState` to lower a
     *  captured position, not for someone to type. It still rides on the
     *  draft, because the save path re-emits the card array wholesale. */
    abilityResolutions?: Record<string, number>;
    /** CR 606.3 — carried OPAQUELY like the two tallies above: the
     *  per-permanent loyalty tally exists for `specFromState` to lower a
     *  captured position, and the save path re-emits the card array
     *  wholesale. */
    loyaltyActivations?: number;
    /** CR 208.2 / 611.1 (issue #3459) — carried OPAQUELY like the two tallies
     *  above, and for the same reason: the animate CALL a captured position was
     *  lowered with (`specFromState`) is not something an admin types, but the
     *  save path re-emits the card array wholesale, so a draft that did not
     *  carry it would DELETE the animation from the row on the next edit — and
     *  the permanent would come back a non-creature. */
    animated?: ScenarioCard["animated"];
    /** Carried opaquely (no form input yet), like the three above (issue
     *  #9875): the flag a declared keyword trigger's resolution re-checks on
     *  its subject. A draft that dropped one would leave the spec's stack
     *  naming a card its trigger then does nothing to. */
    warped?: boolean;
    reboundExiled?: boolean;
    madnessExiled?: boolean;
    /** Carried opaquely like the three above: the CR 716.3d permission shape
     *  of an Adventured Card, which `castableFromExile` cannot stand in for. */
    adventured?: boolean;
    /** Carried opaquely like the four above: CR 701.58a — which face-down
     *  body `faceDown` stages (a cloaked 2/2 with ward {2}). */
    cloaked?: boolean;
    /** Carried opaquely like the five above: CR 712.6d — a nonmodal
     *  double-faced card staged back face up. */
    transformed?: boolean;
    /** Carried opaquely like the six above: a departed card's last known
     *  counters (CR 608.2h) and its this-turn graveyard stamp (CR 400.7),
     *  written by `specFromState` for a captured position. */
    countersAtLeave?: Record<string, number>;
    putIntoGraveyardThisTurn?: boolean | "battlefield";
    /** Carried opaquely like the two above: a cast spell's graveyard record
     *  (CR 608.2n / 701.6a), read by the evaluator's curve term. */
    castSpellInGraveyard?: boolean;
    /** Carried opaquely like the three above: the control-change break
     *  ledger's entry (CR 302.6 / 400.7). */
    controlChangedThisTurn?: boolean;
    /** Carried opaquely like the four above: how the card was cast and what
     *  its entry still owes (CR 400.7d), written by `specFromState`. */
    castRoute?: ScenarioCard["castRoute"];
    /** Carried opaquely like `castRoute`: the card's damage and once-only
     *  history (issue #12465), written by `specFromState`. */
    history?: ScenarioCard["history"];
    /** Carried opaquely like `castRoute`: the card's linked exile and
     *  zone-change riders (issue #12466), written by `specFromState`. */
    zoneChange?: ScenarioCard["zoneChange"];
    /** Carried opaquely like `castRoute`: the choices kept on the card (a
     *  chosen name, type or mode, a combat pile, its captured rows), written
     *  by `specFromState`. */
    cardChoices?: ScenarioCard["cardChoices"];
    /** Carried opaquely like `castRoute`: the permissions to cast or play the
     *  card from where it is (CR 601.3), the two designations with a knob of
     *  their own (CR 702.170d / 702.185a), and whether it is prepared where
     *  that is not what it enters as (CR 723.3a), written by
     *  `specFromState`. */
    castPermission?: ScenarioCard["castPermission"];
    plotted?: boolean;
    warpExiled?: boolean;
    prepared?: boolean;
    /** Carried opaquely like `castRoute`: the continuous-effect overlays left
     *  on the permanent (issue #12471), written by `specFromState`. */
    overlays?: ScenarioCard["overlays"];
    /** Carried opaquely like `castRoute`: the rules about attacking and
     *  blocking left on the permanent (CR 508.1 / 509.1), written by
     *  `specFromState`. */
    combatRules?: ScenarioCard["combatRules"];
    /** Carried opaquely like `castRoute`: the untap restrictions left on the
     *  permanent (CR 502.3 / 611.2b), written by `specFromState`. */
    turnStructure?: ScenarioCard["turnStructure"];
    /** Carried opaquely like `castRoute`: the mana a battery noted,
     *  written by `specFromState`. */
    notedMana?: ScenarioCard["notedMana"];
    /** Carried opaquely like `castRoute`: the order the card's continuous
     *  effects apply in (CR 613.7), written by `specFromState`. */
    timestamps?: ScenarioCard["timestamps"];
};

/** A fresh, empty card row (defaults to a battlefield permanent the player
 *  controls — the most common placement). */
export function emptyCardDraft(): CardDraft {
    return {
        name: "",
        owner: "me",
        token: false,
        zone: "battlefield",
        count: "1",
        tapped: false,
        summoningSick: false,
        counters: [],
        damageMarked: "",
        attachedTo: "",
        copyOf: "",
        position: "",
        faceDown: false,
        faceDownExile: false,
        castableFromExile: false,
        castableFromExileIncludesLand: false,
        attackedLastTurn: false,
        manaCommitted: false,
        tapTriggerCommitted: false,
        startedTurnUntapped: false,
    };
}

/** Inflate a stored `ScenarioCard` back into an editable draft (inverse of
 *  `draftToCard`) so an existing scenario can be opened in the form. Missing
 *  optionals fall back to the same defaults `emptyCardDraft` uses. */
export function cardToDraft(card: ScenarioCard): CardDraft {
    return {
        name: card.name,
        owner: card.owner,
        token: card.token ?? false,
        zone: card.zone ?? "battlefield",
        count: card.count !== undefined ? String(card.count) : "1",
        tapped: card.tapped ?? false,
        summoningSick: card.summoningSick ?? false,
        counters: Object.entries(card.counters ?? {}).map(([type, count]) => ({
            type,
            count: String(count),
        })),
        damageMarked:
            card.damageMarked !== undefined ? String(card.damageMarked) : "",
        attachedTo: card.attachedTo ?? "",
        copyOf: card.copyOf ?? "",
        position: card.position !== undefined ? String(card.position) : "",
        faceDown: card.faceDown ?? false,
        faceDownExile: card.faceDownExile ?? false,
        castableFromExile: card.castableFromExile ?? false,
        castableFromExileIncludesLand:
            card.castableFromExileIncludesLand ?? false,
        attackedLastTurn: card.attackedLastTurn ?? false,
        manaCommitted: card.manaCommitted ?? false,
        tapTriggerCommitted: card.tapTriggerCommitted ?? false,
        startedTurnUntapped: card.startedTurnUntapped ?? false,
        activations: card.activations,
        abilityResolutions: card.abilityResolutions,
        loyaltyActivations: card.loyaltyActivations,
        animated: card.animated,
        warped: card.warped,
        reboundExiled: card.reboundExiled,
        madnessExiled: card.madnessExiled,
        adventured: card.adventured,
        cloaked: card.cloaked,
        transformed: card.transformed,
        countersAtLeave: card.countersAtLeave,
        putIntoGraveyardThisTurn: card.putIntoGraveyardThisTurn,
        castSpellInGraveyard: card.castSpellInGraveyard,
        controlChangedThisTurn: card.controlChangedThisTurn,
        castRoute: card.castRoute,
        history: card.history,
        zoneChange: card.zoneChange,
        cardChoices: card.cardChoices,
        castPermission: card.castPermission,
        plotted: card.plotted,
        warpExiled: card.warpExiled,
        prepared: card.prepared,
        overlays: card.overlays,
        combatRules: card.combatRules,
        turnStructure: card.turnStructure,
        notedMana: card.notedMana,
        timestamps: card.timestamps,
    };
}

function num(raw: string): number | undefined {
    const trimmed = raw.trim();
    if (trimmed === "") return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
}

/** Collapse an editable draft into a clean `ScenarioCard`, dropping empty and
 *  default-valued fields so the persisted spec carries only what was set. */
export function draftToCard(draft: CardDraft): ScenarioCard {
    const card: ScenarioCard = { name: draft.name.trim(), owner: draft.owner };
    // CR 111.7 — a token only exists on the battlefield, so a token row never
    // carries a zone (the builder ignores one anyway).
    if (draft.token) card.token = true;
    else if (draft.zone !== "battlefield") card.zone = draft.zone;

    const count = num(draft.count);
    if (count !== undefined && count !== 1) card.count = count;
    if (draft.tapped) card.tapped = true;
    if (draft.summoningSick) card.summoningSick = true;

    const counters: Record<string, number> = {};
    for (const c of draft.counters) {
        const key = c.type.trim();
        const value = num(c.count);
        if (key !== "" && value !== undefined) counters[key] = value;
    }
    if (Object.keys(counters).length > 0) card.counters = counters;

    const damage = num(draft.damageMarked);
    if (damage !== undefined && damage !== 0) card.damageMarked = damage;
    const position = num(draft.position);
    if (position !== undefined) card.position = position;

    if (draft.attachedTo.trim() !== "")
        card.attachedTo = draft.attachedTo.trim();
    if (draft.copyOf.trim() !== "") card.copyOf = draft.copyOf.trim();

    if (draft.faceDown) card.faceDown = true;
    if (draft.faceDownExile) card.faceDownExile = true;
    if (draft.castableFromExile) card.castableFromExile = true;
    if (draft.castableFromExileIncludesLand)
        card.castableFromExileIncludesLand = true;
    if (draft.attackedLastTurn) card.attackedLastTurn = true;
    if (draft.manaCommitted) card.manaCommitted = true;
    if (draft.tapTriggerCommitted) card.tapTriggerCommitted = true;
    if (draft.startedTurnUntapped) card.startedTurnUntapped = true;
    // Re-emitted exactly as it was inflated — see `CardDraft.activations`.
    if (draft.activations) card.activations = draft.activations;
    // Re-emitted exactly as it was inflated — see `CardDraft.abilityResolutions`.
    if (draft.abilityResolutions) {
        card.abilityResolutions = draft.abilityResolutions;
    }
    // Re-emitted exactly as it was inflated — see `CardDraft.loyaltyActivations`.
    if (draft.loyaltyActivations) {
        card.loyaltyActivations = draft.loyaltyActivations;
    }
    // Re-emitted exactly as it was inflated — see `CardDraft.animated`.
    if (draft.animated) card.animated = draft.animated;
    // Re-emitted exactly as they were inflated — see `CardDraft.warped`.
    if (draft.warped) card.warped = true;
    if (draft.reboundExiled) card.reboundExiled = true;
    if (draft.madnessExiled) card.madnessExiled = true;
    if (draft.adventured) card.adventured = true;
    if (draft.cloaked) card.cloaked = true;
    if (draft.transformed) card.transformed = true;
    // Re-emitted exactly as they were inflated — see `CardDraft.countersAtLeave`.
    if (draft.countersAtLeave) card.countersAtLeave = draft.countersAtLeave;
    if (draft.putIntoGraveyardThisTurn) {
        card.putIntoGraveyardThisTurn = draft.putIntoGraveyardThisTurn;
    }
    if (draft.castSpellInGraveyard) card.castSpellInGraveyard = true;
    if (draft.controlChangedThisTurn) card.controlChangedThisTurn = true;
    // Re-emitted exactly as it was inflated — see `CardDraft.castRoute`.
    if (draft.castRoute) card.castRoute = draft.castRoute;
    // Re-emitted exactly as it was inflated — see `CardDraft.history`.
    if (draft.history) card.history = draft.history;
    // Re-emitted exactly as it was inflated — see `CardDraft.zoneChange`.
    if (draft.zoneChange) card.zoneChange = draft.zoneChange;
    // Re-emitted exactly as it was inflated — see `CardDraft.cardChoices`.
    if (draft.cardChoices) card.cardChoices = draft.cardChoices;
    // Re-emitted exactly as they were inflated — see `CardDraft.castPermission`.
    if (draft.castPermission) card.castPermission = draft.castPermission;
    if (draft.plotted) card.plotted = true;
    if (draft.warpExiled) card.warpExiled = true;
    if (draft.prepared !== undefined) card.prepared = draft.prepared;
    // Re-emitted exactly as it was inflated — see `CardDraft.overlays`.
    if (draft.overlays) card.overlays = draft.overlays;
    // Re-emitted exactly as it was inflated — see `CardDraft.combatRules`.
    if (draft.combatRules) card.combatRules = draft.combatRules;
    // Re-emitted exactly as it was inflated — see `CardDraft.turnStructure`.
    if (draft.turnStructure) card.turnStructure = draft.turnStructure;
    // Re-emitted exactly as it was inflated — see `CardDraft.notedMana`.
    if (draft.notedMana) card.notedMana = draft.notedMana;
    // Re-emitted exactly as it was inflated — see `CardDraft.timestamps`.
    if (draft.timestamps) card.timestamps = draft.timestamps;

    return card;
}

// ---- Spec-level draft (issue #3463) ----------------------------------------
//
// The same string-while-editing treatment `CardDraft` gives a card row, applied
// to the SPEC-LEVEL knobs. Every field here is `form-owned` in
// `scenario-spec-ownership.ts`; the pair below is the round trip that
// classification promises — `specToDraft` inflates a loaded row, `draftToSpec`
// collapses the draft back to a minimal spec, and a field that survives one and
// not the other is a field an edit silently rewrites.

/** A per-seat numeric pair kept as strings while editing (`poison`, `life`,
 *  `experience`, `landsPlayed` and the two spells-cast tallies all share the
 *  spec's `{ me?, opp? }` shape). */
export type SeatPairDraft = { me: string; opp: string };

/** A per-seat BOOLEAN pair (issue #3450): the Arboria qualifying-action flags
 *  and Revolt. Two checkboxes, so unlike `SeatPairDraft` there is no "blank"
 *  state to hold — false is the spec's own absence, because the builder
 *  CLEARS all three before seeding. */
export type SeatFlagPairDraft = { me: boolean; opp: boolean };

/** Editable form representation of the spec-level fields of `ScenarioSpec`
 *  (everything except `cards`, which the card repeater owns). */
export type SpecDraft = {
    phase: string;
    landCount: string;
    libraryCount: string;
    /** CR 400.2 (issue #3452) — cards of UNKNOWN identity each seat holds,
     *  added to whatever the card list places in that hand. They rebuild as
     *  opaque placeholders, so they give the hand its SIZE and nothing else. */
    hiddenHand: SeatPairDraft;
    turn: string;
    markLastDrawn: boolean;
    rngSeed: string;
    poison: SeatPairDraft;
    speed: SeatPairDraft;
    enduringStory: SeatFlagPairDraft;
    life: SeatPairDraft;
    experience: SeatPairDraft;
    energy: SeatPairDraft;
    /** CR 305.2 (issue #3446) — lands already played this turn, per seat. */
    landsPlayed: SeatPairDraft;
    /** CR 305.2 / 305.1 — the resolved-effect extra land drops and the
     *  "can't play lands this turn" lock, per seat. */
    extraLandDropsThisTurn: SeatPairDraft;
    cannotPlayLandsThisTurn: SeatFlagPairDraft;
    /** CR 601.2i / 118.9 (issue #3449) — what each seat has already cast:
     *  this turn, and this game (the latter gates Once Upon a Time's free
     *  cast, so it is legality, not flavour). */
    spellsCastThisTurn: SeatPairDraft;
    spellsCastThisGame: SeatPairDraft;
    /** CR 702.40a (issue #3449) — the Storm count, spells cast by ANY player
     *  this turn. */
    stormCount: string;
    /** CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453) — what has already
     *  happened this turn: damage taken (and the artifact-sourced share of
     *  it), life gained, creatures died, and whether anyone attacked. */
    damageDealtToPlayerThisTurn: SeatPairDraft;
    artifactDamageToPlayerThisTurn: SeatPairDraft;
    lifeGainedThisTurn: SeatPairDraft;
    deathsThisTurn: string;
    permanentsToGraveyardThisTurn: string;
    creatureAttackedThisTurn: boolean;
    /** CR 508.1c (issue #3450) — Arboria's qualifying-action flags: whether
     *  each seat cast a spell or put a nontoken permanent onto the
     *  battlefield this turn, and whether it did so LAST turn — the one that
     *  decides whether that player can be attacked at all. */
    qualifyingActionThisTurn: SeatFlagPairDraft;
    qualifyingActionLastTurn: SeatFlagPairDraft;
    /** CR 500.1 (issue #3450) — turns each seat has taken. */
    turnsTaken: SeatPairDraft;
    /** Revolt, an ability word (CR 207.2c) — a permanent each seat controlled
     *  left the battlefield this turn. */
    revolt: SeatFlagPairDraft;
    /** Landfall, an ability word (CR 207.2c) — a land entered the
     *  battlefield under each seat's control this turn. */
    landfall: SeatFlagPairDraft;
    /** CR 102.1 / 117.1 (issue #3454) — the turn holder and the priority
     *  holder. `""` is the spec's own "absent", which the builder reads as
     *  "leave the base state's turn holder alone"; it is a real, selectable
     *  value here, not a placeholder. */
    activePlayer: "" | "me" | "opp";
    priority: "" | "me" | "opp";
    /** CR 103.1 — the seat on the play. `""` is the spec's "absent": who
     *  started is unknown, and the board infers it from the turn counts. */
    startingPlayer: "" | "me" | "opp";
    /** CR 117.4 (issue #3454) — passes already banked. */
    passCount: string;
    companion: { name: string; owner: "me" | "opp"; used: boolean };
};

const EMPTY_SEAT_PAIR: SeatPairDraft = { me: "", opp: "" };
const EMPTY_SEAT_FLAG_PAIR: SeatFlagPairDraft = { me: false, opp: false };

/** A fresh, wholly empty spec draft — every knob unset, which collapses to a
 *  spec carrying nothing but `cards`. */
export function emptySpecDraft(): SpecDraft {
    return {
        phase: "",
        landCount: "",
        libraryCount: "",
        hiddenHand: { ...EMPTY_SEAT_PAIR },
        turn: "",
        markLastDrawn: false,
        rngSeed: "",
        poison: { ...EMPTY_SEAT_PAIR },
        speed: { ...EMPTY_SEAT_PAIR },
        enduringStory: { ...EMPTY_SEAT_FLAG_PAIR },
        life: { ...EMPTY_SEAT_PAIR },
        experience: { ...EMPTY_SEAT_PAIR },
        energy: { ...EMPTY_SEAT_PAIR },
        landsPlayed: { ...EMPTY_SEAT_PAIR },
        extraLandDropsThisTurn: { ...EMPTY_SEAT_PAIR },
        cannotPlayLandsThisTurn: { ...EMPTY_SEAT_FLAG_PAIR },
        spellsCastThisTurn: { ...EMPTY_SEAT_PAIR },
        spellsCastThisGame: { ...EMPTY_SEAT_PAIR },
        stormCount: "",
        damageDealtToPlayerThisTurn: { ...EMPTY_SEAT_PAIR },
        artifactDamageToPlayerThisTurn: { ...EMPTY_SEAT_PAIR },
        lifeGainedThisTurn: { ...EMPTY_SEAT_PAIR },
        deathsThisTurn: "",
        permanentsToGraveyardThisTurn: "",
        creatureAttackedThisTurn: false,
        qualifyingActionThisTurn: { ...EMPTY_SEAT_FLAG_PAIR },
        qualifyingActionLastTurn: { ...EMPTY_SEAT_FLAG_PAIR },
        turnsTaken: { ...EMPTY_SEAT_PAIR },
        revolt: { ...EMPTY_SEAT_FLAG_PAIR },
        landfall: { ...EMPTY_SEAT_FLAG_PAIR },
        activePlayer: "",
        priority: "",
        startingPlayer: "",
        passCount: "",
        companion: { name: "", owner: "me", used: false },
    };
}

function seatPairToDraft(
    pair: { me?: number; opp?: number } | undefined
): SeatPairDraft {
    return {
        me: pair?.me !== undefined ? String(pair.me) : "",
        opp: pair?.opp !== undefined ? String(pair.opp) : "",
    };
}

/** The flag counterpart of `seatPairToDraft` (issue #3450): an absent pair,
 *  or an absent side of one, is `false` — the value the builder's clear
 *  leaves, so the round trip through the form changes no board. */
function seatFlagPairToDraft(
    pair: { me?: boolean; opp?: boolean } | undefined
): SeatFlagPairDraft {
    return { me: pair?.me === true, opp: pair?.opp === true };
}

/** Inflate the spec-level fields of a stored spec into an editable draft
 *  (inverse of `draftToSpec`), so an existing scenario opens in the form with
 *  every knob it carried already filled in. */
export function specToDraft(spec: ScenarioSpec | null): SpecDraft {
    const draft = emptySpecDraft();
    if (!spec) return draft;
    if (spec.phase !== undefined) draft.phase = spec.phase;
    if (spec.landCount !== undefined) draft.landCount = String(spec.landCount);
    if (spec.libraryCount !== undefined)
        draft.libraryCount = String(spec.libraryCount);
    draft.hiddenHand = seatPairToDraft(spec.hiddenHand);
    if (spec.turn !== undefined) draft.turn = String(spec.turn);
    draft.markLastDrawn = spec.markLastDrawn ?? false;
    if (spec.rngSeed !== undefined) draft.rngSeed = String(spec.rngSeed);
    draft.poison = seatPairToDraft(spec.poison);
    draft.speed = seatPairToDraft(spec.speed);
    draft.enduringStory = seatFlagPairToDraft(spec.enduringStory);
    draft.life = seatPairToDraft(spec.life);
    draft.experience = seatPairToDraft(spec.experience);
    draft.energy = seatPairToDraft(spec.energy);
    draft.landsPlayed = seatPairToDraft(spec.landsPlayed);
    draft.extraLandDropsThisTurn = seatPairToDraft(spec.extraLandDropsThisTurn);
    draft.cannotPlayLandsThisTurn = seatFlagPairToDraft(
        spec.cannotPlayLandsThisTurn
    );
    draft.spellsCastThisTurn = seatPairToDraft(spec.spellsCastThisTurn);
    draft.spellsCastThisGame = seatPairToDraft(spec.spellsCastThisGame);
    if (spec.stormCount !== undefined)
        draft.stormCount = String(spec.stormCount);
    draft.damageDealtToPlayerThisTurn = seatPairToDraft(
        spec.damageDealtToPlayerThisTurn
    );
    draft.artifactDamageToPlayerThisTurn = seatPairToDraft(
        spec.artifactDamageToPlayerThisTurn
    );
    draft.lifeGainedThisTurn = seatPairToDraft(spec.lifeGainedThisTurn);
    if (spec.deathsThisTurn !== undefined)
        draft.deathsThisTurn = String(spec.deathsThisTurn);
    if (spec.permanentsToGraveyardThisTurn !== undefined)
        draft.permanentsToGraveyardThisTurn = String(
            spec.permanentsToGraveyardThisTurn
        );
    draft.creatureAttackedThisTurn = spec.creatureAttackedThisTurn ?? false;
    draft.qualifyingActionThisTurn = seatFlagPairToDraft(
        spec.qualifyingActionThisTurn
    );
    draft.qualifyingActionLastTurn = seatFlagPairToDraft(
        spec.qualifyingActionLastTurn
    );
    draft.turnsTaken = seatPairToDraft(spec.turnsTaken);
    draft.revolt = seatFlagPairToDraft(spec.revolt);
    draft.landfall = seatFlagPairToDraft(spec.landfall);
    if (spec.activePlayer !== undefined) draft.activePlayer = spec.activePlayer;
    if (spec.priority !== undefined) draft.priority = spec.priority;
    if (spec.startingPlayer !== undefined) {
        draft.startingPlayer = spec.startingPlayer;
    }
    if (spec.passCount !== undefined) draft.passCount = String(spec.passCount);
    if (spec.companion) {
        draft.companion = {
            name: spec.companion.name,
            owner: spec.companion.owner ?? "me",
            used: spec.companion.used ?? false,
        };
    }
    return draft;
}

/** Collapse a per-seat draft, omitting a side left blank and the whole field
 *  when neither side parses — the spec stays minimal, and an untouched knob
 *  never writes `{}` onto the row. */
function seatPairFromDraft(
    pair: SeatPairDraft
): { me?: number; opp?: number } | undefined {
    const out: { me?: number; opp?: number } = {};
    const me = num(pair.me);
    const opp = num(pair.opp);
    if (me !== undefined) out.me = me;
    if (opp !== undefined) out.opp = opp;
    return me === undefined && opp === undefined ? undefined : out;
}

/** Collapse a per-seat FLAG draft (issue #3450): only a `true` side is
 *  written, and a pair with neither side set is omitted entirely — false is
 *  what the builder's clear already leaves, so writing it would add noise to
 *  every row without changing a single board. */
function seatFlagPairFromDraft(
    pair: SeatFlagPairDraft
): { me?: boolean; opp?: boolean } | undefined {
    const out: { me?: boolean; opp?: boolean } = {};
    if (pair.me) out.me = true;
    if (pair.opp) out.opp = true;
    return pair.me || pair.opp ? out : undefined;
}

/**
 * Collapse the spec-level draft into the `ScenarioSpec` fields it owns,
 * dropping every knob left blank. The result is spread beside `cards` by the
 * form; `assembleScenarioSpec` (`scenario-spec-ownership.ts`) then folds in any
 * `preserved` field of the loaded row.
 */
export function draftToSpec(draft: SpecDraft): Omit<ScenarioSpec, "cards"> {
    const spec: Omit<ScenarioSpec, "cards"> = {};
    if (draft.phase !== "") spec.phase = draft.phase;
    const land = num(draft.landCount);
    if (land !== undefined) spec.landCount = land;
    const library = num(draft.libraryCount);
    if (library !== undefined) spec.libraryCount = library;
    const turn = num(draft.turn);
    if (turn !== undefined) spec.turn = turn;
    if (draft.markLastDrawn) spec.markLastDrawn = true;
    const seed = num(draft.rngSeed);
    if (seed !== undefined) spec.rngSeed = seed;

    const hiddenHand = seatPairFromDraft(draft.hiddenHand);
    if (hiddenHand) spec.hiddenHand = hiddenHand;
    const poison = seatPairFromDraft(draft.poison);
    if (poison) spec.poison = poison;
    const speed = seatPairFromDraft(draft.speed);
    if (speed) spec.speed = speed;
    const enduringStory = seatFlagPairFromDraft(draft.enduringStory);
    if (enduringStory) spec.enduringStory = enduringStory;
    const life = seatPairFromDraft(draft.life);
    if (life) spec.life = life;
    const experience = seatPairFromDraft(draft.experience);
    if (experience) spec.experience = experience;
    const energy = seatPairFromDraft(draft.energy);
    if (energy) spec.energy = energy;
    const landsPlayed = seatPairFromDraft(draft.landsPlayed);
    if (landsPlayed) spec.landsPlayed = landsPlayed;
    const extraDrops = seatPairFromDraft(draft.extraLandDropsThisTurn);
    if (extraDrops) spec.extraLandDropsThisTurn = extraDrops;
    const landsLocked = seatFlagPairFromDraft(draft.cannotPlayLandsThisTurn);
    if (landsLocked) spec.cannotPlayLandsThisTurn = landsLocked;
    const castThisTurn = seatPairFromDraft(draft.spellsCastThisTurn);
    if (castThisTurn) spec.spellsCastThisTurn = castThisTurn;
    const castThisGame = seatPairFromDraft(draft.spellsCastThisGame);
    if (castThisGame) spec.spellsCastThisGame = castThisGame;
    const stormCount = num(draft.stormCount);
    if (stormCount !== undefined) spec.stormCount = stormCount;
    const damageTaken = seatPairFromDraft(draft.damageDealtToPlayerThisTurn);
    if (damageTaken) spec.damageDealtToPlayerThisTurn = damageTaken;
    const artifactDamage = seatPairFromDraft(
        draft.artifactDamageToPlayerThisTurn
    );
    if (artifactDamage) spec.artifactDamageToPlayerThisTurn = artifactDamage;
    const lifeGained = seatPairFromDraft(draft.lifeGainedThisTurn);
    if (lifeGained) spec.lifeGainedThisTurn = lifeGained;
    const deaths = num(draft.deathsThisTurn);
    if (deaths !== undefined) spec.deathsThisTurn = deaths;
    const permanentsToGraveyard = num(draft.permanentsToGraveyardThisTurn);
    if (permanentsToGraveyard !== undefined)
        spec.permanentsToGraveyardThisTurn = permanentsToGraveyard;
    if (draft.creatureAttackedThisTurn) spec.creatureAttackedThisTurn = true;
    const qaThisTurn = seatFlagPairFromDraft(draft.qualifyingActionThisTurn);
    if (qaThisTurn) spec.qualifyingActionThisTurn = qaThisTurn;
    const qaLastTurn = seatFlagPairFromDraft(draft.qualifyingActionLastTurn);
    if (qaLastTurn) spec.qualifyingActionLastTurn = qaLastTurn;
    const turnsTaken = seatPairFromDraft(draft.turnsTaken);
    if (turnsTaken) spec.turnsTaken = turnsTaken;
    const revolt = seatFlagPairFromDraft(draft.revolt);
    if (revolt) spec.revolt = revolt;
    const landfall = seatFlagPairFromDraft(draft.landfall);
    if (landfall) spec.landfall = landfall;

    if (draft.activePlayer !== "") spec.activePlayer = draft.activePlayer;
    if (draft.priority !== "") spec.priority = draft.priority;
    if (draft.startingPlayer !== "") {
        spec.startingPlayer = draft.startingPlayer;
    }
    const passCount = num(draft.passCount);
    if (passCount !== undefined) spec.passCount = passCount;

    const companionName = draft.companion.name.trim();
    if (companionName !== "") {
        spec.companion = {
            name: companionName,
            owner: draft.companion.owner,
            ...(draft.companion.used ? { used: true } : {}),
        };
    }
    return spec;
}
