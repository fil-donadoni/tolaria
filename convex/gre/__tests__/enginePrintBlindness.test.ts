// Guard: THE ENGINE IS BLIND TO PRINTS (ADR 0140 §6, issue #4119).
//
// The printing a player chose rides the engine as two opaque cosmetic values:
// `imagePrintId` (written by deck setup from the deck entry's Print ID, and by
// a copy effect's "except" art pin) and `sourcePrintId` (stamped on a created
// token, PRD #4115). No rules module may read either — a rule that branched on
// a printing would make two games with the same cards play differently
// depending on which art each player picked. The closed list of modules that
// may touch them is the ADR's: deck setup, token creation, copy,
// serialisation and projection (projection lives outside `convex/gre/`, in
// `convex/gameProjections.ts`, so it has no row here).
//
// Sibling in form to `drawPrimitiveGuard.test.ts` and
// `engineIdentifierNames.test.ts` (`convex/cards/__tests__/`): a source sweep
// against a narrow allowlist whose every entry is asserted to still be
// load-bearing, so it empties out instead of rotting.
//
// READ THROUGH THE TYPESCRIPT AST, not a regex: a comment naming the field is
// not a reader (dozens of doc comments explain why a spec pins no
// `imagePrintId`), while a string literal is (`"imagePrintId" in spec`). A
// type MEMBER declaration (`imagePrintId?: string` on an interface) is a
// declaration, not a read, so it is skipped; every other identifier or string
// literal spelling either name counts — property access, object-literal key,
// shorthand, destructuring, element access.
//
// SCOPE LIMIT, stated rather than hidden: a reader that never NAMES the field
// is invisible here — a whole-object walk (`Object.entries`, a stable
// stringify, `structuredClone` equality) sees the pin without spelling it.
// `ai/interchangeable.ts` was exactly that until it dropped the two keys by
// name; a new generic walk over `CardInstanceState` must do the same.
//
// This file reads SOURCE TEXT under Node's `fs`/`path` — a `.test.ts` file is
// never bundled into the deployed Convex function set.
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as ts from "@typescript/typescript6";

const GRE_DIR = path.resolve("convex/gre");

const PRINT_FIELDS: ReadonlySet<string> = new Set([
    "imagePrintId",
    "sourcePrintId",
]);

/** The ADR 0140 §6 closed list, plus the one census row that exists to keep
 *  the field OUT of a behavioural comparison, plus meld (ADR 0161): a melded
 *  permanent holds its two cards' print pins aside, the copy role's shape. */
type Role =
    | "deck setup"
    | "token creation"
    | "copy"
    | "full text"
    | "meld"
    | "serialisation"
    | "cosmetic-key exclusion";

interface AllowlistEntry {
    /** Path relative to `convex/gre`, POSIX separators. */
    readonly file: string;
    /** EXACT number of uses this row accounts for: a file on the list is not
     *  a licence for every future read in it (`state.ts` is mostly rules
     *  code), so a new use reds until someone re-reads it and bumps this. */
    readonly count: number;
    readonly role: Role;
    readonly reason: string;
}

const PRINT_READER_ALLOWLIST: readonly AllowlistEntry[] = [
    {
        file: "serialize.ts",
        count: 6,
        role: "serialisation",
        reason: "the last-known copiable record's cosmetic print and each library card's chosen printing (issue #10461) are packed and unpacked verbatim.",
    },
    {
        file: "setup.ts",
        count: 1,
        role: "deck setup",
        reason: "writes the deck entry's chosen Print ID into `imagePrintId` when it differs from the definition's own printing (`deckPrintPin`).",
    },
    {
        file: "state.ts",
        count: 20,
        role: "token creation",
        reason: "a departing permanent's last-known copiable record keeps its print (none when face down) and a token copy made from it shows that art; `SpellContext.createToken` stamps the creating object's printing (its `imagePrintId`, else its Card ID) on the spec as `sourcePrintId`, and `createTokenPermanents` copies it onto each token instance — never read back; a token's own ability inherits its creator's `sourcePrintId` and a token copy keeps the copied token's, so edition art follows the same printing; an explicit `imagePrintId` spec pin still lands on the synthesized token definition.",
    },
    {
        file: "transform.ts",
        count: 3,
        role: "token creation",
        reason: "registers a synthesized double-faced token's BACK-face definition, carrying the spec's own printed art (issue #1595).",
    },
    {
        file: "effects/validate.ts",
        count: 12,
        role: "token creation",
        reason: "shape-validates the `imagePrintId` key of a `createToken` / `createTokenCopy` spec and a copy `except` block (non-empty string).",
    },
    {
        file: "copy.ts",
        count: 10,
        role: "copy",
        reason: "a copy effect shows the copied object's art (or its CR 707.9 token-frame pin), remembers the copier's own print and restores it on revert; a face-down source lends none (CR 708.5).",
    },
    {
        file: "meld.ts",
        count: 11,
        role: "meld",
        reason: "a melded permanent shows its combined back face's art (CR 712.8g), so each card's print pin is held aside in `meldedFrom` as the two meld and put back on the card it belongs to as the permanent splits (CR 712.21).",
    },
    {
        file: "fullText.ts",
        count: 9,
        role: "full text",
        reason: "a full-text effect (CR 612.6) shows the presented card's art and restores the layer-1 print when it ends; `copiableImagePrintId` answers the print a copy of the permanent shows — the reads `copy.ts` and the departure LKI used to make inline.",
    },
    {
        file: "effects/interpreter.ts",
        count: 3,
        role: "copy",
        reason: "forwards a copy Op's `except.imagePrintId` into the `CopyEffectOptions` `copy.ts` applies.",
    },
    {
        file: "castCopy.ts",
        count: 3,
        role: "copy",
        reason: "a CR 707.12 copy of a card made to be cast shows the print of the card it copies, cosmetic and read by no rule.",
    },
    {
        file: "prepare.ts",
        count: 3,
        role: "copy",
        reason: "the CR 722.3c exiled copy of a prepare spell shows the prepared permanent's own print — one card, one printing.",
    },
    {
        file: "triggers.ts",
        count: 1,
        role: "token creation",
        reason: "`buildMonarchDrawStackItem` stamps the crowning card's Card ID as `sourcePrintId` on the Monarch draw tile, the way a token records its creator — the client picks the themed marker's Token Print.",
    },
    {
        file: "state/cardFieldLifecycle.ts",
        count: 2,
        role: "serialisation",
        reason: "the `CARD_FIELD_LIFECYCLE` codec row that compacts and expands the instance field.",
    },
    {
        file: "loweringDispositions.ts",
        count: 2,
        role: "cosmetic-key exclusion",
        reason: "declares both fields `inert` in `CARD_STATE_DISPOSITIONS` (ADR 0189) so a lowered position neither reports nor refuses on a card's printing — a rebuilt token re-derives its source print from the catalogue's producer.",
    },
    {
        file: "ai/botReachTarget.ts",
        count: 1,
        role: "cosmetic-key exclusion",
        reason: "names the field in the set of definition keys that carry NO behaviour, so the Bot's plain-body test ignores art — the blindness rule, applied.",
    },
    {
        file: "ai/cardScriptValue.ts",
        count: 1,
        role: "cosmetic-key exclusion",
        reason: "names the field in `LATENT_READ_KEYS`, the definition keys the Latent Floor's Complete Script test accounts for as inert presentation — art never makes a script incomplete.",
    },
    {
        file: "ai/interchangeable.ts",
        count: 2,
        role: "cosmetic-key exclusion",
        reason: "drops both fields from the interchangeable-card descriptor, which otherwise compares every instance field — two copies on different printings stay ONE search option.",
    },
    {
        file: "ai/transientDamage.ts",
        count: 1,
        role: "cosmetic-key exclusion",
        reason: "names the field in `INERT_SPELL_KEYS`, the definition keys an inert spell may set without carrying a clause the marked-damage proof cannot see — art never makes a burn spell's damage lethal.",
    },
];

/** Every `.ts` source file under `convex/gre/**`, excluding tests and test
 *  fixtures. */
function collectEngineFiles(root: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "fixtures") continue;
        const full = path.join(root, entry.name);
        if (entry.isDirectory()) {
            out.push(...collectEngineFiles(full));
        } else if (
            entry.name.endsWith(".ts") &&
            !entry.name.endsWith(".test.ts")
        ) {
            out.push(full);
        }
    }
    return out;
}

/** Occurrences of a print field in `source` that are READS or WRITES — every
 *  identifier / string literal spelling one, except a type member's own name. */
function countPrintFieldUses(fileName: string, source: string): number {
    const sf = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true
    );
    let count = 0;
    const visit = (node: ts.Node): void => {
        const text =
            ts.isIdentifier(node) || ts.isStringLiteralLike(node)
                ? node.text
                : undefined;
        if (
            text !== undefined &&
            PRINT_FIELDS.has(text) &&
            !(ts.isPropertySignature(node.parent) && node.parent.name === node)
        ) {
            count++;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return count;
}

function engineUses(): Map<string, number> {
    const uses = new Map<string, number>();
    for (const file of collectEngineFiles(GRE_DIR)) {
        const rel = path.relative(GRE_DIR, file).split(path.sep).join("/");
        const n = countPrintFieldUses(rel, fs.readFileSync(file, "utf8"));
        if (n > 0) uses.set(rel, n);
    }
    return uses;
}

describe("engine print blindness (ADR 0140 §6, issue #4119)", () => {
    const uses = engineUses();

    it("no module under convex/gre reads imagePrintId / sourcePrintId outside the closed list", () => {
        const expected = new Map(
            PRINT_READER_ALLOWLIST.map((e) => [e.file, e.count])
        );
        const offenders = [...uses]
            .filter(([file, n]) => n > (expected.get(file) ?? 0))
            .map(
                ([file, n]) =>
                    `${file}: ${n} use(s), PRINT_READER_ALLOWLIST accounts for ${expected.get(file) ?? 0}`
            );
        expect(
            offenders,
            "a module under convex/gre/ reads a print field. The engine is blind to prints " +
                "(ADR 0140 §6): no rules decision may depend on which printing a player chose. " +
                "Move the read to the client or the projection — or, if the use IS deck " +
                "setup, token creation, copy or serialisation, add or bump its PRINT_READER_ALLOWLIST row."
        ).toEqual([]);
    });

    it("every PRINT_READER_ALLOWLIST row is still load-bearing", () => {
        const stale = PRINT_READER_ALLOWLIST.filter(
            (e) => (uses.get(e.file) ?? 0) < e.count
        ).map(
            (e) =>
                `${e.file} (${e.role}): ${uses.get(e.file) ?? 0} use(s), row expects ${e.count} — lower or remove it`
        );
        expect(stale).toEqual([]);
    });

    it("counts reads and writes but not comments or type members", () => {
        const src = [
            "// imagePrintId in a comment",
            "/** sourcePrintId in a doc */",
            "interface T { imagePrintId?: string }",
            "const a = card.imagePrintId;",
            "const b = { sourcePrintId: 'x' };",
            "if ('imagePrintId' in spec) {}",
            "const { imagePrintId } = card;",
            "delete card['sourcePrintId'];",
        ].join("\n");
        expect(countPrintFieldUses("probe.ts", src)).toBe(5);
    });
});
