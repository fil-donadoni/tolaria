// The rulings directory of the designated players' moderation (ADR 0187
// Amendment II, issue #11718): one file per record, `<recordId>.json`,
// created once and never rewritten — a rejection is final. Read by
// `playbook:moderate` (which writes it) and `playbook:export` (which lowers
// only what it admits).

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    designatedRulingFileName,
    parseDesignatedRuling,
    type DesignatedRuling,
} from "../../convex/gre/ai/playbook/moderation";

/** Every ruling in `dir`, by record id. A file that does not parse stops
 *  the reader: a rulings directory holds rulings only. */
export function readRulingsDir(dir: string): Map<string, DesignatedRuling> {
    const out = new Map<string, DesignatedRuling>();
    if (!existsSync(dir)) return out;
    for (const f of readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()) {
        const ruling = parseDesignatedRuling(
            readFileSync(join(dir, f), "utf8"),
            f
        );
        out.set(ruling.recordId, ruling);
    }
    return out;
}

/** Write `ruling` once: `false` when a ruling of that record is already
 *  there — it is kept, never rewritten. */
export function writeRulingOnce(
    dir: string,
    ruling: DesignatedRuling
): boolean {
    try {
        writeFileSync(
            join(dir, designatedRulingFileName(ruling.recordId)),
            JSON.stringify(ruling, null, 2) + "\n",
            { flag: "wx" }
        );
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
    }
}
