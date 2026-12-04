// A diff that only registers a new static route is not global to `check:ui`
// (issue #8409); anything else in those two files still is.
import { describe, expect, it } from "vitest";
import {
    isAdditiveRouteRegistration,
    isAdditiveShellRule,
    isStaffOnlyRouteEdit,
    staffOnlyRoutePatterns,
} from "../lib/ui-route-registration-edits";

const row = (pattern: string, extra = "") =>
    `    {\n        pattern: "${pattern}",\n        mode: "browse",\n${extra}        why: "Why.",\n    },\n`;
const table = (...rows: string[]) =>
    `const a = 1;\nexport const SHELL_ROUTE_RULES: readonly R[] = [\n${rows.join("")}] as const;\nconst b = 2;\n`;

describe("isAdditiveShellRule", () => {
    const old = table(row("/"), row("/limited"));

    it("accepts a new static browse row", () => {
        expect(
            isAdditiveShellRule(
                old,
                table(row("/"), row("/x"), row("/limited"))
            )
        ).toBe(true);
    });

    it.each([
        ["a dynamic pattern", table(row("/"), row("/$id"), row("/limited"))],
        [
            "an extra key",
            table(
                row("/"),
                row("/x", '        ownsReturn: ["event"],\n'),
                row("/limited")
            ),
        ],
        ["an edited row", table(row("/"), row("/changed"))],
        ["a removed row", table(row("/"))],
        [
            "a change outside the table",
            `${table(row("/"), row("/limited"), row("/x"))}// z\n`,
        ],
        ["no change", old],
    ])("refuses %s", (_label, next) => {
        expect(isAdditiveShellRule(old, next)).toBe(false);
    });

    it("refuses a new row outside the table", () => {
        expect(isAdditiveShellRule(old, `${old}${row("/x")}`)).toBe(false);
    });

    it("refuses an immersive row", () => {
        const immersive = row("/x").replace("browse", "immersive");
        expect(
            isAdditiveShellRule(
                old,
                table(row("/"), immersive, row("/limited"))
            )
        ).toBe(false);
    });
});

const route = (name: string, path: string, parent = "rootRoute") =>
    `// Comment.\nconst ${name} = createRoute({\n    getParentRoute: () => ${parent},\n    path: "${path}",\n    component: lazyRouteComponent(() => import("./routes/x.route")),\n});\n\n`;
const router = (blocks: string[], children: string[]) =>
    `import x from "y";\n\n${blocks.join("")}const routeTree = rootRoute.addChildren([\n${children
        .map((c) => `    ${c},\n`)
        .join("")}]);\n`;

describe("isAdditiveRouteRegistration", () => {
    const old = router([route("aRoute", "/a")], ["aRoute"]);

    it("accepts a new static route and its tree line", () => {
        expect(
            isAdditiveRouteRegistration(
                old,
                router(
                    [route("aRoute", "/a"), route("bRoute", "/b")],
                    ["aRoute", "bRoute"]
                )
            )
        ).toBe(true);
    });

    it.each([
        [
            "a dynamic path",
            router(
                [route("aRoute", "/a"), route("bRoute", "/$b")],
                ["aRoute", "bRoute"]
            ),
        ],
        [
            "a nested route",
            router(
                [route("aRoute", "/a"), route("bRoute", "/b", "aRoute")],
                ["aRoute", "bRoute"]
            ),
        ],
        [
            "a route with no tree line",
            router([route("aRoute", "/a"), route("bRoute", "/b")], ["aRoute"]),
        ],
        ["an edited route", router([route("aRoute", "/changed")], ["aRoute"])],
        [
            "a reused path",
            router(
                [route("aRoute", "/a"), route("bRoute", "/a")],
                ["aRoute", "bRoute"]
            ),
        ],
        [
            "another change beside the new route",
            router(
                [route("aRoute", "/a"), route("bRoute", "/b")],
                ["bRoute", "aRoute"]
            ).replace("y", "z"),
        ],
        ["no change", old],
    ])("refuses %s", (_label, next) => {
        expect(isAdditiveRouteRegistration(old, next)).toBe(false);
    });
});

describe("isStaffOnlyRouteEdit", () => {
    const route = (
        name: string,
        parent: string,
        path: string,
        module: string
    ) =>
        `const ${name} = createRoute({\n    getParentRoute: () => ${parent},\n    path: "${path}",\n    component: lazyRouteComponent(\n        () => import("./routes/${module}.route")\n    ),\n});\n\n`;
    const router = (blocks: string, adminChildren: string) =>
        `import x from "y";\n\n` +
        route("lobbyRoute", "rootRoute", "/", "lobby") +
        route("adminRoute", "rootRoute", "/admin", "admin/admin-layout") +
        route(
            "adminDesignSystemRoute",
            "adminRoute",
            "design-system",
            "design-system"
        ) +
        blocks +
        `const routeTree = rootRoute.addChildren([\n    lobbyRoute,\n    adminRoute.addChildren([\n        adminDesignSystemRoute,\n${adminChildren}    ]),\n]);\n`;
    const old = router(
        route(
            "adminVerdictsRoute",
            "adminRoute",
            "verdicts",
            "admin/admin-verdicts"
        ),
        "        adminVerdictsRoute,\n"
    );

    it("accepts nesting a staff-only page under a new staff-only layout", () => {
        const next = router(
            route(
                "adminVerdictsRoute",
                "adminRoute",
                "verdicts",
                "admin/admin-verdicts-layout"
            ) +
                route(
                    "adminVerdictsIndexRoute",
                    "adminVerdictsRoute",
                    "/",
                    "admin/admin-verdicts"
                ) +
                route(
                    "adminVerdictRoute",
                    "adminVerdictsRoute",
                    "$verdictId",
                    "admin/admin-verdict"
                ),
            "        adminVerdictsRoute.addChildren([\n            adminVerdictsIndexRoute,\n            adminVerdictRoute,\n        ]),\n"
        );
        expect(isStaffOnlyRouteEdit(old, next)).toBe(true);
    });

    const nested = router(
        route(
            "adminVerdictsRoute",
            "adminRoute",
            "verdicts",
            "admin/admin-verdicts-layout"
        ) +
            route(
                "adminVerdictsIndexRoute",
                "adminVerdictsRoute",
                "/",
                "admin/admin-verdicts"
            ) +
            route(
                "adminVerdictRoute",
                "adminVerdictsRoute",
                "$verdictId",
                "admin/admin-verdict"
            ),
        "        adminVerdictsRoute.addChildren([\n            adminVerdictsIndexRoute,\n            adminVerdictRoute,\n        ]),\n"
    );

    it("joins each staff-only route's path down its parent chain", () => {
        expect([...staffOnlyRoutePatterns(nested)].sort()).toEqual([
            "/admin/verdicts",
            "/admin/verdicts/$verdictId",
        ]);
    });

    it("gives no path to a staff-only route whose chain runs through an unread block", () => {
        // The admin layout's block grows a key the pattern does not read: its
        // pages are still staff-only, but their full path cannot be joined.
        const unread = nested.replace(
            'getParentRoute: () => rootRoute,\n    path: "/admin",',
            'getParentRoute: () => rootRoute,\n    beforeLoad: guard,\n    path: "/admin",'
        );
        expect(unread).not.toBe(nested);
        expect(staffOnlyRoutePatterns(unread)).toEqual(new Set());
    });

    describe("a dynamic shell row for a staff-only route", () => {
        const staff = staffOnlyRoutePatterns(nested);
        const shell = table(row("/"), row("/admin/verdicts"));

        it("is additive when it is a staff-only route's path", () => {
            expect(
                isAdditiveShellRule(
                    shell,
                    table(
                        row("/"),
                        row("/admin/verdicts"),
                        row("/admin/verdicts/$verdictId")
                    ),
                    staff
                )
            ).toBe(true);
        });

        it.each([
            ["with no staff-only route behind it", new Set<string>()],
            [
                "for a path that is not a staff-only route's",
                new Set(["/admin/verdicts/$other"]),
            ],
        ])("is refused %s", (_label, patterns) => {
            expect(
                isAdditiveShellRule(
                    shell,
                    table(
                        row("/"),
                        row("/admin/verdicts"),
                        row("/admin/verdicts/$verdictId")
                    ),
                    patterns
                )
            ).toBe(false);
        });

        it("is refused when it overlaps a row already in the table", () => {
            const withSibling = table(
                row("/"),
                row("/admin/verdicts"),
                row("/admin/verdicts/export")
            );
            expect(
                isAdditiveShellRule(
                    withSibling,
                    table(
                        row("/"),
                        row("/admin/verdicts"),
                        row("/admin/verdicts/$verdictId"),
                        row("/admin/verdicts/export")
                    ),
                    staff
                )
            ).toBe(false);
        });
    });

    it("accepts removing a staff-only route", () => {
        expect(isStaffOnlyRouteEdit(old, router("", ""))).toBe(true);
    });

    it.each([
        [
            "an edit to the walked design-system row",
            old.replace('path: "design-system"', 'path: "design"'),
        ],
        [
            "an edit to a product route beside a staff-only one",
            old
                .replace('path: "/"', 'path: "/home"')
                .replace('path: "verdicts"', 'path: "verdict"'),
        ],
        [
            "a staff-only path whose page is a walked module",
            router(
                route("adminVerdictsRoute", "adminRoute", "verdicts", "lobby"),
                "        adminVerdictsRoute,\n"
            ),
        ],
        [
            "a route moved out from under the admin layout",
            router(
                route(
                    "adminVerdictsRoute",
                    "rootRoute",
                    "/verdicts",
                    "admin/admin-verdicts"
                ),
                "        adminVerdictsRoute,\n"
            ),
        ],
        ["a change outside the routes", `${old}// z\n`],
        ["no change", old],
    ])("refuses %s", (_label, next) => {
        expect(isStaffOnlyRouteEdit(old, next)).toBe(false);
    });
});
