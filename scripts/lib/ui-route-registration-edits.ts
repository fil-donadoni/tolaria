/**
 * Does a diff to the router or the shell's route table only REGISTER a new
 * static route (issue #8409, owner ruling)?
 *
 * WHY. `src/router.tsx` and `src/lib/shellChrome.ts` are global to `check:ui`:
 * every route renders through them, so a diff to either forces the full lane
 * (77 surfaces × 5 viewports). A new screen must add one row to each, so every
 * new screen paid the full lane to prove one screen. A new row with a path no
 * `$param` in it matches only that pathname, so it can move no other surface;
 * the screen itself is placed by its own route module, which forces `full` if
 * no surface declares it.
 *
 * A diff to the router that only adds, edits or removes STAFF-ONLY routes —
 * nested under the admin layout, rendering a staff-only page module
 * (`isStaffOnlyRouteEntry`) — is not global either (owner ruling, the
 * disagreement review's `/admin/verdicts/$verdictId`): such a route renders
 * only inside the admin gate, which no product surface passes through, and
 * its page module is placed by the scope's staff-only rule. The
 * design-system page sits under the same layout but renders a walked module,
 * so an edit to its row stays global.
 *
 * FAIL-CLOSED, by reconstruction. Removing the recognised new blocks from the
 * new source must give back the OLD source byte for byte, so an edited row, a
 * dynamic path, an extra key or a change elsewhere in the file all answer
 * `false`, and the caller walks the full lane. `isAdditive*` are pure;
 * `additiveRegistrationsSinceBase` reads the two sources from git and disk.
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { ORIGIN_BASE } from "./branches.ts";
import { isStaffOnlyRouteEntry } from "./ui-staff-routes.ts";

export const ROUTER_FILE = "src/router.tsx";
export const SHELL_CHROME_FILE = "src/lib/shellChrome.ts";

/** A literal path: nothing in it can match a second pathname. */
const STATIC_PATH = /^\/[a-z0-9/-]*$/;

const SHELL_RULE =
    /^ {4}\{\n {8}pattern: "([^"\n]+)",\n {8}mode: "browse",\n {8}why: "[^"\n]*",\n {4}\},\n/gm;

const ROUTE_BLOCK =
    /(?:^\/\/.*\n)*^const (\w+Route) = createRoute\(\{\n {4}getParentRoute: \(\) => rootRoute,\n {4}path: "([^"\n]+)",\n {4}component: lazyRouteComponent\(\s*\(\) => import\("\.\/routes\/[\w-]+\.route"\),?\s*\),\n\}\);\n\n/gm;

/** Only new `SHELL_ROUTE_RULES` rows of a static path, `browse`, with no other
 *  key (a return target or chrome flag can reach beyond the row's own page). */
export function isAdditiveShellRule(
    oldSource: string,
    newSource: string
): boolean {
    const open = newSource.indexOf("export const SHELL_ROUTE_RULES");
    const close = newSource.indexOf("\n]", open);
    if (open === -1 || close === -1) return false;
    let added = 0;
    const stripped = newSource.replace(
        SHELL_RULE,
        (row: string, pattern: string, at: number) => {
            const isNew =
                at > open &&
                at < close &&
                STATIC_PATH.test(pattern) &&
                !oldSource.includes(`pattern: "${pattern}"`);
            if (!isNew) return row;
            added += 1;
            return "";
        }
    );
    return added > 0 && stripped === oldSource;
}

/** Only new top-level routes of a static path under the root, lazily loaded,
 *  each with its one line in the route tree. */
export function isAdditiveRouteRegistration(
    oldSource: string,
    newSource: string
): boolean {
    const names: string[] = [];
    let stripped = newSource.replace(
        ROUTE_BLOCK,
        (block: string, name: string, routePath: string) => {
            const isNew =
                STATIC_PATH.test(routePath) &&
                !oldSource.includes(`const ${name} =`) &&
                !oldSource.includes(`path: "${routePath}"`);
            if (!isNew) return block;
            names.push(name);
            return "";
        }
    );
    for (const name of names) {
        const treeLine = new RegExp(`^ +${name},\\n`, "m");
        if (!treeLine.test(stripped)) return false;
        stripped = stripped.replace(treeLine, "");
    }
    return names.length > 0 && stripped === oldSource;
}

/** A lazily loaded `createRoute` block with its leading comment lines, any
 *  parent, any path. */
const ANY_ROUTE_BLOCK =
    /(?:^\/\/.*\n)*^const (\w+Route) = createRoute\(\{\n {4}getParentRoute: \(\) => (\w+),\n {4}path: "([^"\n]+)",\n {4}component: lazyRouteComponent\(\s*\(\) => import\("\.\/(routes\/[\w/-]+\.route)"\),?\s*\),\n\}\);\n\n/gm;

/** The routes of `source` that are staff-only: a strict descendant of
 *  `adminRoute` whose page module is a staff-only route entry. */
function staffOnlyRoutes(source: string): Set<string> {
    const parentOf = new Map<string, string>();
    const moduleOf = new Map<string, string>();
    for (const m of source.matchAll(ANY_ROUTE_BLOCK)) {
        parentOf.set(m[1], m[2]);
        moduleOf.set(m[1], `src/${m[4]}.tsx`);
    }
    const underAdmin = (name: string): boolean => {
        const seen = new Set<string>();
        let at = parentOf.get(name);
        while (at !== undefined && !seen.has(at)) {
            if (at === "adminRoute") return true;
            seen.add(at);
            at = parentOf.get(at);
        }
        return false;
    };
    return new Set(
        [...moduleOf.keys()].filter(
            (name) =>
                underAdmin(name) && isStaffOnlyRouteEntry(moduleOf.get(name)!)
        )
    );
}

/** `source` without the named routes: their blocks, their lines in the route
 *  tree, and the `addChildren([…])` wrappers they open, children included. */
function withoutRoutes(source: string, names: ReadonlySet<string>): string {
    const out = source.replace(
        ANY_ROUTE_BLOCK,
        (block: string, name: string) => (names.has(name) ? "" : block)
    );
    const lines = out.split("\n");
    const kept: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const leaf = /^( +)(\w+),$/.exec(lines[i]);
        if (leaf && names.has(leaf[2])) continue;
        const wrapper = /^( +)(\w+)\.addChildren\(\[$/.exec(lines[i]);
        if (wrapper && names.has(wrapper[2])) {
            const close = `${wrapper[1]}]),`;
            let j = i + 1;
            while (j < lines.length && lines[j] !== close) j++;
            if (j === lines.length) return source; // unbalanced: keep it all
            i = j;
            continue;
        }
        kept.push(lines[i]);
    }
    return kept.join("\n");
}

/** Only staff-only routes added, edited or removed (see the module doc):
 *  without every staff-only route of either side, the two sources are equal
 *  byte for byte — and they differ. */
export function isStaffOnlyRouteEdit(
    oldSource: string,
    newSource: string
): boolean {
    if (oldSource === newSource) return false;
    const oldStaff = staffOnlyRoutes(oldSource);
    const newStaff = staffOnlyRoutes(newSource);
    const staff = new Set([...oldStaff, ...newStaff]);
    // A name staff-only on one side only, yet present on both (its parent or
    // page moved into or out of the staff set), is no staff-only edit.
    for (const name of staff) {
        const inOld = oldSource.includes(`const ${name} =`);
        const inNew = newSource.includes(`const ${name} =`);
        if ((inOld && !oldStaff.has(name)) || (inNew && !newStaff.has(name)))
            return false;
    }
    return (
        staff.size > 0 &&
        withoutRoutes(oldSource, staff) === withoutRoutes(newSource, staff)
    );
}

/** The changed paths whose diff against the merge-base only registers a new
 *  static route, or (the router) only touches staff-only routes. Anything that cannot be read stays out of the set: the scope
 *  walks MORE, never less. */
export function additiveRegistrationsSinceBase(
    changed: readonly string[],
    root: string
): Set<string> {
    const additive = new Set<string>();
    const rules = [
        [
            ROUTER_FILE,
            (before: string, after: string) =>
                isAdditiveRouteRegistration(before, after) ||
                isStaffOnlyRouteEdit(before, after),
        ],
        [SHELL_CHROME_FILE, isAdditiveShellRule],
    ] as const;
    for (const [file, rule] of rules) {
        if (!changed.includes(file)) continue;
        try {
            const git = (args: string[]) =>
                execFileSync("git", args, {
                    cwd: root,
                    encoding: "utf8",
                    maxBuffer: 64 * 1024 * 1024,
                    stdio: ["ignore", "pipe", "ignore"],
                });
            const mergeBase = git(["merge-base", ORIGIN_BASE, "HEAD"]).trim();
            const before = git(["show", `${mergeBase}:${file}`]);
            const after = fs.readFileSync(path.join(root, file), "utf8");
            if (rule(before, after)) additive.add(file);
        } catch {
            // Unreadable: the path stays global.
        }
    }
    return additive;
}
