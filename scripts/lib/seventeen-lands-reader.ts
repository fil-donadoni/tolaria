/**
 * Streams a gzipped 17Lands public dataset, yielding only the rows of top
 * players (`isTopPlayerRow`). The files hold millions of rows of over a
 * thousand columns: a row that is not kept is never parsed.
 */
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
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
    const text = createReadStream(path).pipe(createGunzip());
    text.setEncoding("utf8");
    for await (const chunk of text) {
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
    if (header !== null && isTopPlayerRow(rest) && keep(rest))
        yield { header, row: parseCsvLine(rest) };
}
