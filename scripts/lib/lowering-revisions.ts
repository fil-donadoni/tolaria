/**
 * The two revisions of the disposition module a branch spans: the merge base's
 * and the working tree's. Loaded, not read as text (see
 * `lib/lowering-ratchet.ts`); the base copy runs from a temp directory, which
 * its type-only imports allow.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
    LOWERING_DISPOSITIONS_PATH,
    type DispositionModule,
} from "./lowering-ratchet";

const load = async (path: string): Promise<DispositionModule> =>
    (await import(pathToFileURL(path).href)) as DispositionModule;

export async function dispositionRevisions(
    cwd: string,
    base: string
): Promise<{ before: DispositionModule; after: DispositionModule }> {
    const git = (...args: string[]): string =>
        execFileSync("git", args, {
            cwd,
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
        });
    const mergeBase = git("merge-base", base, "HEAD").trim();
    const dir = mkdtempSync(join(tmpdir(), "lowering-revisions-"));
    try {
        const copy = join(dir, "base.ts");
        writeFileSync(
            copy,
            git("show", `${mergeBase}:${LOWERING_DISPOSITIONS_PATH}`)
        );
        return {
            before: await load(copy),
            after: await load(resolve(cwd, LOWERING_DISPOSITIONS_PATH)),
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
