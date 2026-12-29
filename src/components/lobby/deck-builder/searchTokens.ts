// `t:goblin c:rg mv<=2 s:ice` typed in the card search (issue #15196). A
// finished token, one a space follows, leaves the text and becomes a filter.
import type { CardSearchFilters } from "./useCardSearch";

const TOKEN = /(^|\s)(t|type|c|color|mv|cmc|s|set)(<=|>=|[:=<>])([^\s]+)\s/i;
/** 7 stands for "7 or more", as in the mana value filter. */
const MANA_VALUES = [0, 1, 2, 3, 4, 5, 6, 7];

const join = <T>(list: readonly T[], more: readonly T[]) => [
    ...new Set([...list, ...more]),
];

function holds(value: number, op: string, limit: number): boolean {
    if (op === "<=") return value <= limit;
    if (op === ">=") return value >= limit;
    if (op === "<") return value < limit;
    if (op === ">") return value > limit;
    return value === limit;
}

function applyToken(
    filters: CardSearchFilters,
    key: string,
    op: string,
    value: string
): CardSearchFilters {
    if (key.startsWith("t")) {
        const type = value[0].toUpperCase() + value.slice(1).toLowerCase();
        return {
            ...filters,
            types: join(filters.types, [type]),
            typeMode: "all",
        };
    }
    if (key.startsWith("s"))
        return { ...filters, sets: join(filters.sets, [value.toLowerCase()]) };
    if (key === "c" || key === "color") {
        const letters = value.toUpperCase().split("");
        return {
            ...filters,
            colors: join(
                filters.colors,
                letters.filter((l) => "WUBRG".includes(l))
            ),
            includeColorless: filters.includeColorless || letters.includes("C"),
            colorMode: op === "<=" ? "at-most" : "include-any",
        };
    }
    const limit = Number(value);
    if (!Number.isFinite(limit)) return filters;
    return {
        ...filters,
        manaValues: join(
            filters.manaValues,
            MANA_VALUES.filter((v) => holds(v, op, Math.min(7, limit)))
        ),
    };
}

export function takeSearchTokens(
    text: string,
    filters: CardSearchFilters
): { text: string; filters: CardSearchFilters } {
    let next = filters;
    let rest = text;
    for (let m = TOKEN.exec(rest); m; m = TOKEN.exec(rest)) {
        const [whole, , key, op, value] = m;
        next = applyToken(next, key.toLowerCase(), op, value);
        rest = rest.replace(whole, () => " ").trimStart();
    }
    return { text: rest, filters: next };
}
