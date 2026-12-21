import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { judgeAnswerKey, type JudgeAnswer } from "./verdict-judge";

export function openJudgeCheckpoint(path: string, fingerprint: string) {
    const rows = new Map<string, JudgeAnswer>();
    try {
        writeFileSync(path, fingerprint + "\n", { flag: "wx", mode: 0o600 });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const [header, ...lines] = readFileSync(path, "utf8")
            .trimEnd()
            .split("\n");
        if (header !== fingerprint) {
            throw new Error(
                "The checkpoint belongs to a different Judge run. Use a different --out path."
            );
        }
        for (const line of lines) {
            const answer = JSON.parse(line) as JudgeAnswer;
            rows.set(judgeAnswerKey(answer), answer);
        }
    }
    return {
        rows,
        save(answer: JudgeAnswer) {
            if (!answer.error && answer.pick !== null) {
                appendFileSync(path, JSON.stringify(answer) + "\n");
            }
        },
    };
}
