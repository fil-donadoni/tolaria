// A card with a second face or an inset spell can be played as it, so the
// Oracle block a judge reads prints that one too (issue #15496 finding).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { seatPlayerId } from "../blade/matcher";
import { buildVerdictPosition } from "../verdicts/candidates";
import { renderJudgeBoard } from "../verdicts/judgeBoard";

function oracleLines(name: string): string[] {
    const state = buildVerdictPosition({
        cards: [{ name, owner: "me", zone: "hand" }],
        turn: 5,
        phase: "PRECOMBAT_MAIN",
        activePlayer: "me",
    });
    const board = renderJudgeBoard(state, seatPlayerId(state, "me"));
    return board.split("## Oracle text of the cards named\n")[1].split("\n");
}

describe("the Oracle block's other faces", () => {
    it("prints the land on the back of a modal two-faced spell", () => {
        const back = getCardByName("Sink into Stupor").backFace!;
        const [front, other, ...rest] = oracleLines("Sink into Stupor");
        expect(front).toMatch(/^- Sink into Stupor .*— Instant: /);
        expect(other).toBe(
            `  - back face: ${back.name} — Land: ${back.oracleText!.replace(/\n/g, " / ")}`
        );
        expect(rest).toEqual([]);
    });

    it("prints the face a creature transforms into, with its loyalty", () => {
        const [, other] = oracleLines("Ajani, Nacatl Pariah");
        expect(other).toMatch(
            /^ {2}- back face: Ajani, Nacatl Avenger — Legendary Planeswalker — Ajani loyalty 3: \+2: /
        );
    });

    it("prints an inset spell with its own cost", () => {
        const [, other] = oracleLines("Emeritus of Truce");
        expect(other).toBe(
            "  - prepare spell: Swords to Plowshares {W} — Instant: Exile target creature. Its controller gains life equal to its power."
        );
    });

    it("adds nothing to a card with one face", () => {
        expect(oracleLines("Grizzly Bears")).toHaveLength(1);
    });
});
