/**
 * Carrying the citation ledger across a CR sync (ADR 0133 amendment, issue
 * #14188) — pure over its inputs.
 *
 * A new Comprehensive Rules document renumbers sections and rewords rules.
 * Every citation of a moved rule needs its id rewritten, and a rewritten line
 * is a new ledger key; every confirmation of a reworded rule loses its hash.
 * `cr:ledger confirm` answers one line at a time, which for the 2026-11-06
 * document is ~4,000 confirmations of which 1,752 cite a rule whose text did
 * not change by a word. Two facts make the carry-over sound:
 *
 *   - a rule whose printed text is IDENTICAL under its new id (cross-references
 *     translated through the same map) says what it said when the line was
 *     read, so the confirmation still holds: only the number moves;
 *   - a rule whose text CHANGED is read once, as an old/new difference, by a
 *     reader who records a {@link Judgement}: `carry` (the change cannot touch
 *     what a citing line claims) or `reconfirm` (each line is reopened). A
 *     judgement is bound to the hashes of both texts, so it cannot outlive the
 *     pair it was made on.
 *
 * Nothing is guessed: {@link planMigration} reports every cited rule that is
 * neither identical nor judged, and its caller writes nothing until that list
 * is empty. `cr:lint` re-derives the same plan from the merge-base tree to
 * license the renumbered `baseline` entries, so the command is never trusted.
 */
import {
    entryKey,
    isExempt,
    normalizeLine,
    type Citation,
    type Ledger,
    type LedgerEntry,
} from "./cr-ledger.ts";
import { printedRule, ruleHash, type Rule } from "./cr-rules.ts";

export const JUDGEMENTS_PATH = "data/cr/migration.json";

export type Verdict = "carry" | "reconfirm";

/** One reader's answer about one rule whose printed text changed. */
export type Judgement = {
    id: string;
    /** The id the rule has in the new document; `null`: no one rule replaces it. */
    to: string | null;
    verdict: Verdict;
    reason: string;
    /** Hash of the old printed text, and of the new one under `to`. */
    oldHash: string;
    newHash: string | null;
};

/** Old rule id → new rule id, for every rule whose identity is established. */
export type RuleMap = Map<string, string>;

type Source = { file: string; text: string };

const ID_TOKEN = /\b\d{3}(?:\.\d+[a-z]{0,2})?\b/g;

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();
const shapeOf = (text: string) => collapse(text).replace(ID_TOKEN, "#");

/** `722.3a` → `722.3` → `722` → `null`. */
function parentOf(id: string): string | null {
    const letters = id.match(/^(.*\d)[a-z]{1,2}$/);
    if (letters) return letters[1];
    const dot = id.indexOf(".");
    return dot === -1 ? null : id.slice(0, dot);
}

/**
 * The id map between two documents. Sections are mapped first, by title: a
 * rule keeps its id when its text is unchanged there AND its section did not
 * move — the same words under a number another section took over are another
 * rule. Any other rule goes to the one with the same text once every rule
 * number in it is masked. Several candidates are told apart by the
 * already-mapped parent, and a tie stays unmapped: a reader names the target.
 */
export function ruleMap(oldRules: Rule[], newRules: Rule[]): RuleMap {
    const map: RuleMap = new Map();
    const taken = new Set<string>();
    const pair = (id: string, to: string) => {
        map.set(id, to);
        taken.add(to);
    };
    const byShape = new Map<string, string[]>();
    for (const { id, text } of newRules) {
        const shape = shapeOf(text);
        byShape.set(shape, [...(byShape.get(shape) ?? []), id]);
    }
    const follow = ({ id, text }: Rule) => {
        if (map.has(id)) return;
        const free = (byShape.get(shapeOf(text)) ?? []).filter(
            (c) => !taken.has(c)
        );
        const parent = parentOf(id);
        const newParent = parent === null ? "" : (map.get(parent) ?? parent);
        const sibling = newParent + id.slice(parent?.length ?? 0);
        const to =
            free.length === 1 ? free[0] : free.find((c) => c === sibling);
        if (to !== undefined) pair(id, to);
    };
    oldRules.filter((r) => parentOf(r.id) === null).forEach(follow);
    const newText = new Map(newRules.map((r) => [r.id, collapse(r.text)]));
    for (const { id, text } of oldRules) {
        const section = id.slice(0, 3);
        if (map.has(id) || (map.get(section) ?? section) !== section) continue;
        if (newText.get(id) === collapse(text)) pair(id, id);
    }
    // Document order: a parent is mapped before its subrules ask for it.
    oldRules.forEach(follow);
    return map;
}

/** What happens to the citations of one old rule. */
type Fate = {
    to: string | null;
    /** Whether a confirmation made against the old text still stands. */
    carry: boolean;
};

/** A cited rule whose text changed and that nobody has judged yet. */
export type Unjudged = {
    id: string;
    /** The established new id, or the best guess, or `null`. */
    to: string | null;
    sites: number;
    old: string;
    new: string | null;
};

/** The reader's half of a migration: what each old rule becomes. */
export function ruleFates(input: {
    oldRules: Rule[];
    newRules: Rule[];
    judgements: Judgement[];
}): {
    map: RuleMap;
    /** `null`: the rule changed and no current judgement covers it. */
    fate: (id: string) => Fate | null;
    /** The new id a reader is shown first for a changed rule. */
    guess: (id: string) => string | null;
} {
    const { oldRules, newRules } = input;
    const map = ruleMap(oldRules, newRules);
    const newIds = new Set(newRules.map((r) => r.id));
    const judged = new Map(input.judgements.map((j) => [j.id, j]));
    const guess = (id: string): string | null => {
        const known = map.get(id);
        if (known !== undefined) return known;
        const parent = parentOf(id);
        const newParent = parent === null ? null : guess(parent);
        const sibling =
            newParent === null ? id : newParent + id.slice(parent?.length);
        return newIds.has(sibling) ? sibling : null;
    };
    const oldIds = new Set(oldRules.map((r) => r.id));
    /** Cross-references renumbered; one with no known target matches nothing. */
    const translate = (text: string) =>
        collapse(text).replace(ID_TOKEN, (id) =>
            oldIds.has(id) ? (guess(id) ?? `?${id}`) : id
        );
    const cache = new Map<string, Fate | null>();
    const derive = (id: string): Fate | null => {
        const old = printedRule(oldRules, id);
        // An id the old document never had: not this migration's business.
        if (old === null) return { to: id, carry: false };
        const to = map.get(id);
        const now = to === undefined ? null : printedRule(newRules, to);
        if (
            to !== undefined &&
            now !== null &&
            (collapse(now) === translate(old) ||
                (to === id && collapse(now) === collapse(old)))
        )
            return { to, carry: true };
        const j = judged.get(id);
        if (!j || !judgementHolds(j, oldRules, newRules)) return null;
        return { to: j.to, carry: j.verdict === "carry" };
    };
    return {
        map,
        guess,
        fate: (id) => {
            if (!cache.has(id)) cache.set(id, derive(id));
            return cache.get(id) ?? null;
        },
    };
}

/** Whether both texts are still the ones the reader compared. */
export function judgementHolds(
    j: Judgement,
    oldRules: Rule[],
    newRules: Rule[]
): boolean {
    const old = printedRule(oldRules, j.id);
    const now = j.to === null ? null : printedRule(newRules, j.to);
    return (
        old !== null &&
        ruleHash(old) === j.oldHash &&
        (now === null ? null : ruleHash(now)) === j.newHash
    );
}

/** Builds a judgement, or throws with the reason it cannot be recorded. */
export function makeJudgement(input: {
    id: string;
    to: string | null | undefined;
    verdict: Verdict;
    reason: string;
    oldRules: Rule[];
    newRules: Rule[];
}): Judgement {
    const { id, verdict, oldRules, newRules } = input;
    const old = printedRule(oldRules, id);
    if (old === null)
        throw new Error(`CR ${id} is not a rule of the old document`);
    const { map, fate } = ruleFates({ oldRules, newRules, judgements: [] });
    if (fate(id) !== null)
        throw new Error(
            `CR ${id} did not change — \`migrate\` carries it as ${map.get(id)} without a judgement`
        );
    const to = input.to === undefined ? (map.get(id) ?? null) : input.to;
    const now = to === null ? null : printedRule(newRules, to);
    if (to !== null && now === null)
        throw new Error(`CR ${to} is not a rule of the new document`);
    if (verdict === "carry" && now === null)
        throw new Error(
            `CR ${id} has no established new id — a \`carry\` names it with --to <id>`
        );
    const reason = input.reason.trim();
    if (!reason) throw new Error("a judgement carries its --reason");
    return {
        id,
        to,
        verdict,
        reason,
        oldHash: ruleHash(old),
        newHash: now === null ? null : ruleHash(now),
    };
}

export function parseJudgements(text: string): Judgement[] {
    const { judgements } = JSON.parse(text) as { judgements?: Judgement[] };
    if (!Array.isArray(judgements))
        throw new Error(`${JUDGEMENTS_PATH}: no \`judgements\` array`);
    for (const j of judgements)
        if (
            typeof j.id !== "string" ||
            (j.verdict !== "carry" && j.verdict !== "reconfirm") ||
            typeof j.reason !== "string" ||
            !j.reason.trim() ||
            (typeof j.to !== "string" &&
                (j.to !== null || j.verdict === "carry"))
        )
            throw new Error(
                `${JUDGEMENTS_PATH}: malformed judgement of CR ${j.id}`
            );
    return judgements;
}

export function serializeJudgements(judgements: Judgement[]): string {
    const sorted = [...judgements].sort((a, b) =>
        a.id.localeCompare(b.id, "en", { numeric: true })
    );
    return `${JSON.stringify({ judgements: sorted }, null, 4)}\n`;
}

/** "–c", "/b", "–.4": more rules of the same family, not spelled in full. */
const ELIDED =
    /^(?:([–—-])|\s?\/\s?|,\s?(?:and\s|or\s)?(?=[b-z]\b)|\s(?:and|or|&)\s(?=[b-z]\b))\.?([a-z]{1,2}|\d{1,3})(?![\w’'])(?!\.\d)/;

/**
 * The rules an elided tail after `id` names, or `null` when it does not read
 * as one (`722.3a–4b`). Range members the old document lacks are skipped (the
 * CR has no subrule `l` or `o`), its endpoint never is.
 */
function elidedMembers(
    id: string,
    rest: string,
    oldIds: Set<string>
): string[] | null {
    const members: string[] = [];
    let prev = id;
    let tail = rest;
    for (let m = tail.match(ELIDED); m; m = tail.match(ELIDED)) {
        const [whole, range, token] = m;
        const letter = prev.match(/^(.*\d)([a-z])$/);
        const number = prev.match(/^(\d{3}\.)?(\d+)$/);
        const next: string[] = [];
        if (/^[a-z]$/.test(token) && letter) {
            const from = letter[2].charCodeAt(0) + 1;
            const end = token.charCodeAt(0);
            for (let c = range ? from : end; c <= end; c++)
                next.push(letter[1] + String.fromCharCode(c));
        } else if (/^\d+$/.test(token) && number) {
            const end = Number(token);
            for (let n = range ? Number(number[2]) + 1 : end; n <= end; n++)
                next.push(`${number[1] ?? ""}${n}`);
        }
        // "702.184 / 721": a section of its own, not a sibling of the id.
        if (!range && /^\d{3}$/.test(token) && !oldIds.has(next[0] ?? ""))
            next.splice(0, next.length, token);
        const last = next.at(-1);
        if (last === undefined || !oldIds.has(last)) return null;
        members.push(...next.filter((n) => oldIds.has(n)));
        prev = last;
        tail = tail.slice(whole.length);
    }
    return members;
}

/** `member`'s suffix re-hung on the family `to` belongs to. */
function siblingOf(member: string, to: string): string {
    const letter = member.match(/[a-z]$/);
    if (letter) return to.replace(/[a-z]{1,2}$/, "") + letter[0];
    const dot = member.indexOf(".");
    return dot === -1
        ? member
        : to.slice(0, to.indexOf(".")) + member.slice(dot);
}

/** A place a reader finishes by hand. */
export type ByHand = { file: string; line: number; id: string; why: string };

export type MigrationPlan = {
    /** Non-empty: the plan is incomplete and nothing may be written. */
    unjudged: Unjudged[];
    /** The files whose text changes, rewritten. */
    rewritten: Source[];
    ledger: Ledger;
    renumbered: number;
    byHand: ByHand[];
};

type Outcome = "confirmed" | "baseline" | "open";

/**
 * The whole migration of one tree. `sources`, `citations` (the scan of those
 * sources) and `ledger` are the state kept against `oldRules`; the plan is the
 * same tree against `newRules`. A citation whose confirmation cannot be
 * carried simply has no entry, so `cr:lint` opens it with the rule printed.
 */
export function planMigration(input: {
    sources: Source[];
    citations: Citation[];
    ledger: Ledger;
    oldRules: Rule[];
    newRules: Rule[];
    judgements: Judgement[];
}): MigrationPlan {
    const { oldRules, newRules } = input;
    const oldIds = new Set(oldRules.map((r) => r.id));
    const { map, fate, guess } = ruleFates(input);
    const owned = input.citations.filter((c) => !isExempt(c.file));

    const unjudged = new Map<string, Unjudged>();
    for (const { id } of owned) {
        if (fate(id) !== null) continue;
        const seen = unjudged.get(id);
        if (seen) {
            seen.sites++;
            continue;
        }
        const to = guess(id);
        unjudged.set(id, {
            id,
            to,
            sites: 1,
            old: printedRule(oldRules, id) ?? "",
            new: to === null ? null : printedRule(newRules, to),
        });
    }

    // A judgement's target wins: it is the one the citation is rewritten to.
    const newIdOf = (id: string): string | null => {
        const f = fate(id);
        return f === null ? (map.get(id) ?? null) : f.to;
    };
    /** Whether the elided rules after a citation survive its move to `to`. */
    const tailHolds = (id: string, to: string, rest: string): boolean => {
        const members = elidedMembers(id, rest, oldIds);
        if (members === null) return to === id;
        return members.every((m) => {
            const known = newIdOf(m) ?? (to === id ? guess(m) : null);
            return known === siblingOf(m, to);
        });
    };

    const byHand: ByHand[] = [];
    /** `file\0line` → the replacements on that physical line. */
    const edits = new Map<
        string,
        { column: number; id: string; to: string }[]
    >();
    const kept: { c: Citation; to: string; fate: Fate }[] = [];
    for (const c of input.citations) {
        const f = fate(c.id);
        const hand = (why: string) =>
            byHand.push({ file: c.file, line: c.line, id: c.id, why });
        if (isExempt(c.file)) {
            const to = newIdOf(c.id);
            if (oldIds.has(c.id) && to !== c.id)
                hand(`exempt file; now ${to ?? "no single rule"}`);
            continue;
        }
        if (f === null) continue;
        if (f.to === null) {
            hand("no single rule replaces it");
            continue;
        }
        const rest = c.text.slice(c.column + c.id.length);
        if (
            !tailHolds(c.id, f.to, rest) ||
            (f.to !== c.id && /^\d/.test(rest))
        ) {
            hand(`now ${f.to}, but the range after it does not move with it`);
            continue;
        }
        kept.push({ c, to: f.to, fate: f });
        if (f.to === c.id) continue;
        const at = `${c.file}\0${c.line}`;
        edits.set(at, [
            ...(edits.get(at) ?? []),
            { column: c.column, id: c.id, to: f.to },
        ]);
    }

    const rewrite = (file: string, line: number, raw: string): string => {
        let out = raw;
        const here = edits.get(`${file}\0${line}`) ?? [];
        for (const e of [...here].sort((a, b) => b.column - a.column)) {
            if (!out.startsWith(e.id, e.column))
                throw new Error(
                    `${file}:${line}: CR ${e.id} is not at column ${e.column}`
                );
            out =
                out.slice(0, e.column) +
                e.to +
                out.slice(e.column + e.id.length);
        }
        return out;
    };

    const touched = new Set([...edits.keys()].map((k) => k.split("\0")[0]));
    const rewritten = input.sources
        .filter((s) => touched.has(s.file))
        .map(({ file, text }) => ({
            file,
            text: text
                .split("\n")
                .map((raw, i) => rewrite(file, i + 1, raw))
                .join("\n"),
        }));

    return {
        unjudged: [...unjudged.values()].sort((a, b) => b.sites - a.sites),
        rewritten,
        ledger: carryLedger(input.ledger, kept, rewrite, oldRules, newRules),
        renumbered: [...edits.values()].reduce((n, e) => n + e.length, 0),
        byHand,
    };
}

/** The entries that survive, under their new keys. */
function carryLedger(
    ledger: Ledger,
    kept: { c: Citation; to: string; fate: Fate }[],
    rewrite: (file: string, line: number, raw: string) => string,
    oldRules: Rule[],
    newRules: Rule[]
): Ledger {
    const entries = new Map(
        ledger.entries.map((e) => [entryKey(e.id, e.line), e])
    );
    const hashes = new Map<string, string | null>();
    const hashOf = (rules: Rule[], id: string, side: string) => {
        const key = `${side}${id}`;
        if (!hashes.has(key)) {
            const text = printedRule(rules, id);
            hashes.set(key, text === null ? null : ruleHash(text));
        }
        return hashes.get(key) ?? null;
    };
    const used = new Map<string, number>();
    const next = new Map<string, LedgerEntry | null>();
    for (const { c, to, fate } of kept) {
        const oldKey = entryKey(c.id, normalizeLine(c.text));
        const entry = entries.get(oldKey);
        const n = (used.get(oldKey) ?? 0) + 1;
        used.set(oldKey, n);
        // A site the ledger never recorded stays unrecorded.
        if (!entry || n > entry.sites) continue;
        const hash = hashOf(newRules, to, "new ");
        const outcome: Outcome =
            entry.status === "baseline"
                ? "baseline"
                : fate.carry &&
                    hash !== null &&
                    entry.ruleHash === hashOf(oldRules, c.id, "old ")
                  ? "confirmed"
                  : "open";
        const line = normalizeLine(rewrite(c.file, c.line, c.text));
        const key = entryKey(to, line);
        const seen = next.get(key);
        // Two old citations that became one: only a unanimous status holds.
        if (outcome === "open" || seen === null) next.set(key, null);
        else if (seen === undefined)
            next.set(key, {
                id: to,
                line,
                sites: 1,
                status: outcome,
                ...(outcome === "confirmed" && hash ? { ruleHash: hash } : {}),
            });
        else if (seen.status !== outcome) next.set(key, null);
        else seen.sites++;
    }
    return {
        ...ledger,
        entries: [...next.values()].filter((e): e is LedgerEntry => e !== null),
    };
}

/**
 * Moved ids the scan does not read as citations (`rule: "722.3a"`, a bare id
 * on a line with no prefix, a section number after a cited id). No ledger covers them and some are not rules at
 * all, so they are only listed. Beside the plan, not in it: `cr:lint` derives
 * the plan and has no use for this walk of every source.
 */
export function movedMentions(input: {
    sources: Source[];
    citations: Citation[];
    oldRules: Rule[];
    newRules: Rule[];
    judgements: Judgement[];
}): ByHand[] {
    const { map, fate } = ruleFates(input);
    const newIds = new Set(input.newRules.map((r) => r.id));
    const moved = new Map<string, string>();
    for (const { id } of input.oldRules) {
        const f = fate(id);
        const to = f === null ? (map.get(id) ?? null) : f.to;
        if (to === null ? !newIds.has(id) : to !== id)
            moved.set(id, to ?? "no single rule");
    }
    const place = (file: string, line: number, column: number) =>
        `${file}\0${line}\0${column}`;
    const cited = new Set(
        input.citations.map((c) => place(c.file, c.line, c.column))
    );
    const mentions: ByHand[] = [];
    for (const { file, text } of input.sources) {
        for (const m of text.matchAll(ID_TOKEN)) {
            const to = moved.get(m[0]);
            if (to === undefined || /[\w.#]/.test(text[m.index - 1] ?? ""))
                continue;
            const before = text.slice(0, m.index).split("\n");
            const line = before.length;
            // A bare section number is just a number unless the line cites.
            if (!m[0].includes(".")) {
                const end = text.indexOf("\n", m.index);
                const rest = text.slice(m.index, end === -1 ? undefined : end);
                if (!/\bcr\s/i.test(before[line - 1] + rest)) continue;
            }
            if (cited.has(place(file, line, before[line - 1].length))) continue;
            mentions.push({ file, line, id: m[0], why: `now ${to}` });
        }
    }
    return mentions;
}
