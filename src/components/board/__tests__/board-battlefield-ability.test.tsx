// Activated-ability dispatch parity (PRD #249, issue #278). The spatial board's
// battlefield card (`BoardBattlefieldCard`, wired by `BoardBattlefield`)
// gains the same activated-ability affordance the classic board
// (`PlayerBattlefield` → `BattlefieldCard`, since deleted) already had: a
// right-click context menu / touch action-sheet listing the permanent's activatable abilities, both
// driven by the shared `useBattlefieldInteraction` hook (`getActivatable` +
// `handleActivateAbility`) and the shared `CardChoiceMenu`.
//
// These tests render each board's battlefield against identical mocked mutations
// + game context and compare the dispatched `activateAbility` / `tapUntap` args
// for:
//  (a) a plain stack ability                    → activateAbility(abilityId)
//  (b) an X ability (601.2b prompt)             → activateAbility(chosenX)
//  (c) a dual mana+stack card's mana entry      → tapUntap (mana ability)
//  (d) keep-priority via Ctrl/Cmd               → activateAbility(keepPriority)
// plus the CR 113.3c gating: an "any player may activate" ability is offered on
// an OPPONENT's permanent only while the viewer holds priority.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, within } from "@testing-library/react";
import type { CardInstance, Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";

// --- Mutation capture ---
type MutArgs = Record<string, unknown>;
type MutFn = (args?: MutArgs) => Promise<void>;
const tapUntap = vi.fn<MutFn>(() => Promise.resolve());
const activateAbility = vi.fn<MutFn>(() => Promise.resolve());
const noop = vi.fn<MutFn>(() => Promise.resolve());

const MUTATIONS: Record<string, ReturnType<typeof vi.fn>> = {
    tapUntap,
    activateAbility,
};

vi.mock("convex/react", () => ({
    useMutation: (ref: { _name: string }) => MUTATIONS[ref._name] ?? noop,
    useQuery: () => undefined,
}));

vi.mock("@convex/_generated/api", () => {
    const names = [
        "tapUntap",
        "tapForPayment",
        "untapForPayment",
        "tapForActivationPayment",
        "untapForActivationPayment",
        "tapArtifactForImprovise",
        "untapArtifactForImprovise",
        "tapForAttackTax",
        "untapForAttackTax",
        "toggleAttacker",
        "selectBlocker",
        "assignBlockerTarget",
        "selectTarget",
        "selectAdditionalCost",
        "selectActivationCost",
        "selectSacrifice",
        "activateAbility",
        "activateManaAbility",
    ];
    const game: Record<string, { _name: string }> = {};
    for (const n of names) game[n] = { _name: n };
    return { api: { game } };
});

// Card registry. STACK_DEF: a plain {T}: stack ability. X_DEF: an X-cost stack
// ability. DUAL_DEF: a mana ability ({T}: add C) AND a {3}: untap stack ability
// (Basalt Monolith shape). ANY_DEF: an "any player may activate" stack ability.
const STACK_DEF = {
    id: "stack-def",
    name: "Prodigal Sorcerer",
    activatedAbilities: [
        {
            id: "tim-ping",
            useStack: true,
            oracleText: "{T}: Prodigal Sorcerer deals 1 damage to any target.",
            cost: { tap: true },
        },
    ],
};
const SAC_DEF = {
    id: "sac-def",
    name: "Seal of Fire",
    activatedAbilities: [
        {
            id: "seal-sac",
            useStack: true,
            oracleText: "Sacrifice this enchantment: It deals 2 damage.",
            cost: { sacrifice: true },
        },
    ],
};
const X_DEF = {
    id: "x-def",
    name: "Rocket Launcher",
    activatedAbilities: [
        {
            id: "rl-x",
            useStack: true,
            oracleText: "{X}: deal X damage.",
            cost: { mana: { X: "X" } },
        },
    ],
};
const DUAL_DEF = {
    id: "dual-def",
    name: "Basalt Monolith",
    activatedAbilities: [
        {
            id: "bm-mana",
            useStack: false,
            manaProduced: { C: 3 },
            oracleText: "{T}: Add {C}{C}{C}.",
            cost: { tap: true },
        },
        {
            id: "bm-untap",
            useStack: true,
            oracleText: "{3}: Untap Basalt Monolith.",
            cost: { mana: { generic: 3 } },
        },
    ],
};
const ANY_DEF = {
    id: "any-def",
    name: "Ifh-Bíff Efreet",
    activatedAbilities: [
        {
            id: "ifh-fog",
            useStack: true,
            activatableByAnyPlayer: true,
            oracleText: "{G}: prevent combat damage.",
            cost: { mana: { G: 1 } },
        },
    ],
};
// MANA_COST_DEF: a mana ability whose cost includes MANA (Chromatic Star
// "{1}, {T}, Sacrifice: Add one mana of any color"). It must surface as an
// explicit menu entry — never a silent left-click tap — so the player pays the
// {1} (issue: the ability used to bypass the menu and open the picker directly).
const MANA_COST_DEF = {
    id: "mana-cost-def",
    name: "Chromatic Star",
    activatedAbilities: [
        {
            id: "cs-mana",
            useStack: false,
            oracleText:
                "{1}, {T}, Sacrifice this artifact: Add one mana of any color.",
            cost: { mana: { X: 1 }, tap: true, sacrifice: true },
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
};
// EQUIP_DEF: an Equipment (Lion Sash shape) that, once ATTACHED to a creature,
// still exposes its own activated abilities — reconfigure (unattach) and an
// exile-from-graveyard ability. Regression: an attached permanent used to fold
// into a non-interactive art peek-stack, so neither ability was reachable.
const EQUIP_DEF = {
    id: "equip-def",
    name: "Lion Sash",
    activatedAbilities: [
        {
            id: "ls-reconfigure",
            useStack: true,
            oracleText: "Reconfigure {2}.",
            cost: { mana: { generic: 2 } },
        },
        {
            id: "ls-exile",
            useStack: true,
            oracleText:
                "{W}, Exile a card from a graveyard: Put a +1/+1 counter.",
            cost: { mana: { W: 1 } },
        },
    ],
};
// AURA_DEF: FEM Merseine's shape — an Aura whose activated ability may only be
// activated by the controller of the ENCHANTED CREATURE (CR 602.1), not by the
// Aura's own controller.
const AURA_DEF = {
    id: "aura-def",
    name: "Merseine",
    activatedAbilities: [
        {
            id: "merseine-remove-net",
            useStack: true,
            activatableByEnchantedController: true,
            oracleText:
                "Pay enchanted creature's mana cost: Remove a net counter from this Aura.",
            cost: { removeCounter: { type: "net", count: 1 } },
            canActivate: (source: { attachedTo?: string }) =>
                source.attachedTo !== undefined,
        },
    ],
};
// MULTI_MODE_DEF (issue #2264, ADR 0094): a modal activated ability whose mode
// list declares "choose two, repeats allowed" — the activation must wait for
// the multi-select picker's Confirm and announce both instances.
const MULTI_MODE_DEF = {
    id: "multi-mode-def",
    name: "Modal Relic",
    activatedAbilities: [
        {
            id: "relic-modes",
            useStack: true,
            oracleText:
                "{T}: Choose two. You may choose the same mode more than once.",
            cost: { tap: true },
            modes: [
                {
                    id: "draw",
                    label: "Draw a card",
                    oracleText: "Draw a card.",
                },
                {
                    id: "gain",
                    label: "Gain 2 life",
                    oracleText: "Gain 2 life.",
                },
            ],
            modeSelection: { min: 2, max: 2, repeats: true },
        },
    ],
};
// MODAL_X_DEF (issue #3688): Atalya's shape — a MODAL ability whose
// activation cost carries a player-chosen `{X}` (CR 700.2a + CR 107.3a): the
// mode is picked first, then X, and both ride on one activateAbility call.
const MODAL_X_DEF = {
    id: "modal-x-def",
    name: "Modal X Healer",
    activatedAbilities: [
        {
            id: "healer-x",
            useStack: true,
            oracleText: "{X}, {T}: Choose one — Prevent X / Gain X life.",
            cost: { mana: { X: "X", xSpendColors: ["W"] }, tap: true },
            modes: [
                {
                    id: "prevent",
                    label: "Prevent the next X damage",
                    oracleText: "Prevent the next X damage.",
                },
                {
                    id: "gain-life",
                    label: "You gain X life",
                    oracleText: "You gain X life.",
                },
            ],
        },
    ],
};
const DEFS: Record<string, unknown> = {
    "modal-x-def": MODAL_X_DEF,
    "multi-mode-def": MULTI_MODE_DEF,
    "aura-def": AURA_DEF,
    "stack-def": STACK_DEF,
    "x-def": X_DEF,
    "sac-def": SAC_DEF,
    "dual-def": DUAL_DEF,
    "any-def": ANY_DEF,
    "mana-cost-def": MANA_COST_DEF,
    "equip-def": EQUIP_DEF,
};
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) =>
        mockInstanceManaCost(c, (id: string) => DEFS[id] ?? { id, name: id }),
    getDefinition: (id: string) => DEFS[id] ?? { id, name: id },
    tryGetDefinition: (id: string) => DEFS[id] ?? { id, name: id },
}));

vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
    }),
}));

// Inert visuals.
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));
vi.mock("../card-tilt-3d", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../spatial-zone", () => ({
    default: ({
        items,
    }: {
        items: { key: string; node: React.ReactNode }[];
    }) => (
        <div data-testid="spatial-zone">
            {items.map((it) => (
                <div key={it.key}>{it.node}</div>
            ))}
        </div>
    ),
}));

// The X cost dialog (CR 601.2b) — replaces the old native prompt for an X
// activated ability. Mirror it with a portal button that confirms a fixed
// chosen X (3) so the test drives the same downstream dispatch.
vi.mock("../../cards/cast-cost-dialog", async () => {
    const { createPortal } = await import("react-dom");
    return {
        default: ({
            askX,
            onConfirm,
        }: {
            askX: boolean;
            onConfirm: (v: { chosenX?: number; kickerCount?: number }) => void;
        }) =>
            createPortal(
                <button
                    data-testid="cost-confirm"
                    onClick={() => onConfirm({ chosenX: askX ? 3 : undefined })}
                >
                    confirm
                </button>,
                document.body
            ),
    };
});

import BoardBattlefield from "../board-battlefield";
import { saveOneClickAbility } from "~/lib/boardViewPrefs";

function permanent(
    id: string,
    defId: string,
    overrides: Partial<CardInstance> = {}
): CardInstance {
    return {
        id,
        card: { id: defId },
        controllerId: "me",
        ownerId: "me",
        zone: "battlefield",
        isTapped: false,
        types: ["Artifact"],
        ...overrides,
    } as CardInstance;
}

function makePlayer(id: string, battlefield: CardInstance[]): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield,
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    };
}

function makeContext(
    players: Player[],
    overrides: Partial<React.ContextType<typeof GameContext>> = {}
): React.ContextType<typeof GameContext> {
    return {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: players,
        showAllCards: false,
        debugAllActions: false,
        ...overrides,
    } as React.ContextType<typeof GameContext>;
}

function renderSpatial(
    player: Player,
    players: Player[],
    ctx?: Partial<React.ContextType<typeof GameContext>>
) {
    return render(
        <GameContext value={makeContext(players, ctx)}>
            <BoardBattlefield player={player} />
        </GameContext>
    );
}

function clearAll() {
    for (const m of Object.values(MUTATIONS)) m.mockClear();
}

// The context menu opens on a LEFT click: the trigger synthesizes a
// `contextmenu` from the click (see ui/context-menu.tsx). A genuine right-click
// is reserved for the card preview and no longer opens the menu. Click the
// card, then click the menu item by its visible label.
function openMenuAndClick(
    root: HTMLElement,
    cardId: string,
    labelMatch: string,
    keepPriority = false
) {
    const trigger = root.querySelector<HTMLElement>(
        `[data-arrow-anchor-permanent="${cardId}"]`
    )!;
    fireEvent.click(trigger);
    // Mana symbols render as <img alt="{C}">, so an item's label is split
    // across text + image nodes. Match on the item container's textContent
    // (which includes the <img alt>) rather than a single text node.
    const menuItem = within(root.ownerDocument.body)
        .getAllByRole("menuitem")
        .find((el) => (el.textContent ?? "").includes(labelMatch))!;
    fireEvent.click(menuItem, {
        ctrlKey: keepPriority,
        metaKey: false,
    });
}

/** Attached permanents are inert art at rest; their real cards are in the
 *  spread the count badge opens (issue #15124). */
function openSpread(): HTMLElement {
    fireEvent.click(
        within(document.body).getByRole("button", { name: /attached to/ })
    );
    return document.querySelector<HTMLElement>("[data-attachment-spread]")!;
}

beforeEach(() => {
    clearAll();
    cleanup();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("board battlefield activated-ability parity with the classic board (#278)", () => {
    it("(a) a plain stack ability dispatches identical activateAbility args on both boards", () => {
        const me = makePlayer("me", [permanent("tim1", "stack-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "tim1", "deals 1 damage");
        const spatialArgs = activateAbility.mock.calls[0][0];

        expect(spatialArgs).toMatchObject({
            gameId: "game-id",
            playerId: "me",
            cardInstanceId: "tim1",
            abilityId: "tim-ping",
        });
        expect(spatialArgs!.chosenX).toBeUndefined();
        expect(spatialArgs!.keepPriority).toBeUndefined();
    });

    it("(b) an X ability opens the cost dialog and dispatches the chosen X", () => {
        const me = makePlayer("me", [permanent("rl1", "x-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "rl1", "deal X damage");
        // The menu click defers to the cost dialog — no dispatch yet.
        expect(activateAbility).not.toHaveBeenCalled();
        fireEvent.click(within(document.body).getByTestId("cost-confirm"));
        const spatialArgs = activateAbility.mock.calls[0][0];

        expect(spatialArgs).toMatchObject({
            cardInstanceId: "rl1",
            abilityId: "rl-x",
            chosenX: 3,
        });
    });

    it("(c) a dual mana+stack card's mana entry routes to tapUntap on both boards", () => {
        const me = makePlayer("me", [permanent("bm1", "dual-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "bm1", "Add");
        const spatialArgs = tapUntap.mock.calls[0][0];

        expect(spatialArgs).toMatchObject({
            gameId: "game-id",
            playerId: "me",
            cardInstanceId: "bm1",
        });
        // The mana entry must NOT go through the stack-ability mutation.
        expect(activateAbility).not.toHaveBeenCalled();
    });

    it("(d) the keep-priority modifier (Ctrl/Cmd) dispatches identically on both boards", () => {
        const me = makePlayer("me", [permanent("tim1", "stack-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "tim1", "deals 1 damage", true);
        const spatialArgs = activateAbility.mock.calls[0][0];

        expect(spatialArgs).toMatchObject({
            cardInstanceId: "tim1",
            abilityId: "tim-ping",
            keepPriority: true,
        });
    });

    it("(e) an 'any player may activate' ability is offered on an opponent permanent only while the viewer has priority", () => {
        // Opponent controls the Efreet; the viewer ("me") looks at the opponent
        // battlefield. Surface the ability only while the viewer holds priority.
        const opp = makePlayer("opp", [
            permanent("efreet1", "any-def", {
                controllerId: "opp",
                ownerId: "opp",
            }),
        ]);
        const me = makePlayer("me", []);

        // With priority on the viewer: ability offered → dispatch works.
        const withPriority = renderSpatial(opp, [me, opp], {
            priorityPlayerId: "me",
        });
        openMenuAndClick(withPriority.container, "efreet1", "prevent combat");
        expect(activateAbility).toHaveBeenCalledTimes(1);
        expect(activateAbility.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "efreet1",
            abilityId: "ifh-fog",
        });

        clearAll();
        cleanup();

        // Without priority on the viewer: no ability surfaced → no context-menu
        // item to click, nothing dispatched.
        const noPriority = renderSpatial(opp, [me, opp], {
            priorityPlayerId: "opp",
        });
        const trigger = noPriority.container.querySelector<HTMLElement>(
            '[data-arrow-anchor-permanent="efreet1"]'
        )!;
        fireEvent.click(trigger);
        const items = within(document.body).queryAllByText((t) =>
            t.includes("prevent combat")
        );
        expect(items).toHaveLength(0);
        expect(activateAbility).not.toHaveBeenCalled();
    });

    it("issue #3616: while another seat holds Priority and the viewer owes no input, the viewer's own permanents are inert — no dispatch, no menu, no sheet, no pointer", () => {
        const me = makePlayer("me", [
            permanent("tim1", "stack-def"),
            permanent("mono1", "dual-def"),
        ]);
        const opp = makePlayer("opp", []);
        const { container } = renderSpatial(me, [me, opp], {
            activePlayerId: "opp",
            priorityPlayerId: "opp",
        });
        for (const id of ["tim1", "mono1"]) {
            const trigger = container.querySelector<HTMLElement>(
                `[data-arrow-anchor-permanent="${id}"]`
            )!;
            expect(trigger.className).not.toContain("cursor-pointer");
            fireEvent.click(trigger);
            fireEvent.touchStart(trigger);
            fireEvent.click(trigger);
        }
        expect(within(document.body).queryAllByRole("menuitem")).toHaveLength(
            0
        );
        expect(document.querySelector("[data-action-sheet]")).toBeNull();
        expect(tapUntap).not.toHaveBeenCalled();
        expect(activateAbility).not.toHaveBeenCalled();
    });

    it("(f) a touch tap on a single-ability permanent shows its row first; the second tap fires it", () => {
        const me = makePlayer("me", [permanent("tim1", "stack-def")]);
        const { container } = renderSpatial(me, [me]);
        const el = container.querySelector<HTMLElement>(
            '[data-arrow-anchor-permanent="tim1"]'
        )!;
        fireEvent.touchStart(el);
        fireEvent.click(el);

        expect(activateAbility).not.toHaveBeenCalled();
        fireEvent.click(
            within(
                document.querySelector<HTMLElement>("[data-action-sheet]")!
            ).getByRole("button", { name: /deals 1 damage/ })
        );
        expect(activateAbility.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "tim1",
            abilityId: "tim-ping",
        });
        // keep-priority is unavailable on a touch tap (no modifier key).
        expect(activateAbility.mock.calls[0][0]!.keepPriority).toBeUndefined();
        expect(tapUntap).not.toHaveBeenCalled();
    });

    describe("a lone ability (PRD #11621 §B)", () => {
        const clickTim = (root: HTMLElement, id: string) =>
            fireEvent.click(
                root.querySelector<HTMLElement>(
                    `[data-arrow-anchor-permanent="${id}"]`
                )!
            );

        afterEach(() => window.localStorage.clear());

        it("shows its bar on the first click by default", () => {
            const me = makePlayer("me", [permanent("tim1", "stack-def")]);
            const { container } = renderSpatial(me, [me]);
            clickTim(container, "tim1");
            expect(activateAbility).not.toHaveBeenCalled();
            expect(within(document.body).getAllByRole("menuitem")).toHaveLength(
                1
            );
        });

        it("fires on the first click once the player prefers it", () => {
            saveOneClickAbility(true);
            const me = makePlayer("me", [permanent("tim1", "stack-def")]);
            const { container } = renderSpatial(me, [me]);
            clickTim(container, "tim1");
            expect(activateAbility.mock.calls[0]?.[0]).toMatchObject({
                abilityId: "tim-ping",
            });
            expect(
                within(document.body).queryAllByRole("menuitem")
            ).toHaveLength(0);
        });

        it("still asks first for a cost it cannot give back, preference or not", () => {
            saveOneClickAbility(true);
            const me = makePlayer("me", [permanent("seal1", "sac-def")]);
            const { container } = renderSpatial(me, [me]);
            clickTim(container, "seal1");
            expect(activateAbility).not.toHaveBeenCalled();
            expect(within(document.body).getAllByRole("menuitem")).toHaveLength(
                1
            );
        });
    });

    it("(g) a genuine right-click does NOT open the ability menu — it belongs to the preview; a left click does", () => {
        const me = makePlayer("me", [permanent("tim1", "stack-def")]);
        const { container } = renderSpatial(me, [me]);
        const trigger = container.querySelector<HTMLElement>(
            '[data-arrow-anchor-permanent="tim1"]'
        )!;

        // A raw `contextmenu` (right-click) is NOT the trigger's own synthesized
        // event, so it must be left to the preview — the menu stays closed.
        fireEvent.contextMenu(trigger);
        expect(within(document.body).queryAllByRole("menuitem")).toHaveLength(
            0
        );

        // A left click synthesizes the one contextmenu that opens the menu.
        fireEvent.click(trigger);
        expect(
            within(document.body).queryAllByRole("menuitem").length
        ).toBeGreaterThan(0);
    });

    it("(h) a mana ability with a {1} cost is surfaced as a menu entry (not a silent tap) and is not treated as a stack ability", () => {
        // Regression: Chromatic Star's "{1}, {T}, Sacrifice: Add any" used to
        // bypass the ability menu entirely — `getActivatable` returned [], so a
        // bare left click opened the colour picker and resolved the ability
        // without the player deciding to activate it or paying the {1}. It must
        // now appear as an explicit menu entry (CR 605.1a / 601.2f) so the
        // player chooses to activate it; the mana-ability flow then charges the
        // {1} server-side. It is never the stack-ability mutation.
        const me = makePlayer("me", [permanent("cs1", "mana-cost-def")]);
        const { container } = renderSpatial(me, [me]);

        // The menu opens on a left click and lists the cost-bearing ability.
        // Pre-fix the menu was empty (no entry), so this item was absent.
        const trigger = container.querySelector<HTMLElement>(
            '[data-arrow-anchor-permanent="cs1"]'
        )!;
        fireEvent.click(trigger);
        const item = within(document.body)
            .getAllByRole("menuitem")
            .find((el) =>
                (el.textContent ?? "").includes("Add one mana of any color")
            );
        expect(item).toBeDefined();

        // Selecting it must NOT dispatch the stack-ability mutation — it is a
        // mana ability, routed to the mana flow (colour picker → tapUntap).
        fireEvent.click(item!, { ctrlKey: false, metaKey: false });
        expect(activateAbility).not.toHaveBeenCalled();
    });

    it("(i) an ATTACHED permanent (equipment/aura) keeps its activated abilities reachable", () => {
        // Bug: an Equipment attached to a creature (Lion Sash) — or an Aura
        // attached to a permanent (Chromatic Armor) — folded into a
        // non-interactive art peek-stack on its host, so `getActivatable` /
        // `handleActivateAbility` were never wired to it. Reconfigure and the
        // exile-from-graveyard ability became impossible to activate in the UI.
        // The attached permanent must stay interactive (its own ability menu).
        const host = permanent("host1", "stack-def", { types: ["Creature"] });
        const sash = permanent("sash1", "equip-def", {
            types: ["Artifact", "Equipment"],
            attachedTo: "host1",
        });
        const me = makePlayer("me", [host, sash]);

        renderSpatial(me, [me]);
        // The spread renders the Equipment's own interactive card, not static
        // art — so its menu opens and fires.
        openMenuAndClick(openSpread(), "sash1", "Reconfigure");
        const args = activateAbility.mock.calls[0][0];
        expect(args).toMatchObject({
            cardInstanceId: "sash1",
            abilityId: "ls-reconfigure",
        });
    });

    it("(j) an Aura attached to an ATTACHED Aura still renders (CR 303.4 enchant enchantment)", () => {
        // Bug: Power Leak ("Enchant enchantment") on Holy Armor on a creature.
        // The aura cluster was built from DIRECT attachments to a card on this
        // side only, and an attached card gets no slot of its own — so the
        // second-level Aura was rendered nowhere: correct in the GRE (it stays
        // on the battlefield), invisible on the board. The whole attachment
        // chain must fold into the ROOT host's cluster.
        const bear = permanent("bear1", "stack-def", { types: ["Creature"] });
        const armor = permanent("armor1", "equip-def", {
            types: ["Enchantment"],
            subtypes: ["Aura"],
            attachedTo: "bear1",
        });
        const leak = permanent("leak1", "equip-def", {
            types: ["Enchantment"],
            subtypes: ["Aura"],
            attachedTo: "armor1",
        });
        const me = makePlayer("me", [bear, armor, leak]);

        const { container } = renderSpatial(me, [me]);
        for (const id of ["bear1", "armor1", "leak1"]) {
            expect(
                container.querySelector(`[data-arrow-anchor-permanent="${id}"]`)
            ).not.toBeNull();
        }
        // Both links are laid out, the second one named after the first.
        const spread = openSpread();
        expect(
            spread.querySelectorAll("[data-arrow-anchor-permanent]")
        ).toHaveLength(2);
        expect(within(spread).getByText(/^on /)).toBeTruthy();
    });

    it("(k) an OPPONENT's Aura on MY creature dispatches for the enchanted creature's controller (CR 602.1, Merseine)", () => {
        // Bug: Merseine's "Only the controller of the enchanted creature may
        // activate this ability" ability was listed in the menu but clicking it
        // did nothing — no mutation, no error. An attached Aura renders on its
        // HOST's board (`attachedAurasByHost` is built from EVERY battlefield),
        // so the Aura card lives in the OTHER player's `battlefield` array while
        // the click is handled by the host board's hook, whose lookup scanned
        // only its own `player.battlefield` and returned early.
        const bear = permanent("bear1", "stack-def", { types: ["Creature"] });
        const net = permanent("net1", "aura-def", {
            controllerId: "opp",
            ownerId: "opp",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            attachedTo: "bear1",
            counters: { net: 3 },
        });
        const me = makePlayer("me", [bear]);
        const opp = makePlayer("opp", [net]);

        renderSpatial(me, [me, opp]);
        openMenuAndClick(openSpread(), "net1", "Remove a net counter");
        expect(activateAbility.mock.calls[0]?.[0]).toMatchObject({
            playerId: "me",
            cardInstanceId: "net1",
            abilityId: "merseine-remove-net",
        });
    });

    it("(l) MY Aura on an OPPONENT's creature is NOT offered to me (CR 602.1 — the host's controller activates)", () => {
        // The mirror of (k): I control the Aura, the opponent controls the
        // enchanted creature, so only THEY may activate it. The Aura renders on
        // the opponent's board (its host's side) and must expose no entry to me.
        const bear = permanent("bear1", "stack-def", {
            controllerId: "opp",
            ownerId: "opp",
            types: ["Creature"],
        });
        const net = permanent("net1", "aura-def", {
            types: ["Enchantment"],
            subtypes: ["Aura"],
            attachedTo: "bear1",
            counters: { net: 3 },
        });
        const me = makePlayer("me", [net]);
        const opp = makePlayer("opp", [bear]);

        renderSpatial(opp, [me, opp]);
        const trigger = openSpread().querySelector<HTMLElement>(
            '[data-arrow-anchor-permanent="net1"]'
        )!;
        fireEvent.click(trigger);
        const item = within(document.body)
            .queryAllByRole("menuitem")
            .find((el) =>
                (el.textContent ?? "").includes("Remove a net counter")
            );
        expect(item).toBeUndefined();
    });
});

describe("multi-mode activated ability (ADR 0094, issue #2264)", () => {
    it("opens the multi-select picker and announces both instances only on Confirm", () => {
        const me = makePlayer("me", [permanent("relic1", "multi-mode-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "relic1", "Choose two");
        const body = within(document.body);
        fireEvent.click(body.getByRole("button", { name: "Add Gain 2 life" }));
        fireEvent.click(body.getByRole("button", { name: "Add Draw a card" }));
        expect(activateAbility).not.toHaveBeenCalled();
        fireEvent.click(body.getByRole("button", { name: "Confirm" }));

        expect(activateAbility).toHaveBeenCalledTimes(1);
        expect(activateAbility.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "relic1",
            abilityId: "relic-modes",
            chosenModeIds: ["draw", "gain"],
        });
    });
});

describe("modal {X} activated ability (CR 700.2a / 107.3a, issue #3688)", () => {
    it("asks for X after the mode and dispatches both on one activation", () => {
        const me = makePlayer("me", [permanent("healer1", "modal-x-def")]);

        const { container } = renderSpatial(me, [me]);
        openMenuAndClick(container, "healer1", "Choose one");
        const body = within(document.body);
        fireEvent.click(
            body.getByRole("menuitem", { name: /You gain X life/ })
        );
        // The mode alone is not an activation: X is still owed.
        expect(activateAbility).not.toHaveBeenCalled();
        fireEvent.click(body.getByTestId("cost-confirm"));

        expect(activateAbility).toHaveBeenCalledTimes(1);
        expect(activateAbility.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "healer1",
            abilityId: "healer-x",
            chosenModeIds: ["gain-life"],
            chosenX: 3,
        });
    });
});
