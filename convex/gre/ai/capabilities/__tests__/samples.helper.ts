// The checked-in Capability Samples (ADR 0192, Decision 6), for the tests that
// hold the seed layer's reviewed rows to them.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CapabilitySampleFile } from "../sample";

const SAMPLES_DIR = join(
    import.meta.dirname,
    "../../../../../data/capability-samples"
);

/** Every checked-in sample; none before the first is drawn. */
export function checkedInSamples(): CapabilitySampleFile[] {
    if (!existsSync(SAMPLES_DIR)) return [];
    return readdirSync(SAMPLES_DIR)
        .filter((file) => file.endsWith(".json"))
        .map(
            (file) =>
                JSON.parse(
                    readFileSync(join(SAMPLES_DIR, file), "utf8")
                ) as CapabilitySampleFile
        );
}
