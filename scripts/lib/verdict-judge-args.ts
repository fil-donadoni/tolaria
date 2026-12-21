// `bun run verdicts:judge` flags (issue #11332). Pure: argv in, options or a
// thrown usage error out.

export type JudgeArgs = {
    backend: "claude" | "codex";
    codexBin?: string;
    model: string;
    effort: string;
    passes: number;
    concurrency: number;
    /** Paths of Play Guidelines / Archetype Primers, one arm each. */
    guidance: string[];
    /** A guidance map: one arm in which each position reads its own text
     *  (issue #11720). Excludes `--guidance`. */
    guidanceMap?: string;
    /** A `verdicts:pick-agreement` OUT file (`BLADE_VERDICT_SEARCH_OUT`). */
    brain?: string;
    /** A positions file from an earlier run (`--build-only`): skip the
     *  engine half. */
    positions?: string;
    /** Render the positions, write them, ask nothing. */
    buildOnly: boolean;
    /** `exam` (the held-out side, default) or `all`. */
    side: "exam" | "all";
    label?: string;
    out?: string;
};

export const JUDGE_USAGE = `usage: bun run verdicts:judge -- [--model claude-opus-5-5] [--effort high]
       [--passes 1] [--concurrency 4] [--guidance <file>... | --guidance-map <map.json>] [--brain <pick-agreement.json>]
       [--side exam|all] [--label <id substring>] [--positions <file> | --build-only]
       [--backend claude|codex] [--codex-bin <path>] [--out <result.json>]`;

export function parseJudgeArgs(argv: readonly string[]): JudgeArgs {
    const args: JudgeArgs = {
        backend: "claude",
        model: "claude-opus-5-5",
        effort: "high",
        passes: 1,
        concurrency: 4,
        guidance: [],
        buildOnly: false,
        side: "exam",
    };
    const value = (i: number, flag: string): string => {
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(`${flag} needs a value\n${JUDGE_USAGE}`);
        }
        return v;
    };
    const positive = (raw: string, flag: string): number => {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1) {
            throw new Error(`${flag} must be a positive integer, got ${raw}`);
        }
        return n;
    };
    let modelSpecified = false;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        switch (flag) {
            case "--backend": {
                const backend = value(i++, flag);
                if (backend !== "claude" && backend !== "codex") {
                    throw new Error(
                        `--backend is claude or codex, got ${backend}`
                    );
                }
                args.backend = backend;
                break;
            }
            case "--codex-bin":
                args.codexBin = value(i++, flag);
                break;
            case "--model":
                modelSpecified = true;
                args.model = value(i++, flag);
                break;
            case "--effort":
                args.effort = value(i++, flag);
                break;
            case "--passes":
                args.passes = positive(value(i++, flag), flag);
                break;
            case "--concurrency":
                args.concurrency = positive(value(i++, flag), flag);
                break;
            case "--guidance":
                args.guidance.push(value(i++, flag));
                break;
            case "--guidance-map":
                args.guidanceMap = value(i++, flag);
                break;
            case "--brain":
                args.brain = value(i++, flag);
                break;
            case "--positions":
                args.positions = value(i++, flag);
                break;
            case "--build-only":
                args.buildOnly = true;
                break;
            case "--side": {
                const side = value(i++, flag);
                if (side !== "exam" && side !== "all") {
                    throw new Error(`--side is exam or all, got ${side}`);
                }
                args.side = side;
                break;
            }
            case "--label":
                args.label = value(i++, flag);
                break;
            case "--out":
                args.out = value(i++, flag);
                break;
            default:
                throw new Error(`unknown flag ${flag}\n${JUDGE_USAGE}`);
        }
    }
    if (args.guidanceMap && args.guidance.length > 0) {
        // A map cuts every arm to the positions it names: a --guidance arm
        // would silently be read on that subset only.
        throw new Error("--guidance and --guidance-map exclude each other");
    }
    if (args.buildOnly && args.positions) {
        throw new Error("--build-only and --positions exclude each other");
    }
    if (
        args.backend === "codex" &&
        !args.buildOnly &&
        (!modelSpecified || !args.out)
    ) {
        throw new Error(
            "--backend codex needs --model and --out (the checkpoint uses this path)"
        );
    }
    if (args.codexBin && args.backend !== "codex") {
        throw new Error("--codex-bin needs --backend codex");
    }
    return args;
}
