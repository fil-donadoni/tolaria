// PROTOTYPE — `t:goblin c:rg mv<=2 s:ice` typed in the search box. A finished
// token (followed by a space, or Enter) leaves the text and becomes a filter.
import type { CardSearchFilters } from "../useCardSearch";

const TOKEN = /(^|\s)(t|type|c|color|mv|cmc|s|set)(<=|>=|[:=<>])([^\s]+)\s/i;
const add = <T>(list: readonly T[], more: readonly T[]) => [
    ...new Set([...list, ...more]),
];

export function takeTokens(
    text: string,
    filters: CardSearchFilters
): { text: string; filters: CardSearchFilters } {
    let next = filters;
    let rest = text;
    for (let m = TOKEN.exec(rest); m; m = TOKEN.exec(rest)) {
        const [whole, , key, op, value] = m;
        const k = key.toLowerCase();
        if (k.startsWith("t"))
            next = {
                ...next,
                types: add(next.types, [
                    value[0].toUpperCase() + value.slice(1).toLowerCase(),
                ]),
                typeMode: "all",
            };
        else if (k === "c" || k === "color") {
            const letters = value.toUpperCase().split("");
            next = {
                ...next,
                colors: add(
                    next.colors,
                    letters.filter((l) => "WUBRG".includes(l))
                ),
                includeColorless:
                    next.includeColorless || letters.includes("C"),
                colorMode: op === "<=" ? "at-most" : "include-any",
            };
        } else if (k.startsWith("s"))
            next = { ...next, sets: add(next.sets, [value.toLowerCase()]) };
        else {
            const n = Math.min(7, Number(value));
            if (Number.isFinite(n))
                next = {
                    ...next,
                    manaValues: add(
                        next.manaValues,
                        [0, 1, 2, 3, 4, 5, 6, 7].filter((v) =>
                            op === "<="
                                ? v <= n
                                : op === ">="
                                  ? v >= n
                                  : op === "<"
                                    ? v < n
                                    : op === ">"
                                      ? v > n
                                      : v === n
                        )
                    ),
                };
        }
        rest = rest.replace(whole, " ").trimStart();
    }
    return { text: rest, filters: next };
}
