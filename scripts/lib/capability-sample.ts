// `bun run capability:sample` (ADR 0192, Decision 6): draw a Capability
// Sample from the generated file of derived Capabilities, and read a judged
// one against the thresholds the ADR fixed.
//
// DRAW. For one goal (a family, or `<family>.<variant>`, ADR 0192 Amendment
// I) and one side: the precision half is 30 cards the derivator tagged (all
// of them when fewer), the recall half up to 30 cards it did not tag,
// nominated by the Card Capabilities layer (it carries, on that side, the
// registry row the goal is stored as: `layerCarries`) and by a model reading Oracle text (a file of
// card ids the drawing is handed). For a sample with a row in
// `TAGGER_ROWS`, the Scryfall Tagger project nominates too: the cards it tags
// with the goal (`tagger-nominations.ts`); the file records that bulk file's
// date beside the seed. A half larger than 30 is cut by a seeded
// shuffle of its id-sorted population: the same seed over the same
// population draws the same cards.
//
// A family sampled whole (`familyQuestion`) draws from every variant at once,
// each tagged card with the goals it carries; the layer nominates by any
// registry row one of its goals is stored as.
//
// A hate sample (`--relation hate`, ADR 0192 Amendment I, point 5) draws the
// cards the family's hate rule tags, from every variant at once; the layer
// stores no hate, so only the model and Tagger nominate its recall half.
//
// READ. A judged card is one whose Card Capabilities row lists the sample's
// question as `judged`; its answer is whether the row carries the goal's
// stored registry row on the sample's side, or for a family its own yes
// (`affirmed`). A card judged only on another question is unjudged. Precision counts the tagged cards the owner said NO to,
// recall the untagged cards the owner said YES to. A half of fewer than 30
// cards is held to the same rate, rounded down: 3 wrong in 30, 6 missed in
// 30.
import { makeRng } from "../../convex/gre/rng";
import { familyGoalKeys } from "../../convex/gre/ai/capabilities/derive";
import {
    CAPABILITY_SAMPLE_RELATIONS,
    familyQuestion,
    sampleGoalKeys,
    type CapabilitySampleRelation,
} from "../../convex/cards/capabilityRegistry";
import {
    judgedAnswer,
    layerCarries,
    rowAnswers,
    type CapabilityLayerRow,
} from "../../convex/gre/ai/capabilities/agreement";
import {
    CAPABILITY_SAMPLE_SIZE,
    PRECISION_MAX_WRONG_OF_30,
    RECALL_MAX_MISSED_OF_30,
    RECALL_NOMINATORS,
    type CapabilityRecallCard,
    type CapabilitySampleCard,
    type CapabilitySampleFile,
    type RecallNominator,
} from "../../convex/gre/ai/capabilities/sample";
import type { CapabilitiesFile } from "./capabilities-derive";

/** Code-unit order: the same on every machine, whatever its locale. */
function byCode(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function byName(a: CapabilitySampleCard, b: CapabilitySampleCard): number {
    return byCode(a.name, b.name) || byCode(a.cardId, b.cardId);
}

/** At most `size` of `items`: all of them when they fit, else the first
 *  `size` of a seeded Fisher–Yates shuffle of the id-sorted list. */
function seededPick<T extends { cardId: string }>(
    items: readonly T[],
    size: number,
    seed: number
): T[] {
    const pool = [...items].sort((a, b) => byCode(a.cardId, b.cardId));
    if (pool.length <= size) return pool;
    const next = makeRng(seed);
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, size);
}

/** The recall half's own stream, apart from the precision half's. */
const RECALL_SEED_SALT = 0x5a3c1e97;

export interface DrawCapabilitySampleInput {
    readonly file: CapabilitiesFile;
    readonly capability: string;
    readonly relation: CapabilitySampleRelation;
    readonly seed: number;
    /** Every Card Capabilities row, reviewed or not. */
    readonly layer: readonly CapabilityLayerRow[];
    /** Card ids a model nominated, reading Oracle text. */
    readonly modelNominations: readonly string[];
    /** Card ids the Scryfall Tagger project tags with the goal; an id the
     *  catalogue lacks is skipped (Tagger lists every card ever printed). */
    readonly taggerNominations?: readonly string[];
    /** The date of the Tagger file those came from. */
    readonly taggerUpdatedAt?: string;
    /** A playable card's name, `null` for an id the catalogue lacks. */
    readonly nameOf: (cardId: string) => string | null;
}

/** Draws one Capability Sample. Throws on a Capability with no rule, or a
 *  model nomination the catalogue does not know. */
export function drawCapabilitySample(
    input: DrawCapabilitySampleInput
): CapabilitySampleFile {
    const { file, capability, relation, seed } = input;
    const rule = `${capability}.${relation}`;
    const hate = relation === "hate";
    const goals = hate
        ? familyGoalKeys(capability)
        : sampleGoalKeys(capability);
    const ruled = file.rules.some((row) =>
        goals.some((goal) => row.rule === `${goal}.${relation}`)
    );
    if (!ruled) {
        throw new Error(
            `no derivator rule for ${rule} — rules: ${file.rules.map((r) => r.rule).join(", ")}`
        );
    }
    const whole = hate || familyQuestion(capability) !== null;
    const tagged: CapabilitySampleCard[] = file.cards.flatMap((card) => {
        const carried = (
            relation === "hate" ? (card.hate ?? []) : card[relation]
        ).filter((goal) => goals.includes(goal));
        if (carried.length === 0) return [];
        const drawn = { cardId: card.id, name: card.name };
        return [whole ? { ...drawn, goals: carried } : drawn];
    });
    const taggedIds = new Set(tagged.map((card) => card.cardId));

    const nominees = new Map<
        string,
        { name: string; by: Set<RecallNominator> }
    >();
    const nominate = (cardId: string, by: RecallNominator) => {
        if (taggedIds.has(cardId) || cardId.includes("#")) return;
        const name = input.nameOf(cardId);
        if (name === null) return;
        const entry = nominees.get(cardId) ?? { name, by: new Set() };
        entry.by.add(by);
        nominees.set(cardId, entry);
    };
    for (const row of input.layer) {
        if (relation === "hate") break;
        if (goals.some((goal) => layerCarries(row, goal, relation) === true)) {
            nominate(row.cardId, "layer");
        }
    }
    for (const cardId of input.modelNominations) {
        if (input.nameOf(cardId) === null) {
            throw new Error(
                `model nomination ${cardId} is not a catalogue card`
            );
        }
        nominate(cardId, "model");
    }
    for (const cardId of input.taggerNominations ?? []) {
        nominate(cardId, "tagger");
    }
    const recallPool: CapabilityRecallCard[] = [...nominees].map(
        ([cardId, { name, by }]) => ({
            cardId,
            name,
            nominatedBy: RECALL_NOMINATORS.filter((n) => by.has(n)),
        })
    );

    return {
        capability,
        relation,
        seed,
        fires: tagged.length,
        ...(input.taggerUpdatedAt === undefined
            ? {}
            : { taggerUpdatedAt: input.taggerUpdatedAt }),
        precision: seededPick(tagged, CAPABILITY_SAMPLE_SIZE, seed).sort(
            byName
        ),
        recall: seededPick(
            recallPool,
            CAPABILITY_SAMPLE_SIZE,
            seed ^ RECALL_SEED_SALT
        ).sort(byName),
    };
}

/** A sample file's bytes: one card per line, a trailing newline. */
export function serializeCapabilitySample(
    sample: CapabilitySampleFile
): string {
    const block = (rows: readonly unknown[]): string =>
        rows.length === 0
            ? "[]"
            : `[\n${rows.map((r) => `        ${JSON.stringify(r)}`).join(",\n")}\n    ]`;
    return [
        "{",
        `    "capability": ${JSON.stringify(sample.capability)},`,
        `    "relation": ${JSON.stringify(sample.relation)},`,
        `    "seed": ${sample.seed},`,
        `    "fires": ${sample.fires},`,
        ...(sample.taggerUpdatedAt === undefined
            ? []
            : [
                  `    "taggerUpdatedAt": ${JSON.stringify(sample.taggerUpdatedAt)},`,
              ]),
        `    "precision": ${block(sample.precision)},`,
        `    "recall": ${block(sample.recall)}`,
        "}",
        "",
    ].join("\n");
}

/** Where a sample is written when no `--out` is given. */
export function defaultSamplePath(
    capability: string,
    relation: CapabilitySampleRelation
): string {
    return `data/capability-samples/${capability}.${relation}.json`;
}

export type SampleVerdict = "pass" | "miss" | "incomplete";

/** One half of a read sample. */
export interface SampleHalfOutcome {
    readonly drawn: number;
    readonly judged: number;
    /** Precision: tagged cards judged NO. Recall: untagged cards judged YES. */
    readonly errors: number;
    /** The most errors the half may carry and pass. */
    readonly allowed: number;
    readonly verdict: SampleVerdict;
    readonly unjudged: readonly CapabilitySampleCard[];
    /** The cards counted in `errors`: each a judgement the derivator does
     *  not reproduce. */
    readonly disagreeing: readonly CapabilitySampleCard[];
}

export interface SampleOutcome {
    readonly rule: string;
    readonly precision: SampleHalfOutcome;
    readonly recall: SampleHalfOutcome;
    readonly verdict: SampleVerdict;
}

/** The half's rate held at its size, rounded down. */
function allowedErrors(drawn: number, of30: number): number {
    return Math.floor((of30 * drawn) / CAPABILITY_SAMPLE_SIZE);
}

function readHalf(
    cards: readonly CapabilitySampleCard[],
    rows: ReadonlyMap<string, CapabilityLayerRow>,
    isError: (carries: boolean) => boolean,
    of30: number,
    capability: string,
    relation: CapabilitySampleRelation
): SampleHalfOutcome {
    const unjudged: CapabilitySampleCard[] = [];
    const disagreeing: CapabilitySampleCard[] = [];
    for (const card of cards) {
        const row = rows.get(card.cardId);
        if (
            row === undefined ||
            !rowAnswers(row, `${capability}.${relation}`)
        ) {
            unjudged.push(card);
            continue;
        }
        if (isError(judgedAnswer(row, capability, relation))) {
            disagreeing.push(card);
        }
    }
    const allowed = allowedErrors(cards.length, of30);
    const verdict: SampleVerdict =
        disagreeing.length > allowed
            ? "miss"
            : unjudged.length > 0
              ? "incomplete"
              : "pass";
    return {
        drawn: cards.length,
        judged: cards.length - unjudged.length,
        errors: disagreeing.length,
        allowed,
        verdict,
        unjudged,
        disagreeing,
    };
}

/** Reads a judged sample against the Card Capabilities `rows`. */
export function readCapabilitySample(
    sample: CapabilitySampleFile,
    rows: readonly CapabilityLayerRow[]
): SampleOutcome {
    const byCard = new Map(rows.map((row) => [row.cardId, row]));
    const { capability, relation } = sample;
    const precision = readHalf(
        sample.precision,
        byCard,
        (carries) => !carries,
        PRECISION_MAX_WRONG_OF_30,
        capability,
        relation
    );
    const recall = readHalf(
        sample.recall,
        byCard,
        (carries) => carries,
        RECALL_MAX_MISSED_OF_30,
        capability,
        relation
    );
    const verdict: SampleVerdict =
        precision.verdict === "miss" || recall.verdict === "miss"
            ? "miss"
            : precision.verdict === "pass" && recall.verdict === "pass"
              ? "pass"
              : "incomplete";
    return { rule: `${capability}.${relation}`, precision, recall, verdict };
}

function halfLines(
    label: string,
    errorNoun: string,
    half: SampleHalfOutcome
): string[] {
    return [
        `  ${label}: ${half.verdict} — ${half.errors} ${errorNoun} of ${half.drawn} (at most ${half.allowed}), ${half.judged} judged`,
        ...half.unjudged.map((c) => `    unjudged: ${c.name} (${c.cardId})`),
        ...half.disagreeing.map(
            (c) => `    ${errorNoun}: ${c.name} (${c.cardId})`
        ),
    ];
}

/** The outcome as the command prints it. On a pass, the judgements the
 *  derivator does not reproduce are printed as the lines
 *  `KNOWN_REVIEWED_DISAGREEMENTS` owes, their reason left to write. */
export function formatSampleOutcome(outcome: SampleOutcome): string {
    const lines = [
        `capability:sample ${outcome.rule} — ${outcome.verdict}`,
        ...halfLines("precision", "wrong", outcome.precision),
        ...halfLines("recall", "missed", outcome.recall),
    ];
    const owed = [
        ...outcome.precision.disagreeing,
        ...outcome.recall.disagreeing,
    ];
    if (outcome.verdict === "pass" && owed.length > 0) {
        lines.push(
            "  KNOWN_REVIEWED_DISAGREEMENTS owes (convex/gre/ai/capabilities/reviewedDisagreements.ts):",
            ...owed.map(
                (c) =>
                    `    { cardId: ${JSON.stringify(c.cardId)}, rule: ${JSON.stringify(outcome.rule)}, reason: "" }, // ${c.name}`
            )
        );
    }
    return lines.join("\n");
}

export const CAPABILITY_SAMPLE_USAGE = [
    "usage: bun run capability:sample -- draw --capability <goal> --relation enabler|payoff|hate [--seed <n>] [--from <derived.json>] [--nominations <ids.json>] [--tagger auto|off|<oracle-tags.jsonl>] [--profiles <capabilities.json>] [--out <file.json>]",
    "       bun run capability:sample -- read --sample <file.json> [--profiles <capabilities.json>]",
].join("\n");

export type CapabilitySampleArgs =
    | {
          command: "draw";
          capability: string;
          relation: CapabilitySampleRelation;
          seed: number;
          from?: string;
          nominations?: string;
          /** `auto`: the day's Scryfall file when the sample has a Tagger row;
           *  `off`: no Tagger nominee; else a local oracle-tags JSONL file. */
          tagger: string;
          profiles?: string;
          out?: string;
      }
    | { command: "read"; sample: string; profiles?: string };

const DRAW_FLAGS = [
    "--capability",
    "--relation",
    "--seed",
    "--from",
    "--nominations",
    "--tagger",
    "--profiles",
    "--out",
] as const;
const READ_FLAGS = ["--sample", "--profiles"] as const;

function fail(message: string): never {
    throw new Error(`${message}\n${CAPABILITY_SAMPLE_USAGE}`);
}

function readFlags(
    argv: readonly string[],
    allowed: readonly string[]
): Map<string, string> {
    const flags = new Map<string, string>();
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (!allowed.includes(flag)) fail(`unknown flag ${flag}`);
        const value = argv[i + 1];
        if (value === undefined || value.startsWith("--")) {
            fail(`${flag} needs a value`);
        }
        flags.set(flag, value);
        i++;
    }
    return flags;
}

export function parseCapabilitySampleArgs(
    argv: readonly string[]
): CapabilitySampleArgs {
    const [command, ...rest] = argv;
    if (command === "read") {
        const flags = readFlags(rest, READ_FLAGS);
        const sample = flags.get("--sample");
        if (sample === undefined) fail("read needs --sample");
        return { command, sample, profiles: flags.get("--profiles") };
    }
    if (command !== "draw") fail(`unknown command ${command ?? "(none)"}`);
    const flags = readFlags(rest, DRAW_FLAGS);
    const capability = flags.get("--capability");
    if (capability === undefined) fail("draw needs --capability");
    const relation = flags.get("--relation");
    if (
        !CAPABILITY_SAMPLE_RELATIONS.includes(
            relation as CapabilitySampleRelation
        )
    ) {
        fail(
            `--relation must be one of ${CAPABILITY_SAMPLE_RELATIONS.join(", ")}`
        );
    }
    const seedText = flags.get("--seed") ?? "1";
    const seed = Number(seedText);
    if (!Number.isInteger(seed)) fail(`--seed must be an integer`);
    return {
        command,
        capability,
        relation: relation as CapabilitySampleRelation,
        seed,
        from: flags.get("--from"),
        nominations: flags.get("--nominations"),
        tagger: flags.get("--tagger") ?? "auto",
        profiles: flags.get("--profiles"),
        out: flags.get("--out"),
    };
}

/** A Card Capabilities file (the checked-in seed or an editor export) as
 *  layer rows. */
export function layerRowsOf(file: {
    capabilities: Record<
        string,
        {
            enabler: string[];
            payoff: string[];
            reviewed: boolean;
            judged?: string[];
            affirmed?: string[];
        }
    >;
}): CapabilityLayerRow[] {
    return Object.entries(file.capabilities).map(([cardId, row]) => ({
        cardId,
        enabler: row.enabler,
        payoff: row.payoff,
        reviewed: row.reviewed,
        ...(row.judged === undefined ? {} : { judged: row.judged }),
        ...(row.affirmed === undefined ? {} : { affirmed: row.affirmed }),
    }));
}
