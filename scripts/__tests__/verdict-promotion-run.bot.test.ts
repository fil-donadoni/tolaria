// `bun run verdicts:promote` — the order of its writes and its refusals
// (issue #3583, ADR 0128 §7). Claims:
//
//  - a promotion writes the pack (on the deployment), then the lock AND the
//    weights together, and the lock names the stored pack's hash;
//  - re-running with nothing new rewrites nothing and runs nothing;
//  - a deployment hash that is not this snapshot's, or a pack the store does
//    not hand back, writes neither file;
//  - a blade run that names no result is not a pass.
//
// The engine step is played by the pure pipeline with every position
// rebuilding and a marker for the refit — what it computes is asserted in
// `verdictPromotion.bot.test.ts` and `weightFit.bot.test.ts`; this file is
// about what the runner does with its answer.
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
    positionKeyOf,
    type VerdictJudgement,
} from "../../convex/gre/ai/verdicts/identity";
import {
    VERDICT_LOCK_PATH,
    parseVerdictLock,
    serializeVerdictLock,
} from "../../convex/gre/ai/verdicts/lockSource";
import { verdictPackObjectName } from "../../convex/gre/ai/verdicts/pack";
import { PROMOTION_STREAK_PATH } from "../../convex/gre/ai/verdicts/promotionStreak";
import {
    EVAL_WEIGHTS_PATH,
    planExam,
    planSeal,
    planPromotion,
    validateStoreObjects,
    type VerdictPromotionInput,
    type VerdictPromotionOutput,
} from "../../convex/gre/ai/verdicts/promotion";
import { storeVerdictPack } from "../../convex/verdictPackStore";
import {
    putAlias,
    putAttestation,
    putResolution,
    putVerdict,
} from "../../convex/verdictStore";
import {
    createMemoryVerdictStore,
    type MemoryVerdictStore,
} from "../../convex/verdictStoreMemory";
import {
    parseBladeMust,
    PICK_AGREEMENT_POINTER,
    PROTOTYPE_GATE_MARKER_PATH,
    runVerdictsExam,
    runVerdictsSeal,
    runVerdictsPromote,
    runVerdictsTesters,
    snapshotVerdictStore,
    type VerdictsPromotePorts,
} from "../lib/verdict-promotion-run";

const WEIGHTS = "export const DEFAULT_EVAL_WEIGHTS = {};\n";
const REFIT = "// refit\n";
const LEDGER = "ledger over ";

const judgement = (turn: number): VerdictJudgement => ({
    spec: { cards: [], phase: "PRECOMBAT_MAIN", turn },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"play-land"}', description: "play Mountain" },
    ],
    answer: { kind: "right", rightIndexes: [1] },
});

async function attested(store: MemoryVerdictStore, turn: number) {
    const { verdictId } = await putVerdict(store, judgement(turn));
    await putAttestation(store, {
        verdictId,
        author: "prod-a:alice",
        sourceAxis: "explicit",
    });
    return verdictId;
}

/** The pure pipeline, every position rebuilding, the refit a marker. */
async function engineStep(
    input: VerdictPromotionInput
): Promise<VerdictPromotionOutput> {
    const decode = (objects: VerdictPromotionInput["verdictObjects"]) =>
        objects.map(({ name, base64 }) => ({
            name,
            bytes: new Uint8Array(Buffer.from(base64, "base64")),
        }));
    const validation = validateStoreObjects(
        decode(input.verdictObjects),
        decode(input.attestationObjects),
        () => null,
        [],
        decode(input.resolutionObjects ?? [])
    );
    const plan = planPromotion(
        input.lock === null ? null : parseVerdictLock(input.lock),
        validation
    );
    if (plan.noop) return { mode: "promote", noop: true, text: "noop" };
    return {
        mode: "promote",
        noop: false,
        text: "promoted",
        lock: plan.lock,
        lockText: serializeVerdictLock(plan.lock),
        evalWeightsSource: input.evalWeightsSource + REFIT,
        streakLedgerText: `${LEDGER}${plan.lock.packHash}\n`,
    };
}

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tempDir = () => {
    const d = mkdtempSync(join(tmpdir(), "verdict-promotion-run-"));
    dirs.push(d);
    return d;
};

function checkout(): string {
    const root = tempDir();
    mkdirSync(join(root, "data"), { recursive: true });
    mkdirSync(join(root, "convex/gre/ai"), { recursive: true });
    writeFileSync(join(root, EVAL_WEIGHTS_PATH), WEIGHTS);
    // The Prototype gate read (PRD issue #10849): a Promotion may run.
    writeFileSync(
        join(root, PROTOTYPE_GATE_MARKER_PATH),
        '{ "reading": "the Prototype gate reading" }\n'
    );
    return root;
}

function ports(
    root: string,
    store: MemoryVerdictStore,
    overrides: Partial<VerdictsPromotePorts> = {}
) {
    const calls = { writePack: 0, blade: 0 };
    const p: VerdictsPromotePorts = {
        root,
        reader: store,
        engineStep,
        cacheDir: tempDir(),
        writePack: async (ids) => {
            calls.writePack++;
            return storeVerdictPack(store, ids, {
                gzip: (text) => new Uint8Array(gzipSync(text)),
                gunzip: (bytes) => gunzipSync(bytes).toString("utf8"),
            });
        },
        runBladeMust: async () => {
            calls.blade++;
            return { passed: true, summary: "Tests  1 passed (1)" };
        },
        ...overrides,
    };
    return { ports: p, calls };
}

const read = (root: string, path: string) =>
    existsSync(join(root, path))
        ? readFileSync(join(root, path), "utf8")
        : null;

describe("verdicts:promote — writes (issue #3583)", () => {
    it("writes the pack, then the lock and the weights together; the lock names the pack", async () => {
        const store = createMemoryVerdictStore();
        const id = await attested(store, 1);
        const root = checkout();
        const { ports: p, calls } = ports(root, store);

        const outcome = await runVerdictsPromote(p);

        expect(outcome).toMatchObject({ wrote: true, bladePassed: true });
        const lock = parseVerdictLock(read(root, VERDICT_LOCK_PATH)!);
        expect(lock.verdictIds).toEqual([id]);
        expect(store.objects.has(verdictPackObjectName(lock.packHash))).toBe(
            true
        );
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS + REFIT);
        expect(calls).toEqual({ writePack: 1, blade: 1 });
        expect(outcome.text).toContain("blade `must`");
        expect(outcome.text).toContain("PASSED — Tests  1 passed (1)");
        expect(outcome.text.split("\n").pop()).toBe(PICK_AGREEMENT_POINTER);
    });

    it("rewrites nothing and runs nothing when re-run with no new verdicts", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const root = checkout();
        await runVerdictsPromote(ports(root, store).ports);
        const lockBefore = read(root, VERDICT_LOCK_PATH);
        const weightsBefore = read(root, EVAL_WEIGHTS_PATH);

        const { ports: p, calls } = ports(root, store);
        const outcome = await runVerdictsPromote(p);

        expect(outcome).toEqual({
            text: "noop",
            wrote: false,
            bladePassed: null,
        });
        expect(read(root, VERDICT_LOCK_PATH)).toBe(lockBefore);
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(weightsBefore);
        expect(calls).toEqual({ writePack: 0, blade: 0 });
    });

    it("writes neither file when the deployment reports another pack", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const root = checkout();
        const { ports: p, calls } = ports(root, store, {
            writePack: async () => ({ packHash: "c".repeat(64) }),
        });
        await expect(runVerdictsPromote(p)).rejects.toThrow(/nothing written/);
        expect(read(root, VERDICT_LOCK_PATH)).toBeNull();
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS);
        expect(calls.blade).toBe(0);
    });

    it("writes neither file when the store does not hand the pack back", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const root = checkout();
        // The right hash, reported by a deployment that stored nothing.
        const plan = await engineStep({
            mode: "promote",
            lock: null,
            evalWeightsSource: "",
            verdictObjects: await Promise.all(
                (await store.list("verdicts/")).map(async (name) => ({
                    name,
                    base64: Buffer.from((await store.get(name))!).toString(
                        "base64"
                    ),
                }))
            ),
            attestationObjects: await Promise.all(
                (await store.list("attestations/")).map(async (name) => ({
                    name,
                    base64: Buffer.from((await store.get(name))!).toString(
                        "base64"
                    ),
                }))
            ),
        });
        if (plan.mode !== "promote" || plan.noop)
            throw new Error("expected a plan");
        const { ports: p } = ports(root, store, {
            writePack: async () => ({ packHash: plan.lock.packHash }),
        });
        await expect(runVerdictsPromote(p)).rejects.toThrow(/has no packs\//);
        expect(read(root, VERDICT_LOCK_PATH)).toBeNull();
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS);
    });
});

describe("verdicts:promote — refused until the Prototype gate is read (issue #10851)", () => {
    for (const [why, marker] of [
        ["absent", null],
        ["not JSON", "read\n"],
        ["naming no reading", '{ "reading": " " }\n'],
    ] as const) {
        it(`exits non-zero naming PRD issue #10849 when the marker is ${why}, and reads and writes nothing`, async () => {
            const store = createMemoryVerdictStore();
            await attested(store, 1);
            const root = checkout();
            const markerPath = join(root, PROTOTYPE_GATE_MARKER_PATH);
            if (marker === null) rmSync(markerPath);
            else writeFileSync(markerPath, marker);
            let stepped = 0;
            const { ports: p, calls } = ports(root, store, {
                engineStep: async (input) => {
                    stepped++;
                    return engineStep(input);
                },
            });

            await expect(runVerdictsPromote(p)).rejects.toThrow(
                /Prototype gate \(PRD issue #10849, ADR 0186 Decision 7\) is not read[^]*verdicts:exam/
            );
            expect(stepped).toBe(0);
            expect(calls).toEqual({ writePack: 0, blade: 0 });
            expect(read(root, VERDICT_LOCK_PATH)).toBeNull();
            expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS);
        });
    }
});

describe("verdicts:exam — writes the lock alone (issue #10851)", () => {
    /** The exam engine step played by the pure planner, as `engineStep`
     *  plays a Promotion. */
    async function examStep(
        input: VerdictPromotionInput
    ): Promise<VerdictPromotionOutput> {
        const decode = (objects: VerdictPromotionInput["verdictObjects"]) =>
            objects.map(({ name, base64 }) => ({
                name,
                bytes: new Uint8Array(Buffer.from(base64, "base64")),
            }));
        const plan = planExam(
            input.lock === null ? null : parseVerdictLock(input.lock),
            validateStoreObjects(
                decode(input.verdictObjects),
                decode(input.attestationObjects),
                () => null,
                []
            ),
            new Set()
        );
        if (plan.noop) return { mode: "exam", noop: true, text: "noop" };
        return {
            mode: "exam",
            noop: false,
            text: "examined",
            lock: plan.lock,
            lockText: serializeVerdictLock(plan.lock),
        };
    }

    it("runs with no marker, writes the pack and the lock, and leaves the weights and the ledger alone; a re-run writes nothing", async () => {
        const store = createMemoryVerdictStore();
        const id = await attested(store, 1);
        const root = checkout();
        rmSync(join(root, PROTOTYPE_GATE_MARKER_PATH));
        const { ports: p, calls } = ports(root, store, {
            engineStep: examStep,
        });

        const outcome = await runVerdictsExam(p);

        expect(outcome.wrote).toBe(true);
        const lock = parseVerdictLock(read(root, VERDICT_LOCK_PATH)!);
        expect(lock.verdictIds).toEqual([id]);
        expect(lock.examIds).toEqual([id]);
        expect(store.objects.has(verdictPackObjectName(lock.packHash))).toBe(
            true
        );
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS);
        expect(read(root, PROMOTION_STREAK_PATH)).toBeNull();
        expect(calls).toEqual({ writePack: 1, blade: 0 });

        const lockText = read(root, VERDICT_LOCK_PATH);
        const again = await runVerdictsExam(
            ports(root, store, { engineStep: examStep }).ports
        );
        expect(again).toEqual({ text: "noop", wrote: false });
        expect(read(root, VERDICT_LOCK_PATH)).toBe(lockText);
    });
});

describe("verdicts:seal — names the Sealed Exam in the lock, and nothing else (issue #13801)", () => {
    it("writes the lock alone, no pack; a re-run writes nothing", async () => {
        const store = createMemoryVerdictStore();
        const id = await attested(store, 1);
        const root = checkout();
        const empty = serializeVerdictLock({
            verdictIds: [],
            packHash: "0".repeat(64),
        });
        writeFileSync(join(root, VERDICT_LOCK_PATH), empty);
        const before = [...store.objects.keys()].sort();
        const sealStep = async (
            input: VerdictPromotionInput
        ): Promise<VerdictPromotionOutput> => {
            const decode = (objects: VerdictPromotionInput["verdictObjects"]) =>
                objects.map(({ name, base64 }) => ({
                    name,
                    bytes: new Uint8Array(Buffer.from(base64, "base64")),
                }));
            const plan = planSeal(
                parseVerdictLock(input.lock!),
                validateStoreObjects(
                    decode(input.verdictObjects),
                    decode(input.attestationObjects),
                    () => null,
                    []
                ),
                new Set()
            );
            return plan.noop
                ? { mode: "seal", noop: true, text: "noop" }
                : {
                      mode: "seal",
                      noop: false,
                      text: "sealed",
                      lockText: serializeVerdictLock(plan.lock),
                  };
        };
        const { ports: p, calls } = ports(root, store, {
            engineStep: sealStep,
        });

        expect(await runVerdictsSeal(p)).toEqual({
            text: "sealed",
            wrote: true,
        });
        expect(parseVerdictLock(read(root, VERDICT_LOCK_PATH)!)).toEqual({
            ...parseVerdictLock(empty),
            sealedIds: [id],
        });
        expect([...store.objects.keys()].sort()).toEqual(before);
        expect(read(root, EVAL_WEIGHTS_PATH)).toBe(WEIGHTS);
        expect(calls).toEqual({ writePack: 0, blade: 0 });
        expect(await runVerdictsSeal(p)).toEqual({
            text: "noop",
            wrote: false,
        });
    });
});

describe("verdicts:promote — the streak ledger and the Admission Candidates (issue #3985)", () => {
    const storeNames = (store: MemoryVerdictStore) =>
        [...store.objects.keys()].sort();

    it("writes the ledger with the lock and the weights — and nothing into the store but the pack", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const before = storeNames(store);
        const root = checkout();

        await runVerdictsPromote(ports(root, store).ports);

        const lock = parseVerdictLock(read(root, VERDICT_LOCK_PATH)!);
        expect(read(root, PROMOTION_STREAK_PATH)).toBe(
            `${LEDGER}${lock.packHash}\n`
        );
        expect(storeNames(store)).toEqual(
            [...before, verdictPackObjectName(lock.packHash)].sort()
        );
    });

    it("leaves the ledger, the lock and the store as they were on a no-op", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const root = checkout();
        await runVerdictsPromote(ports(root, store).ports);
        const files = [VERDICT_LOCK_PATH, PROMOTION_STREAK_PATH].map((f) =>
            read(root, f)
        );
        const names = storeNames(store);

        const outcome = await runVerdictsPromote(ports(root, store).ports);

        expect(outcome.wrote).toBe(false);
        expect(
            [VERDICT_LOCK_PATH, PROMOTION_STREAK_PATH].map((f) => read(root, f))
        ).toEqual(files);
        expect(storeNames(store)).toEqual(names);
    });

    it("hands the engine the committed ledger, the admission and Reference Judge blocks and the aliases", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 1);
        const { name } = await putAlias(store, {
            authors: ["prod-a:alice", "dev-b:alice2"],
        });
        const root = checkout();
        writeFileSync(join(root, PROMOTION_STREAK_PATH), "committed ledger");
        writeFileSync(
            join(root, "tolaria.config.json"),
            JSON.stringify({
                admission: { minPersons: 7 },
                referenceJudge: { authors: ["prod-a:alice"] },
            })
        );
        const input = await snapshotVerdictStore(store, root, "promote");
        expect(input.streakLedger).toBe("committed ledger");
        expect(input.admission).toEqual({ minPersons: 7 });
        expect(input.referenceJudge).toEqual({ authors: ["prod-a:alice"] });
        expect(input.aliasObjects?.map((o) => o.name)).toEqual([name]);
        const validate = await snapshotVerdictStore(store, root, "validate");
        expect(validate.streakLedger).toBeUndefined();
        expect(validate.admission).toBeUndefined();
        expect(validate.referenceJudge).toBeUndefined();
    });
});

describe("the store snapshot (issue #3582)", () => {
    it("carries every resolution object beside the verdicts and attestations", async () => {
        // Without them a promotion never sees an admin's decision, and a
        // resolved position stays out of the lock forever.
        const store = createMemoryVerdictStore();
        const land = (await putVerdict(store, judgement(9))).verdictId;
        const pass = (
            await putVerdict(store, {
                ...judgement(9),
                answer: { kind: "right", rightIndexes: [0] },
            })
        ).verdictId;
        const { name } = await putResolution(store, {
            positionKey: positionKeyOf(judgement(9)),
            acceptedVerdictId: land,
            rejected: [{ verdictId: pass, reason: "the land drop wins" }],
            author: "prod-a:admin",
            createdAt: 1,
        });
        const input = await snapshotVerdictStore(store, checkout(), "validate");
        expect(input.resolutionObjects?.map((o) => o.name)).toEqual([name]);
    });
});

describe("verdicts:testers — the snapshot it hands the engine (issue #3585)", () => {
    it("carries the author aliases for the per-tester report, never for validate", async () => {
        const store = createMemoryVerdictStore();
        await attested(store, 4);
        const { name } = await putAlias(store, {
            authors: ["prod-a:alice", "dev-b:alice2"],
        });
        const root = checkout();
        writeFileSync(join(root, VERDICT_LOCK_PATH), "{}");
        let seen: VerdictPromotionInput | null = null;
        const text = await runVerdictsTesters({
            root,
            reader: store,
            engineStep: async (input) => {
                seen = input;
                return { mode: "testers", text: "per tester" };
            },
        });
        expect(text).toBe("per tester");
        const input = seen as VerdictPromotionInput | null;
        expect(input?.mode).toBe("testers");
        expect(input?.aliasObjects?.map((o) => o.name)).toEqual([name]);
        // The committed lock travels verbatim: the fit report is over IT.
        expect(input?.lock).toBe("{}");
        const validate = await snapshotVerdictStore(store, root, "validate");
        expect(validate.aliasObjects).toBeUndefined();
    });

    it("refuses an engine step that answered something other than the report", async () => {
        const store = createMemoryVerdictStore();
        await expect(
            runVerdictsTesters({
                root: checkout(),
                reader: store,
                engineStep: async () => ({ mode: "validate", text: "x" }),
            })
        ).rejects.toThrow(/not a per-tester report/);
    });
});

describe("the pick agreement pointer (issue #8698)", () => {
    it("names a package script that runs the held-out side", () => {
        const pkg = JSON.parse(
            readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")
        ) as { scripts: Record<string, string> };
        const step = /`bun run ([\w:-]+)`/.exec(PICK_AGREEMENT_POINTER)?.[1];
        expect(step).toBe("verdicts:pick-agreement");
        expect(pkg.scripts[step!]).toContain(
            "BLADE_VERDICT_SEARCH_SIDE=held-out"
        );
    });
});

describe("parseBladeMust", () => {
    it("reads vitest's summary line through its colours", () => {
        expect(
            parseBladeMust(0, "\x1b[2m Tests \x1b[22m 3 passed (3)\n")
        ).toEqual({ passed: true, summary: "Tests  3 passed (3)" });
    });

    it("is not a pass on a failing exit, nor on a zero exit that names no result", () => {
        expect(
            parseBladeMust(1, " Tests  1 failed | 2 passed (3)\n").passed
        ).toBe(false);
        expect(parseBladeMust(0, "nothing ran\n")).toEqual({
            passed: false,
            summary: "no vitest summary line (exit 0)",
        });
    });
});
