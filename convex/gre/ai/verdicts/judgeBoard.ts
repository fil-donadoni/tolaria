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
// After the zones come the Oracle text of every card named, each with the
// other faces it can be played as or become, and the decklists the Verdict
// grants the seat (`deckKnowledge`).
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
import {
    PLAYER_COUNTER_KINDS,
    type CardDefinition,
} from "../../../cards/types";
import { printManaCost } from "../../../oracle/manaCost";
import { getEffectivePT } from "../../layers";
import { PLAYER_COUNTER_FIELD } from "../../playerCounters";
import {
    blockedAttackersWithoutBlocker,
    unblockedAttackerIds,
} from "../../combat";
import {
    departedCombatantOriginalId,
    isDepartedCombatantId,
    type CardInstanceState,
    type GameState,
} from "../../state";

/** The decklists a Verdict grants, by player id (seat already resolved). */
export type JudgeDeckKnowledge = { playerId: string; cards: string[] }[];

/** What the Oracle block prints of a card, or of one face of it. */
type PrintedFace = Pick<
    CardDefinition,
    | "name"
    | "manaCost"
    | "supertypes"
    | "types"
    | "subtypes"
    | "power"
    | "toughness"
    | "loyalty"
    | "oracleText"
>;

/** The faces `def` can also be played as or become, which its own Oracle text
 *  leaves out: the back of a two-faced card (CR 712.1) and the spell inset in
 *  its text box, an Adventure, an Omen or a prepare spell alike
 *  (CR 716.2 / 721.2 / 723.2). A split card's text already holds both halves. */
function otherFacesOf(
    def: CardDefinition
): { kind: string; face: PrintedFace }[] {
    const out: { kind: string; face: PrintedFace }[] = [];
    if (def.backFace) out.push({ kind: "back face", face: def.backFace });
    if (def.insetSpell) {
        out.push({
            kind: `${def.insetSpell.kind} spell`,
            face: def.insetSpell,
        });
    }
    return out;
}

function faceText(face: PrintedFace): string {
    const cost = printManaCost(face.manaCost);
    const pt =
        face.power !== undefined && face.toughness !== undefined
            ? ` ${face.power}/${face.toughness}`
            : face.loyalty !== undefined
              ? ` loyalty ${face.loyalty}`
              : "";
    const text = (face.oracleText ?? "").trim();
    return `${face.name}${cost ? ` ${cost}` : ""} — ${typeLine(face)}${pt}${text ? `: ${text.replace(/\n+/g, " / ")}` : ""}`;
}

function typeLine(def: PrintedFace): string {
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
        return names.flatMap((name) => {
            const def = this.byName.get(name)!;
            return [
                `- ${faceText(def)}`,
                ...otherFacesOf(def).map(
                    ({ kind, face }) => `  - ${kind}: ${faceText(face)}`
                ),
            ];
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
    nameById: ReadonlyMap<string, string>,
    withId = true
): string {
    const parts = [names.nameOf(card)];
    const engine = findPermanent(state, card.id);
    if (card.types.includes("Creature") && engine) {
        const pt = getEffectivePT(state, engine);
        parts.push(`${pt.power}/${pt.toughness}`);
    }
    const flags: string[] = [];
    if (card.isTapped) flags.push("tapped");
    // CR 302.6 — written on every permanent, not only on a creature: a land or
    // an artifact may become one later in the turn (issue #13714).
    if (card.isSummoningSick) flags.push("summoning sick");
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
    const seen = `${parts.join(" ")}${flagText}${counterText(card.counters)}`;
    return withId ? `${seen} [${card.id}]` : seen;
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
    return `${kind} ${names.nameOf(item)} [${item.id}], controlled by ${item.controllerId}${targets}`;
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
    // CR 122.1 — every player counter the state holds (poison, energy,
    // experience), read through the one kind-to-field map: a decision paying
    // {E} is shown the count it chooses from.
    PLAYER_COUNTER_KINDS.forEach((kind) => {
        const n = player[PLAYER_COUNTER_FIELD[kind]];
        if (n) status.push(`${kind} ${n}`);
    });
    const pool = manaPoolSymbols(player.manaPool ?? {});
    if (pool) status.push(`mana pool ${pool}`);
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

/** Every battlefield permanent's name, by id, as the seat's view shows it. */
function battlefieldNames(
    view: ReturnType<typeof projectPublicState>
): Map<string, string> {
    const nameById = new Map<string, string>();
    view.players.forEach((p) =>
        p.battlefield.forEach((c) => {
            const def = definitionOf(c.knownCardId ?? c.card.id);
            nameById.set(c.id, def?.name ?? "face-down 2/2 creature");
        })
    );
    return nameById;
}

/** Each battlefield permanent as the board below writes it for `seatId` —
 *  name, P/T, tapped, counters, attachments — WITHOUT its id: what a reader
 *  can see of it. Two copies with the same line look the same (issue
 *  #11967, `readerLabel.ts`). */
export function visiblePermanentLines(
    state: GameState,
    seatId: string
): Map<string, string> {
    const view = projectPublicState(state, 0, seatId);
    const names = new NamedCards();
    const nameById = battlefieldNames(view);
    const out = new Map<string, string>();
    view.players.forEach((p) =>
        p.battlefield.forEach((c) => {
            out.set(c.id, permanentLine(state, c, names, nameById, false));
        })
    );
    return out;
}

/** A combatant as the combat lines write it: a permanent by its name and its
 *  bracketed instance id, as the battlefield lines do, so two same-named
 *  attackers stay apart (issue #13826); one that left the battlefield
 *  (CR 506.4) by its name where a public zone still shows the card, never by
 *  the engine's tombstone id. */
function combatantLabel(
    view: ReturnType<typeof projectPublicState>,
    id: string,
    names: NamedCards,
    nameById: ReadonlyMap<string, string>
): string {
    const live = nameById.get(id);
    if (live) return `${live} [${id}]`;
    const name = departedName(view, departedCombatantOriginalId(id), names);
    return name
        ? `${name} (left the battlefield)`
        : "a creature that left the battlefield";
}

/** The name of a card that left the battlefield, from the public zone it sits
 *  in now (graveyard, exile), or null when no public zone shows it. */
function departedName(
    view: ReturnType<typeof projectPublicState>,
    id: string,
    names: NamedCards
): string | null {
    for (let i = 0; i < view.players.length; i++) {
        const player = view.players[i];
        const card = [...player.graveyard, ...player.exile].find(
            (c) => c.id === id
        );
        // A face-down card the seat cannot identify names nothing.
        if (card && definitionOf(card.card.id)) {
            return names.nameOf(card);
        }
    }
    return null;
}

/** The combat record as text: the attackers, the live blocks, and every
 *  attacker that stays blocked with no blocker left in combat (CR 509.1h,
 *  issue #13826) — a reader of the blocks alone would take it for unblocked —
 *  and, once blockers are declared, every attacker that is unblocked. */
function combatLines(
    view: ReturnType<typeof projectPublicState>,
    names: NamedCards,
    nameById: ReadonlyMap<string, string>
): string[] {
    const combat = view.combat!;
    const label = (id: string) => combatantLabel(view, id, names, nameById);
    const out: string[] = [];
    const attackers = combat.attackerIds.map(label).join(", ");
    out.push(`Combat: attackers ${attackers || "(none declared)"}`);
    const blocks = Object.entries(combat.blockerAssignments ?? {})
        .filter(([blocker]) => !isDepartedCombatantId(blocker))
        .map(
            ([blocker, blocked]) =>
                `${label(blocker)} blocks ${blocked.map(label).join(", ")}`
        )
        .join("; ");
    if (blocks) out.push(`Blocks: ${blocks}`);
    blockedAttackersWithoutBlocker(combat).forEach((departed, attackerId) => {
        const departedNames = departed.map((id) =>
            departedName(view, id, names)
        );
        const known = departedNames.filter((n): n is string => n !== null);
        const why =
            departed.length === 0
                ? "no blocker is left in combat"
                : known.length === departed.length
                  ? `its ${departed.length === 1 ? "blocker" : "blockers"}, ${known.join(" and ")}, left the battlefield`
                  : `its ${departed.length === 1 ? "blocker" : "blockers"} left the battlefield`;
        out.push(`${label(attackerId)} is blocked (${why})`);
    });
    // CR 509.1h — neither blocked nor unblocked until blockers are declared.
    if (combat.blockersConfirmed) {
        view.players.forEach((player) =>
            unblockedAttackerIds(view, player.id).forEach((id) =>
                out.push(`${label(id)} is unblocked`)
            )
        );
    }
    return out;
}

/** The order a pool's symbols are written in: WUBRG, then colourless. */
const POOL_SYMBOL_ORDER = ["W", "U", "B", "R", "G", "C"];

/**
 * A floating mana pool (CR 106.4) written as mana symbols, one per mana:
 * one green is `{G}`, two green and a red `{R}{G}{G}` (issue #12382). A count
 * beside a colour (`1G`) reads as the mana cost {1}{G} — two mana — and the
 * model reasoned from mana that was not there. Empty pool: "".
 */
export function manaPoolSymbols(
    pool: Readonly<Record<string, number>>
): string {
    const order = (c: string) => {
        const i = POOL_SYMBOL_ORDER.indexOf(c);
        return i === -1 ? POOL_SYMBOL_ORDER.length : i;
    };
    return Object.entries(pool)
        .filter(([, n]) => n > 0)
        .sort(([a], [b]) => order(a) - order(b))
        .map(([c, n]) => `{${c}}`.repeat(n))
        .join("");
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
    const nameById = battlefieldNames(view);

    const you = view.players.find((p) => p.id === seatId);
    const opp = view.players.find((p) => p.id !== seatId);
    if (!you || !opp) throw new Error(`renderJudgeBoard: no seat ${seatId}`);

    const lines: string[] = [];
    lines.push(
        `Turn ${view.turn}, ${view.phase.replace(/_/g, " ").toLowerCase()}. Active player: ${view.activePlayerId === seatId ? "you" : "the opponent"}. Priority: ${view.priorityPlayerId === seatId ? "you" : "the opponent"}.`
    );
    const deaths = state.deathsThisTurn ?? 0;
    const toGraveyard = state.permanentsToGraveyardThisTurn ?? 0;
    if (deaths > 0 || toGraveyard > 0) {
        lines.push(
            `This turn: creatures died: ${deaths}; permanents put into a graveyard from the battlefield: ${toGraveyard}.`
        );
    }
    if (view.combat) lines.push(...combatLines(view, names, nameById));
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
