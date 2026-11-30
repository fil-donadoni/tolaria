// The board a language model reads when it judges an exam position (the Judge
// instrument, `bun run verdicts:judge`, ADR 0187).
//
// What the model may see is what the deciding seat may see, and nothing the
// Brain is not granted: the rendering reads `projectPublicState` for that seat
// — the projection a client receives — so the opponent's hand is a count, a
// library is a count plus the cards the seat legitimately knows, and a
// face-down permanent is the vanilla 2/2 it is to every viewer but its
// controller. Power and toughness are read through the layers
// (`getEffectivePT`) on the engine state, keyed by the projected card's id.
// After the zones come the Oracle text of every card named and the decklists
// the Verdict grants the seat (`deckKnowledge`).
//
// Pure: a state and a seat in, text out.

import {
    projectPublicState,
    type PublicPlayer,
    type SlimBattlefieldCard,
    type SlimCardInstance,
    type SlimStackItem,
} from "../../../gameProjections";
import { getCardByName, tryGetDefinition } from "../../../cards";
import { FACE_DOWN_CARD_ID } from "../../../cards/registry";
import type { CardDefinition, ManaCost } from "../../../cards/types";
import { getEffectivePT } from "../../layers";
import type { CardInstanceState, GameState } from "../../state";

/** The decklists a Verdict grants, by player id (seat already resolved). */
export type JudgeDeckKnowledge = { playerId: string; cards: string[] }[];

const PIPS = ["W", "U", "B", "R", "G", "C"] as const;

function formatCost(cost: ManaCost | undefined): string {
    if (!cost) return "";
    const raw = cost as Record<string, unknown>;
    const parts: string[] = [];
    if (raw.X !== undefined) parts.push("{X}");
    const generic = Number(raw.generic ?? 0);
    if (generic > 0) parts.push(`{${generic}}`);
    for (let p = 0; p < PIPS.length; p++) {
        const pip = PIPS[p];
        const n = Number(raw[pip] ?? 0);
        for (let i = 0; i < n; i++) parts.push(`{${pip}}`);
    }
    return parts.join("");
}

function typeLine(def: CardDefinition): string {
    const head = [...(def.supertypes ?? []), ...def.types].join(" ");
    const subs = def.subtypes?.length ? ` — ${def.subtypes.join(" ")}` : "";
    return `${head}${subs}`;
}

/** The definition behind a projected card, or null for the face-down
 *  sentinel (its identity is hidden) and for an unknown id. */
function definitionOf(id: string): CardDefinition | null {
    if (id === FACE_DOWN_CARD_ID) return null;
    return tryGetDefinition(id);
}

/** Collects every card definition named on the board, for the Oracle block. */
class NamedCards {
    private readonly byName = new Map<string, CardDefinition>();

    nameOf(card: { card: { id: string }; knownCardId?: string }): string {
        const def = definitionOf(card.knownCardId ?? card.card.id);
        if (!def) return "face-down 2/2 creature";
        this.byName.set(def.name, def);
        return card.knownCardId ? `${def.name} (face down)` : def.name;
    }

    add(def: CardDefinition): void {
        this.byName.set(def.name, def);
    }

    oracleBlock(): string[] {
        const names = [...this.byName.keys()].sort();
        return names.map((name) => {
            const def = this.byName.get(name)!;
            const cost = formatCost(def.manaCost);
            const pt =
                def.power !== undefined && def.toughness !== undefined
                    ? ` ${def.power}/${def.toughness}`
                    : def.loyalty !== undefined
                      ? ` loyalty ${def.loyalty}`
                      : "";
            const text = (def.oracleText ?? "").trim();
            return `- ${name}${cost ? ` ${cost}` : ""} — ${typeLine(def)}${pt}${text ? `: ${text.replace(/\n+/g, " / ")}` : ""}`;
        });
    }
}

function counterText(counters: Readonly<Record<string, number>> | undefined) {
    if (!counters) return "";
    const list = Object.entries(counters)
        .filter(([, n]) => n > 0)
        .map(([kind, n]) => `${n} ${kind}`);
    return list.length ? `, counters: ${list.join(", ")}` : "";
}

function permanentLine(
    state: GameState,
    card: SlimBattlefieldCard,
    names: NamedCards,
    nameById: ReadonlyMap<string, string>
): string {
    const parts = [names.nameOf(card)];
    const engine = findPermanent(state, card.id);
    if (card.types.includes("Creature") && engine) {
        const pt = getEffectivePT(state, engine);
        parts.push(`${pt.power}/${pt.toughness}`);
    }
    const flags: string[] = [];
    if (card.isTapped) flags.push("tapped");
    if (card.isSummoningSick && card.types.includes("Creature")) {
        flags.push("summoning sick");
    }
    if (card.isAttacking) flags.push("attacking");
    if (card.isBlocking) flags.push("blocking");
    if (card.damageMarked) flags.push(`${card.damageMarked} damage marked`);
    if (card.attachedTo) {
        flags.push(
            `attached to ${nameById.get(card.attachedTo) ?? card.attachedTo}`
        );
    }
    if (card.isToken) flags.push("token");
    const flagText = flags.length ? ` (${flags.join(", ")})` : "";
    return `${parts.join(" ")}${flagText}${counterText(card.counters)} [${card.id}]`;
}

function findPermanent(
    state: GameState,
    id: string
): CardInstanceState | undefined {
    for (let i = 0; i < state.players.length; i++) {
        const found = state.players[i].battlefield.find((c) => c.id === id);
        if (found) return found;
    }
    return undefined;
}

function cardList(
    cards: readonly SlimCardInstance[],
    names: NamedCards
): string {
    if (cards.length === 0) return "(empty)";
    return cards.map((c) => `${names.nameOf(c)} [${c.id}]`).join("; ");
}

function stackLine(item: SlimStackItem, names: NamedCards): string {
    const kind =
        item.abilityId !== undefined
            ? "activated ability of"
            : item.triggeredAbilityId !== undefined ||
                item.delayedTriggerId !== undefined
              ? "triggered ability of"
              : "spell";
    const targets = item.targets?.length
        ? ` → ${item.targets.map((t) => (t as { id?: string }).id ?? t.type).join(", ")}`
        : "";
    return `${kind} ${names.nameOf(item)} [${item.id}] cast by ${item.castById}${targets}`;
}

function turnFacts(state: GameState, player: PublicPlayer): string[] {
    const facts: string[] = [];
    const id = player.id;
    if (player.landsPlayedThisTurn) {
        facts.push(`lands played this turn: ${player.landsPlayedThisTurn}`);
    }
    if (player.spellsCastThisTurn) {
        facts.push(`spells cast this turn: ${player.spellsCastThisTurn}`);
    }
    if (player.drawnThisTurn?.length) {
        facts.push(`cards drawn this turn: ${player.drawnThisTurn.length}`);
    }
    const gained = state.lifeGainedThisTurn?.[id];
    if (gained) facts.push(`life gained this turn: ${gained}`);
    const lost = state.lifeLostThisTurn?.[id];
    if (lost) facts.push(`life lost this turn: ${lost}`);
    // The fact revolt reads, whatever keyword reads it.
    if (player.permanentYouControlledLeftThisTurn) {
        facts.push(
            "a permanent this player controlled left the battlefield this turn"
        );
    }
    return facts;
}

function playerBlock(
    state: GameState,
    player: PublicPlayer,
    isYou: boolean,
    names: NamedCards,
    nameById: ReadonlyMap<string, string>
): string[] {
    const who = isYou ? "YOU" : "OPPONENT";
    const out = [`## ${who} (${player.id})`];
    const status = [`life ${player.life}`];
    if (player.poisonCounters) status.push(`poison ${player.poisonCounters}`);
    const pool = Object.entries(player.manaPool ?? {})
        .filter(([, n]) => n > 0)
        .map(([c, n]) => `${n}${c}`);
    if (pool.length) status.push(`mana pool ${pool.join(" ")}`);
    out.push(status.join(", "));
    const visibleHand = player.hand.filter(
        (c): c is NonNullable<typeof c> => c !== null
    );
    if (isYou) {
        out.push(
            `Hand (${player.hand.length}): ${cardList(visibleHand, names)}`
        );
    } else {
        const shown = player.revealedHand ?? visibleHand;
        out.push(
            shown.length
                ? `Hand: ${player.hand.length} cards, of which you know: ${cardList(shown, names)}`
                : `Hand: ${player.hand.length} cards (hidden)`
        );
    }
    const known = player.library.known
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((k) => `#${k.index + 1} from top: ${names.nameOf(k.card)}`);
    out.push(
        `Library: ${player.library.count} cards${known.length ? `; you know ${known.join("; ")}` : ""}`
    );
    if (player.libraryPeek?.length) {
        out.push(
            `Looking at (top of library): ${cardList(player.libraryPeek, names)}`
        );
    }
    if (player.librarySearch?.length) {
        out.push(`Searching library: ${cardList(player.librarySearch, names)}`);
    }
    out.push(
        `Battlefield: ${
            player.battlefield.length === 0
                ? "(empty)"
                : `\n${player.battlefield.map((c) => `  - ${permanentLine(state, c, names, nameById)}`).join("\n")}`
        }`
    );
    out.push(`Graveyard: ${cardList(player.graveyard, names)}`);
    out.push(`Exile: ${cardList(player.exile, names)}`);
    const facts = turnFacts(state, player);
    if (facts.length) out.push(`This turn: ${facts.join("; ")}`);
    return out;
}

/**
 * The board of `state` as `seatId` sees it, ready to be read by a model.
 * `deckKnowledge` lists the decklists the seat is granted.
 */
export function renderJudgeBoard(
    state: GameState,
    seatId: string,
    deckKnowledge: JudgeDeckKnowledge = []
): string {
    const view = projectPublicState(state, 0, seatId);
    const names = new NamedCards();
    const nameById = new Map<string, string>();
    view.players.forEach((p) =>
        p.battlefield.forEach((c) => {
            const def = definitionOf(c.knownCardId ?? c.card.id);
            nameById.set(c.id, def?.name ?? "face-down 2/2 creature");
        })
    );

    const you = view.players.find((p) => p.id === seatId);
    const opp = view.players.find((p) => p.id !== seatId);
    if (!you || !opp) throw new Error(`renderJudgeBoard: no seat ${seatId}`);

    const lines: string[] = [];
    lines.push(
        `Turn ${view.turn}, ${view.phase.replace(/_/g, " ").toLowerCase()}. Active player: ${view.activePlayerId === seatId ? "you" : "the opponent"}. Priority: ${view.priorityPlayerId === seatId ? "you" : "the opponent"}.`
    );
    if (view.combat) {
        const attackers = view.combat.attackerIds
            .map((id) => nameById.get(id) ?? id)
            .join(", ");
        lines.push(`Combat: attackers ${attackers || "(none declared)"}`);
        const blocks = Object.entries(view.combat.blockerAssignments ?? {})
            .map(
                ([blocker, attackers2]) =>
                    `${nameById.get(blocker) ?? blocker} blocks ${attackers2.map((a) => nameById.get(a) ?? a).join(", ")}`
            )
            .join("; ");
        if (blocks) lines.push(`Blocks: ${blocks}`);
    }
    lines.push("");
    lines.push(...playerBlock(state, you, true, names, nameById));
    lines.push("");
    lines.push(...playerBlock(state, opp, false, names, nameById));
    lines.push("");
    lines.push(
        `## Stack (top first): ${
            view.stack.length === 0
                ? "(empty)"
                : `\n${view.stack
                      .slice()
                      .reverse()
                      .map((s) => `  - ${stackLine(s, names)}`)
                      .join("\n")}`
        }`
    );
    const choice = view.pendingChoices?.[0];
    if (choice) {
        lines.push("");
        lines.push(
            `## Pending choice for ${choice.playerId === seatId ? "you" : "the opponent"}: ${choice.prompt}`
        );
    }
    deckKnowledge.forEach((grant) => {
        const owner = grant.playerId === seatId ? "Your" : "The opponent's";
        grant.cards.forEach((name) => {
            try {
                names.add(getCardByName(name));
            } catch {
                // An unknown name stays in the list; its text is simply absent.
            }
        });
        lines.push("");
        lines.push(`## ${owner} decklist (known): ${grant.cards.join(", ")}`);
    });
    lines.push("");
    lines.push("## Oracle text of the cards named");
    lines.push(...names.oracleBlock());
    return lines.join("\n");
}
