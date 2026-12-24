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
//
// THE MUST TIER'S CUT (ADR 0187 Amendment III point 5, issue #12050) is a
// cut of its own, beside this one and beside the Weight Fit's. Every `must`
// blade entry is a Playbook source; one position in five stays out of the
// store for ever, with its variants, so the `must` floor read on that fifth
// measures whether the Playbook generalises, not whether it holds the answer.
// The side is a fixed function of the position — the scenario key's digest
// the held-out split already reads (`heldOutBucketOf(scenarioKeyOf(…))`), one
// bucket in five — never a rotation: a rotating fifth ends up wholly in the
// store. A Minimal Pair is one unit on its ANCHOR's side: a half in the store
// would answer its twin on the held-out side from memory. Nothing changes for
// the Brain: every `must` entry stays its floor. (In the Weight Fit's split
// every Test Position is fit-side by rule, and stays so.)

import { HELD_OUT_SPLIT_MODULUS, heldOutBucketOf } from "../verdicts/heldOut";
import { heldOutVerdicts } from "../verdicts/heldOutAgreement";
import { scenarioKeyOf } from "../verdicts/identity";
import { sha256Hex } from "../verdicts/sha256";
import type { Verdict } from "../verdicts/types";
import type { BladeScenario } from "../blade/types";
import { MUST_VARIANT_SEPARATOR } from "./contract";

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

/** The Verdict Store's Verdicts of `verdicts` on the Playbook side — what the
 *  export writes, and the only player Verdicts a constant may be set on
 *  (issue #14280). `verdicts` is the WHOLE corpus, so a Minimal Pair stays one
 *  unit; the registry's are left out. */
export function playbookSideStoreVerdicts(
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>
): Verdict[] {
    const examIds = new Set(
        heldOutVerdicts(verdicts, testPositions).map((v) => v.id)
    );
    return verdicts.filter(
        (v) =>
            v.source === "store" &&
            playbookSideOfVerdict(v, examIds) === "playbook"
    );
}

/** Which side of the must tier's cut a position is on: in the store, or in
 *  the held-out fifth the floor is read on. */
export type MustTierSide = "store" | "held-out";

/** What the must tier's cut reads of a blade entry. */
export type MustTierPosition = Pick<
    BladeScenario,
    "label" | "spec" | "setup" | "bot" | "deckKnowledge" | "pairOf"
>;

/** The scenario key of a blade position — the held-out split's own
 *  (`scenarioKeyOf`: spec, setup, seat, deck knowledge). */
export function mustTierKeyOf(
    position: Pick<MustTierPosition, "spec" | "setup" | "bot" | "deckKnowledge">
): string {
    return scenarioKeyOf({
        spec: position.spec,
        setup: position.setup,
        seat: position.bot,
        deckKnowledge: position.deckKnowledge,
    });
}

/** The side of the position whose scenario key is `key`, on its own: the
 *  held-out fifth is bucket 0 of the key's digest. */
export function mustTierSideOfKey(key: string): MustTierSide {
    return heldOutBucketOf(key, HELD_OUT_SPLIT_MODULUS) === 0
        ? "held-out"
        : "store";
}

/** The side of every position of `positions`, by label, each Minimal Pair
 *  half on its anchor's side. A half whose anchor is not in `positions` has
 *  no known unit: it is held out, so it is never exported. */
export function mustTierSidesOf(
    positions: readonly MustTierPosition[]
): Map<string, MustTierSide> {
    const byLabel = new Map(positions.map((p) => [p.label, p]));
    const out = new Map<string, MustTierSide>();
    for (let i = 0; i < positions.length; i++) {
        const position = positions[i];
        if (position.pairOf === undefined) {
            out.set(position.label, mustTierSideOfKey(mustTierKeyOf(position)));
            continue;
        }
        const anchor = byLabel.get(position.pairOf.anchor);
        out.set(
            position.label,
            anchor === undefined
                ? "held-out"
                : mustTierSideOfKey(mustTierKeyOf(anchor))
        );
    }
    return out;
}

// The separator and the unit of a must-tier entry are the contract's: the
// reference answer reads units (`./contract`, point 2).
export { MUST_VARIANT_SEPARATOR, mustTierUnitOf } from "./contract";

/** The Verdict id of `variant` of the entry whose Verdict id is `verdictId`. */
export function mustVariantVerdictIdOf(
    verdictId: string,
    variant: string
): string {
    return `${verdictId}${MUST_VARIANT_SEPARATOR}${variant}`;
}
