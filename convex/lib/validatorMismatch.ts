// The shape check Convex runs on a function's arguments, for a value that
// never crosses a Convex boundary (a Scenario Spec read from a file, issue
// #13879): Convex exports no runtime validator check, so this walks the
// validator's `.json` description. Not walked: Convex's field-name rules
// (`$`, `_`, non-ASCII record keys) and the inside of a `v.any()`.

import type { GenericValidator, ValidatorJSON } from "convex/values";

type Mismatch = { path: string[]; problem: string };

/** The first place `value` departs from `validator`, as `<path>: <problem>`
 *  (`spec.cards[3].foo: extra field`), or `undefined` when it validates.
 *  `name` is the path's root. */
export function validatorMismatchOf(
    validator: GenericValidator,
    value: unknown,
    name: string
): string | undefined {
    // `.json` is stripped from the published types (`@internal`).
    const { json } = validator as unknown as { json: ValidatorJSON };
    const found = mismatchOf(json, value, [name]);
    return found && `${found.path.join("")}: ${found.problem}`;
}

function mismatchOf(
    json: ValidatorJSON,
    value: unknown,
    path: string[]
): Mismatch | undefined {
    const fail = (problem: string): Mismatch => ({ path, problem });
    const expected = (what: string) => fail(`expected ${what}`);
    switch (json.type) {
        case "any":
            return undefined;
        case "null":
            return value === null ? undefined : expected("null");
        case "number":
        case "bigint":
        case "boolean":
        case "string":
            return typeof value === json.type ? undefined : expected(json.type);
        case "bytes":
            return value instanceof ArrayBuffer ? undefined : expected("bytes");
        case "id":
            return typeof value === "string"
                ? undefined
                : expected(`an id of ${json.tableName}`);
        case "literal":
            return value === json.value
                ? undefined
                : expected(JSON.stringify(json.value));
        case "array": {
            if (!Array.isArray(value)) return expected("an array");
            for (let i = 0; i < value.length; i++) {
                const found = mismatchOf(json.value, value[i], [
                    ...path,
                    `[${i}]`,
                ]);
                if (found) return found;
            }
            return undefined;
        }
        case "record": {
            if (!isPlainObject(value)) return expected("a record");
            for (const [key, entry] of Object.entries(value)) {
                const found = mismatchOf(json.values.fieldType, entry, [
                    ...path,
                    `.${key}`,
                ]);
                if (found) return found;
            }
            return undefined;
        }
        case "object": {
            if (!isPlainObject(value)) return expected("an object");
            for (const [key, entry] of Object.entries(value)) {
                if (
                    entry !== undefined &&
                    !Object.prototype.hasOwnProperty.call(json.value, key)
                ) {
                    return {
                        path: [...path, `.${key}`],
                        problem: "extra field",
                    };
                }
            }
            for (const [key, field] of Object.entries(json.value)) {
                const at = [...path, `.${key}`];
                if (value[key] === undefined) {
                    if (field.optional) continue;
                    return { path: at, problem: "missing field" };
                }
                const found = mismatchOf(field.fieldType, value[key], at);
                if (found) return found;
            }
            return undefined;
        }
        case "union": {
            // The member that got furthest names the defect; when none got
            // past the union itself, the union is what failed.
            let deepest: Mismatch | undefined;
            for (const member of json.value) {
                if (otherVariant(member, value)) continue;
                const found = mismatchOf(member, value, path);
                if (!found) return undefined;
                if (!deepest || found.path.length > deepest.path.length) {
                    deepest = found;
                }
            }
            return deepest && deepest.path.length > path.length
                ? deepest
                : fail("matches no member of the union");
        }
    }
}

/** Whether `member` is another variant of a tagged union than the one
 *  `value` says it is: a literal field of the member that `value` contradicts. */
function otherVariant(member: ValidatorJSON, value: unknown): boolean {
    if (member.type !== "object" || !isPlainObject(value)) return false;
    return Object.entries(member.value).some(
        ([key, field]) =>
            field.fieldType.type === "literal" &&
            value[key] !== undefined &&
            value[key] !== field.fieldType.value
    );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
