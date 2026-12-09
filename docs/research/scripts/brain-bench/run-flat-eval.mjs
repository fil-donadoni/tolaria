import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleBench } from "./bundle.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const [cmd, out] = process.argv.slice(2);
if (cmd === "build") {
    await bundleBench(path.join(here, "entry-flat-eval.mjs"), out, { rolloutHook: true, evalHook: true });
    console.log(`built ${out}`);
}
