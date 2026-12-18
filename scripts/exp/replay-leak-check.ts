// EXPERIMENT ONLY (issue #11173): replay a trial game from its recorded base
// moves and, at every decision, split the wire-viewpoint check into hand and
// library — what the searching seat holds of the opponent's hidden zones.
import { readFileSync } from "node:fs";
import { createInitialGameState, type GameState } from "../../convex/gre";
import { projectPublicState } from "../../convex/gameProjections";
import { projectedToGameState } from "../../convex/gre/ai/stateAdapter";
import { PLACEHOLDER_CARD_ID } from "../../convex/gre/constants";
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
const header = recs[0];
const decisions = recs.filter((r) => r.type === "decision");
const [a, b] = pairing(format);
const state = createInitialGameState(
    [deckToPlayerInput(a, 0, "A"), deckToPlayerInput(b, 1, "B")],
    header.gameSeed
);
const knowledge = [
    { playerId: "A", cardIds: a.cards.map((c) => c.cardId) },
    { playerId: "B", cardIds: b.cards.map((c) => c.cardId) },
];
let i = 0;
let bad = 0;
const rows: string[] = [];
const searchFn = ((full: GameState, pid: string) => {
    const r = decisions[i++];
    if (!r) throw new Error("end of record");
    const opp = full.players.find((p) => p.id !== pid)!;
    const wire = projectPublicState(full, 1, pid);
    const wOpp = wire.players.find((p) => p.id === opp.id)!;
    const hiddenOnWire = (wOpp.hand as unknown[]).filter((c) => !c).length;
    const root = projectedToGameState(wire, knowledge, pid);
    const rOpp = root.players.find((p) => p.id === opp.id)!;
    const named = (cs: typeof rOpp.hand) =>
        cs.filter(
            (c) =>
                String(c.card?.id ?? "") !== PLACEHOLDER_CARD_ID &&
                c.knownTo?.includes(pid) !== true
        ).length;
    const handLeak = named(rOpp.hand);
    const libNamed = named(rOpp.library);
    // A named library is legitimate only when no opponent hand card is hidden
    // on the wire (the adapter's reconstruction from Deck Knowledge).
    const violation = handLeak > 0 || (libNamed > 0 && hiddenOnWire > 0);
    if (violation) bad++;
    if (r.leakedIdentity !== handLeak + libNamed)
        throw new Error(`replay drift at ${i}`);
    if (libNamed > 0 && rows.length < 3)
        rows.push(
            `turn ${full.turn} seat ${pid}: opp hand ${rOpp.hand.length} (hidden on wire ${hiddenOnWire}, knownTo ${rOpp.hand.filter((c) => c.knownTo?.includes(pid)).length}), library named ${libNamed}/${rOpp.library.length}`
        );
    return r.base.key ? JSON.parse(r.base.key) : null;
}) as unknown as Parameters<typeof runHeadlessGame>[4];
try {
    runHeadlessGame(
        state,
        { id: "A", budget: {} },
        { id: "B", budget: {} },
        header.gameSeed,
        searchFn
    );
} catch (e) {
    if (!String(e).includes("end of record")) throw e;
}
console.log(
    JSON.stringify(
        {
            format,
            replayed: i,
            of: decisions.length,
            violations: bad,
            examples: rows,
        },
        null,
        1
    )
);
