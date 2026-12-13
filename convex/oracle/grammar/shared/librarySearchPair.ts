/**
 * Shared sub-grammar: a library search printed over TWO sentences — "Search
 * your library for up to X basic land cards, where X is your speed. Put those
 * cards onto the battlefield tapped, then shuffle." (Point the Way).
 *
 * One instruction, two sentences. The first is the `search` frame alone,
 * optionally followed by the "where X is …" tail that defines its count; the
 * second is the rest of the chain, whose pronoun ("those cards", "it") is the
 * first sentence's find. Neither means anything alone (CR 701.23a: a search
 * finds a card for a reason; "those cards" has no antecedent without the
 * search), so each is a ROLE of the sentence list, never a row of the
 * sentence-kind table, and `assembleSentences` folds the pair into ONE Verb
 * Frame chain (`verbFrames.ts`) — the chain the one-sentence spelling ("…,
 * put them onto the battlefield tapped, then shuffle") already reads to.
 *
 * Both readers are asked only AFTER the whole sentence failed every other
 * reader, so a sentence some reader already reads is never re-read here and
 * keeps its reading.
 *
 * Fail-closed: the search is the controller's own library ("Search your
 * library for"); the second sentence opens on "Put" and its pronoun, and is
 * read by `readFrameChain` with the find as that pronoun's referent. A "where
 * X is …" tail binds only a search for "X" cards; any other tail is refused.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { SentenceIR } from "./effectClause";
import { whereXAmount } from "./effectClause";
import {
    readFrameChain,
    readSearchFrame,
    type FrameChainIR,
    type FrameIR,
} from "./verbFrames";

/** CR 701.23a + CR 107.3 — the first sentence: the search, and the optional
 *  tail defining its X. */
const LONE_SEARCH = /^Search your library for (.+?)(?:, where X is (.+))?$/;

/** CR 608.2c — the second sentence: "Put <pronoun> …", the find moved on. */
const FIND_CHAIN = /^Put (those cards|them|that card|it) /;

/** The pronouns the second sentence reads, and whether each is plural. */
const PLURAL_PRONOUNS: ReadonlySet<string> = new Set(["those cards", "them"]);

/** The first sentence: what the controller searches their library for. */
export interface LoneLibrarySearchIR {
    readonly role: "lone-library-search";
    readonly search: Extract<FrameIR, { frame: "search" }>;
}

/** The second sentence: the chain performed with the find. */
export interface FindChainIR {
    readonly role: "find-chain";
    /** Whether the pronoun names more than one card ("those cards"). */
    readonly plural: boolean;
    readonly chain: FrameChainIR;
}

/**
 * Read either sentence of the pair; `null` when the span is neither, or when
 * its body does not read (the sentence's own refusal then stands).
 */
export function readLibrarySearchPairSentence(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const search = span.match(LONE_SEARCH);
    if (search !== null) {
        const frame = readSearchFrame(search[1]!, ctx);
        if ("refused" in frame) return null;
        const tail = search[2];
        if (tail === undefined)
            return ok({
                role: "lone-library-search" as const,
                search: frame,
            } satisfies SentenceIR);
        // CR 107.3 — the tail defines the X the search counts; a search that
        // prints no X has nothing for it to define.
        if (frame.count !== "X")
            return fail(
                `"where X is ${tail}" defines an X the search does not print`,
                span
            );
        const amount = whereXAmount(tail, ctx);
        if (!amount.ok) return amount;
        return ok({
            role: "lone-library-search" as const,
            search: { ...frame, xIs: amount.value },
        } satisfies SentenceIR);
    }
    const find = span.match(FIND_CHAIN);
    if (find !== null) {
        const plural = PLURAL_PRONOUNS.has(find[1]!);
        const chain = readFrameChain(span, ctx, { found: { plural } });
        if (chain === null || !chain.ok) return null;
        return ok({
            role: "find-chain" as const,
            plural,
            chain: chain.value,
        } satisfies SentenceIR);
    }
    return null;
}

/**
 * CR 608.2c — fold the pair into one chain: the second sentence's pronoun
 * must agree in number with the first's find ("those cards" after "up to two
 * … cards", "it" after "a … card").
 */
export function foldLibrarySearchPair(
    head: LoneLibrarySearchIR,
    tail: FindChainIR
):
    | { readonly ok: true; readonly effect: FrameChainIR }
    | { readonly ok: false; readonly reason: string } {
    const searchPlural = head.search.count === "X" || head.search.count > 1;
    if (searchPlural !== tail.plural)
        return {
            ok: false,
            reason: "the pronoun after a library search does not agree in number with its find",
        };
    return {
        ok: true,
        effect: { frames: [head.search, ...tail.chain.frames] },
    };
}
