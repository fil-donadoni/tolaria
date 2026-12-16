// The catalogue a Playbook entry's vectors are computed under
// (`PlaybookEntry.catalogueVersion`): the hash `data/catalogue/source-hash.json`
// holds, or `unknown` when the file is absent or holds none. Read by every
// command that writes entries.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CATALOGUE_VERSION_FILE = "data/catalogue/source-hash.json";

export function playbookCatalogueVersion(root: string): string {
    const path = join(root, CATALOGUE_VERSION_FILE);
    if (!existsSync(path)) return "unknown";
    const { hash } = JSON.parse(readFileSync(path, "utf8")) as {
        hash?: string;
    };
    return typeof hash === "string" ? hash : "unknown";
}
