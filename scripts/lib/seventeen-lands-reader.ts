/**
 * Streams a gzipped 17Lands public dataset, yielding only the rows of top
 * players (`isTopPlayerRow`). The files hold millions of rows of over a
 * thousand columns: a row that is not kept is never parsed.
 */
import { spawn } from "node:child_process";
import {
    assertPlayerColumns,
    isTopPlayerRow,
    parseCsvLine,
} from "./seventeen-lands";

export interface DatasetRow {
    header: readonly string[];
    row: string[];
}

export async function* readTopPlayerRows(
    path: string,
    /** Cheap test on the raw line, run before the row is parsed. */
    keep: (line: string) => boolean = () => true
): AsyncGenerator<DatasetRow> {
    let header: string[] | null = null;
    let rest = "";
    // `gzip` in its own process: under Bun, `createReadStream().pipe(createGunzip())`
    // stalls for good, now and then, on a file of this size.
    const gzip = spawn("gzip", ["-dc", path], {
        stdio: ["ignore", "pipe", "inherit"],
    });
    const exit = new Promise<number | null>((done, fail) => {
        gzip.once("error", fail);
        gzip.once("close", done);
    });
    gzip.stdout.setEncoding("utf8");
    for await (const chunk of gzip.stdout) {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop()!;
        for (const raw of lines) {
            const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
            if (header === null) {
                header = parseCsvLine(line);
                assertPlayerColumns(header);
            } else if (isTopPlayerRow(line) && keep(line)) {
                yield { header, row: parseCsvLine(line) };
            }
        }
    }
    // A truncated download must not read as a smaller dataset.
    const code = await exit;
    if (code !== 0) throw new Error(`gzip -dc ${path} exited ${code}`);
    if (header !== null && isTopPlayerRow(rest) && keep(rest))
        yield { header, row: parseCsvLine(rest) };
}
