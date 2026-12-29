import { describe, it, expect } from "vitest";
import {
    ASSERTION_DEBT,
    assertLabelsBySurface,
    assertionTableProblems,
    locatorProblem,
    type AssertingSurface,
    type NamedAssertion,
} from "../ui-gate/assertions.ts";
import { evaluateRun, zeroReadings } from "../ui-gate/receipt.ts";
import { SURFACES } from "../ui-gate/surfaces.ts";

/**
 * NAMED ASSERTIONS AND THEIR OFFLINE GUARD (ADR 0132 §3, issue #3649).
 *
 * Two things are proven here, both without a browser:
 *
 *   1. the SURFACE TABLE keeps its side of the contract — every surface either
 *      declares at least one promise or carries a debt row with the issue that
 *      gives it one, and every locator is a role+name or a `data-*` seam;
 *   2. the EVALUATION treats a failed or unevaluated promise as a red, which
 *      is the half a green receipt would otherwise hide.
 */

const VIEWPORTS = ["1440x900x2", "390x844x3"];

function surface(
    id: string,
    asserts?: readonly NamedAssertion[]
): AssertingSurface {
    return { id, asserts };
}

/** One surface's promises as `<check> <locator>`, the form the per-surface
 *  entry-point lists below are written in. */
function promised(id: string): string[] {
    return (SURFACES.find((s) => s.id === id)?.asserts ?? []).map(
        (a) =>
            `${a.check} ${
                "selector" in a.locator
                    ? a.locator.selector
                    : `role=${a.locator.role} name=${a.locator.name}`
            }`
    );
}

/** Asserts every entry point in `owed` is a declared promise of its surface. */
function expectPromised(owed: Record<string, readonly string[]>): void {
    for (const [id, entryPoints] of Object.entries(owed)) {
        for (const entryPoint of entryPoints) {
            expect(promised(id), `${id}: ${entryPoint}`).toContain(entryPoint);
        }
    }
}

const OK_ASSERT: NamedAssertion = {
    label: "primary action",
    locator: { selector: "[data-lobby-primary]" },
    check: "visible",
};

describe("check:ui surface table — Named Assertions", () => {
    it("every surface declares an assertion or carries a debt row with its issue", () => {
        expect(assertionTableProblems(SURFACES)).toEqual([]);
    });

    it("the debt list only names surfaces that exist and still declare nothing", () => {
        // One assertion over the whole list, not one per entry: an empty
        // debt list is the goal state, and a loop over it asserts nothing
        // (issue #4492, `requireAssertions`).
        const ids = new Set(SURFACES.map((s) => s.id));
        const stale = ASSERTION_DEBT.filter((entry) => {
            const declared = SURFACES.find((s) => s.id === entry.surface);
            return (
                !ids.has(entry.surface) ||
                (declared?.asserts ?? []).length > 0 ||
                !(entry.issue > 0)
            );
        }).map((entry) => entry.surface);
        expect(stale).toEqual([]);
    });

    it("the auth and lobby surfaces declare theirs", () => {
        for (const id of [
            "auth-sign-in",
            "auth-forgot-password",
            "lobby",
            "match-setup",
        ]) {
            const declared = SURFACES.find((s) => s.id === id);
            expect(declared, id).toBeDefined();
            expect((declared?.asserts ?? []).length, id).toBeGreaterThan(0);
            expect(ASSERTION_DEBT.some((d) => d.surface === id)).toBe(false);
        }
    });

    /**
     * The coverage hole of `docs/findings/2726-ui-gate-lobby-walk-asserts-almost-nothing.md`,
     * closed and kept closed: the lobby walk asserts a `<main>` region, so
     * every entry point its runbook names has to be a declared promise or the
     * surface can lose it and still measure green.
     */
    it("the lobby promises every entry point its runbook names", () => {
        const lobby = SURFACES.find((s) => s.id === "lobby");
        const locators = (lobby?.asserts ?? []).map((a) =>
            "selector" in a.locator
                ? a.locator.selector
                : `role=${a.locator.role} name=${a.locator.name}`
        );
        for (const entryPoint of [
            '[data-home-play="constructed"]',
            '[data-home-play="limited"]',
            '[data-home-section="tables"]',
            "role=radiogroup name=Format",
            "role=searchbox name=Search decks or cards",
            "role=button name=+ New Deck",
            "[data-home-deck]",
            "[data-profile-entry]",
        ]) {
            expect(locators, entryPoint).toContain(entryPoint);
        }
    });

    /**
     * Issue #3651's half of the same contract: the game, debug and admin
     * surfaces, each held to the entry points its runbook names
     * (`docs/guides/ui-runbooks.md`) — the controller's primary action, the
     * debug sheet's toggle and scenario list, the Bot trace's Judge action,
     * the yield rows and their remove action, the admin pages' primary
     * controls — plus the zone pile whose CTA carries `contrast`
     * (`docs/findings/2900-zone-cta-not-in-check-ui-dom.md`).
     */
    it("the game and design-system surfaces promise their entry points", () => {
        const owed: Record<string, readonly string[]> = {
            "game-board": [
                'reachable [data-controller-primary="action"]',
                "reachable role=button name=Pass Turn",
            ],
            "game-stress": [
                'reachable [data-controller-primary="action"]',
                "reachable role=button name=Pass Turn",
            ],
            "game-card-preview": [
                "visible [data-card-preview-anchored]",
                "visible [data-engine-view-tree]",
            ],
            "game-zone-pile": [
                "reachable role=button name=Flashback",
                "contrast role=button name=Flashback",
            ],
            "game-manage-yields": [
                "visible [data-manage-yields-row]",
                "reachable [data-manage-yields-remove]",
            ],
            "design-system": [
                "visible role=heading name=Design system census",
                "reachable role=button name=Open live demo",
            ],
            "design-system-dialog": [
                "visible role=dialog name=GameDialog",
                "reachable role=button name=Done",
            ],
        };
        expectPromised(owed);
    });

    /**
     * Issue #3650's half: the deck, Limited and draft surfaces, each held to
     * the entry points its runbook names (`docs/guides/ui-runbooks.md`
     * § Lobby, deck builder and the Limited list, § Reach the Limited
     * antechamber / deck builder / Draft Room).
     *
     * Three of these lists encode a decision worth stating, because each is a
     * place where the obvious locator would have been WRONG:
     *
     *  - the two deck builders promise `role=textbox name="Deck name"` and a
     *    `Done` plate, which is what BOTH of their mutually exclusive bottom
     *    bars render (`SaveDeckBar` off a phone, `DeckBottomBar` in portrait);
     *  - `deck-detail` promises its primary plate by seam and `visible`, since
     *    the control reads "Play" or "Selected" — and is disabled in the
     *    second state — depending on what an earlier surface selected;
     *  - the draft surfaces promise the pack TILE rather than
     *    `[data-editing-action="Pick"]`, which issue #2861 left on the phone
     *    viewports only, and address the bar's `uppercase` controls by seam.
     */
    it("the deck, Limited and draft surfaces promise their entry points", () => {
        expectPromised({
            "deck-builder": [
                "reachable role=textbox name=Deck name",
                "reachable role=button name=Save",
                "reachable role=combobox name=Quick add",
                "reachable role=button name=Card search",
                "visible role=radiogroup name=Show the deck as",
                "contrast role=button name=Save",
            ],
            "deck-detail": [
                "reachable role=button name=Back",
                "visible [data-deck-detail-play]",
                "contrast role=button name=Back",
            ],
            "limited-list": [
                "visible role=radiogroup name=Filter by status",
                "reachable role=button name=Choose format, seats, timers…",
                "visible [data-limited-event-label]",
                "reachable role=button name=View",
                "contrast role=button name=View",
            ],
            "limited-your-events": [
                "visible [data-limited-event-label]",
                "reachable role=button name=View",
            ],
            "limited-antechamber": [
                "reachable role=button name=Back to Limited Events",
                'visible [data-slot="event-table"]',
                "reachable role=button name=Event actions",
                'reachable [data-hero-cta="start"]',
                'contrast [data-hero-cta="start"]',
            ],
            "limited-build": [
                'visible [data-deck-pane="maindeck"]',
                'visible [data-deck-pane="sideboard"]',
                "visible [data-card-tile]",
                "reachable role=textbox name=Deck name",
                "reachable role=button name=Done",
                "contrast role=button name=Done",
            ],
            "limited-build-split": [
                "visible [data-card-tile]",
                "reachable role=textbox name=Deck name",
                "reachable role=button name=Done",
                "contrast role=button name=Done",
            ],
            "draft-pick": [
                "visible [data-slot=draft-room-bar]",
                "reachable [data-draft-pick-tile]",
                "reachable [data-draft-table-entry]",
                "reachable [data-draft-pool-toggle]",
                "reachable role=button name=More",
                "contrast [data-slot=pack-counter]",
            ],
            "draft-pool-stop": [
                "visible [data-slot=draft-room-bar]",
                "visible [data-slot=draft-pool]",
                "visible [data-slot=draft-pool] [data-card-tile]",
                "reachable [data-draft-table-entry]",
                "reachable [data-draft-pool-toggle]",
                "contrast [data-slot=draft-pool]",
            ],
            // The one surface whose measured state is viewport-split by
            // design (issue #2861), so its bar controls are promised
            // `visible`: this walk ends with the desktop pool menu OPEN, and
            // an open menu can take the pointer for what is behind it.
            "draft-pool-peek": [
                "visible [data-slot=draft-room-bar]",
                "visible [data-slot=draft-pool]",
                "visible [data-slot=draft-pool] [data-card-tile]",
                "visible [data-draft-table-entry]",
                "visible [data-draft-pool-toggle]",
                "contrast [data-slot=draft-pool]",
            ],
        });
    });

    /**
     * `/settings` is held to the entry points its runbook names
     * (`docs/guides/ui-runbooks.md` § /settings); the `/admin` pages are
     * staff-only tooling, out of the lane's scope. It is promised by its
     * RADIOGROUPS rather than options, because an option's accessible name is
     * its label AND its description line. The sections are the shared
     * `RadioGroup` (`role="radiogroup"`): a `group` locator matches nothing
     * there (issue #12667).
     */
    it("/settings promises its entry points", () => {
        expectPromised({
            settings: [
                "visible role=heading name=Settings",
                "visible role=radiogroup name=Density",
                "visible role=radiogroup name=Card preview default",
                "reachable role=button name=Reset to defaults",
            ],
        });
    });

    /**
     * Issue #4422's half: the Limited overlays the coverage census
     * (issue #3420) recorded as measured at no viewport. Each row ends with
     * its layer OPEN, so each promises the layer by its own name — never
     * only the page behind it, which the list and antechamber rows already
     * measure — plus the plate that leaves it without acting.
     */
    it("the Limited setup route promises its rail, showcase and Create (issue #5387)", () => {
        expectPromised({
            "limited-create-event": [
                "visible role=heading name=New Limited Event",
                "visible role=navigation name=Setup steps",
                "visible [data-pack-source-hero]",
                "reachable role=button name=Next Pack Source",
                "visible role=group name=Pack Source",
                "reachable role=button name=Create Event",
            ],
        });
    });

    it("the Limited overlays promise the layer they open", () => {
        expectPromised({
            "limited-table-ring": [
                "visible [data-slot=table-ring]:visible",
                'visible [data-slot=table-ring] [data-is-viewer="true"]:visible',
            ],
            "limited-leave-seat-confirm": [
                "visible role=dialog name=Leave this Seat?",
                "reachable role=button name=Cancel",
            ],
            "draft-pool-move-sheet": ["visible [data-action-sheet]"],
        });
    });

    /**
     * Issue #4419's half: the seventeen board-dialog specimens on
     * `/admin/design-system` § 16, plus the pregame gate. Each promises the
     * LAYER it exists to measure and the dialog's own action
     * (`docs/guides/ui-runbooks.md` § Board dialog specimens).
     *
     * Three shapes, each a decision the obvious locator would have got wrong:
     *
     *  - the `0/N` confirm plates are promised `visible`, not `reachable`:
     *    they are DISABLED until the chooser has picked, which is the state
     *    the specimen mounts in and the state worth photographing;
     *  - the Card Menu has no `role=dialog` in either form, so it is
     *    addressed by the `data-slot` / `data-action-sheet` seams it
     *    declares;
     *  - the mana pickers and the graveyard picker promise `contrast` over
     *    the layer instead of a control: their rows are pip images
     *    (`<img alt="R">`) or card tiles named after a fixture's card, and
     *    `manual-verb`'s `Confirm` plate shares its exact accessible name
     *    with the census page's own Panel specimen.
     */
    it("the board-dialog specimens and the pregame gate promise their entry points", () => {
        expectPromised({
            "dlg-activatable-ability": [
                "visible [data-card-choice]",
                'reachable [data-menu-row="a3"]',
            ],
            "dlg-attack-all": [
                "visible role=dialog name=Attack with all",
                "reachable role=button name=Attack",
            ],
            "dlg-cast-alt-hand-cost": [
                "visible role=dialog name=Alternative cost",
                "visible role=button name=Discard",
            ],
            "dlg-cast-exile-cost": [
                "visible role=dialog name=Flashback cost",
                "visible role=button name=Exile",
            ],
            "dlg-controller-phases": [
                "visible role=dialog name=Turn phases",
                "reachable role=button name=Close phase list",
            ],
            "dlg-controller-phase-sheet": [
                "visible [data-phase-sheet]",
                "reachable role=button name=Close phase list",
            ],
            "dlg-convoke": [
                "visible role=dialog name=Convoke",
                "reachable role=button name=Tap creatures",
            ],
            "dlg-discard-cost": [
                "visible role=dialog name=Discard a card",
                "visible role=button name=Discard",
            ],
            "dlg-exile-cost": [
                "visible role=dialog name=Exile from a graveyard",
                "visible role=button name=Exile",
            ],
            "dlg-game-over": [
                "visible role=dialog name=Game Over",
                "reachable role=button name=Continue to Sideboarding",
            ],
            "dlg-graveyard-target": [
                "visible role=dialog name=Lightning Bolt",
                "contrast role=dialog name=Lightning Bolt",
            ],
            "dlg-hand-card-actions": [
                "visible [data-action-sheet]",
                "reachable role=button name=Cast Lightning Bolt",
            ],
            "dlg-mana-choice": [
                'visible [data-slot="card-menu-content"]',
                "reachable role=menuitem name=Blue, 1 damage to you",
            ],
            "dlg-mana-loss": [
                "visible role=dialog name=Unspent mana",
                "reachable role=button name=Pass and lose mana",
            ],
            "dlg-mana-spend": [
                "visible role=dialog name=Choose mana to spend",
                "contrast role=dialog name=Choose mana to spend",
            ],
            "dlg-restricted-x-split": [
                "visible role=dialog name=Apply the cost reduction",
                "contrast role=dialog name=Apply the cost reduction",
            ],
            "dlg-assist-player": [
                "visible role=dialog name=Assist Magma Hellion",
                "reachable role=button name=Confirm",
            ],
            "dlg-manual-game-over": [
                "visible role=dialog name=Game Over",
                "reachable role=button name=Back to Lobby",
            ],
            "dlg-manual-verb": [
                "visible role=dialog name=Draw how many?",
                "contrast role=dialog name=Draw how many?",
            ],
            "dlg-pause-menu": [
                "visible role=dialog name=Game Menu",
                "reachable role=button name=Report a bug",
            ],
            "dlg-playbook-notice": [
                "visible role=dialog name=Help teach the Bot",
                "reachable role=button name=Keep my decisions",
            ],
            "dlg-pile-division": [
                "visible role=dialog name=Divide into Two Piles",
                "visible role=button name=Done",
            ],
            "dlg-seat-counters": [
                "visible [data-seat-counters-sheet]",
                "reachable role=button name=Lose 1 life",
            ],
            "dlg-sideboarding": [
                "visible role=dialog name=Sideboarding",
                "reachable [data-ready-state]",
            ],
            "game-pregame": [
                "visible role=dialog name=Play or draw?",
                "reachable role=button name=Play first",
                "contrast role=button name=Play first",
                "reachable role=button name=Draw first",
            ],
        });
    });

    /**
     * Issue #4423: the cross-cutting overlays on `/admin/design-system`
     * § 17. The disclaimer has no action but reading it, so it promises its
     * text is legible (`contrast` over the dialog); the bug-report `Submit`
     * is disabled until a description is typed, so it is promised `visible`
     * — the § 16 call for the `0/N` plates.
     */
    it("the cross-cutting overlay specimens promise their entry points", () => {
        expectPromised({
            "dlg-disclaimer": [
                "visible role=dialog name=Legal & Disclaimer",
                "contrast role=dialog name=Legal & Disclaimer",
            ],
            "dlg-bug-report": [
                "visible role=dialog name=Report a bug",
                "visible role=button name=Submit",
            ],
            "dlg-inspect-overlay": [
                "visible role=dialog name=Lightning Bolt",
                "reachable role=button name=Pick",
            ],
            "dlg-scenario-active-game": [
                "visible role=dialog name=Concede active game?",
                "reachable role=button name=Concede & Start",
            ],
            "dlg-limited-start-unseated": [
                "visible role=dialog name=Start without playing?",
                "reachable role=button name=Start without playing",
            ],
        });
    });

    /**
     * Issue #4420's half: the cast pickers on `/admin/design-system` § 18. One
     * Card Menu row stands for the mode, alternative-cost, additional-cost and
     * Phyrexian pickers (issue #11653), which only hand it their rows;
     * `multi-mode` skips its `Confirm` plate for the same reason
     * `dlg-manual-verb` does — the census page has buttons of that name;
     * `cast-cost`'s `Cast` plate is DISABLED at rest (X opens empty), so it
     * is promised `visible`, like § 16's `0/N` plates.
     */
    it("the cast-picker specimens promise their entry points", () => {
        expectPromised({
            "pick-card-choice": [
                "visible [data-card-choice]",
                "contrast [data-card-choice]",
            ],
            "pick-card-preview-yield": [
                'visible [data-slot="dialog-content"]',
                'reachable [data-testid="card-preview-menu-preview"]',
            ],
            "pick-cast-cost": [
                "visible role=dialog name=Cast cost specimen",
                "visible role=button name=Cast",
            ],
            "pick-multi-mode": [
                "visible role=dialog name=Cryptic Command",
                "contrast role=dialog name=Cryptic Command",
            ],
        });
    });

    /**
     * Issue #4421's half: the lobby, deck and banlist LAYERS, each walked open
     * over a page the lane already measures (`docs/guides/ui-runbooks.md`
     * § Lobby, deck and banlist layers). Two shapes worth a second look:
     *
     *  - the three delete confirms promise their `Cancel`, never the
     *    destructive `Delete` plate — that name also belongs to the opener
     *    behind the scrim, so `.first()` could answer with either;
     *  - the two viewport-SPLIT rows (`deck-builder-filters`,
     *    `limited-build-basics`) promise a control INSIDE the panel, the same
     *    node whether it sits in a bottom sheet, a popover or inline.
     */
    it("the lobby, deck and banlist layers promise their entry points", () => {
        const confirm = [
            'visible role=dialog name=Delete "ui-gate deck"?',
            "reachable role=button name=Cancel",
        ];
        expectPromised({
            "match-setup-join-by-code": [
                "visible role=dialog name=Join by code",
                "reachable role=textbox name=Join code",
                "reachable role=button name=Cancel",
            ],
            "deck-builder-resume": [
                "visible role=dialog name=Continue your unsaved deck?",
                "reachable role=button name=Start over",
                "reachable role=button name=Continue",
            ],
            "deck-builder-card": [
                "reachable role=button name=Change printing",
                "visible role=button name=Use as deck art",
            ],
            "deck-builder-banlist": [
                "visible role=dialog name=Official banlist",
                "reachable [data-game-dialog-close]",
            ],
            "deck-builder-printing-picker": [
                "visible role=dialog name=Lightning Bolt",
                "reachable role=searchbox name=Filter by set",
                "reachable [data-game-dialog-close]",
            ],
            "deck-builder-filters": [
                "reachable role=button name=Colourless",
                "reachable role=button name=Red",
            ],
            "limited-build-basics": [
                "reachable role=button name=Add one Island",
            ],
            "limited-build-columns": [
                "reachable role=textbox name=New Maindeck column name",
            ],
            "limited-build-stats": [
                "visible role=dialog name=Deck Statistics",
                "visible role=heading name=Mana Curve",
                "reachable [data-game-dialog-close]",
            ],
            "deck-builder-delete-confirm": confirm,
            "deck-detail-delete-confirm": confirm,
            "game-concede-confirm": [
                "visible role=dialog name=Concede match?",
                "reachable role=button name=Cancel",
            ],
        });
    });

    /** The debt list is empty, and every surface carries its own promises —
     *  the end state ADR 0132 §3 describes. A new surface declares them in the
     *  change that adds it rather than re-opening this list. */
    it("leaves no surface without assertions", () => {
        expect(ASSERTION_DEBT).toEqual([]);
        for (const surface of SURFACES) {
            expect((surface.asserts ?? []).length, surface.id).toBeGreaterThan(
                0
            );
        }
    });

    it("refuses a surface that declares nothing and is not in the debt list", () => {
        const problems = assertionTableProblems([surface("lobby")], []);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("lobby declares no assertion");
    });

    it("refuses a debt row that has gone stale, or names no surface", () => {
        expect(
            assertionTableProblems(
                [surface("lobby", [OK_ASSERT])],
                [{ surface: "lobby", issue: 3650 }]
            ).join("\n")
        ).toContain("delete the row");
        expect(
            assertionTableProblems(
                [surface("lobby", [OK_ASSERT])],
                [{ surface: "ghost", issue: 3650 }]
            ).join("\n")
        ).toContain("which is not a surface");
        expect(
            assertionTableProblems(
                [surface("lobby")],
                [{ surface: "lobby", issue: 0 }]
            ).join("\n")
        ).toContain("no open issue");
    });

    it("refuses a duplicate label, an unprintable one, and a nameless role", () => {
        expect(
            assertionTableProblems(
                [surface("lobby", [OK_ASSERT, OK_ASSERT])],
                []
            ).join("\n")
        ).toContain("two assertions are labelled");
        expect(
            assertionTableProblems(
                [surface("lobby", [{ ...OK_ASSERT, label: "  " }])],
                []
            ).join("\n")
        ).toContain("not a printable label");
        expect(
            assertionTableProblems(
                [
                    surface("lobby", [
                        {
                            label: "nameless",
                            locator: { role: "button", name: "" },
                            check: "reachable",
                        },
                    ]),
                ],
                []
            ).join("\n")
        ).toContain("carries no accessible name");
    });
});

describe("check:ui assertion locators", () => {
    it("takes a role+name and a data-* seam, including a qualified one", () => {
        expect(locatorProblem({ role: "button", name: "Sign In" })).toBeNull();
        expect(locatorProblem({ selector: "[data-lobby-primary]" })).toBeNull();
        expect(
            locatorProblem({ selector: '[data-mode-tile="solo"]' })
        ).toBeNull();
        expect(
            locatorProblem({
                selector: "[data-deck-tile] [data-deck-select]:not([disabled])",
            })
        ).toBeNull();
    });

    /** The locator the lobby walk used to assert, and the class of locator
     *  that keeps passing while the screen loses its content. */
    it("refuses a bare CSS locator, an alternative, and a tag-qualified seam", () => {
        expect(locatorProblem({ selector: "main, [role=main]" })).toContain(
            "names alternatives"
        );
        expect(locatorProblem({ selector: "main" })).toContain(
            "bare CSS locator"
        );
        expect(locatorProblem({ selector: ".panel .btn-primary" })).toContain(
            "bare CSS locator"
        );
        expect(locatorProblem({ selector: "button[data-foo]" })).toContain(
            "bare CSS locator"
        );
        expect(locatorProblem({ selector: "  " })).toContain("empty");
    });

    it("reads the labels off the table in declaration order", () => {
        expect(
            assertLabelsBySurface([
                surface("lobby", [
                    { ...OK_ASSERT, label: "first" },
                    { ...OK_ASSERT, label: "second" },
                ]),
                surface("deck-builder"),
            ])
        ).toEqual({ lobby: ["first", "second"], "deck-builder": [] });
    });
});

/** The evaluation half: what a broken or unevaluated promise does to a run. */
describe("check:ui evaluation — assertion lines", () => {
    function run(asserts: { label: string; ok: boolean; detail: string }[]) {
        return evaluateRun({
            knownSurfaceIds: ["lobby"],
            definedSurfaceIds: ["lobby"],
            viewportIds: VIEWPORTS,
            unwalked: [],
            assertsBySurface: { lobby: ["mode tile: Solo game"] },
            walks: [
                {
                    surface: "lobby",
                    status: "measured",
                    measurements: VIEWPORTS.map((viewport) => ({
                        viewport,
                        readings: zeroReadings(),
                        asserts,
                    })),
                },
            ],
        });
    }

    it("prints one PASS line per promise per viewport, and stays green", () => {
        const ev = run([
            { label: "mode tile: Solo game", ok: true, detail: "" },
        ]);
        expect(ev.failures).toEqual([]);
        expect(ev.assertRows).toEqual(
            VIEWPORTS.map((viewport) => ({
                surface: "lobby",
                viewport,
                label: "mode tile: Solo game",
                verdict: "PASS",
            }))
        );
        expect(ev.measuredSurfaces).toBe(1);
    });

    it("reds the run on a failed promise, with the reason kept out of the verdict line", () => {
        const ev = run([
            {
                label: "mode tile: Solo game",
                ok: false,
                detail: 'reachable `[data-mode-tile="solo"]` — no element matches it',
            },
        ]);
        expect(ev.assertRows.every((r) => r.verdict === "FAIL")).toBe(true);
        expect(ev.failures).toHaveLength(VIEWPORTS.length);
        expect(ev.failures[0]).toContain('assertion "mode tile: Solo game"');
        // The floors held, so the cell's own row is still PASS — the promise
        // is the half that failed, and it is the half that reds the run.
        expect(ev.rows.every((r) => r.verdict === "PASS")).toBe(true);
        expect(ev.measuredSurfaces).toBe(0);
        expect(ev.assertFailures[0].detail).toContain("no element matches it");
    });

    it("counts a promise the walk never evaluated as a FAIL", () => {
        const ev = run([]);
        expect(ev.assertRows.every((r) => r.verdict === "FAIL")).toBe(true);
        expect(ev.failures[0]).toContain("reported no result");
    });
});

/**
 * A `reachable` check clicks with `trial: true`, and Playwright's click waits
 * on the page's main thread. The census page runs software WebGL, so under
 * the parallel walk a tablet cell's frame took 2.7 s and a trial click 5.1 s
 * (issue #13986): the 5 s "is it there" budget red a button that was visible,
 * enabled and unobstructed. The element is already proven visible when the
 * click runs, so the click gets its own, longer budget.
 */
describe("reachable check click budget (issue #13986)", () => {
    it("gives the trial click a longer budget than the visibility wait", async () => {
        const { evaluateAssertions } = await import("../ui-gate/assertions.ts");
        const clickTimeouts: number[] = [];
        const element = {
            waitFor: async () => undefined,
            count: async () => 1,
            click: async (opts: { timeout: number }) => {
                clickTimeouts.push(opts.timeout);
            },
            boundingBox: async () => ({ x: 10, y: 10, width: 20, height: 20 }),
            first() {
                return element;
            },
        };
        const page = { getByRole: () => element };
        const results = await evaluateAssertions(
            page as never,
            [
                {
                    label: "opener",
                    locator: { role: "button", name: "Open live demo" },
                    check: "reachable",
                },
            ],
            {
                viewport: { width: 1180, height: 820 },
                ensureAxe: async () => undefined,
                timeoutMs: 5_000,
            }
        );
        expect(results.map((r) => r.ok)).toEqual([true]);
        expect(clickTimeouts).toHaveLength(1);
        expect(clickTimeouts[0]).toBeGreaterThanOrEqual(15_000);
    });
});
