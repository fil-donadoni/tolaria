// EXPERIMENT ONLY (issue #11173): replay a trial game from its recorded base
// moves and compare, at every decision, the legal move kinds on the full
// state with those on the searching seat's wire viewpoint.
import { readFileSync } from "node:fs";
import {
    createInitialGameState,
    enumerateMoves,
    type GameState,
} from "../../convex/gre";
import { projectPublicState } from "../../convex/gameProjections";
import { projectedToGameState } from "../../convex/gre/ai/stateAdapter";
import { deckToPlayerInput } from "../../src/lib/ai/selfplay/decks";
import { runHeadlessGame } from "../../src/lib/ai/selfplay/playGame";
import { pairing } from "./arm-census-trial";

const [format, file] = process.argv.slice(2) as [
    "premodern" | "modern" | "cube",
    string,
];
const recs = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
const decisions = recs.filter((r) => r.type === "decision");
const [a, b] = pairing(format);
const state = createInitialGameState(
    [deckToPlayerInput(a, 0, "A"), deckToPlayerInput(b, 1, "B")],
    recs[0].gameSeed
);
const knowledge = [
    { playerId: "A", cardIds: a.cards.map((c) => c.cardId) },
    { playerId: "B", cardIds: b.cards.map((c) => c.cardId) },
];
let i = 0;
const diffs: string[] = [];
const landsByTurn: Record<string, string> = {};
const searchFn = ((full: GameState, pid: string) => {
    const r = decisions[i++];
    if (!r) throw new Error("end of record");
    const root = projectedToGameState(
        projectPublicState(full, 1, pid),
        knowledge,
        pid
    );
    const k = (ms: { kind: string }[]) =>
        [...new Set(ms.map((m) => m.kind))].sort().join(",");
    const fk = k(enumerateMoves(full, pid));
    const wk = k(enumerateMoves(root, pid));
    if (fk !== wk && diffs.length < 10)
        diffs.push(
            `#${i} t${full.turn} ${pid} ${full.phase}: full[${fk}] wire[${wk}]`
        );
    const me = full.players.find((p) => p.id === pid)!;
    landsByTurn[`${pid}`] =
        `t${full.turn} hand=${me.hand.length} handLands=${me.hand.filter((c) => c.types.includes("Land")).length} bfLands=${me.battlefield.filter((c) => c.types.includes("Land")).length} lib=${me.library.length}`;
    return r.base.key ? JSON.parse(r.base.key) : null;
}) as unknown as Parameters<typeof runHeadlessGame>[4];
try {
    runHeadlessGame(
        state,
        { id: "A", budget: {} },
        { id: "B", budget: {} },
        recs[0].gameSeed,
        searchFn
    );
} catch (e) {
    if (!String(e).includes("end of record")) throw e;
}
console.log(
    JSON.stringify(
        { format, replayed: i, diffs, lastSeen: landsByTurn },
        null,
        1
    )
);
