// Board dialog specimens — the census's live mounts for `src/components/board/**`
// (issue #4419, slice of the `check:ui` coverage census debt issue #4402).
//
// WHY THIS SECTION EXISTS. Seventeen of the board's own overlays paint a layer
// over a live game and were measured at no viewport: the census
// (`scripts/lib/ui-census.ts`) could prove it, and `DEBT` recorded it. A board
// dialog cannot be photographed from the board — the lane would have to reach
// the exact position that opens it, and several of them (the convoke tapper,
// the escape/delve exile pickers, the alternative-hand-cost picker) sit behind
// a cast whose cost the lane cannot set up. What every one of them CAN do is
// render from pure props, which is what this section hands them.
//
// ONE AT A TIME, BY DESIGN. Every specimen here is a real portal overlay:
// `GameDialog` and `AnchoredPicker` portal to `document.body` and paint
// `position: fixed`, `ActionSheet` likewise. Mounting the seventeen together
// would stack seventeen scrims on one screen and measure whichever landed on
// top. So the page mounts exactly the one its opener selected, and
// `scripts/ui-gate/surfaces.ts` carries one `dlg-*` surface per opener — the
// shape `design-system-dialog` already had for the canonical GameDialog, and
// the reason each row reports `walked` (a probe photographed it) rather than
// the weaker import-derived `specimen`.
//
// THE PROPS ARE FIXTURES, NOT A GAME. Every `gameId` / `playerId` here is a
// specimen handle: the dialogs take them as opaque strings and only spend them
// in a mutation a walk never fires. The two board dialogs that cannot be
// fixtured this way — `pregame-dialog` and `manual-peek-dialog`, which both
// open an unconditional `useQuery` on a real row — are NOT here: the pregame
// gate is measured on the lane's own game (`game-pregame`), and the manual
// peek needs a live Manual Game (issue #4427).
import type { Id } from "@convex/_generated/dataModel";
import type { PublicMatch } from "@convex/matches";
import type {
    CardInstance,
    PendingChoice,
    PendingTarget,
    StackItem,
} from "~/types/game";
import type { PlayerInteraction } from "~/hooks/usePlayerInteraction";
import { GameContext } from "~/hooks/useGameContext";
import {
    SkipPhasePrefsContext,
    useSkipPhasePrefsState,
} from "~/hooks/useSkipPhasePreferences";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import AttackAllConfirmDialog from "~/components/board/attack-all-confirm-dialog";
import ManaLossConfirmDialog from "~/components/board/mana-loss-confirm-dialog";
import CastAlternativeHandCostDialog from "~/components/board/cast-alternative-hand-cost-dialog";
import CastExileCostDialog from "~/components/board/cast-exile-cost-dialog";
import ControllerPhaseList from "~/components/board/controller-phase-list";
import ControllerPhaseSheet from "~/components/board/controller-phase-sheet";
import ConvokeCreatureDialog from "~/components/board/convoke-creature-dialog";
import DiscardCostDialog from "~/components/board/discard-cost-dialog";
import ExileCostDialog from "~/components/board/exile-cost-dialog";
import GameOverDialog from "~/components/board/game-over-dialog";
import GraveyardTargetDialog from "~/components/board/graveyard-target-dialog";
import HarmonizeCreatureDialog from "~/components/board/harmonize-creature-dialog";
import TriggerOrderPrompt from "~/components/board/trigger-order-prompt";
import LibraryOrderPicker from "~/components/board/library-order/library-order-picker";
import ManaSpendChoiceDialog from "~/components/board/mana-spend-choice-dialog";
import RestrictedXSplitDialog from "~/components/board/restricted-x-split-dialog";
import AssistPlayerDialog from "~/components/board/assist-player-dialog";
import ManualGameOverDialog from "~/components/board/manual-game-over-dialog";
import ManualVerbPopover from "~/components/board/manual-verb-popover";
import PauseMenuDialog from "~/components/board/pause-menu-dialog";
import PlaybookCaptureNotice from "~/components/board/playbook-capture-notice";
import RandomRevealOverlay from "~/components/board/random-reveal-overlay";
import FocusedChoiceSpecimen from "./focused-choice-specimen";
import { CLASH } from "./random-reveal-rounds-fixture";
import RandomRevealRoundsSpecimen from "./random-reveal-rounds-specimen";
import PileDivisionPicker from "~/components/board/pile-division/pile-division-picker";
import SeatCountersSheet from "~/components/board/seat-counters-sheet";
import SideboardingDialog from "~/components/board/sideboarding-dialog";
import { Section } from "./lib";
import {
    SPECIMEN_MAINDECK,
    SPECIMEN_SIDEBOARD,
} from "./sideboarding-fixture-deck";
import OverlaySpecimens, { type OverlaySpecimen } from "./overlay-specimens";
import {
    GAME_CONTEXT,
    GAME_ID,
    ME,
    OPP,
    PLAYERS,
    PRINT,
} from "./specimen-fixtures";

/* ── Fixtures ─────────────────────────────────────────────────────────── */

function match(status: PublicMatch["status"], bestOf: 1 | 3): PublicMatch {
    return {
        matchId: "specimen-match" as unknown as Id<"matches">,
        bestOf,
        status,
        currentGameNumber: 2,
        playDrawChooserId: ME,
        solo: false,
        vsAi: false,
        players: [
            {
                id: ME,
                name: "You",
                bgColor: "#7f1d1d",
                score: 1,
                ready: false,
                deck: {
                    id: "specimen-deck",
                    format: "freeform",
                    name: "Robots",
                    maindeck: SPECIMEN_MAINDECK,
                    sideboard: SPECIMEN_SIDEBOARD,
                },
            },
            {
                id: OPP,
                name: "Rival",
                bgColor: "#1e3a8a",
                score: 1,
                ready: true,
            },
        ],
    };
}

/** Two simultaneous triggers (CR 603.3b) carrying their text inline, so the
 *  ability tiles need no card definition. */
const TRIGGER_BATCH = ["a", "b"].map(
    (id) =>
        ({
            id,
            card: { id: PRINT.goblin },
            controllerId: ME,
            ownerId: ME,
            zone: "stack",
            isTapped: false,
            castById: ME,
            delayedTriggerId: `delayed-${id}`,
            delayedOracleText:
                id === "a"
                    ? "Draw a card."
                    : "Create a 1/1 white Soldier creature token.",
        }) as unknown as StackItem
);

const TRIGGER_ORDER_CHOICE = {
    stackItemId: "trigger-batch",
    step: 0,
    choiceId: ME,
    playerId: ME,
    kind: "trigger-order",
    count: 2,
    prompt: "Order your triggers — the rightmost resolves first.",
    candidateIds: ["a", "b"],
} as unknown as PendingChoice;

/** Fact or Fiction's divide step (ADR 0053): three revealed cards to split. */
const PILE_DIVIDE_CHOICE = {
    stackItemId: "pile-division",
    step: 0,
    choiceId: ME,
    playerId: ME,
    kind: "divide-piles",
    zone: "library",
    count: { min: 0, max: 3 },
    candidateIds: ["pile-a", "pile-b", "pile-c"],
    prompt: "Separate the revealed cards into two piles.",
} as unknown as PendingChoice;

const SCRY_CARDS = [PRINT.bolt, PRINT.goblin, PRINT.hillGiant].map((defId) => ({
    instanceId: `scry-${defId}`,
    defId,
}));

const PENDING_TARGET: PendingTarget = {
    playerId: ME,
    cardInstanceId: "h1",
    targetType: "card",
    count: 1,
    selected: [],
    zone: "graveyard",
};

/** A seat's interaction with a Manual Board's life stepper, so the sheet's
 *  stepper row is laid out too. */
const SEAT_INTERACTION: PlayerInteraction = {
    isMe: true,
    hasPriority: false,
    isTargetable: false,
    isDamageTargetPickable: false,
    isPlayerPicked: false,
    isDivideTarget: false,
    divideAssigned: 0,
    divideCanPlus: false,
    incDivide: () => {},
    decDivide: () => {},
    handleClick: () => {},
    onLifeStep: () => {},
};

/* ── The specimen table ───────────────────────────────────────────────── */

/** A finished eight-turn game, for the Game Over specimen: the life chart,
 *  its turning points and the counts all have something to lay out. */
const GAME_OVER_FINAL_TURN = 8;
const GAME_OVER_LIFE_SERIES = [
    20, 20, 20, 20, 20, 18, 17, 18, 17, 14, 11, 14, 11, 12, 9, 12,
];
const GAME_OVER_PLAYERS = PLAYERS.map((p) => ({
    ...p,
    life: p.id === ME ? 9 : 0,
    spellsCastThisGame: 11,
    gameCounts: {
        cardsDrawn: 9,
        landsPlayed: 6,
        damageDealt: 24,
        lifeGained: 3,
        creaturesLost: 2,
    },
}));

const SPECIMENS: OverlaySpecimen[] = [
    {
        slug: "activatable-ability",
        label: "Card Menu: abilities",
        file: "board/card-choice-menu.tsx",
        render: (close) => (
            <CardChoiceMenu
                anchor={null}
                items={[
                    {
                        id: "a1",
                        oracleText: "{T}: Add one mana of any color.",
                        mana: (["W", "U", "B", "R", "G"] as const).map(
                            (c, index) => ({
                                index,
                                mana: { [c]: 1 },
                                route: "tap" as const,
                                costLabel: null,
                            })
                        ),
                    },
                    {
                        id: "a2",
                        oracleText:
                            "{2}{R}, {T}: This creature deals 1 damage to any target.",
                    },
                    // The row `dlg-activatable-ability` addresses, by id.
                    {
                        id: "a3",
                        oracleText: "Sacrifice this creature: Draw a card.",
                    },
                ]}
                onSelect={close}
                onClose={close}
            />
        ),
    },
    {
        slug: "attack-all",
        label: "Attack with all",
        file: "board/attack-all-confirm-dialog.tsx",
        render: (close) => (
            <FocusedChoiceSpecimen>
                <AttackAllConfirmDialog
                    confirm={{
                        open: true,
                        eligibleCount: 5,
                        confirm: close,
                        cancel: close,
                    }}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "cast-alt-hand-cost",
        label: "Alternative cost",
        file: "board/cast-alternative-hand-cost-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <CastAlternativeHandCostDialog
                    choice={{
                        action: "discard",
                        requirements: [{ filter: {}, count: 1 }],
                        excludeInstanceId: "h1",
                    }}
                    me={PLAYERS[0]}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "cast-exile-cost",
        label: "Flashback cost",
        file: "board/cast-exile-cost-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <CastExileCostDialog
                    choice={{
                        count: 2,
                        excludeInstanceId: "h1",
                        zone: "graveyard",
                    }}
                    me={PLAYERS[0]}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "controller-phases",
        label: "Turn phases",
        file: "board/controller-phase-list.tsx",
        render: (close) => <ControllerPhaseList onClose={close} />,
    },
    {
        slug: "controller-phase-sheet",
        label: "Turn phases (sheet)",
        file: "board/controller-phase-sheet.tsx",
        render: (close) => <ControllerPhaseSheet onClose={close} />,
    },
    {
        slug: "convoke",
        label: "Convoke",
        file: "board/convoke-creature-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <ConvokeCreatureDialog
                    choice={{
                        min: 1,
                        max: 2,
                        hybridPips: [],
                        coloredPips: { R: 1 },
                        generic: 1,
                    }}
                    me={PLAYERS[0]}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "discard-cost",
        label: "Discard a card",
        file: "board/discard-cost-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <DiscardCostDialog
                    choice={{ filter: {}, count: 1 }}
                    me={PLAYERS[0]}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "exile-cost",
        label: "Exile from a graveyard",
        file: "board/exile-cost-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <ExileCostDialog
                    // `owner: "you"` skips the graveyard chooser step: with two
                    // eligible graveyards the dialog asks WHICH first, and the
                    // picker this row exists to measure is the step after it.
                    choice={{ count: 1, owner: "you" }}
                    allPlayers={PLAYERS}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "game-over",
        label: "Game Over",
        file: "board/game-over-dialog.tsx",
        render: () => (
            <GameOverDialog
                gameOver={{
                    winnerId: ME,
                    loserId: OPP,
                    reason: "life",
                }}
                allPlayers={GAME_OVER_PLAYERS}
                match={match("sideboarding", 3)}
                viewerId={ME}
                lifeSeries={GAME_OVER_LIFE_SERIES}
                finalTurn={GAME_OVER_FINAL_TURN}
            />
        ),
    },
    {
        slug: "focused-choice",
        label: "Focused Choice (scry)",
        file: "board/library-order/library-order-picker.tsx",
        render: (close) => (
            <FocusedChoiceSpecimen>
                <LibraryOrderPicker
                    lookedAt={SCRY_CARDS}
                    destination="library-bottom"
                    prompt="Scry — drag cards to keep on top or send to the bottom, then order the top."
                    submitting={false}
                    onConfirm={close}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "trigger-order",
        label: "Focused Choice (trigger order)",
        file: "board/trigger-order-prompt.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <GameContext.Provider
                    value={{
                        ...GAME_CONTEXT,
                        pendingTriggerBatch: TRIGGER_BATCH,
                    }}
                >
                    <TriggerOrderPrompt
                        choice={TRIGGER_ORDER_CHOICE}
                        gameId={GAME_ID}
                    />
                </GameContext.Provider>
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "graveyard-target",
        label: "Graveyard target picker",
        file: "board/graveyard-target-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <GraveyardTargetDialog
                    pendingTarget={PENDING_TARGET}
                    allPlayers={PLAYERS}
                    stack={[]}
                    gameId={GAME_ID}
                    playerId={ME}
                    activePlayerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "harmonize",
        label: "Harmonize",
        file: "board/harmonize-creature-dialog.tsx",
        // The caster's untapped creatures with their live power — the
        // fixture battlefield's two creatures, the shape the board hands it.
        render: (close) => (
            <FocusedChoiceSpecimen>
                <HarmonizeCreatureDialog
                    creatures={PLAYERS[0].battlefield.map((c) => ({
                        card: c,
                        power: c.power ?? 0,
                    }))}
                    onPick={close}
                    onCancel={close}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "hand-card-actions",
        label: "Card Menu: bottom sheet",
        file: "board/card-choice-menu.tsx",
        // A hand card's two actions, opened by a touch: the sheet at every
        // viewport, whatever the pointer.
        render: (close) => (
            <CardChoiceMenu
                anchor={null}
                viaTouch
                items={[
                    {
                        id: "cycling",
                        oracleText: "{2}, Discard this card: Draw a card.",
                    },
                    { id: "cast", oracleText: "Cast Lightning Bolt" },
                ]}
                onSelect={close}
                onClose={close}
            />
        ),
    },
    {
        slug: "mana-choice",
        label: "Card Menu: mana symbols",
        file: "board/card-choice-menu.tsx",
        render: (close) => (
            <CardChoiceMenu
                anchor={null}
                items={[
                    {
                        id: "m1",
                        oracleText: "{T}: Add {C}.\n{T}: Add {W} or {U}.",
                        mana: [{ C: 1 }, { W: 1 }, { U: 1 }].map(
                            (mana, index) => ({
                                index,
                                mana,
                                route: "tap" as const,
                                costLabel:
                                    index === 0 ? null : "1 damage to you",
                            })
                        ),
                    },
                ]}
                onSelect={close}
                onClose={close}
            />
        ),
    },
    {
        slug: "mana-loss",
        label: "Unspent mana",
        file: "board/mana-loss-confirm-dialog.tsx",
        render: (close) => (
            <ManaLossConfirmDialog
                confirm={{
                    open: true,
                    mana: [
                        { color: "B", amount: 3 },
                        { color: "R", amount: 1 },
                    ],
                    confirm: close,
                    cancel: close,
                }}
            />
        ),
    },
    {
        slug: "mana-spend",
        label: "Choose mana to spend",
        file: "board/mana-spend-choice-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <ManaSpendChoiceDialog
                    choice={{ generic: 1, candidateColors: ["R", "G"] }}
                    container="cast"
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "restricted-x-split",
        label: "Restricted X Split",
        file: "board/restricted-x-split-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <RestrictedXSplitDialog
                    choice={{ options: [0, 1, 2] }}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "assist-player",
        label: "Assist Player Chooser",
        file: "board/assist-player-dialog.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <AssistPlayerDialog
                    choice={{
                        stage: "choose-player",
                        candidateIds: [OPP],
                        spell: {
                            spellCardId: "assist-spell",
                            spellName: "Magma Hellion",
                            spellTypes: ["Creature"],
                            spellSupertypes: [],
                        },
                    }}
                    allPlayers={PLAYERS}
                    gameId={GAME_ID}
                    playerId={ME}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "manual-game-over",
        label: "Manual Game Over",
        file: "board/manual-game-over-dialog.tsx",
        render: () => (
            <ManualGameOverDialog
                players={[
                    { id: ME, name: "You" },
                    { id: OPP, name: "Rival" },
                ]}
                winnerId={ME}
                viewerId={ME}
                onSwitchGame={() => {}}
            />
        ),
    },
    {
        slug: "manual-verb",
        label: "Manual verb prompt",
        file: "board/manual-verb-popover.tsx",
        render: (close) => (
            <ManualVerbPopover
                pending={{
                    anchor: null,
                    nonce: 1,
                    request: {
                        kind: "number",
                        title: "Draw how many?",
                        defaultValue: 1,
                        min: 1,
                        onConfirm: () => {},
                    },
                }}
                onClose={close}
            />
        ),
    },
    {
        slug: "pause-menu",
        label: "Game Menu",
        file: "board/pause-menu-dialog.tsx",
        render: (close) => (
            <PauseMenuDialog
                open
                onOpenChange={(next) => {
                    if (!next) close();
                }}
                gameId={GAME_ID}
                playerId={ME}
                match={match("playing", 3)}
            />
        ),
    },
    {
        slug: "playbook-notice",
        label: "Playbook notice",
        file: "board/playbook-capture-notice.tsx",
        // Either answer reaches the real mutation, which changes nothing for
        // an account nobody designated — the census page's viewer.
        render: (close) => <PlaybookCaptureNotice onAnswered={close} />,
    },
    {
        slug: "random-reveal-rounds",
        label: "Coin flip rounds (Mana Clash)",
        file: "board/random-reveal-overlay.tsx",
        // Two coins per round, seat chips and the You/Rival damage table: a
        // finished eight-round clash, watched by the seat that does not ack.
        render: () => (
            <RandomRevealRoundsSpecimen>
                <RandomRevealOverlay
                    choice={CLASH}
                    playerId={ME}
                    gameId={GAME_ID}
                />
            </RandomRevealRoundsSpecimen>
        ),
    },
    {
        slug: "pile-division",
        label: "Focused Choice (pile division)",
        file: "board/pile-division/pile-division-picker.tsx",
        render: () => (
            <FocusedChoiceSpecimen>
                <PileDivisionPicker
                    choice={PILE_DIVIDE_CHOICE}
                    cards={[PRINT.bolt, PRINT.goblin, PRINT.hillGiant].map(
                        (defId, i) =>
                            ({
                                id: PILE_DIVIDE_CHOICE.candidateIds![i],
                                card: { id: defId },
                                controllerId: ME,
                                ownerId: ME,
                                zone: "library",
                                isTapped: false,
                            }) as unknown as CardInstance
                    )}
                    playerId={ME}
                    gameId={GAME_ID}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "seat-counters",
        label: "Seat counters sheet",
        file: "board/seat-counters-sheet.tsx",
        render: (close) => (
            <SeatCountersSheet
                player={{ ...PLAYERS[0], poisonCounters: 2 }}
                interaction={SEAT_INTERACTION}
                landscape={false}
                onClose={close}
            />
        ),
    },
    {
        slug: "sideboarding",
        label: "Sideboarding",
        file: "board/sideboarding-dialog.tsx",
        render: () => (
            <SideboardingDialog
                match={match("sideboarding", 3)}
                viewerId={ME}
            />
        ),
    },
];

export function BoardDialogsSection() {
    // The REAL phase-stop state, not a stub: `ControllerPhaseList` renders one
    // toggle per phase out of it, so a stubbed value would measure a column of
    // dead rows. The hook is `localStorage`-backed and game-independent.
    const skipPrefs = useSkipPhasePrefsState();

    return (
        <Section
            id="board-dialogs"
            index="16"
            title="Board dialogs"
            blurb={
                <>
                    Every overlay <code>src/components/board/**</code> paints
                    over a live game, mounted from fixture props so it can be
                    measured at all five viewports with no game running (issue
                    #4419). One at a time: each of these is a real portal
                    overlay at <code>position: fixed</code>, so mounting them
                    together would stack seventeen scrims and measure whichever
                    landed on top. <code>check:ui</code> walks one{" "}
                    <code>dlg-*</code> surface per opener.
                </>
            }
        >
            {/* The mounted specimen sits inside the providers
                unconditionally: three of these dialogs call
                `useGameContext()`, which throws without one, and a provider
                that only wrapped those three would be a per-dialog exception
                list to keep in step. */}
            <OverlaySpecimens
                specimens={SPECIMENS}
                openerAttribute="data-board-dialog-specimen"
                wrap={(mounted) => (
                    <GameContext.Provider value={GAME_CONTEXT}>
                        <SkipPhasePrefsContext.Provider value={skipPrefs}>
                            {mounted}
                        </SkipPhasePrefsContext.Provider>
                    </GameContext.Provider>
                )}
            />
        </Section>
    );
}
