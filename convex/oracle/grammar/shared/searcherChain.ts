/**
 * Shared sub-grammar: a library search performed by a player the sentence
 * NAMES — "Its controller may search their library for a basic land card, put
 * it onto the battlefield tapped, then shuffle." (issue #14396).
 *
 * The instruction is the imperative Verb Frame chain ("Search your library for
 * …, put it …, then shuffle", `verbFrames.ts`) with another actor, so this file
 * reads only what differs — who acts, whether they may decline, and the
 * spelling of the verbs and possessives that follows from the subject — and
 * hands the rest to `readFrameChain`. The searcher is an ARGUMENT
 * (`FrameChainIR.searcher`): the lowering hands every Op of the chain to that
 * player.
 *
 * Fail-closed: a "your" anywhere in the sentence names a second player (a find
 * put into the CASTER's hand) and is refused; so is a verb whose number
 * disagrees with its subject, and any frame other than the search, the move of
 * its find and the shuffle.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { PlayerRefIR } from "./playerRef";
import { readFrameChain, type FrameChainIR } from "./verbFrames";

/** "<player> [may ]search[es] their library for <…>". */
const SEARCHER =
    /^(Its controller|That (\S+)'s controller|That player|Target player|Target opponent|Each player|Each opponent|Each other player)( may)? (search|searches) (their library for .+)$/;

const SEARCHERS: ReadonlyMap<string, PlayerRefIR> = new Map<
    string,
    PlayerRefIR
>([
    // CR 109.4 + CR 608.2h — the controller of the object the sentence before
    // acted on; the lowering checks that antecedent.
    ["Its controller", { kind: "acted-on-controller", noun: "it" }],
    ["That player", { kind: "that-player" }],
    ["Target player", { kind: "target", opponent: false }],
    ["Target opponent", { kind: "target", opponent: true }],
    ["Each player", { kind: "each-player" }],
    ["Each opponent", { kind: "each-opponent" }],
    ["Each other player", { kind: "each-opponent" }],
]);

/** Where a chain's member opens: the sentence's start or a joint. */
const JOINT = "(^|, then |, | and )";
const THIRD_PERSON = new RegExp(
    `${JOINT}(searches|puts|reveals|shuffles)\\b`,
    "g"
);
const BARE = new RegExp(`${JOINT}(search|put|reveal|shuffle)\\b`);
const IMPERATIVE: Readonly<Record<string, string>> = {
    searches: "search",
    puts: "put",
    reveals: "reveal",
    shuffles: "shuffle",
};

/** The frames a named player performs (`searchChainFor`, `lowerEffects.ts`). */
const SEARCHER_FRAMES: ReadonlySet<string> = new Set([
    "search",
    "moveZone",
    "shuffle",
]);

/** `null` when the sentence is not a named player's search. */
export function readSearcherChain(
    span: string,
    ctx: unknown
): RuleResult<FrameChainIR> | null {
    const head = span.match(SEARCHER);
    if (head === null) return null;
    const [, who, noun, may, verb, rest] = head;
    const optional = may !== undefined;
    if (optional !== (verb === "search"))
        return fail(`"${who}${may ?? ""} ${verb}" does not agree`, span);
    if (/\byour?\b/i.test(rest!))
        return fail(
            'a named player\'s search names a second player as "you"',
            span
        );
    let body = `${verb} ${rest}`;
    if (!optional) {
        // CR 608.2c — one subject, every verb in its person.
        if (BARE.test(body))
            return fail("a verb disagrees with the player who searches", span);
        body = body.replace(
            THIRD_PERSON,
            (_, joint: string, word: string) => `${joint}${IMPERATIVE[word]}`
        );
    }
    const chain = readFrameChain(
        `S${body.slice(1)}`.replace(
            /\btheir (library|hand|graveyard)\b/g,
            "your $1"
        ),
        ctx
    );
    if (chain === null) return fail("not a search chain", span);
    if (!chain.ok) return chain;
    if (chain.value.frames.some((f) => !SEARCHER_FRAMES.has(f.frame)))
        return fail(
            "a named player's chain is read only over a search, its find and the shuffle",
            span
        );
    return ok({
        ...chain.value,
        searcher: {
            player:
                noun === undefined
                    ? SEARCHERS.get(who!)!
                    : { kind: "acted-on-controller" as const, noun },
            optional,
        },
    });
}
