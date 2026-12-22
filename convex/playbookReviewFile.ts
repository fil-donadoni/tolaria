// The owner's reading file for Synthetic Verdicts (issue #11779, ADR 0187
// Decision 5): the markdown `playbook:synthetic report` writes, read back by
// the review section of `/admin/verdicts` and returned to the Playbook with
// the owner's rulings in it.
//
// The file stays a document a person can read: each position is a section in
// prose, and beside it ONE fenced block of the `playbook-position` kind holds
// what the page needs to draw it — the scenario spec, any setup steps walked
// from it (issue #13988), the deciding seat, the candidates as the model was
// shown them, the model's pick and the Bot's. A ruling is a `playbook-ruling`
// block written right after its position's block, so the ruled file is the
// original text plus the rulings, and a file ruled in part resumes where it
// stopped when uploaded again.
//
// Pure: no Convex runtime, no DOM — the script, the page and the tests read
// the same parser and writer (ADR 0074: the page holds no authority, and
// writes nothing but the file it hands back).

import type { ScenarioSpec } from "./debugScenarioSpec";
import type { BladeSeat, BladeSetupStep } from "./gre/ai/blade/types";

export const REVIEW_POSITION_FENCE = "playbook-position";
export const REVIEW_RULING_FENCE = "playbook-ruling";

/** One candidate as the model was shown it: interchangeable twins are one
 *  label standing for every Verdict index it covers. */
export type ReviewCandidate = { label: string; verdictIndexes: number[] };

/** One position to rule, as the file carries it. */
export type ReviewPosition = {
    positionId: string;
    decisionClass: string;
    pool: string;
    deck: string;
    plan: string;
    opponentDeck: string;
    spec: ScenarioSpec;
    /** The steps walked from `spec` to the decision (a combat declared, an
     *  opponent's spell on the stack). Absent: the spec IS the position. The
     *  candidates are the moves of the board after them. */
    setup?: BladeSetupStep[];
    seat: BladeSeat;
    candidates: ReviewCandidate[];
    model: {
        /** The Verdict indexes the model's move covers. */
        verdictIndexes: number[];
        reasoning: string;
        factors: string[];
        textsRead: string[];
    };
    /** The Verdict index of the move the Bot played. */
    botPickIndex: number;
};

/**
 * The owner's ruling, the disagreement review's three ways:
 * - `model`: the model's move is right;
 * - `other`: another move is right — the candidate the owner picked;
 * - `both`: the model's move and another stand together.
 */
export type ReviewRulingKind = "model" | "other" | "both";

export type ReviewRuling = {
    positionId: string;
    ruling: ReviewRulingKind;
    /** `other` and `both`: the Verdict indexes of the owner's candidate. */
    ownerIndexes?: number[];
    note?: string;
};

export type ReviewFile = {
    positions: ReviewPosition[];
    rulings: Map<string, ReviewRuling>;
};

const BLOCK = /```(playbook-position|playbook-ruling)\n([\s\S]*?)\n```/g;

/** A block's JSON, one line: the file stays diffable and greppable. */
function fence(kind: string, value: unknown): string {
    return `\`\`\`${kind}\n${JSON.stringify(value)}\n\`\`\``;
}

/** The `playbook-position` block for `position`. */
export function reviewPositionBlock(position: ReviewPosition): string {
    return fence(REVIEW_POSITION_FENCE, position);
}

function isIndexList(v: unknown): v is number[] {
    return Array.isArray(v) && v.every((x) => Number.isInteger(x) && x >= 0);
}

/** A list of steps, each naming its kind. What a step means is the board
 *  builder's to say: one it cannot walk falls back to the text board. */
function isSetup(v: unknown): v is BladeSetupStep[] {
    return (
        Array.isArray(v) &&
        v.every(
            (s) => typeof (s as { kind?: unknown } | null)?.kind === "string"
        )
    );
}

function checkPosition(value: unknown, at: number): ReviewPosition {
    const p = value as Partial<ReviewPosition>;
    const problems: string[] = [];
    if (typeof p.positionId !== "string" || p.positionId === "")
        problems.push("positionId");
    if (typeof p.decisionClass !== "string") problems.push("decisionClass");
    if (!p.spec || !Array.isArray((p.spec as ScenarioSpec).cards))
        problems.push("spec");
    if (p.setup !== undefined && !isSetup(p.setup)) problems.push("setup");
    if (p.seat !== "me" && p.seat !== "opp") problems.push("seat");
    if (
        !Array.isArray(p.candidates) ||
        p.candidates.length < 2 ||
        !p.candidates.every(
            (c) => typeof c?.label === "string" && isIndexList(c.verdictIndexes)
        )
    )
        problems.push("candidates");
    if (!p.model || !isIndexList(p.model.verdictIndexes))
        problems.push("model");
    if (!Number.isInteger(p.botPickIndex)) problems.push("botPickIndex");
    if (problems.length > 0) {
        throw new Error(
            `position block ${at + 1}: missing or malformed ${problems.join(", ")}`
        );
    }
    return p as ReviewPosition;
}

function checkRuling(value: unknown, known: ReadonlySet<string>): ReviewRuling {
    const r = value as Partial<ReviewRuling>;
    if (typeof r.positionId !== "string" || !known.has(r.positionId)) {
        throw new Error(
            `a ruling names no position of this file (${String(r.positionId)})`
        );
    }
    if (r.ruling !== "model" && r.ruling !== "other" && r.ruling !== "both") {
        throw new Error(
            `the ruling on ${r.positionId} is not model, other or both`
        );
    }
    if (r.ruling !== "model" && !isIndexList(r.ownerIndexes)) {
        throw new Error(
            `the ruling on ${r.positionId} names no candidate of the owner's`
        );
    }
    return r as ReviewRuling;
}

/** Read an owner-sample file: its positions in order, and any rulings it
 *  already holds. Throws, naming the block, on anything malformed. */
export function parseReviewFile(raw: string): ReviewFile {
    const text = raw.replace(/\r\n/g, "\n");
    const positions: ReviewPosition[] = [];
    const rawRulings: unknown[] = [];
    const blocks = [...text.matchAll(BLOCK)];
    for (let b = 0; b < blocks.length; b++) {
        const m = blocks[b];
        let value: unknown;
        try {
            value = JSON.parse(m[2]);
        } catch {
            throw new Error(`a ${m[1]} block is not JSON`);
        }
        if (m[1] === REVIEW_POSITION_FENCE) {
            positions.push(checkPosition(value, positions.length));
        } else {
            rawRulings.push(value);
        }
    }
    if (positions.length === 0) {
        throw new Error(
            `no ${REVIEW_POSITION_FENCE} block — is this the owner sample \`playbook:synthetic report\` writes?`
        );
    }
    const ids = new Set(positions.map((p) => p.positionId));
    if (ids.size !== positions.length) {
        throw new Error("two position blocks share a position id");
    }
    const rulings = new Map<string, ReviewRuling>();
    const byId = new Map(positions.map((p) => [p.positionId, p]));
    for (let k = 0; k < rawRulings.length; k++) {
        const r = checkRuling(rawRulings[k], ids);
        const p = byId.get(r.positionId) as ReviewPosition;
        if (
            r.ownerIndexes !== undefined &&
            candidateIndexOf(p.candidates, r.ownerIndexes) < 0
        ) {
            throw new Error(
                `the ruling on ${r.positionId} names no candidate of the owner's`
            );
        }
        rulings.set(r.positionId, r);
    }
    return { positions, rulings };
}

/**
 * `text` with `rulings` written in: every ruling block already in it is
 * dropped, then each position block is followed by its ruling, if any. The
 * rest of the text is kept byte for byte.
 */
export function reviewFileWithRulings(
    text: string,
    rulings: ReadonlyMap<string, ReviewRuling>
): string {
    const stripped = text.replace(
        new RegExp(
            `\\n?\`\`\`${REVIEW_RULING_FENCE}\\n[\\s\\S]*?\\n\`\`\``,
            "g"
        ),
        ""
    );
    return stripped.replace(BLOCK, (block, kind: string, body: string) => {
        if (kind !== REVIEW_POSITION_FENCE) return block;
        const { positionId } = JSON.parse(body) as ReviewPosition;
        const ruling = rulings.get(positionId);
        return ruling
            ? `${block}\n${fence(REVIEW_RULING_FENCE, ruling)}`
            : block;
    });
}

/** The candidate list's 0-based entry the given Verdict indexes fall in, or
 *  -1: the model's move, the Bot's move or the owner's, as one row. */
export function candidateIndexOf(
    candidates: readonly ReviewCandidate[],
    verdictIndexes: readonly number[]
): number {
    return candidates.findIndex((c) =>
        c.verdictIndexes.some((x) => verdictIndexes.includes(x))
    );
}
