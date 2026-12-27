/**
 * Case SECTIONS — the line group a `case`-layout card is split into before any
 * line is routed (CR 720.3).
 *
 * CR 720.3: a Case has "two special keyword abilities that appear before a long
 * dash". Neither is a line a slot could read: "To solve — [Condition]" prints a
 * bare condition with no event and no effect (CR 720.3a supplies both), and
 * "Solved — [ability]" prints an ordinary ability under a gate (CR 702.169).
 * The lines above them are the card's ordinary abilities.
 *
 * Structural, like `classSections.ts`: exactly one "To solve" line, then
 * exactly one "Solved" line, which ends the text box. Any other shape refuses
 * the card.
 */

import { stripReminderText } from "../normalize";

const TO_SOLVE_LINE = /^To solve — (.+)\.$/;
const SOLVED_LINE = /^Solved — (.+)$/;

export type CaseSectionsResult =
    | {
          readonly ok: true;
          /** Every line above "To solve". */
          readonly top: readonly string[];
          readonly toSolve: {
              /** The printed line without its reminder text. */
              readonly line: string;
              /** The condition as a clause, uncapitalised, with no period. */
              readonly condition: string;
          };
          readonly solved: {
              readonly line: string;
              readonly ability: string;
          };
      }
    | {
          readonly ok: false;
          readonly reason: string;
          readonly fragment: string;
      };

/** Split a Case card's printed text at its "To solve" and "Solved" lines. */
export function readCaseSections(oracleText: string): CaseSectionsResult {
    const lines = oracleText.split("\n").map((l) => l.trim());
    const refuse = (reason: string): CaseSectionsResult => ({
        ok: false,
        reason,
        fragment: oracleText,
    });
    if (lines.length < 2)
        return refuse(
            'a Case ends with a "To solve" line and a "Solved" line (CR 720.3)'
        );
    const top = lines.slice(0, -2);
    if (top.some((l) => l.startsWith("To solve —") || SOLVED_LINE.test(l)))
        return refuse(
            'a Case has one "To solve" line and one "Solved" line (CR 720.3)'
        );
    const stripped = stripReminderText(lines[lines.length - 2]!);
    if (!stripped.ok) return stripped;
    const toSolveLine = stripped.text.lines.join(" ").trim();
    const toSolve = TO_SOLVE_LINE.exec(toSolveLine);
    const solvedLine = lines[lines.length - 1]!;
    const solved = SOLVED_LINE.exec(solvedLine);
    if (toSolve === null || solved === null)
        return refuse(
            'a Case ends with a "To solve" line and a "Solved" line (CR 720.3)'
        );
    const condition = toSolve[1]!;
    return {
        ok: true,
        top,
        toSolve: {
            line: toSolveLine,
            condition: condition.charAt(0).toLowerCase() + condition.slice(1),
        },
        solved: { line: solvedLine, ability: solved[1]! },
    };
}
