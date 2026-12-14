#!/usr/bin/env bun
/**
 * Prints, space-separated, the blade spec files Scheduled Health's blade job
 * `<job>` runs (issue #12635, `scripts/lib/health-blade-split.ts`).
 *
 * Usage: bun scripts/ci/health-blade-files.ts <job>   (1..HEALTH_BLADE_JOBS)
 */

import { join } from "node:path";
import { bladeSpecFiles, healthBladeFiles } from "../lib/health-blade-split";

const files = healthBladeFiles(
    bladeSpecFiles(join(import.meta.dir, "..", "..")),
    Number(process.argv[2])
);
console.log(files.join(" "));
