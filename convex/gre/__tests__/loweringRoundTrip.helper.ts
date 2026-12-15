// The round trip every `lowered` row of the disposition tables is held to
// (ADR 0189, issue #12485): a position is lowered, stored as a saved scenario
// is, rebuilt, and each field of each of the five state shapes is compared
// with the live one across the ids and timestamps a rebuild re-mints.

import { normalizeScenarioSpec } from "../../debugScenarioSpec";
import { makeState } from "../../cards/__tests__/setup.helper";
import { carriesValue } from "../loweringDispositions";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import type { CardInstanceState, GameState } from "../state";

/** The state shapes the disposition tables cover. */
export type StateShape = "game" | "player" | "card" | "stack" | "combat";

/** `shape.key` → what the rebuild lost, or `[]` where every occurrence of the
 *  field in the position came back. A field no object carries is absent. */
export type RoundTripReport = Map<string, string[]>;

type Located = { shape: StateShape; where: string; value: object };

/** Away from the specimens' own ids, so an id the rebuild kept by accident
 *  cannot pass for one it resolved. */
const FIRST_REBUILT_ID = 9000;

const ZONES = ["battlefield", "hand", "graveyard", "exile"] as const;

function cardsOf(
    state: GameState
): { where: string; card: CardInstanceState }[] {
    const out: { where: string; card: CardInstanceState }[] = [];
    state.players.forEach((player, seat) => {
        for (const zone of ZONES) {
            player[zone].forEach((card, i) =>
                out.push({ where: `p${seat + 1}.${zone}[${i}]`, card })
            );
        }
    });
    return out;
}

function shapesOf(state: GameState): Located[] {
    const out: Located[] = [{ shape: "game", where: "game", value: state }];
    state.players.forEach((player, seat) =>
        out.push({ shape: "player", where: `p${seat + 1}`, value: player })
    );
    for (const { where, card } of cardsOf(state)) {
        out.push({ shape: "card", where, value: card });
    }
    state.stack.forEach((item, i) =>
        out.push({ shape: "stack", where: `stack[${i}]`, value: item })
    );
    if (state.combat) {
        out.push({ shape: "combat", where: "combat", value: state.combat });
    }
    return out;
}

/** `value` with every instance id replaced by where the object sits, and every
 *  re-minted timestamp or handle by a mark. A nested object of one of the five
 *  shapes is compared at its own place, so here it is only its place. */
function canonicalizer(state: GameState): (key: string, v: unknown) => string {
    const places = new Map<string, string>();
    state.stack.forEach((item, i) => places.set(item.id, `@stack[${i}]`));
    for (const { where, card } of cardsOf(state)) {
        places.set(card.id, `@${where}`);
    }
    // CR 702.139a / 400.11 — cards a seat owns outside the game.
    state.players.forEach((player, seat) => {
        const companion = player.companion?.instance;
        if (companion) places.set(companion.id, `@p${seat + 1}.companion`);
        player.outsideGame?.forEach((card, i) =>
            places.set(card.id, `@p${seat + 1}.outsideGame[${i}]`)
        );
    });
    const objects = new Map<unknown, string>(
        shapesOf(state).map(({ where, value }) => [value, `@${where}`])
    );
    const walk = (key: string, v: unknown): unknown => {
        const at = objects.get(v);
        if (at !== undefined) return at;
        if (typeof v === "number" && /seq$/i.test(key)) return "#seq";
        if (typeof v === "string") {
            if (key === "id" && /^\d+$/.test(v) && !places.has(v)) {
                return "#id";
            }
            // CR 702.22c — a band's handle is minted from its members' ids.
            const band = /^band-(.+)$/.exec(v);
            if (band) {
                const members = band[1].split(":").map((id) => places.get(id));
                return `band-${members.sort().join(":")}`;
            }
            // CR 506.4 — a combatant that left combat keeps a minted handle.
            const departed = /^\d+(~.+)$/.exec(v);
            if (departed) return `#departed${departed[1]}`;
            // `<instanceId>:<abilityId>` keys a per-object ledger.
            const [, head, tail] = /^(\d+)(:.+)$/.exec(v) ?? [];
            if (head) return `${places.get(head) ?? head}${tail}`;
            // `<type>:<instanceId>` keys a divided amount (`targetKey`).
            const [, kind, target] = /^([a-z-]+):(\d+)$/.exec(v) ?? [];
            if (kind) return `${kind}:${places.get(target) ?? target}`;
            return places.get(v) ?? v;
        }
        if (Array.isArray(v)) return v.map((entry) => walk("", entry));
        if (v && typeof v === "object") {
            return Object.fromEntries(
                Object.entries(v)
                    .filter(([, inner]) => inner !== undefined)
                    .map(([k, inner]) => [String(walk("", k)), walk(k, inner)])
                    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1))
            );
        }
        return v;
    };
    return (key, v) => JSON.stringify(walk(key, v));
}

/** CR 508.1 / 509.1 / 510.1 — a combat flag that is `false` is a window
 *  still OPEN (the declaration, the blocks, the damage assignment), a fact
 *  the rebuild owes, not the absence `carriesValue` reads it as elsewhere. */
function openCombatFlag(shape: StateShape, fact: unknown): boolean {
    return shape === "combat" && fact === false;
}

/** Lower `live`, store the spec, rebuild it, and report every field. */
export function roundTripReport(live: GameState): RoundTripReport {
    const before = structuredClone(live);
    const { spec } = specFromState(structuredClone(live), {
        mySeatId: live.players[0].id,
    });
    const after = buildStateFromScenario(
        makeState({ nextInstanceId: FIRST_REBUILT_ID }),
        normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)))
    );
    const rebuilt = new Map(
        shapesOf(after).map(({ where, value }) => [where, value])
    );
    const canonBefore = canonicalizer(before);
    const canonAfter = canonicalizer(after);
    const report: RoundTripReport = new Map();
    for (const { shape, where, value } of shapesOf(before)) {
        const twin = rebuilt.get(where) as Record<string, unknown> | undefined;
        for (const [key, fact] of Object.entries(value)) {
            if (!carriesValue(fact) && !openCombatFlag(shape, fact)) continue;
            const id = `${shape}.${key}`;
            const lost = report.get(id) ?? [];
            report.set(id, lost);
            const was = canonBefore(key, fact);
            const is = canonAfter(key, twin?.[key]);
            if (was !== is) lost.push(`${where}: ${was} came back ${is}`);
        }
    }
    return report;
}
