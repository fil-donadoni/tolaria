// The Playbook / exam split (ADR 0187 Decision 8; `GLOSSARY.md` § Exam Side):
// of every source, one game in five is held out of the Playbook for ever, and
// every decision follows its game.
//
// BY GAME, NEVER BY DECISION. Two decisions a turn apart are near-copies: a
// Playbook holding one of them would answer the exam's other from memory. So
// the side is a function of the GAME's identity alone — a digest of the game
// id, bucket 0 of `PLAYBOOK_EXAM_MODULUS` on the exam — which makes it:
//
//   - one side per game, whoever's decisions they are: the source is not in
//     the digest, so a game two designated players shared is on one side;
//   - stable for ever: nothing but the id is read, so adding games moves no
//     game already assigned;
//   - the same on every machine: the digest is the Verdict identity's own
//     SHA-256 (`verdicts/sha256.ts`), pure, synchronous, runtime-free.
//
// A DECISION NO GAME NAMES — a quiz, a hand-written Verdict, and every
// Verdict the Verdict Lock holds today, whose stored payload is the judgement
// alone — has no game to follow. It follows the Verdict split instead: on the
// exam exactly when the existing held-out split holds it out
// (`heldOutVerdicts`: the lock's exam rule, `examIds`, and one scenario
// bucket in five, Minimal Pair halves together). So the owner's exam Verdicts
// stay on the exam, and no game-less Verdict the exam grades is a Playbook
// entry. A game id decides over the Verdict split: were a held-out Verdict
// ever to name its game, it would follow the game, because sending it alone
// to the exam would split that game.

import { sha256Hex } from "../verdicts/sha256";
import type { Verdict } from "../verdicts/types";

/** One game in `PLAYBOOK_EXAM_MODULUS` is on the exam — 5, i.e. 20%. */
export const PLAYBOOK_EXAM_MODULUS = 5;

/** Which side of the split a game, or a decision, is on. */
export type PlaybookSide = "playbook" | "exam";

/** The digest's domain: a game id hashed for another purpose never lands on
 *  the same bucket by construction. Changing it reshuffles every game — it
 *  never changes. */
const GAME_DIGEST_PREFIX = "playbook-game-v1:";

/** 32 bits of the digest pick the bucket: the modulo bias at 5 is below one
 *  part in 10^8. */
const BUCKET_HEX_DIGITS = 8;

/** The bucket `gameId` falls in, `0 … PLAYBOOK_EXAM_MODULUS − 1`. */
export function playbookGameBucketOf(gameId: string): number {
    if (gameId.length === 0) {
        throw new Error("playbook split: a game id is never empty");
    }
    const digest = sha256Hex(`${GAME_DIGEST_PREFIX}${gameId}`);
    return (
        parseInt(digest.slice(0, BUCKET_HEX_DIGITS), 16) % PLAYBOOK_EXAM_MODULUS
    );
}

/** The side of the game `gameId` — and of every decision taken in it. */
export function playbookSideOfGame(gameId: string): PlaybookSide {
    return playbookGameBucketOf(gameId) === 0 ? "exam" : "playbook";
}

/** The side of one Verdict: its game's when it names one, else the Verdict
 *  split's — `examVerdictIds` is the ids of `heldOutVerdicts(<the whole
 *  corpus>, …)`, read over the whole corpus so a Minimal Pair stays one
 *  unit. */
export function playbookSideOfVerdict(
    verdict: Pick<Verdict, "id" | "origin">,
    examVerdictIds: ReadonlySet<string>
): PlaybookSide {
    const gameId = verdict.origin?.gameId;
    if (gameId !== undefined && gameId.length > 0) {
        return playbookSideOfGame(gameId);
    }
    return examVerdictIds.has(verdict.id) ? "exam" : "playbook";
}

/** The side of every Verdict of `verdicts`, by id — what an export reads.
 *  Each side is `playbookSideOfVerdict`'s, read off the Verdict alone: the
 *  rest of the corpus moves none. */
export function playbookSidesOf(
    verdicts: readonly Pick<Verdict, "id" | "origin">[],
    examVerdictIds: ReadonlySet<string>
): Map<string, PlaybookSide> {
    const out = new Map<string, PlaybookSide>();
    for (let i = 0; i < verdicts.length; i++) {
        const verdict = verdicts[i];
        out.set(verdict.id, playbookSideOfVerdict(verdict, examVerdictIds));
    }
    return out;
}
