// The time bank's ceiling read on the blade (issue #11983): two
// `blade:census` arms of the `must` tier, one at a field budget and one at
// the iterations the bank's ceiling buys at the same rate, paired by label.
//
//   node docs/research/scripts/brain-bench/census-bank.mjs <field.json> <banked.json>
//
// An entry is LOST in an arm when any of its seeds is red, SOLIDLY lost when
// at least half are (the convention of `blade-at-field-budgets.md`). Prints
// the entries lost at the field budget and kept at the banked one, and the
// reverse.

import { readFileSync } from "node:fs";

function entries(file) {
    const census = JSON.parse(readFileSync(file, "utf8"));
    const byLabel = new Map();
    for (const row of census.rows) {
        const e = byLabel.get(row.label) ?? { red: 0, seeds: 0, move: "" };
        e.seeds++;
        if (!row.ok) {
            e.red++;
            e.move = row.move;
        }
        byLabel.set(row.label, e);
    }
    return { meta: census.meta, byLabel };
}

const [fieldFile, bankedFile] = process.argv.slice(2);
const field = entries(fieldFile);
const banked = entries(bankedFile);
const lost = (e) => e && e.red > 0;
const solid = (e) => e && e.red * 2 >= e.seeds;

const lostField = [...field.byLabel].filter(([, e]) => lost(e));
const kept = lostField.filter(([label]) => !lost(banked.byLabel.get(label)));
const newly = [...banked.byLabel].filter(
    ([label, e]) => lost(e) && !lost(field.byLabel.get(label))
);
console.log(
    `field ${field.meta.iterations} (sha ${field.meta.sha.slice(0, 9)}, ${field.meta.jobs} jobs) → banked ${banked.meta.iterations} (sha ${banked.meta.sha.slice(0, 9)}, ${banked.meta.jobs} jobs)`
);
console.log(
    `lost at field: ${lostField.length} (${lostField.filter(([, e]) => solid(e)).length} solid); kept at banked: ${kept.length} (${kept.filter(([, e]) => solid(e)).length} of them solid at field); lost at banked: ${[...banked.byLabel].filter(([, e]) => lost(e)).length}; newly lost at banked: ${newly.length}`
);
for (const [label, e] of kept) {
    console.log(`  + ${label} (${e.red}/${e.seeds} red at field)`);
}
for (const [label, e] of newly) {
    console.log(`  - ${label} (${e.red}/${e.seeds} red at banked)`);
}
