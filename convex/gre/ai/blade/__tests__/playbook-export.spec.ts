// `bun run playbook:export` — the engine half (ADR 0187). Not a test: a
// runner the export script spawns, gated on the output path it is handed,
// for the reason `verdict-judge.spec.ts` gives (the engine reaches `lib.dom`,
// which a `scripts/` entry cannot import). It reads the committed Verdict
// corpus, keeps the Verdict Store's Verdicts on the Playbook side of the split
// (`playbookSidesOf`), lowers each to an entry of the owner's source and
// writes them as JSON Lines, with a summary beside them.
//
// With PLAYBOOK_EXPORT_DESIGNATED=<designated.jsonl> (the script half's
// selection, one `{record, ruling}` per line: admitted, Playbook side) it
// also lowers each designated player's record to a `designated-player`
// entry (`designatedEntryOf`, which refuses again an exam-side record or one
// no admitting ruling names — issue #11718).
//
// THE MUST TIER. Every `must` blade entry on the store side of
// its own cut is lowered to a `must-tier` entry, with the variants the Brain
// still answers (`mustTierExport`); one position in five stays out with its
// variants, and every entry of any source standing on one of those positions
// is dropped (`withoutHeldOutMust`). PLAYBOOK_EXPORT_VARIANTS=none|<kind>[,…]
// narrows the variants; unset, every kind.
//
// PARALLEL SCENARIOS. When a PLAYBOOK_EXPORT_STORE file holds
// an entry of the `parallel` source, the must tier is not exported at all,
// and every entry of any source standing on a `must` position or a variant
// of one is dropped (`withoutMustOriginals`), a store file's must-tier
// entries included: every original stays out of the file the Policy is
// fitted on, the test it is read against.
//
// THE WHOLE STORE, GATED (ADR 0187 Amendment V). The entries
// lowered here and those of PLAYBOOK_EXPORT_STORE (comma-separated entries
// files, the lowered Synthetic Verdicts) are one store. The separability
// gate reads all of it (`playbookSeparabilityGate`): an entry the vector does
// not tell apart from one that says the opposite is refused, whatever its
// source, and counted in a census by its declared Minimal Pair's
// Discriminant. The output file holds every entry the gate admitted — the
// store files' included, so the service loads that one file.
//
// THE CURVE (issue #12048). With PLAYBOOK_EXPORT_CALIBRATION=<path> it fits
// the admitted store's confidence → probability curve on its game questions,
// each asked back against the whole store with its unit left out
// (`fitPlaybookCalibration`), and writes it there.
//
// THE SUITE. With PLAYBOOK_EXPORT_SUITE=1 it writes only the
// suite the Playbook Policy is read on (`mustSuiteExport`): every `must` and
// Must-not entry, the held-out fifth included, no variant — no store Verdict
// read, no store file, no gate, no curve. The summary is the suite's.
//
// Env: PLAYBOOK_EXPORT_OUT=<path> (required), PLAYBOOK_EXPORT_SUMMARY=<path>
// (required), PLAYBOOK_CATALOGUE_VERSION=<hash>,
// PLAYBOOK_EXPORT_DESIGNATED=<path>, PLAYBOOK_EXPORT_CALIBRATION=<path>,
// PLAYBOOK_EXPORT_STORE=<path>[,…], PLAYBOOK_EXPORT_VARIANTS,
// PLAYBOOK_EXPORT_SUITE=1,
// PLAYBOOK_EXPORT_OFFERED=<path> (a measurement's: every entry offered to the
// gate, before it; never inside the checkout, as the entries). Unset — every
// `bun run test:blade` — it skips. Behaviour is asserted in
// `playbook/__tests__/*.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../registry";
import { committedVerdictCorpus } from "../../__tests__/committedVerdictCorpus.fixture";
import { heldOutVerdicts, testPositionKeysOf } from "../../verdicts";
import {
    fitPlaybookCalibration,
    playbookReliability,
    playbookReliabilityBySource,
} from "../../playbook/calibration";
import { playbookJsonLines } from "../../playbook/contract";
import { playbookEntriesOfFiles } from "../../playbook/entriesFile";
import { DEFAULT_PLAYBOOK_NEIGHBOURS } from "../../playbook/inMemory";
import type { DesignatedDecision } from "../../playbook/designated";
import { designatedEntryOf } from "../../playbook/designatedEntry";
import { playbookEntryOf, type PlaybookRefusal } from "../../playbook/entry";
import type { DesignatedRuling } from "../../playbook/moderation";
import {
    holdsParallelScenarios,
    mustOriginalKeysOf,
    withoutMustOriginals,
} from "../../playbook/parallel";
import {
    MUST_VARIANT_KINDS,
    mustSuiteExport,
    mustTierExport,
    withoutHeldOutMust,
    type MustVariantKind,
} from "../../playbook/mustTier";
import {
    playbookSeparabilityGate,
    separabilityCensus,
    separabilityRefusalReason,
    type DeclaredPair,
} from "../../playbook/separability";
import { playbookSidesOf } from "../../playbook/split";
import type { PlaybookEntry } from "../../playbook/types";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const OUT = ENV.PLAYBOOK_EXPORT_OUT;
const SUMMARY = ENV.PLAYBOOK_EXPORT_SUMMARY;
const SUITE = ENV.PLAYBOOK_EXPORT_SUITE === "1";
const STORE = Boolean(OUT && SUMMARY) && !SUITE;

describe.runIf(Boolean(OUT && SUMMARY) && SUITE)(
    "playbook export — engine half, the suite",
    () => {
        it("lowers every must and Must-not original, no variant", async () => {
            const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
                writeFileSync: (p: string, d: string) => void;
            };
            const suite = mustSuiteExport(BLADE_SCENARIOS, {
                catalogueVersion: ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
            });
            fs.writeFileSync(OUT as string, playbookJsonLines(suite.entries));
            fs.writeFileSync(SUMMARY as string, JSON.stringify(suite.summary));
            expect(suite.summary.entries + suite.summary.refusals.length).toBe(
                suite.summary.positions
            );
        }, 0);
    }
);

describe.runIf(STORE)("playbook export — engine half", () => {
    it("lowers every Playbook-side store Verdict to an entry", async () => {
        const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
            readFileSync: (p: string, e: "utf8") => string;
            writeFileSync: (p: string, d: string) => void;
        };
        const { verdicts } = await committedVerdictCorpus(BLADE_SCENARIOS);
        // The Verdict split is read over the WHOLE corpus, so a Minimal Pair
        // stays one unit; only the store's Verdicts are exported.
        const examIds = new Set(
            heldOutVerdicts(verdicts, testPositionKeysOf(BLADE_SCENARIOS)).map(
                (v) => v.id
            )
        );
        const store = verdicts.filter((v) => v.source === "store");
        const sides = playbookSidesOf(store, examIds);
        const playbookSide = store.filter(
            (v) => sides.get(v.id) === "playbook"
        );
        const entries: PlaybookEntry[] = [];
        const refusals: PlaybookRefusal[] = [];
        for (const verdict of playbookSide) {
            const out = playbookEntryOf(verdict, {
                source: { id: "owner", kind: "owner" },
                catalogueVersion: ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
            });
            if ("entry" in out) entries.push(out.entry);
            else refusals.push(out);
        }
        // The store's other files are read before anything is written: the
        // gate judges the whole store. An entry both lowered here and held
        // in a store file (an earlier export passed back) is read once.
        const storeFiles = playbookEntriesOfFiles(
            (ENV.PLAYBOOK_EXPORT_STORE ?? "")
                .split(",")
                .filter(Boolean)
                .map((name) => ({ name, text: fs.readFileSync(name, "utf8") }))
        );
        // PARALLEL SCENARIOS (issue #13803). A store holding one asks for
        // every original out of the fit: no must-tier entry, and no entry of
        // any source standing on a `must` position or a variant of one.
        const parallel = holdsParallelScenarios(storeFiles);
        const must = parallel
            ? null
            : mustTierExport(BLADE_SCENARIOS, {
                  catalogueVersion: ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
                  kinds: variantKindsOf(ENV.PLAYBOOK_EXPORT_VARIANTS),
              });
        const outKeys = must
            ? must.heldOutKeys
            : mustOriginalKeysOf(BLADE_SCENARIOS);
        const keepOut = (es: readonly PlaybookEntry[]) =>
            parallel
                ? withoutMustOriginals(es, outKeys)
                : withoutHeldOutMust(es, outKeys);
        const owner = keepOut(entries);
        entries.splice(0, entries.length, ...owner.kept);
        refusals.push(...owner.dropped);
        const ownerEntries = entries.length;
        const designated = ENV.PLAYBOOK_EXPORT_DESIGNATED
            ? fs
                  .readFileSync(ENV.PLAYBOOK_EXPORT_DESIGNATED, "utf8")
                  .split("\n")
                  .filter((l) => l.trim().length > 0)
                  .map(
                      (l) =>
                          JSON.parse(l) as {
                              record: DesignatedDecision;
                              ruling: DesignatedRuling;
                          }
                  )
            : null;
        const designatedRefusals: PlaybookRefusal[] = [];
        for (const { record, ruling } of designated ?? []) {
            const out = designatedEntryOf(record, ruling, {
                catalogueVersion: ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
            });
            if (!("entry" in out)) {
                designatedRefusals.push(out);
                continue;
            }
            const kept = keepOut([out.entry]);
            entries.push(...kept.kept);
            designatedRefusals.push(...kept.dropped);
        }
        const designatedEntries = entries.length - ownerEntries;
        if (must) entries.push(...must.entries);
        const fromFiles = parallel
            ? withoutMustOriginals(storeFiles, outKeys)
            : { kept: storeFiles, dropped: [] };
        const held = fromFiles.kept;
        const ids = new Set(entries.map((e) => e.id));
        const offered = [...entries, ...held.filter((e) => !ids.has(e.id))];
        // A measurement's: every entry offered to the gate, refused ones
        // included, so a probe reads the gate at another ε without the
        // hours of variant searches.
        if (ENV.PLAYBOOK_EXPORT_OFFERED) {
            fs.writeFileSync(
                ENV.PLAYBOOK_EXPORT_OFFERED,
                playbookJsonLines(offered)
            );
        }
        const gate = playbookSeparabilityGate(offered);
        fs.writeFileSync(OUT as string, playbookJsonLines(gate.kept));
        const calibration = ENV.PLAYBOOK_EXPORT_CALIBRATION
            ? fitStoreCurve(gate.kept, ENV.PLAYBOOK_EXPORT_CALIBRATION, fs)
            : undefined;
        fs.writeFileSync(
            SUMMARY as string,
            JSON.stringify({
                store: store.length,
                exam: store.length - playbookSide.length,
                playbookSide: playbookSide.length,
                entries: ownerEntries,
                refusals,
                ...(must ? { must: must.summary } : {}),
                ...(parallel
                    ? {
                          parallel: {
                              entries: offered.filter(
                                  (e) => e.source.kind === "parallel"
                              ).length,
                              withheldFromStoreFiles: fromFiles.dropped.length,
                          },
                      }
                    : {}),
                separability: {
                    epsilon: gate.epsilon,
                    offered: offered.length,
                    fromStoreFiles: offered.length - entries.length,
                    kept: gate.kept.length,
                    refusals: gate.refused.map((r) => ({
                        verdictId: r.verdictId,
                        refused: separabilityRefusalReason(r, gate.epsilon),
                    })),
                    census: separabilityCensus(gate, declaredPairs()),
                },
                ...(calibration ? { calibration } : {}),
                ...(designated === null
                    ? {}
                    : {
                          designated: {
                              entries: designatedEntries,
                              refusals: designatedRefusals,
                          },
                      }),
            })
        );
        expect(ownerEntries + refusals.length).toBe(playbookSide.length);
        // No wall-clock ceiling (the blade suite's rule, issue #6567): the
        // must tier's variants are one search each at the entry's budget and
        // seeds — about an hour over the whole tier (issue #12050).
    }, 0);
});

/** The variant kinds PLAYBOOK_EXPORT_VARIANTS names: every kind unset,
 *  none for `none`; an unknown kind throws. */
function variantKindsOf(raw: string | undefined): MustVariantKind[] {
    if (raw === undefined || raw.length === 0) return [...MUST_VARIANT_KINDS];
    if (raw === "none") return [];
    const known: readonly string[] = MUST_VARIANT_KINDS;
    return raw.split(",").map((kind) => {
        if (!known.includes(kind)) {
            throw new Error(
                `PLAYBOOK_EXPORT_VARIANTS: unknown kind ${kind} (${MUST_VARIANT_KINDS.join(", ")}, or none)`
            );
        }
        return kind as MustVariantKind;
    });
}

/** The registry's declared Minimal Pairs, by Verdict id, each under its
 *  Discriminant's kind. */
function declaredPairs(): DeclaredPair[] {
    const out: DeclaredPair[] = [];
    for (const scenario of BLADE_SCENARIOS) {
        if (scenario.pairOf === undefined) continue;
        out.push({
            anchor: `registry:${scenario.pairOf.anchor}`,
            half: `registry:${scenario.label}`,
            discriminant: scenario.pairOf.discriminant.kind,
        });
    }
    return out;
}

/** Fit the curve over `store` — the entries the gate admitted — write it to
 *  `path`, and return what the report prints. */
function fitStoreCurve(
    store: readonly PlaybookEntry[],
    path: string,
    fs: { writeFileSync: (p: string, d: string) => void }
) {
    const { calibration, samples } = fitPlaybookCalibration(
        store,
        DEFAULT_PLAYBOOK_NEIGHBOURS
    );
    fs.writeFileSync(path, `${JSON.stringify(calibration, null, 2)}\n`);
    return {
        path,
        storeEntries: store.length,
        units: calibration.counts.units,
        questions: calibration.counts.questions,
        answered: calibration.counts.answered,
        right: calibration.counts.right,
        intercept: calibration.intercept,
        slope: calibration.slope,
        candidatesSlope: calibration.candidatesSlope,
        bands: playbookReliability(calibration, samples, 5),
        byAskedSource: playbookReliabilityBySource(samples, "asked", 5),
        bySupporterSource: playbookReliabilityBySource(samples, "supporter", 5),
    };
}
