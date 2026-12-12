/**
 * Tolaria's own lint rules, loaded by Oxlint as a JS plugin
 * (`.oxlintrc.json` § jsPlugins; issue #12423, ADR 0191 §7).
 *
 * Oxlint has no `no-restricted-syntax` (ESLint's selector rule), so each
 * restriction that used one is a named rule here. Where a rule applies is the
 * config's business (`overrides`), never the rule's.
 */

/** Issue #10126 — the engine the Brain searches runs no `for…of`.
 *  SpiderMonkey pays the iterator protocol (its self-hosted `next`) on every
 *  one; V8 inlines it away. Measured at 4–8% of every Firefox search
 *  (`docs/research/gecko-search-gap.md` § 1). Arrays loop by index, a Map or
 *  Set with no early exit by `forEach`. A loop that needs the protocol (a
 *  generator, an early exit from a Map or Set) carries an
 *  `oxlint-disable-next-line tolaria/no-for-of` naming why. Array spread
 *  (`[...a]`) pays the same protocol but a lint rule cannot see the operand's
 *  type: `concat`/`slice` by convention. */
const noForOf = {
    meta: {
        type: "problem",
        docs: {
            description:
                "Disallow `for…of` in engine code the Brain searches (issue #10126).",
        },
        messages: {
            forOf: "No `for…of` in the engine: SpiderMonkey pays the iterator protocol on every one (issue #10126). Loop an array by index, a Map/Set by `forEach`.",
        },
        schema: [],
    },
    create(context) {
        return {
            ForOfStatement(node) {
                context.report({ node, messageId: "forOf" });
            },
        };
    },
};

export default {
    meta: { name: "tolaria" },
    rules: { "no-for-of": noForOf },
};
