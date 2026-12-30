// Human-readable label for a Bot Move (DecisionTrace debug view).
//
// The DecisionTrace lists the candidate moves the Brain weighed at a decision;
// a raw `Move` (cardInstanceId + TargetSelection[]) is unreadable, so this turns
// it into "cast Braingeyser → You (X=4)" by resolving instance ids to card names
// and target ids to player / permanent labels. PURE: a read-only projection of
// `state`, no mutation. Used only off the authoritative path.

import { damageSourceCard } from "./damageSourceChoice";
import { isOffBoardSourceId } from "./damageSourceIdentity";
import { findCardInAnyZone } from "./lookup";
import { outsideGamePool } from "./outsideGame";
import type { CardInstanceState, GameState } from "./state";
import type { Move } from "./moves";
import type { TargetSelection } from "../cards/types";
import { tryGetDefinition } from "../cards";
import { copyExceptName } from "../cards/cardNames";
import { playLandFaceDefinition } from "./modalLandPlay";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import {
    getManaTapOptionsDetailed,
    manaGateBattlefields,
    permanentGiveUpCostLegs,
} from "./constants";
import { MANA_COLORS } from "./manaColors";
import { getProducibleManaSourceView } from "./rules";
import { getAlternativeCost } from "./alternativeCost";
import { isLoyaltyAbility } from "./loyalty";

type Named = { id: string; card: Record<string, unknown> };

/** Best-effort card name for an instance/stack item, mirroring rules.ts: prefer
 *  an inlined `name` (legacy fixtures), else the registry, else the instance id. */
function cardName(obj: Named): string {
    // CR 707.9b — a copy's "except its name is X" is its name.
    const excepted = copyExceptName(
        obj as { faceDown?: boolean; copyExcept?: { name?: string } }
    );
    if (excepted) return excepted;
    const inlined = (obj.card as { name?: string }).name;
    if (inlined) return inlined;
    const id = (obj.card as { id?: string }).id;
    return (id ? tryGetDefinition(id)?.name : undefined) ?? obj.id;
}

/** The card instance `id` wherever a Move can name it: in any zone, or among
 *  the cards a player may play from outside the game (CR 400.11b), which is
 *  not a zone. */
function findNamedCard(
    state: GameState,
    id: string
): CardInstanceState | undefined {
    const inZone = findCardInAnyZone(state, id);
    if (inZone) return inZone;
    for (let i = 0; i < state.players.length; i++) {
        const outside = outsideGamePool(state.players[i]).find(
            (c) => c.id === id
        );
        if (outside) return outside;
    }
    return undefined;
}

/** The name of the card instance `id` wherever it sits in `state` — or of the
 *  source of damage it keys (CR 609.7a: a departed object, an emblem) — else
 *  the id itself. */
export function instanceName(state: GameState, id: string): string {
    const c = findNamedCard(state, id);
    if (c) return cardName(c);
    const emblem = state.emblems?.find((e) => e.id === id);
    if (emblem) return emblem.name;
    const source = isOffBoardSourceId(id)
        ? damageSourceCard(state, id)
        : undefined;
    return source ? cardName(source) : id;
}

/** CR 712.9 — the name a `play-land` Move puts onto the battlefield: the
 *  chosen FACE's, which for every land that is not modal is the card's own. */
function playLandMoveName(
    state: GameState,
    move: Extract<Move, { kind: "play-land" }>
): string {
    const card = findNamedCard(state, move.cardInstanceId);
    if (!card) return move.cardInstanceId;
    const faceDef = playLandFaceDefinition(card, move.face ?? "front");
    return faceDef?.name ?? cardName(card);
}

function playerLabel(state: GameState, id: string): string {
    return state.players.find((p) => p.id === id)?.name ?? id;
}

/** How a describer names a card instance: `instanceName` by default; a
 *  reader-facing caller may tell same-named permanents apart
 *  (`convex/gre/ai/verdicts/readerLabel.ts`, issue #11967). */
export type InstanceNamer = (state: GameState, id: string) => string;

/** The gerund for the permanents a cost gives up, by the action every leg
 *  that names them agrees on: "sacrificing" (CR 701.21a), "exiling"
 *  (CR 701.13a), "returning" for a return to hand.
 *  A permanent leg that only turns its picks sideways reads "tapping".
 *  Legs that disagree — or picks beyond what the legs ask for, a static
 *  sacrifice tax riding the same selection — read "giving up". */
function giveUpVerb(actions: readonly string[], extraPicks: boolean): string {
    const kinds = new Set(actions);
    if (kinds.size === 0) return "sacrificing";
    if (kinds.size > 1 || (extraPicks && !kinds.has("sacrifice")))
        return "giving up";
    const only = [...kinds][0];
    return only === "return"
        ? "returning"
        : only === "exile"
          ? "exiling"
          : only === "tap"
            ? "tapping"
            : "sacrificing";
}

/** ` (sacrificing Dryad Arbor; discarding Lightning Bolt)` — the phrases of a
 *  move's cost picks, or `""` when it carries none. */
function costPhrase(
    phrases: { verb: string; ids: readonly string[] | undefined }[],
    state: GameState,
    nameOf: InstanceNamer
): string {
    const said: string[] = [];
    for (let i = 0; i < phrases.length; i++) {
        const { verb, ids } = phrases[i];
        if (!ids || ids.length === 0) continue;
        said.push(`${verb} ${ids.map((id) => nameOf(state, id)).join(", ")}`);
    }
    return said.length > 0 ? ` (${said.join("; ")})` : "";
}

/** CR 602.2b / 601.2h — the cards an activation's cost gives up, in the words
 *  of the leg that names them. The permanents ride one pick list whatever the
 *  leg does with them, so its action is read off the ability's cost. */
function activationCostPhrase(
    state: GameState,
    move: Extract<Move, { kind: "activate-ability" }>,
    nameOf: InstanceNamer
): string {
    const picks = move.costPicks;
    if (!picks) return "";
    const victims = picks.sacrificeIds ?? [];
    let verb = "sacrificing";
    if (victims.length > 0) {
        const source = findNamedCard(state, move.cardInstanceId);
        const cost = source
            ? getEffectiveActivatedAbilities(source).find(
                  (r) => r.ability.id === move.abilityId
              )?.ability.cost
            : undefined;
        if (cost) {
            const legs = permanentGiveUpCostLegs(cost);
            const actions = legs.map((l) => l.action as string);
            let asked = legs.reduce((n, l) => n + l.count, 0);
            if (cost.returnUnblockedAttacker) {
                actions.push("return");
                asked += 1;
            }
            verb = giveUpVerb(actions, victims.length > asked);
        }
    }
    return costPhrase(
        [
            { verb, ids: victims },
            { verb: "discarding", ids: picks.discardIds },
            {
                verb: "exiling from graveyard",
                ids: picks.exileFromGraveyard?.cardInstanceIds,
            },
            { verb: "tapping", ids: picks.tapOtherIds },
        ],
        state,
        nameOf
    );
}

/** CR 601.2h — the cards a cast's additional and alternative costs give up.
 *  The permanents a chosen alternative cost or a paid kicker returns (Daze,
 *  Arctic Merfolk) ride the same pick list as a sacrifice, so its action is
 *  read off those legs. */
function castCostPhrase(
    state: GameState,
    move: Extract<Move, { kind: "cast-spell" }>,
    nameOf: InstanceNamer
): string {
    const picks = move.castCostPicks;
    if (!picks) return "";
    const victims = picks.sacrificeIds ?? [];
    let verb = "sacrificing";
    if (victims.length > 0) {
        const card = findNamedCard(state, move.cardInstanceId);
        const defId = card ? (card.card as { id?: string }).id : undefined;
        const def = (defId ? tryGetDefinition(defId) : undefined) ?? undefined;
        const actions: string[] = [];
        // A threshold leg ("creatures with total power N") asks for no fixed
        // count, so extra picks beside it cannot be told apart.
        let asked = 0;
        const addLeg = (
            leg: { action: string; count: unknown } | undefined,
            times: number
        ) => {
            if (!leg) return;
            actions.push(leg.action);
            asked +=
                typeof leg.count === "number" ? leg.count * times : Infinity;
        };
        const alt = move.alternativeCostId
            ? getAlternativeCost(def, move.alternativeCostId)
            : undefined;
        addLeg(alt?.permanent, 1);
        const paid = Object.entries(move.kickerPayments ?? {});
        for (let i = 0; i < paid.length; i++) {
            const [kickerId, times] = paid[i];
            if (times <= 0) continue;
            addLeg(
                def?.kickers?.find((k) => k.id === kickerId)?.permanent,
                times
            );
        }
        // Picks beyond those legs pay the card's own sacrifice cost or a
        // static sacrifice tax riding the same selection.
        verb = giveUpVerb(actions, victims.length > asked);
    }
    const exiled = picks.additionalCostCardId
        ? [picks.additionalCostCardId, ...(picks.exileCostCardIds ?? [])]
        : picks.exileCostCardIds;
    return costPhrase(
        [
            { verb, ids: victims },
            { verb: "exiling", ids: exiled },
        ],
        state,
        nameOf
    );
}

/** CR 602.1a — an ability's printed activation cost, everything before the
 *  colon, reminder text set aside; a keyword ability with no colon
 *  ("Equip {1}") is its own name. A text-less (granted) ability reads its id
 *  in words. */
function printedCostName(ability: { id: string; oracleText?: string }): string {
    const text = (ability.oracleText ?? "").replace(/\s*\([^)]*\)/g, "").trim();
    if (text === "") return ability.id.replace(/[-_]+/g, " ").trim();
    const colon = text.indexOf(":");
    return (colon >= 0 ? text.slice(0, colon) : text).replace(/\.$/, "").trim();
}

/** The ability an activation activates, named the way players say it.
 *  A loyalty ability by its loyalty cost, signed as printed (` +2`, ` 0`,
 *  ` −5`, CR 606.2), always; any other ability by its printed activation
 *  cost (` (Discard a card)`, CR 602.1a), only when its source has more than
 *  one activated ability. Abilities of one permanent that share a name are
 *  numbered in printed order (` +1 (1)`, ` ({1}) (2)`). `""` when nothing
 *  needs telling apart or the ability is not the source's. */
function abilityNameLabel(
    state: GameState,
    move: Extract<Move, { kind: "activate-ability" }>
): string {
    const source = findNamedCard(state, move.cardInstanceId);
    if (!source) return "";
    const abilities = getEffectiveActivatedAbilities(source);
    const names: { id: string; name: string; loyalty: boolean }[] = [];
    for (let i = 0; i < abilities.length; i++) {
        const { ability } = abilities[i];
        if (isLoyaltyAbility(ability)) {
            const cost = ability.cost.loyalty ?? 0;
            const signed =
                cost > 0 ? `+${cost}` : cost < 0 ? `\u2212${-cost}` : "0";
            names.push({ id: ability.id, name: signed, loyalty: true });
        } else {
            names.push({
                id: ability.id,
                name: printedCostName(ability),
                loyalty: false,
            });
        }
    }
    const own = names.find((a) => a.id === move.abilityId);
    if (!own) return "";
    if (!own.loyalty && names.length < 2) return "";
    const said = own.loyalty ? ` ${own.name}` : ` (${own.name})`;
    const twins = names.filter(
        (a) => a.loyalty === own.loyalty && a.name === own.name
    );
    return twins.length > 1 ? `${said} (${twins.indexOf(own) + 1})` : said;
}

/** A target named as a trace reads it: a player by name, a card by its name. */
export function targetLabel(
    state: GameState,
    t: TargetSelection,
    nameOf: InstanceNamer = instanceName
): string {
    switch (t.type) {
        case "player":
            return playerLabel(state, t.id);
        case "permanent":
        case "graveyard-card":
        case "hand-card":
            return nameOf(state, t.id);
        case "spell": {
            const item = state.stack.find((s) => s.id === t.id);
            return item ? cardName(item) : `spell ${t.id}`;
        }
    }
}

function withTargets(
    state: GameState,
    targets: TargetSelection[],
    nameOf: InstanceNamer
): string {
    if (targets.length === 0) return "";
    return ` → ${targets.map((t) => targetLabel(state, t, nameOf)).join(", ")}`;
}

/** CR 605.1a / 106.1 — the mana a standalone mana-ability activation adds,
 *  as `{U}{B}`: the source's option at `manaChoiceIndex` (the index the tap
 *  mutations resolve, `getProducibleManaSourceView`), or its only option when
 *  the move carries none (a float carries no index exactly when its source
 *  has one option, `needIndex`). `mana` when the source or option is gone. */
function floatManaText(
    state: GameState,
    move: Extract<Move, { kind: "activate-mana-ability" }>
): string {
    const owner = state.players.find((p) =>
        p.battlefield.some((c) => c.id === move.cardInstanceId)
    );
    const card = owner?.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!owner || !card) return "mana";
    const option = getProducibleManaSourceView(
        { ...card, isTapped: false },
        owner.id,
        manaGateBattlefields(state),
        state
    ).detailed[move.manaChoiceIndex ?? 0];
    const text = option
        ? MANA_COLORS.map((c) => `{${c}}`.repeat(option.mana[c] ?? 0)).join("")
        : "";
    return text || "mana";
}

/** The mana a standalone activation's option makes, as `{G}{G}{G}`: the
 *  option at `manaChoiceIndex` of the unified MANUAL list the tap mutations
 *  resolve it against (`getManaTapOptionsDetailed`), which also holds the
 *  options no payment plan reads. `mana` when the source or option is gone. */
function manualOptionManaText(
    state: GameState,
    move: Extract<Move, { kind: "activate-mana-ability" }>
): string {
    const owner = state.players.find((p) =>
        p.battlefield.some((c) => c.id === move.cardInstanceId)
    );
    const card = owner?.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!owner || !card) return "mana";
    const option = getManaTapOptionsDetailed(
        card,
        owner.id,
        manaGateBattlefields(state),
        undefined,
        state.continuousEffects,
        state
    )[move.manaChoiceIndex ?? 0];
    const text = option
        ? MANA_COLORS.map((c) => `{${c}}`.repeat(option.mana[c] ?? 0)).join("")
        : "";
    return text || "mana";
}

/** The labels of the options an "as it enters" answer picks, joined — or
 *  undefined when `move` answers no such choice, or picks something that is
 *  not one of its options (a card) or is a player. */
function asEntersOptionLabels(
    move: Extract<Move, { kind: "resolution-choice" }>,
    state: GameState
): string | undefined {
    const choice = (state.pendingChoices ?? []).find(
        (c) =>
            c.choiceId === move.choiceId && c.stackItemId === move.stackItemId
    );
    if (choice?.asEntersCardId === undefined || !choice.options)
        return undefined;
    if (move.cardInstanceIds.length === 0) return undefined;
    const labels: string[] = [];
    for (let i = 0; i < move.cardInstanceIds.length; i++) {
        const option = choice.options.find(
            (o) => o.id === move.cardInstanceIds[i]
        );
        // A player's option is labelled with a per-game nickname: it keeps
        // the generic sentence, as every player answer does.
        if (!option || state.players.some((p) => p.id === option.id)) {
            return undefined;
        }
        labels.push(option.label);
    }
    return labels.join(", ");
}

/** A short, human-readable description of `move` in the context of `state`.
 *  `nameOf` names card instances (default `instanceName`, the trace's own). */
export function describeMove(
    move: Move,
    state: GameState,
    nameOf: InstanceNamer = instanceName
): string {
    switch (move.kind) {
        case "pass":
            return "pass";
        case "mulligan":
            return move.decision === "keep"
                ? "keep hand"
                : move.decision === "exile-hand"
                  ? "exile hand and redraw"
                  : "mulligan";
        case "mulligan-bottom":
            return `bottom ${move.cardInstanceIds.length} card${
                move.cardInstanceIds.length === 1 ? "" : "s"
            }`;
        case "resolution-choice": {
            // CR 614.12a — an "as it enters" choice's answers are options
            // (a creature type, a basic land type, a mode), not cards: each
            // is named by its label, so two answers never read alike.
            const asEnters = asEntersOptionLabels(move, state);
            if (asEnters) return `as it enters, choose ${asEnters}`;
            const kept = move.cardInstanceIds.length;
            // CR 701.22 / 701.25 / 701.44a (issue #2996) — an `order-top`
            // answer is a PARTITION, and the whole decision is which half a
            // card lands in. A label that counted only the kept half rendered
            // "keep the dead card" and "bin the dead card" identically in the
            // DecisionTrace, which is the one place a preference change like
            // this is read back.
            const binned = move.secondZoneIds?.length ?? 0;
            const keptLabel = `resolve choice (${kept} card${
                kept === 1 ? "" : "s"
            })`;
            return binned > 0
                ? `${keptLabel}, ${binned} to 2nd zone`
                : keptLabel;
        }
        case "may-pay":
            return move.accept ? "pay optional cost" : "decline optional cost";
        case "land-entry":
            return move.accept
                ? "pay to enter untapped"
                : "enter tapped (decline)";
        case "draw-replacement":
            return move.accept
                ? "pay life to bin revealed card"
                : "let them draw (decline)";
        case "replacement-order": {
            const option = state.pendingChoices?.[0]?.options?.find(
                (o) => o.id === move.optionId
            );
            return `apply first: ${option?.label ?? move.optionId}`;
        }
        case "miracle-reveal":
            return move.reveal
                ? "reveal for miracle"
                : "keep it hidden (decline miracle)";
        case "name-card":
            return `name a card (${move.cardName})`;
        case "number-choice":
            // CR 107.3f (issue #1701) — amount 0 IS the decline, so it is
            // described as one rather than as "nominate 0".
            // CR 608.2g (issue #3569) — the taps that fund it are part of the
            // decision, so the trace names them: two nominations of the same
            // amount, one from the pool and one off three lands, are different
            // moves and a trace that reads them identically hides which one
            // the search took.
            return move.amount === 0
                ? "nominate nothing (decline)"
                : `nominate ${move.amount}${
                      move.tapPlan && move.tapPlan.length > 0
                          ? ` (tapping ${move.tapPlan.length})`
                          : ""
                  }`;
        case "random-reveal-ack":
            return "acknowledge coin flip";
        case "madness-decline":
            return "decline madness cast (to graveyard)";
        case "rebound-decline":
            return "decline rebound cast (remains exiled)";
        case "submit-target":
            // CR 603.3d / 115.7 / 707.10c (issue #2283) — the standalone answer
            // to an engine-raised target selection.
            return move.targets.length === 0
                ? "choose no targets"
                : `target ${move.targets
                      .map((t) => targetLabel(state, t, nameOf))
                      .join(", ")}`;
        case "play-land":
            // CR 712.9 — a modal land play names the FACE that enters, not
            // the card in hand: "play Sink into Stupor" and "play Soporific
            // Springs" are two different lines, and a trace that printed the
            // same string for both would make the `land // land` pair
            // indistinguishable in exactly the log a bot decision is debugged
            // from.
            return `play ${playLandMoveName(state, move)}`;
        case "summon-companion":
            return "summon companion";
        // CR 116.2b / 702.37e — the turn-face-up special action. Names the
        // permanent by its FACE-DOWN identity ("face-down creature"), which is
        // what `instanceName` reads off the sentinel def: a trace line that
        // printed the real card would leak the very identity the mechanic
        // hides, and traces are read while a game is live.
        case "turn-face-up":
            return `turn face up ${nameOf(state, move.cardInstanceId)}`;
        // CR 116.2k / 702.170a — the plot special action; a hand card, named
        // for the trace like a cast.
        case "plot":
            return `plot ${nameOf(state, move.cardInstanceId)}`;
        // CR 709.5e — the unlock special action; a public permanent, named
        // with the half being unlocked.
        case "unlock-half":
            return `unlock ${move.side} half of ${nameOf(state, move.cardInstanceId)}`;
        // CR 116.2h / 702.143a — the foretell special action; the actor's own
        // hand card, so the trace may name it.
        case "foretell":
            return `foretell ${nameOf(state, move.cardInstanceId)}`;
        // CR 116.2f / 702.62a — the suspend special action; the actor's own
        // hand card, exiled face up.
        case "suspend":
            return `suspend ${nameOf(state, move.cardInstanceId)}`;
        case "cast-spell": {
            const name = nameOf(state, move.cardInstanceId);
            const x = move.chosenX !== undefined ? ` (X=${move.chosenX})` : "";
            // CR 118.9 / 702.103a — an alternative-cost cast is a DIFFERENT
            // move from the plain one and must read as such in a trace: "cast
            // Springheart Nantuko" and "cast Springheart Nantuko [bestow]
            // target Grizzly Bears" are two lines a reader has to tell apart.
            const alt = move.alternativeCostId
                ? ` [${move.alternativeCostId}]`
                : "";
            // CR 702.33 Kicker / CR 702.27a Buyback (issue #2081) — surface
            // which of these this variant pays: two `cast-spell` moves for the
            // same card that differ only in `kickerPayments`/`buybackPaid`
            // must read as different lines, or a blade/trace reader cannot
            // tell which one the bot picked.
            const kicker = move.kickerPayments
                ? ` [kicker:${Object.entries(move.kickerPayments)
                      .map(([id, n]) => `${id}=${n}`)
                      .join(",")}]`
                : "";
            const buyback = move.buybackPaid ? " [buyback]" : "";
            // CR 601.3 (issue #2971) — WHERE the cast comes from is a different
            // decision from what it pays: "cast Firebolt" out of the hand and
            // "cast Firebolt [from graveyard]" for its flashback cost are two
            // lines a trace reader has to tell apart, and the graveyard one is
            // the whole point of the move existing. Omitted for a hand cast, so
            // every pre-existing trace line is byte-identical.
            const zone =
                move.castFromZone && move.castFromZone !== "hand"
                    ? ` [from ${move.castFromZone}]`
                    : "";
            // CR 702.126a — how many artifacts the cast taps for Improvise:
            // the artifacts it leaves tapped are part of what the move costs.
            const improvise = move.improviseArtifactIds?.length
                ? ` [improvise:${move.improviseArtifactIds.length}]`
                : "";
            return `cast ${name}${x}${alt}${zone}${kicker}${buyback}${improvise}${castCostPhrase(state, move, nameOf)}${withTargets(state, move.targets, nameOf)}`;
        }
        case "activate-ability": {
            const name = nameOf(state, move.cardInstanceId);
            const x = move.chosenX !== undefined ? ` (X=${move.chosenX})` : "";
            const mode = move.chosenModeIds?.length
                ? ` [${move.chosenModeIds.join(", ")}]`
                : "";
            return `activate ${name}${abilityNameLabel(state, move)}${x}${mode}${activationCostPhrase(state, move, nameOf)}${withTargets(state, move.targets, nameOf)}`;
        }
        case "activate-mana-ability": {
            // CR 605.3a — a decision-cost activation (issue #3990) names what
            // its cost gives up; the doomed-source float names the mana it
            // makes (CR 106.1), its option told apart by that alone.
            const source = nameOf(state, move.cardInstanceId);
            if (move.abilityId === undefined)
                return `float ${floatManaText(state, move)} from ${source}`;
            const given = [
                ...(move.costPicks?.sacrificeIds ?? []),
                ...(move.costPicks?.discardIds ?? []),
            ].map((id) => nameOf(state, id));
            if (given.length > 0) {
                return `mana from ${source} (giving up ${given.join(", ")})`;
            }
            // A color option of an ability that needs priority (issue
            // #15134) is told apart by the mana it makes.
            return move.manaChoiceIndex !== undefined
                ? `${manualOptionManaText(state, move)} from ${source}`
                : `mana from ${source}`;
        }
        case "repeat-loop": {
            // CR 733.2a — the loop named by its opening activation's source.
            const opening = move.steps[0];
            const source =
                opening?.kind === "activate-ability"
                    ? ` (${nameOf(state, opening.cardInstanceId)})`
                    : "";
            return `repeat loop ×${move.repetitions}${source}`;
        }
        case "shortcut-response":
            // CR 733.2b — accept, or the repetition where this seat acts.
            return move.deviateAt === undefined
                ? "accept shortcut"
                : `shortcut: act at repetition ${move.deviateAt}`;
        case "activate-granted-ability": {
            // CR 113.1b (issue #2903) — a player-level granted ability (Channel).
            const def = tryGetDefinition(move.sourceCardId);
            const label = def
                ? `${def.name}'s ${move.abilityId}`
                : `${move.sourceCardId}:${move.abilityId}`;
            return `activate granted ability (${label})`;
        }
        case "declare-attackers": {
            if (move.attackerIds.length === 0) return "no attacks";
            const attackers = move.attackerIds
                .map((id) => nameOf(state, id))
                .join(", ");
            // CR 508.1g / 701.43d — the optional exert cost is part of the
            // decision, so the trace line must show it: two otherwise identical
            // declarations that differ only in whether Glorybringer exerted are
            // two different moves, and a label that hid it would make the
            // DecisionTrace unreadable exactly where it matters.
            const exerted = (move.exertIds ?? [])
                .map((id) => nameOf(state, id))
                .join(", ");
            // CR 508.1g / 702.154 — enlist likewise: the same attack with and
            // without the tap are two different moves.
            const enlisted = (move.enlists ?? [])
                .map(
                    (pair) =>
                        `${nameOf(state, pair.attackerId)} ← ${nameOf(state, pair.enlistedId)}`
                )
                .join(", ");
            const costs = (
                exerted.length > 0 ? [`exert: ${exerted}`] : []
            ).concat(enlisted.length > 0 ? [`enlist: ${enlisted}`] : []);
            return costs.length > 0
                ? `attack: ${attackers} (${costs.join("; ")})`
                : `attack: ${attackers}`;
        }
        case "declare-blockers":
            return move.assignments.length === 0
                ? "no blocks"
                : `block: ${move.assignments
                      .map(
                          (a) =>
                              `${nameOf(state, a.blockerId)} ↦ ${nameOf(
                                  state,
                                  a.attackerId
                              )}`
                      )
                      .join(", ")}`;
    }
}
