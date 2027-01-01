import { LocalRefusal } from "~/lib/mutation-error";
import { useEffect, useState } from "react";
import type { CardInstance, Player } from "~/types/game";
import type { AbilityMode, ModeSelection } from "@convex/cards/types";
import { FORAGE_HALF_LABEL, type ForageHalf } from "@convex/gre/forage";
import { openForageHalvesInView } from "~/lib/forage-halves";
import { useGameContext } from "~/hooks/useGameContext";
import { recordShortcutStep } from "~/lib/shortcut-recorder";
import { viewerOwesInput } from "~/lib/expected-input";
import { isBoardLookOnly } from "~/lib/focused-choice";
import { isPermanentSelection } from "~/lib/target-candidates";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { useAttackSequence } from "~/hooks/useAttackSequence";
import {
    defenderControlsPlaneswalker,
    useAttackTargetChooser,
} from "~/hooks/useAttackTargetChoice";
import {
    useBattlefieldVisualState,
    type ManaTapOtherPick,
} from "~/hooks/useBattlefieldVisualState";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { getDefinition } from "@convex/cards";
import { isManaPaymentChoiceWindow } from "@convex/gre/state";
import {
    isCreature,
    isPlaneswalker,
    getNonTapManaChoices,
    getClickTapOtherTapManaAbility,
    getActivatedManaMenuEntry,
    getEffectiveClientAbilities,
    getManaCostMenuAbility,
    tapOtherCostCandidates,
    canRefundManaTap,
    getStackAbilities,
    getAnyPlayerStackAbilities,
    buildTriggerStateView,
    matchesTargetRequirement,
    matchesPermanentTargetFilters,
    isTapLockedBySummoningSickness,
    manaActivationRequiresTap,
    clickTapsSubstituteForMana,
    withManaLayers,
    hasManaAbility,
    matchesPermanentFilter,
    pendingCastHasImprovise,
    displayCardId,
    abilityCostsForage,
    manaOptionAbilityId,
} from "~/lib/card-utils";
import { libraryCount } from "~/lib/library-knowledge";
import {
    pendingChoiceRoutesToBattlefield,
    pendingChoiceSpansAllBattlefields,
} from "~/lib/pending-choice-labels";
import {
    isBarredByRequiredTargetChoice,
    isUntargetableByPending,
} from "~/lib/targeting";
import { activeSacrificeSelection } from "~/lib/sacrifice-selection";
import { outstandingDamageAssigner } from "~/lib/priority";
import { useBlockerBatch } from "~/hooks/useBlockerBatch";
import {
    hasPendingGameIntent,
    trackGameIntent,
} from "~/lib/pending-intent-store";
import {
    canPayTapOtherCost,
    genericSubstitutionsLeft,
    isTapOtherChoicePaid,
    isTapOtherPickForced,
    isTapOtherSelectionComplete,
    type TapOtherCandidate,
} from "@convex/gre/tapOtherCost";
import {
    isPaymentInProgress,
    tapsSourceOffTheToggle,
} from "@convex/gre/constants";
import type {
    ActivatableAbility,
    ClickPlan,
    MenuManaOption,
} from "~/types/battlefield";
import { INTRINSIC_LAND_MANA_ID, planCardClick } from "~/lib/card-click-plan";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import ManaTapOtherBanner from "~/components/board/mana-tap-other-banner";
import {
    manaTapOtherRequestFor,
    publishManaTapOtherRequest,
} from "~/lib/mana-tap-other-request";
import { useViewportMode } from "~/hooks/useViewportMode";
import CastCostDialog from "~/components/cards/cast-cost-dialog";
import ModePicker from "~/components/cards/mode-picker";
import PhyrexianPicker from "~/components/cards/phyrexian-picker";
import { activationPhyrexianChoices } from "~/lib/activation-phyrexian";
import type { PhyrexianSplitChoice } from "~/lib/card-utils";
import {
    modeLegalityHint,
    modePickerConstraint,
    viewerModeSelectionFacts,
} from "~/lib/mode-picker-constraint";

/** Battlefield interaction controller for one player's battlefield (PRD #249,
 *  slice #272). Mirrors how {@link useBattlefieldVisualState} (#256) was
 *  extracted so the classic board and the spatial board (`?board=next`) share a
 *  single source of truth — here for the *interaction* layer (clicks, mana
 *  payment, the Card Menu and the activation dialogs) rather than the *visual*
 *  layer.
 *
 *  This hook OWNS, for one battlefield:
 *  - the Convex mutations (`tapUntap`, `tapForPayment`/`untapForPayment`,
 *    `tapForActivationPayment`/`untapForActivationPayment`, plus the
 *    target/choice/combat/activation mutations the follow-up slices need),
 *  - the per-card click handler (`handleClick`),
 *  - the Card Menu (`getActivatable`, `getClickPlan`, `handleActivateAbility`),
 *  - a mana choice no click opened: the colour after a tap-other pick, or a
 *    source clicked inside a pile dialog,
 *  - the client-side validation-error state.
 *
 *  `BoardBattlefield` (`src/components/board/board-battlefield.tsx`) is the
 *  sole caller: a tap / in-payment tap / mana-choice pick dispatches the SAME
 *  mutation with the SAME args regardless of which seat's battlefield it
 *  fired from. `BoardBattlefield` never calls this hook by name — it reads
 *  the hook FUNCTION from `useBattlefieldInteractionContext`
 *  (`src/hooks/useBattlefieldInteractionContext.ts`), which defaults to this
 *  hook and lets a non-GRE board (the Manual Game, PRD #2162) supply its own
 *  without forking the component.
 *
 *  The follow-up battlefield slices (#278 ability menu / #279 targeting+choice /
 *  #281 combat) reuse the handlers untouched: their click branches and the
 *  `getActivatable`/`handleActivateAbility` pair are kept here intact.
 *
 *  Reads ONLY projected (`PublicGameState` / `FullGameState`) fields exposed by
 *  `useGameContext()` — no GRE engine import, consistent with the wire-format
 *  rule in CLAUDE.md.
 *
 *  Returns the handlers plus `getVisualState`/`canInteract` (re-exposed from the
 *  shared visual-state hook so a consumer needs a single call) and an
 *  `overlays` node bundling the activation dialogs, which the caller mounts
 *  wherever its layout needs them. */
export function useBattlefieldInteraction(player: Player) {
    const game = useGameContext();
    const {
        gameId,
        playerId,
        actingLocked,
        activePlayerId,
        priorityPlayerId,
        phase,
        pendingCast,
        pendingActivation,
        pendingTarget,
        pendingChoices,
        combat,
        blocksDeclaredByAttacker,
        allPlayers,
        cannotActivateAbilitiesThisTurn,
        lifeLostThisTurn,
        lifeGainedThisTurn,
        emblems,
        stackItems,
        engineTurn,
        controlChangedThisTurn,
        continuousEffects,
    } = game;
    // CR 302.6 / 400.7 (issue #1824) — the continuity facts a
    // `controlledSinceTurnStart` target filter is evaluated against. Must be
    // `engineTurn` (the wire `GameState.turn`), never the context's display
    // `turn`, since `enteredOnTurn` is stamped from the global turn number.
    // Undefined when the engine turn is unknown → the filter fails CLOSED, so
    // the click handler never fires `selectTarget` for a target the server
    // would reject.
    const controlContinuity =
        typeof engineTurn === "number"
            ? { turn: engineTurn, controlChangedThisTurn }
            : undefined;
    const isMe = player.id === playerId;
    // The VIEWER's own player row. Usually identical to `player` (this board is
    // the viewer's), but an attached permanent renders on its HOST's board
    // (`attachedAurasByHost` in `board-battlefield.tsx` is built from every
    // battlefield), so a card the viewer controls can be rendered by the
    // OPPONENT's board instance — and vice versa. Every activation affordance
    // is judged against the viewer's own hand/life/mana, never the board's.
    const viewer = allPlayers.find((p) => p.id === playerId) ?? player;
    // Issue #3616 — a battlefield click answers the viewer's Expected Input
    // (ADR 0047) or nothing: a declaration, a target, a choice, a payment or
    // a Priority action. While the game waits on no input from this seat
    // every permanent ignores the click — no mutation, no picker, no pointer
    // cursor (`clicksInert`) — whatever a stale projection flag reads. Read
    // from the engine's own `computeOwedPlayerIds`, so a non-active
    // combat-damage assigner still counts and the solo seat follows the one
    // the viewer is acting for.
    // A seat another player controls owes nothing itself (CR 724.5).
    // Under a Focused Choice the board is look-only: the choice is owed, but no
    // permanent is part of its answer (issue #11648).
    const viewerOwes =
        !actingLocked &&
        viewerOwesInput(game, playerId) &&
        !isBoardLookOnly(game, playerId);
    // Melee (#669) — under `blocksDeclaredByAttacker` the attacking (active) player declares
    // blocks; otherwise the defending (non-active) player does.
    const blockDeclarerId = blocksDeclaredByAttacker
        ? activePlayerId
        : allPlayers.find((p) => p.id !== activePlayerId)?.id;

    // Mutations
    const tapUntap = useMutation(api.game.tapUntap);
    const tapForPayment = useMutation(api.game.tapForPayment);
    const untapForPayment = useMutation(api.game.untapForPayment);
    // CR 702.126 — Improvise: tap/untap an untapped artifact toward the
    // generic portion of a cast's cost, alongside (not instead of) the mana
    // taps above.
    const tapArtifactForImprovise = useMutation(
        api.game.tapArtifactForImprovise
    );
    const untapArtifactForImprovise = useMutation(
        api.game.untapArtifactForImprovise
    );
    const tapForActivationPayment = useMutation(
        api.game.tapForActivationPayment
    );
    const untapForActivationPayment = useMutation(
        api.game.untapForActivationPayment
    );
    const tapForAttackTax = useMutation(api.game.tapForAttackTax);
    const untapForAttackTax = useMutation(api.game.untapForAttackTax);
    const toggleAttacker = useMutation(api.game.toggleAttacker);
    const selectBlocker = useMutation(api.game.selectBlocker);
    const assignBlockerTarget = useMutation(api.game.assignBlockerTarget);
    const selectTarget = useMutation(api.game.selectTarget);
    const selectAdditionalCost = useMutation(api.game.selectAdditionalCost);
    const selectActivationCost = useMutation(api.game.selectActivationCost);
    const selectSacrifice = useMutation(api.game.selectSacrifice);
    const activateAbility = useMutation(api.game.activateAbility);
    const activateManaAbility = useMutation(api.game.activateManaAbility);
    const bufferCtx = usePendingChoiceBuffer();
    const attackSequence = useAttackSequence();
    const blockerBatch = useBlockerBatch();
    const attackTargetChooser = useAttackTargetChooser();

    // CR 602.1 / 118.8 / 605.3c (issue #2371) — a NON-stack mana ability's
    // `cost.tapOtherFilter` picks ("Tap an untapped artifact you control: Add
    // {U}", Urza, Lord High Artificer). Parked here between the ability-menu
    // click and the single `activateManaAbility` dispatch that carries the
    // finished `tapOtherIds`: unlike its `useStack: true` sibling there is no
    // stack item to defer the pick onto server-side
    // (`pendingActivation.tapOtherChoice`) because a mana ability resolves
    // inside one mutation call. See {@link ManaTapOtherPick}.
    const [manaTapOtherPick, setManaTapOtherPick] =
        useState<ManaTapOtherPick | null>(null);

    // Issue #11647 — on desktop the controller pod states this pick (band,
    // progress, Cancel); the banner serves the layouts with no pod.
    const isDesktop = useViewportMode() === "desktop";
    const tapOtherSource = manaTapOtherPick
        ? player.battlefield.find((c) => c.id === manaTapOtherPick.sourceId)
        : undefined;
    const tapOtherTitle = tapOtherSource
        ? getDefinition(displayCardId(tapOtherSource)).name
        : "Mana ability";
    const tapOtherPicked = manaTapOtherPick?.picked.length ?? -1;
    useEffect(() => {
        if (!manaTapOtherPick) return;
        publishManaTapOtherRequest(
            manaTapOtherRequestFor(manaTapOtherPick, tapOtherTitle, () =>
                setManaTapOtherPick(null)
            )
        );
        return () => publishManaTapOtherRequest(null);
        // The pick object changes with every tap, `tapOtherPicked` included.
    }, [manaTapOtherPick?.sourceId, tapOtherPicked, tapOtherTitle]);

    // Board-coupled visual state (state rings, tap, damage, legal-target
    // highlight) and the interaction predicate live in the shared visual-state
    // hook so both boards read identical state (#256). Re-exposed here so a
    // consumer gets visuals + interaction from one call. The client-local
    // tap-other pick is handed DOWN so `canInteract` and the pick rings agree
    // with `handleClick`'s router below — a picker whose clickability and
    // highlight are derived independently is how a "highlighted but inert"
    // permanent ships.
    const { getVisualState, canInteract } = useBattlefieldVisualState(
        player,
        manaTapOtherPick
    );

    // A mana choice that no card click opened (those live in the card's own
    // Card Menu): the colour owed after a tap-other pick, or a source clicked in
    // a pile dialog. Drawn by the same menu, over the source's card.
    /** CR 701.61a — a forage cost waiting for its half. */
    const [forageChoiceState, setForageChoiceState] = useState<{
        cardId: string;
        dispatch: (forageHalf: ForageHalf) => void;
    } | null>(null);
    const [manaChoiceState, setManaChoiceState] = useState<{
        cardId: string;
        plan: ClickPlan & { kind: "menu" };
        inPayment: boolean;
        /** CR 605.1a — the finished tap-other picks a choice-output ability
         *  (Springleaf Drum's "one mana of any color") carries to the same
         *  `activateManaAbility` dispatch as its colour. */
        tapOtherIds?: string[];
    } | null>(null);

    // CR 601.2b — X in an activated ability's mana cost is chosen before the
    // ability goes on the stack. Parked here while the in-game cost dialog
    // collects the value (replacing the old native `window.prompt`); the
    // confirm handler dispatches `activateAbility` with the chosen X.
    const [abilityXChoiceState, setAbilityXChoiceState] = useState<{
        cardInstanceId: string;
        abilityId: string;
        cardName: string;
        oracleText?: string;
        keepPriority: boolean;
        /** CR 107.4f — the Phyrexian split picked before X, when both apply. */
        phyrexianLifePips?: number;
        /** CR 700.2a — the mode(s) a MODAL `{X}` ability locked in before X. */
        chosenModeIds?: string[];
    } | null>(null);

    // CR 107.4f / 602.2b — an activated ability whose cost carries Phyrexian
    // pips: the activator picks, per pip, mana or 2 life as the cost is
    // determined (CR 601.2f), before X and before `activateAbility` is sent.
    const [abilityPhyrexianChoiceState, setAbilityPhyrexianChoiceState] =
        useState<{
            cardInstanceId: string;
            abilityId: string;
            cardName: string;
            oracleText?: string;
            keepPriority: boolean;
            hasX: boolean;
            choices: PhyrexianSplitChoice[];
        } | null>(null);

    function commitAbilityPhyrexian(lifePips: number) {
        const s = abilityPhyrexianChoiceState;
        if (!s) return;
        setAbilityPhyrexianChoiceState(null);
        if (s.hasX) {
            setAbilityXChoiceState({
                cardInstanceId: s.cardInstanceId,
                abilityId: s.abilityId,
                cardName: s.cardName,
                oracleText: s.oracleText,
                keepPriority: s.keepPriority,
                phyrexianLifePips: lifePips,
            });
            return;
        }
        guardMutation(
            activateAbility({
                gameId,
                playerId,
                cardInstanceId: s.cardInstanceId,
                abilityId: s.abilityId,
                keepPriority: s.keepPriority || undefined,
                chosenX: undefined,
                phyrexianLifePips: lifePips,
            })
        );
    }

    // CR 700.2 / 602.2b (issue #1341) — a MODAL activated ability (Umezawa's
    // Jitte) locks its mode in at announcement, BEFORE targets are chosen, so
    // the picker has to run client-side before `activateAbility` is called at
    // all. Mirrors the modal-spell flow in `useHandCardCommit`, reusing the
    // same `<ModePicker>`.
    const [abilityModeChoiceState, setAbilityModeChoiceState] = useState<{
        cardInstanceId: string;
        abilityId: string;
        cardName: string;
        modes: AbilityMode[];
        /** ADR 0094 — the ability's mode cardinality; absent = pick one. */
        modeSelection: ModeSelection | undefined;
        keepPriority: boolean;
        /** CR 107.3a — the activation cost carries a player-chosen `{X}`:
         *  the X dialog follows the mode pick. */
        hasX: boolean;
        oracleText?: string;
    } | null>(null);

    function guardMutation(promise: Promise<unknown>) {
        // Registered as an in-flight game intent for the round-trip so the
        // Space hotkey can't fall through to `passPriority` in the window
        // between dispatching (e.g. an ability activation) and the payment
        // banner / prompt actually rendering — that reflex keystroke used to
        // advance the phase instead (see `pending-intent-store.ts`).
        trackGameIntent(promise).catch((err) => {
            bufferCtx.reportError(err);
        });
    }

    function commitAbilityModes(chosenModeIds: string[]) {
        const s = abilityModeChoiceState;
        if (!s) return;
        setAbilityModeChoiceState(null);
        // CR 700.2a / 107.3a via CR 602.2b — mode first, then X: both are
        // chosen as part of the one activation, so a modal `{X}` ability
        // parks the picked mode(s) on the X dialog, which dispatches both.
        if (s.hasX) {
            setAbilityXChoiceState({
                cardInstanceId: s.cardInstanceId,
                abilityId: s.abilityId,
                cardName: s.cardName,
                oracleText: s.oracleText,
                keepPriority: s.keepPriority,
                chosenModeIds,
            });
            return;
        }
        guardMutation(
            activateAbility({
                gameId,
                playerId,
                cardInstanceId: s.cardInstanceId,
                abilityId: s.abilityId,
                keepPriority: s.keepPriority || undefined,
                chosenX: undefined,
                chosenModeIds,
            })
        );
    }

    // ADR 0094 (issue #2264) — the multi-select half of the ability mode
    // picker, sized from the ability's `ModeSelection` against the viewer's
    // board (an activation has no kicker, CR 601.4 is a casting rule) and each
    // mode's CR 700.2a legality hint. Undefined = the single-mode picker.
    function abilityModePickerMultiSelect(
        s: NonNullable<typeof abilityModeChoiceState>
    ) {
        if (!s.modeSelection) return undefined;
        const source = allPlayers
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === s.cardInstanceId);
        return {
            constraint: modePickerConstraint({
                modes: s.modes,
                selection: s.modeSelection,
                facts: viewerModeSelectionFacts(abilityStateView, viewer),
                isModeLegal: source
                    ? modeLegalityHint(source, abilityStateView)
                    : () => true,
            }),
            onConfirm: commitAbilityModes,
        };
    }

    // --- Interaction modes ---

    const isPayingCast =
        isMe && !!pendingCast && pendingCast.playerId === playerId;

    const isPayingActivation =
        isMe && !!pendingActivation && pendingActivation.playerId === playerId;

    // CR 508.1c/1g — the parked per-attacker MANA attack tax (Propaganda /
    // Collective Restraint): the attacking player taps mana sources toward the
    // tax the same way a cast payment does (via tapForAttackTax).
    const isPayingAttackTax =
        isMe &&
        !!combat?.pendingAttackManaTax &&
        combat.pendingAttackManaTax.playerId === playerId;

    const isInPayment = isPayingCast || isPayingActivation || isPayingAttackTax;

    // CR 602.5e — an "Activate only as an instant" mana ability is no source
    // while a cost is being paid; the server refuses it there.
    const paymentInProgress = isPaymentInProgress({
        pendingCast,
        pendingActivation,
        pendingChoices,
        combat,
    });

    // CR 602.5b — same viewer-visible board snapshot `useBattlefieldVisualState`
    // feeds `hasManaAbility` as `manaGateView`, reused here so the Improvise
    // routing branch below (`handleClick`) agrees with the `canInteract` gate
    // that decided the click was legal in the first place.
    const manaGateView = buildTriggerStateView(
        allPlayers,
        activePlayerId,
        undefined,
        undefined,
        // CR 400.7 — the engine turn, for a mana ability gated on "this land
        // entered this turn" (`sourceEnteredThisTurn`).
        controlContinuity,
        continuousEffects,
        emblems,
        { paymentInProgress }
    );

    /** The FULL viewer-visible board projection every ability-menu gate and
     *  every cost-pick computation reads. One builder, deliberately: the menu
     *  decides an ability is offerable from this view, and `handleActivateAbility`
     *  then computes the cost's candidate set from it — two different views
     *  would let the menu offer an ability whose picker then finds nothing
     *  (issue #2371). Carries the turn-scoped facts a `controlledSinceTurnStart`
     *  / `enteredThisTurn` filter dimension needs (CR 302.6 / 400.7, #1824);
     *  without them those dimensions stay undefined and fail closed.
     *
     *  Built ONCE per render, as a value rather than the function it used to
     *  be (issue #3190). `BoardBattlefield`/`BattlefieldStackFan` call
     *  `renderCard` → `getActivatable` for every permanent, so a per-call
     *  build made a battlefield render do N board-wide view builds — with
     *  each build itself O(N) over the battlefield, N³ work per server push
     *  (measured: 83 permanents, ~135 ms of a ~300 ms main-thread longtask).
     *  Eager like `manaGateView` above, and deliberately NOT a `useMemo`: the
     *  inputs (`allPlayers`, the freshly-built `controlContinuity` literal)
     *  change on every render that matters, so a memo would buy nothing and
     *  only risk handing a stale board to the affordance gates. */
    const abilityStateView = buildTriggerStateView(
        allPlayers,
        activePlayerId,
        cannotActivateAbilitiesThisTurn,
        lifeGainedThisTurn,
        controlContinuity,
        continuousEffects,
        emblems,
        // The sorcery window (CR 307.1) needs an empty stack and the priority
        // holder: the same facts the server's gate reads, so Equip or a
        // loyalty ability is not offered in your own main phase while a spell
        // waits on the stack (issues #10397, #10318).
        { stack: stackItems, priorityPlayerId, paymentInProgress },
        lifeLostThisTurn
    );

    // CR 613.4 — every player with the board's layer input, so the mana helpers
    // below read the P/T the server's own option list reads.
    const manaPlayers = withManaLayers(
        allPlayers,
        activePlayerId,
        emblems,
        continuousEffects,
        engineTurn,
        paymentInProgress
    );

    // CR 106.1 (issue #1889) — `manaPlayers` is handed to `hasManaAbility` below
    // (the same list `getManaChoices` already gets), so this branch agrees with
    // `useBattlefieldVisualState`'s matching gate on a source whose current tap
    // option list is empty (an Everflowing Chalice with no charge counters).

    // A mana choice opened to pay a cast/activation cost belongs to that
    // payment. If the payment ends by another route — the player presses
    // Auto-tap (PaymentBanner), or the cost is cancelled/completed — the picker
    // is stale and must close. Detect the payment window closing and drop the
    // stale picker during render (the React-blessed "adjust state on prop
    // change" pattern, not a setState-in-effect), covering all three cases
    // without cross-component wiring to the Auto-tap button.
    const [prevInPayment, setPrevInPayment] = useState(isInPayment);
    if (isInPayment !== prevInPayment) {
        setPrevInPayment(isInPayment);
        if (!isInPayment && manaChoiceState?.inPayment) {
            setManaChoiceState(null);
        }
    }

    // CR 117.3 — the single priority gate for every activation affordance. It
    // is deliberately NOT scoped to `isMe` (the board being rendered): what
    // matters is that the VIEWER holds priority, whether the permanent is the
    // viewer's own, an opponent's with an "any player may activate" ability
    // (CR 113.3c, Ifh-Bíff Efreet), or an attachment rendered on the other
    // side's board (CR 602.1, Merseine). The per-card controller split in
    // `getActivatable` decides WHICH abilities are offered.
    const viewerHasPriority = priorityPlayerId === playerId;

    const isSelectingTarget = isPermanentSelection(pendingTarget, playerId);

    // Mid-resolution choice targeting a battlefield zone (CR 608.2). The
    // chooser (viewer == activeChoice.playerId) clicks on the battlefield
    // belonging to `zoneOwnerId ?? activeChoice.playerId`. Default behavior
    // — the chooser picks from their own battlefield — keeps `zoneOwnerId`
    // unset. Cross-player picks (e.g. Demonic Hordes: opponent picks one of
    // controller's lands) set `zoneOwnerId` to the zone owner.
    const activeChoice = pendingChoices?.[0];
    const isViewerChoosing =
        !!activeChoice && activeChoice.playerId === playerId;
    const choiceZoneOwnerId = activeChoice
        ? (activeChoice.zoneOwnerId ?? activeChoice.playerId)
        : undefined;
    // `allControllers` choices (CR 707 — Clone / Copy Artifact "any creature /
    // artifact on the battlefield") let the chooser pick from EVERY player's
    // battlefield, so every battlefield is interactive; the per-card filter
    // below still restricts which cards are clickable.
    const isSelectingChoice =
        isViewerChoosing &&
        pendingChoiceRoutesToBattlefield(activeChoice!) &&
        (pendingChoiceSpansAllBattlefields(activeChoice!) ||
            choiceZoneOwnerId === player.id);

    // Unified sacrifice picker (CR 701.21a). Active whenever a SacrificeSelection
    // for this viewer is parked and incomplete — the same structure for a cast
    // additional cost / Drought, an activated-ability sacrifice cost, and the
    // attack-declaration land tax. Routes clicks to selectSacrifice.
    const sacrificeSelection = isMe
        ? activeSacrificeSelection(
              pendingCast,
              pendingActivation,
              combat,
              playerId
          )
        : undefined;
    const isPickingSacrifice = !!sacrificeSelection;

    // Exile additional-cost picker (CR 118.8 / 406, Soul Exchange). Active when
    // this player's pendingCast is waiting for them to exile a permanent.
    // `additionalCost` is exile-only now (the sacrifice branch migrated to the
    // unified sacrifice picker above). Routes clicks to selectAdditionalCost.
    const isPickingAdditionalCost =
        isMe &&
        !!pendingCast &&
        pendingCast.playerId === playerId &&
        !!pendingCast.additionalCost &&
        !pendingCast.additionalCost.pickedId;

    // Activated-ability tap-other cost picker: "tap N untapped permanents
    // matching <filter>" (CR 602.1 / 118.8, Hand of Justice). The sacrifice
    // branch migrated to the unified sacrifice picker above. Eligibility is
    // enforced by `canInteract` (shared visual-state hook, #939); this flag
    // only decides whether a click routes here at all.
    const isPickingActivationCost =
        isMe &&
        !!pendingActivation &&
        pendingActivation.playerId === playerId &&
        !!pendingActivation.tapOtherChoice &&
        pendingActivation.tapOtherChoice.substitutesGeneric === undefined &&
        !isTapOtherChoicePaid(pendingActivation.tapOtherChoice);

    // CR 701.67a — the generic-substitution picker is NOT modal: the mana leg
    // stays payable beside it, so only a candidate is routed to the pick, and
    // only when tapping it for mana is not the better click.
    const isSubstitutingGeneric =
        isMe &&
        !!pendingActivation &&
        pendingActivation.playerId === playerId &&
        !!pendingActivation.tapOtherChoice &&
        genericSubstitutionsLeft(
            pendingActivation.tapOtherChoice,
            pendingActivation.manaCost
        ) > 0;
    const clickPaysGenericByTap = (card: CardInstance) => {
        const toc = pendingActivation?.tapOtherChoice;
        return (
            isSubstitutingGeneric &&
            !!toc &&
            !card.isTapped &&
            card.id !== pendingActivation?.cardInstanceId &&
            !toc.pickedIds.includes(card.id) &&
            matchesPermanentFilter(card, toc.filter, controlContinuity) &&
            // An offer means no mana is owed, so there is no mana tap to prefer.
            (!!pendingActivation?.genericSubstitutionOffer ||
                !clickTapsSubstituteForMana(card, manaGateView, manaPlayers))
        );
    };

    const isSelectingAttackers =
        phase === "DECLARE_ATTACKERS" &&
        !!combat &&
        !combat.confirmed &&
        // While the mana attack tax is parked the declaration is locked pending
        // payment — clicks are taps toward the tax, not attacker toggles.
        !combat.pendingAttackManaTax &&
        isMe &&
        !actingLocked &&
        playerId === activePlayerId;

    // CR 508.1a (issue #1220) — while the active player is declaring attackers,
    // the DEFENDING player's planeswalkers are legal attack targets. This board
    // is the defender's, the viewer is the declaring active player, and at least
    // one attacker has been declared to point at a planeswalker.
    const isAttackTargetBoard =
        phase === "DECLARE_ATTACKERS" &&
        !!combat &&
        !combat.confirmed &&
        !combat.pendingAttackManaTax &&
        !actingLocked &&
        playerId === activePlayerId &&
        player.id !== activePlayerId &&
        // Candidates only while a creature is waiting for its target.
        attackTargetChooser.choosing;

    // The declarer selects from the DEFENDING player's creatures, so the
    // clickable battlefield is always the non-active player's — even under Melee
    // where the attacker is the one choosing.
    const defenderId = allPlayers.find((p) => p.id !== activePlayerId)?.id;
    const isSelectingBlockers =
        phase === "DECLARE_BLOCKERS" &&
        !!combat &&
        !combat.blockersConfirmed &&
        playerId === blockDeclarerId &&
        player.id === defenderId;

    const isBlockerTarget =
        phase === "DECLARE_BLOCKERS" &&
        !!combat &&
        !combat.blockersConfirmed &&
        (!!combat.pendingBlockerId ||
            attackSequence.awaitingBlockers.length > 0) &&
        playerId === blockDeclarerId &&
        player.id !== defenderId;

    // CR 702.22j-k: the player who assigns may be the defender, so gate on the
    // outstanding assigner rather than always the active player.
    const isAssigningDamage =
        (phase === "COMBAT_DAMAGE" || phase === "FIRST_STRIKE_DAMAGE") &&
        !!combat &&
        combat.damageConfirmed === false &&
        isMe &&
        playerId ===
            outstandingDamageAssigner({
                playerId,
                activePlayerId,
                priorityPlayerId: activePlayerId,
                phase,
                combat,
            });

    // --- Combat derived state ---

    const selectedAttackerIds = combat?.attackerIds ?? [];

    // --- Card-level logic ---

    function handleClick(card: CardInstance) {
        if (!viewerOwes || !canInteract(card)) return;

        // CR 602.1 / 118.8 / 605.3c (issue #2371) — a click while the mana
        // ability's tap-other picker is open commits ONE pick; the whole set
        // is dispatched the moment the cost is covered. Modal, mirroring
        // `canInteract`'s own precedence: while this is open nothing else on
        // the board is a legal click.
        if (manaTapOtherPick) {
            const candidate = manaTapOtherPick.candidates.find(
                (c) => c.id === card.id
            );
            if (!candidate) return;
            if (manaTapOtherPick.picked.some((p) => p.id === card.id)) return;
            const picked = [...manaTapOtherPick.picked, candidate];
            if (isTapOtherSelectionComplete(manaTapOtherPick.spec, picked)) {
                submitManaTapOther(
                    manaTapOtherPick.sourceId,
                    manaTapOtherPick.abilityId,
                    picked
                );
                return;
            }
            setManaTapOtherPick({ ...manaTapOtherPick, picked });
            return;
        }

        if (isSelectingChoice) {
            bufferCtx.toggle(card.id);
            return;
        }

        if (isPickingSacrifice) {
            guardMutation(
                selectSacrifice({
                    gameId,
                    playerId,
                    cardInstanceId: card.id,
                })
            );
            return;
        }

        if (isPickingAdditionalCost) {
            guardMutation(
                selectAdditionalCost({
                    gameId,
                    playerId,
                    cardInstanceId: card.id,
                })
            );
            return;
        }

        if (isPickingActivationCost || clickPaysGenericByTap(card)) {
            guardMutation(
                selectActivationCost({
                    gameId,
                    playerId,
                    cardInstanceId: card.id,
                })
            );
            return;
        }

        if (
            isSelectingTarget &&
            pendingTarget &&
            // CR 601.2d — a divide-as-you-choose spell is NOT click-to-target:
            // each legal target carries an on-card [−] N [+] stepper (the divide
            // buffer) and the banner "Deal damage" finalizes. Clicking the card
            // is inert here; the stepper owns assignment.
            pendingTarget.divideTotal === undefined &&
            matchesTargetRequirement(card, pendingTarget.targetType) &&
            // CR 109.1/.3/102.1/202/205/601.2c/613 / 701.26 / 702 (issue #1697) —
            // don't fire selectTarget for a permanent the shared target-filter
            // registry would reject (supertype/subtype/color/tapped/combat
            // role/keyword/power/toughness/mv/controller/sameController);
            // `useBattlefieldVisualState` already dims it, so firing the
            // doomed mutation just surfaces an error toast (#904).
            matchesPermanentTargetFilters(
                card,
                pendingTarget,
                allPlayers,
                activePlayerId,
                controlContinuity,
                emblems,
                combat
            ) &&
            // CR 702.18 / 611 — don't fire selectTarget for a shrouded /
            // "can't be the target" permanent; the server would reject it
            // anyway (#382).
            !isUntargetableByPending(
                allPlayers,
                card,
                pendingTarget.cardInstanceId,
                pendingTarget.kind,
                // CR 405 — a triggered ability's source is an on-stack item.
                stackItems,
                // CR 702.11b — the chooser controls the source; hexproof bars
                // only an opponent's source, never the controller's own.
                pendingTarget.playerId
            ) &&
            // CR 601.2c — don't fire selectTarget for a permanent a
            // target-choice requirement (Flagbearer) bars from THIS pick; the
            // server rejects it and the click would only raise a toast (#904).
            !isBarredByRequiredTargetChoice(pendingTarget, card.id)
        ) {
            guardMutation(
                selectTarget({
                    gameId,
                    playerId,
                    targetType: "permanent",
                    targetId: card.id,
                })
            );
            return;
        }
        if (isSelectingAttackers && isCreature(card)) {
            // CR 508.1d: can't deselect a creature required to attack.
            // Pre-checked for instant feedback off the projected `mustAttack`
            // flag — the server's own answer (`isRequiredAttacker`, the call
            // toggleAttacker's refusal makes), never a local re-derivation.
            const alreadySelected = selectedAttackerIds.includes(card.id);
            // CR 508.1b — with a defending planeswalker the attack target is
            // a choice: the click only marks the creature as awaiting one (no
            // mutation, no arrow). A declared must-attack creature (CR 508.1d)
            // can't be deselected, so its click awaits a retarget instead of
            // erroring. A declared ordinary attacker keeps its deselect.
            if (
                defenderControlsPlaneswalker(allPlayers, activePlayerId) &&
                !attackSequence.active
            ) {
                if (
                    attackSequence.awaiting.includes(card.id) ||
                    !alreadySelected ||
                    card.mustAttack
                ) {
                    attackSequence.toggleAwaiting(card.id);
                    return;
                }
            } else if (attackSequence.active) {
                return;
            }
            if (alreadySelected && card.mustAttack) {
                const name = getDefinition(displayCardId(card)).name;
                const msg = `${name} must attack this combat if able`;
                bufferCtx.reportError(new LocalRefusal(msg));
                return;
            }
            guardMutation(
                toggleAttacker({ gameId, playerId, cardInstanceId: card.id })
            );
            return;
        }
        if (isAttackTargetBoard && isPlaneswalker(card)) {
            // CR 508.1b — every creature awaiting a target (or the "Attack with
            // all" cursor's attacker) goes at this planeswalker.
            attackTargetChooser.assign({
                kind: "planeswalker",
                planeswalkerId: card.id,
            });
            return;
        }
        if (isSelectingBlockers && isCreature(card)) {
            // CR 509.1a — blockers are declared together: a click on an
            // undeclared creature only marks it awaiting its attacker (no
            // mutation, no arrow). An already-assigned blocker keeps its
            // unassign click, and a server-pending one its deselect.
            const assigned =
                (combat?.blockerAssignments[card.id]?.length ?? 0) > 0;
            if (!assigned && combat?.pendingBlockerId !== card.id) {
                attackSequence.toggleAwaitingBlocker(card.id);
                return;
            }
            guardMutation(
                selectBlocker({ gameId, playerId, cardInstanceId: card.id })
            );
            return;
        }
        if (isBlockerTarget && card.isAttacking) {
            if (attackSequence.awaitingBlockers.length > 0) {
                blockerBatch.assign(card.id);
                return;
            }
            guardMutation(
                assignBlockerTarget({
                    gameId,
                    playerId,
                    attackerId: card.id,
                })
            );
            return;
        }

        // CR 702.126 — Improvise: a mana-ability-less artifact reaching this
        // point (canInteract already gated it — useBattlefieldVisualState's
        // matching branch) pays the cast's generic cost by tapping, not by
        // adding mana. Routes to the dedicated pair instead of the mana-tap
        // mutations below, which reject a card with no mana ability outright.
        if (
            isInPayment &&
            isPayingCast &&
            pendingCast &&
            !hasManaAbility(card, manaGateView, manaPlayers) &&
            (card.types?.includes("Artifact") ?? false) &&
            pendingCastHasImprovise(pendingCast, player)
        ) {
            guardMutation(
                (card.isTapped
                    ? untapArtifactForImprovise
                    : tapArtifactForImprovise)({
                    gameId,
                    playerId,
                    cardInstanceId: card.id,
                })
            );
            return;
        }

        // CR 605.1a — a source whose click activates a {T} + tap-other mana
        // ability (Springleaf Drum) is no tap toggle, in a payment or not: the
        // creature to tap is picked first (`handleActivateAbility`).
        const tapOtherTap = card.isTapped
            ? null
            : getClickTapOtherTapManaAbility(card);
        if (tapOtherTap) {
            handleActivateAbility(card.id, tapOtherTap.id, false);
            return;
        }

        // Mana source tap/untap (lands, mox, etc.)
        if (isInPayment) {
            const untapMutation = isPayingCast
                ? untapForPayment
                : isPayingActivation
                  ? untapForActivationPayment
                  : untapForAttackTax;
            if (card.isTapped) {
                guardMutation(
                    untapMutation({
                        gameId,
                        playerId,
                        cardInstanceId: card.id,
                    })
                );
                return;
            }
            if (openManaTapChoice(card)) return;
            if (isPayingCast) {
                // issue #1779 / PRD #1776 T4 — tapForPayment now takes a
                // `payments` batch; a single manual click still submits it as
                // a one-element array (no UX regression — Convex reactivity
                // still drives the "mana pool fills as you tap" feedback per
                // click, since we still fire one mutation per click here).
                guardMutation(
                    tapForPayment({
                        gameId,
                        playerId,
                        payments: [{ cardInstanceId: card.id }],
                    })
                );
            } else {
                const tapMutation = isPayingActivation
                    ? tapForActivationPayment
                    : tapForAttackTax;
                guardMutation(
                    tapMutation({
                        gameId,
                        playerId,
                        cardInstanceId: card.id,
                    })
                );
            }
        } else {
            if (card.isTapped || !openManaTapChoice(card)) {
                // CR 605.3a — a mana ability with no {T} (Wall of Roots'
                // counter, Farrelite Priest's {1}) is not a tap toggle:
                // `tapUntap` would tap the source for nothing or refuse. Route
                // it through the mana-ability activation path.
                const entry = getManaCostMenuAbility(
                    card,
                    abilityStateView,
                    phase
                );
                const taplessCost = entry
                    ? getEffectiveClientAbilities(card).find(
                          (a) => a.id === entry.id
                      )?.cost
                    : undefined;
                if (
                    entry &&
                    taplessCost &&
                    !taplessCost.tap &&
                    !taplessCost.sacrifice
                ) {
                    handleActivateAbility(card.id, entry.id, false);
                    return;
                }
                guardMutation(
                    tapUntap({ gameId, playerId, cardInstanceId: card.id })
                );
            }
        }
    }

    /** Opens the mana choice of a source the click did not go through the Card
     *  Menu for. False when its tap has nothing to choose. */
    function openManaTapChoice(card: CardInstance): boolean {
        const plan = planCardClick({
            card,
            activatable: [],
            canTapForMana: true,
            players: manaPlayers,
        });
        if (plan.kind !== "menu") return false;
        setManaChoiceState({ cardId: card.id, plan, inPayment: isInPayment });
        return true;
    }

    /** What a left click on this permanent does (PRD #11621 §B). While the
     *  click is a pick or a declaration (CR 508.1 / 509.1 / 601.2c), it is
     *  nothing else: a multi-colour source like Birds of Paradise is declared
     *  as a blocker, a Treasure is sacrificed, and no menu opens. */
    function getClickPlan(card: CardInstance): ClickPlan {
        if (!viewerOwes) return { kind: "today" };
        const clickIsPick =
            !!manaTapOtherPick ||
            isSelectingChoice ||
            isSelectingTarget ||
            isSelectingAttackers ||
            isAttackTargetBoard ||
            isSelectingBlockers ||
            isBlockerTarget ||
            isAssigningDamage ||
            // Payment Park pickers: a legal candidate's click is the pick, even
            // when it has a mana ability. `canInteract` already narrows these
            // states to the candidates.
            ((isPickingSacrifice ||
                isPickingAdditionalCost ||
                isPickingActivationCost ||
                clickPaysGenericByTap(card)) &&
                canInteract(card));
        const plan = planCardClick({
            card,
            activatable: getActivatable(card),
            canTapForMana:
                !clickIsPick &&
                isMe &&
                card.controllerId === playerId &&
                !card.isTapped &&
                canInteract(card),
            players: manaPlayers,
        });
        return plan.kind === "menu" && isInPayment
            ? { ...plan, paying: true }
            : plan;
    }

    /** Carries out one mana option: the tap (toward the cost being paid, or
     *  into the pool) or the tapless activation (CR 605.1a). */
    function submitManaOption(
        cardInstanceId: string,
        abilityId: string,
        option: MenuManaOption,
        tapOtherIds?: string[]
    ) {
        if (option.route === "activate") {
            guardMutation(
                activateManaAbility({
                    gameId,
                    playerId,
                    cardInstanceId,
                    abilityId,
                    manaChoiceIndex: option.index,
                    ...(tapOtherIds ? { tapOtherIds } : {}),
                })
            );
            return;
        }
        withForageHalf(
            cardInstanceId,
            option.index === undefined
                ? undefined
                : manaTapAbilityId(cardInstanceId, option.index),
            (forageHalf) => tapManaOption(cardInstanceId, option, forageHalf)
        );
    }

    /** The tap-route mana mutation for whichever window is open. */
    function tapManaOption(
        cardInstanceId: string,
        option: MenuManaOption,
        forageHalf: ForageHalf | undefined
    ) {
        const args = {
            gameId,
            playerId,
            cardInstanceId,
            manaChoiceIndex: option.index,
            ...(forageHalf ? { forageHalf } : {}),
        };
        if (isPayingCast) {
            // issue #1779 / PRD #1776 T4 — batched shape.
            guardMutation(
                tapForPayment({
                    gameId,
                    playerId,
                    payments: [
                        {
                            cardInstanceId,
                            manaChoiceIndex: option.index,
                            ...(forageHalf ? { forageHalf } : {}),
                        },
                    ],
                })
            );
        } else if (isPayingActivation) {
            guardMutation(tapForActivationPayment(args));
        } else if (isPayingAttackTax) {
            guardMutation(tapForAttackTax(args));
        } else {
            guardMutation(tapUntap(args));
        }
    }

    /** Opens the choice of a tapless mana ability (CR 605.1a). */
    function openActivatedManaChoice(
        cardInstanceId: string,
        ability: ActivatableAbility,
        choices: readonly MenuManaOption["mana"][],
        tapOtherIds?: string[]
    ) {
        setManaChoiceState({
            cardId: cardInstanceId,
            plan: {
                kind: "menu",
                items: [
                    {
                        id: ability.id,
                        oracleText: ability.oracleText,
                        mana: choices.map((mana, index) => ({
                            index,
                            mana,
                            route: "activate" as const,
                            costLabel: null,
                        })),
                    },
                ],
            },
            inPayment: false,
            tapOtherIds,
        });
    }

    /** CR 701.61a — runs `dispatch` with the forage half: asked when both are
     *  payable, otherwise left to the server (one open half is no choice). */
    function withForageHalf(
        cardInstanceId: string,
        abilityId: string | undefined,
        dispatch: (forageHalf?: ForageHalf) => void
    ) {
        const card = allPlayers
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === cardInstanceId);
        const forages =
            card !== undefined && abilityCostsForage(card, abilityId);
        if (
            !forages ||
            openForageHalvesInView(card.controllerId, card.id, abilityStateView)
                .length < 2
        ) {
            dispatch();
            return;
        }
        setForageChoiceState({ cardId: cardInstanceId, dispatch });
    }

    /** The mana ability a unified choice index of a permanent belongs to. */
    function manaTapAbilityId(
        cardInstanceId: string,
        index: number
    ): string | undefined {
        const card = manaPlayers
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === cardInstanceId);
        return card && manaOptionAbilityId(card, index, manaPlayers);
    }

    // --- Activated abilities ---

    function getActivatable(card: CardInstance): ActivatableAbility[] {
        // CR 605.3a / 608.2g — while a may-pay choice asks the viewer for mana,
        // their own mana abilities (and only those) are activatable whatever
        // their cost, through `activateManaAbility` — the same menu entry the
        // priority window offers. Nothing else is: the choice still freezes
        // every non-mana ability.
        //
        // CR 702.132a — the player Assist named is in such a window while
        // someone else's `pendingCast` stands.
        if (
            (!pendingCast || pendingChoices?.[0]?.assistPayment) &&
            !pendingActivation &&
            !pendingTarget &&
            !manaTapOtherPick &&
            isManaPaymentChoiceWindow(pendingChoices?.[0], playerId)
        ) {
            if (card.controllerId !== playerId) return [];
            const entry = getManaCostMenuAbility(card, abilityStateView, phase);
            return entry
                ? [{ id: entry.id, oracleText: entry.oracleText }]
                : [];
        }
        // Activation is blocked entirely while any payment/target/choice is in
        // progress, regardless of whose permanent this is.
        if (
            pendingCast ||
            pendingActivation ||
            pendingTarget ||
            manaTapOtherPick ||
            (pendingChoices && pendingChoices.length > 0)
        ) {
            return [];
        }
        // CR 602.5b — viewer-visible state fed to each ability's `canActivate`
        // predicate so player/board-reading gates (Library of Alexandria's
        // seven-card hand, Pestilence's creature-present, Nettling Imp's
        // active-player check) evaluate correctly as a UI hint (#436). Server
        // validation against the full GameState remains authoritative.
        // CR 302.6 / 400.7 (issue #1824) — `controlContinuity` is what lets
        // the reducer pre-derive each permanent's `controlledSinceTurnStart`,
        // which `hasBattlefieldTargetCandidate` needs to answer "does this
        // targeting ability have ANY legal target" for Norritt / Arcum's
        // Whistle. Without it the dimension stays undefined and the gate fails
        // open, offering the ability on a board where every candidate entered
        // this turn — a dead menu entry the server then rejects.
        const stateView = abilityStateView;
        // CR 113.3c — on a permanent the viewer does NOT control, only
        // "any player may activate" / "opponents only" / "the enchanted
        // creature's controller may activate" abilities are offered, and only
        // while the viewer holds priority. Controller-only abilities and mana
        // abilities stay hidden there.
        //
        // The split is on the CARD's controller, not on which board renders it:
        // an attached permanent rides its HOST's board, so an Aura the viewer
        // controls on an opponent's creature is drawn on the opponent's side
        // (and an opponent's Aura on the viewer's creature on the viewer's
        // side). Keying off the board's `isMe` hid the viewer's own abilities on
        // the first, and offered the opponent's controller-only abilities on the
        // second — where clicking silently did nothing (Merseine).
        if (card.controllerId !== playerId) {
            if (!viewerHasPriority) return [];
            // CR 119.4 — the viewer (not the permanent's controller) pays a
            // non-controller ability's life cost, so gate on the viewer's life.
            return getAnyPlayerStackAbilities(
                card,
                phase,
                stateView,
                viewer.life,
                playerId
            );
        }
        if (!viewerHasPriority) {
            return [];
        }
        // CR 508.1 / 509.1 — declaring attackers and declaring blockers are
        // turn-based actions: no player has priority while they're in
        // progress, so no activated ability (including mana abilities) can
        // be used. Priority opens only after the choice is locked in
        // (CR 508.2 / 509.2).
        if (phase === "DECLARE_ATTACKERS" && combat && !combat.confirmed) {
            return [];
        }
        if (
            phase === "DECLARE_BLOCKERS" &&
            combat &&
            !combat.blockersConfirmed
        ) {
            return [];
        }
        // Jandor's Ring discard cost (CR 118.3): payable only while the
        // controller's last-drawn-this-turn card is still in hand.
        const canDiscardLastDrawn =
            viewer.lastDrawnCardId !== undefined &&
            viewer.hand.some(
                (c) => c !== null && c.id === viewer.lastDrawnCardId
            );
        const stack = getStackAbilities(
            card,
            phase,
            canDiscardLastDrawn,
            stateView,
            // CR 119.4 — controller's own ability: the controller (the viewer on
            // this path, by the `card.controllerId` split above) pays the life
            // cost.
            viewer.life,
            // CR 602.1 / 118.3 — the `discardFilter` cost (Survival of the
            // Fittest) is always paid from the CONTROLLER's own hand; the
            // viewer IS the controller here, so this is the real (non-nulled)
            // hand.
            viewer.hand.filter((c): c is CardInstance => c !== null),
            playerId,
            // CR 118.3 — the `exileTopOfLibrary` cost is paid from the
            // controller's (the viewer's) own library.
            libraryCount(viewer.library)
        );
        // When a card carries BOTH a mana ability and at least one stack
        // ability (Basalt Monolith, Mana Vault), surface the mana ability as
        // an explicit menu entry too — otherwise a left click would silently
        // tap-for-mana and then the {3}: Untap option still appears, which
        // confuses the player. The mana ability is gated by the same
        // tap/sickness rules `canInteract` already enforces for a direct tap.
        // When the card is already tapped from this mana ability (and mana is
        // not yet committed to a cost), the same entry flips to a refund —
        // `tapUntap` toggles in both directions so reusing the ability id is
        // sufficient on the server side; only the label changes here.
        // CR 605.1a / 601.2f / 605.3c (issue #1179) — the mana ability that
        // must NOT be a silent left-click tap-for-mana (a cost-bearing one, or
        // one with no {T}/sacrifice component to tap through at all). Selecting
        // it routes through the colour picker, the tap-other picker, `tapUntap`
        // (tap) or `activateManaAbility` (non-tap) in `handleActivateAbility`,
        // so the cost is charged / the choice is resolved. Independent of the
        // plain `getActivatedManaMenuEntry` tap toggle below (free-to-activate,
        // no-mana-cost TAP mana sources). Repeatable, so always offered.
        //
        // The predicate — including its post-layer read and the CR 602.1 /
        // 118.8 `tapOtherFilter` affordability gate — lives in
        // `getManaCostMenuAbility` (`lib/card-utils.ts`), where the catalogue
        // affordability sweep can reach it; see that helper's doc comment.
        const manaCostAbility = getManaCostMenuAbility(card, stateView, phase);
        const manaCostEntry: ActivatableAbility[] = manaCostAbility
            ? [
                  {
                      id: manaCostAbility.id,
                      oracleText: manaCostAbility.oracleText,
                  },
              ]
            : [];
        // The plain tap-for-mana toggle (Basalt Monolith / Mana Vault: surfaced
        // as a menu entry only when a stack ability co-exists, so a click isn't
        // ambiguous). A cost-bearing mana ability is already in `manaCostEntry`,
        // so never double-list it here.
        const mana = getActivatedManaMenuEntry(card, stateView);
        const manaToggle =
            mana && mana.id !== manaCostAbility?.id ? mana : null;
        // Issue #1908 — with no stack ability the free toggle is redundant on
        // its own (a left click taps), but beside a cost-bearing mana entry it
        // is the only way to reach the free ability, so keep falling through.
        if (stack.length === 0 && manaCostEntry.length === 0) return [];
        if (!manaToggle) return [...manaCostEntry, ...stack];
        if (card.isTapped) {
            if (!canRefundManaTap(card, viewer))
                return [...manaCostEntry, ...stack];
            return [
                { id: manaToggle.id, oracleText: "Untap and refund mana" },
                ...manaCostEntry,
                ...stack,
            ];
        }
        // CR 302.6 (issue #2021) — sickness withholds the mana entry only when
        // the activation actually pays a {T}. Tinder Wall ("Sacrifice this
        // creature: Add {R}{R}." next to its {R}-sacrifice damage ability) is
        // exactly the shape this menu exists for, and it is summoning sick the
        // turn it is cast.
        if (
            isTapLockedBySummoningSickness(card) &&
            manaActivationRequiresTap(card)
        )
            return [...manaCostEntry, ...stack];
        return [manaToggle, ...manaCostEntry, ...stack];
    }

    /** Fires a NON-stack mana ability with its FINISHED tap-other pick set
     *  (CR 602.1 / 605.3c, issue #2371). One mutation call carries both, so
     *  there is no window in which the cost is half-paid: `activateManaAbility`
     *  validates every pick before tapping any of them
     *  (`payTapOtherAbilityCost`, `convex/game.ts`) and a rejection leaves the
     *  board untouched. The parked pick clears first either way — a server
     *  rejection surfaces through `guardMutation`'s toast like every other
     *  doomed dispatch, and leaving the picker open on a stale board would
     *  strand the player in a modal click mode. */
    function submitManaTapOther(
        cardInstanceId: string,
        abilityId: string,
        picks: readonly TapOtherCandidate[]
    ) {
        setManaTapOtherPick(null);
        const tapOtherIds = picks.map((p) => p.id);
        // CR 605.1a / 106.1 — a choice output (Springleaf Drum's "one mana of
        // any color") still owes its colour: the picker carries the picks to
        // the same single dispatch.
        const source = allPlayers
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === cardInstanceId);
        const choices = source
            ? getNonTapManaChoices(source, manaPlayers)
            : null;
        if (choices) {
            openActivatedManaChoice(
                cardInstanceId,
                { id: abilityId, oracleText: "" },
                choices,
                tapOtherIds
            );
            return;
        }
        guardMutation(
            activateManaAbility({
                gameId,
                playerId,
                cardInstanceId,
                abilityId,
                tapOtherIds,
            })
        );
    }

    function handleActivateAbility(
        cardInstanceId: string,
        abilityId: string,
        keepPriority: boolean,
        /** The mana option picked in the Card Menu's own row. */
        option?: MenuManaOption
    ) {
        if (option) {
            submitManaOption(cardInstanceId, abilityId, option);
            return;
        }
        // CR 305.6 — a land's own basic-type mana, which no ability declares.
        if (abilityId === INTRINSIC_LAND_MANA_ID) {
            guardMutation(tapUntap({ gameId, playerId, cardInstanceId }));
            return;
        }
        // Scan EVERY battlefield, not just this board's: an attached permanent
        // is rendered on its HOST's board while it lives in its own
        // controller's `battlefield` array, so an Aura across the control
        // boundary (an opponent's Merseine on the viewer's creature) was not
        // found here and the click returned silently — no mutation, no error,
        // no feedback at all.
        const card = allPlayers
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === cardInstanceId);
        if (!card) return;
        // Issue #1735 — `def` here only ever feeds a DISPLAY name (the mode /
        // X-choice dialog's `cardName`, below); the ability lookup itself
        // stays on `getEffectiveClientAbilities(card)`, which reads the
        // honest `card.card.id`. `displayCardId` lets a face-down permanent
        // with a surviving GRANTED ability (layer 6 — the only way a
        // face-down permanent has an activated ability at all) show its
        // controller the real card's name rather than the vanilla sentinel's.
        const def = getDefinition(displayCardId(card));
        // POST-LAYER set (CR 113.1 / 611.2a, issue #1880) — the SAME effective
        // list `getActivatedManaMenuEntry` / `canRefundManaTap` /
        // `manaCostAbility` offer the entry from. Resolving against the PRINTED
        // `def.activatedAbilities` left a GRANTED mana ability's id unmatched:
        // `ability` was undefined, the `!ability.useStack` mana routing below
        // was skipped, and the click dispatched `activateAbility`, which throws
        // "Use tapUntap for mana abilities" server-side.
        const ability = getEffectiveClientAbilities(card).find(
            (a) => a.id === abilityId
        );
        // Mana ability selected from the menu (useStack:false) — route through
        // the mana-ability flow (`tapUntap`, or the mana picker for sources
        // with `manaChoices`) instead of the activated-ability mutation.
        if (ability && !ability.useStack) {
            // CR 605.1a / 605.3c (issue #1179) — a NON-tap, non-sacrifice
            // mana ability (Farrelite Priest's mana cost, or Vivi Ornitier's
            // free "{0}:") is not a tap toggle: it resolves immediately via
            // `activateManaAbility` rather than `tapUntap`. When it ALSO
            // declares a runtime CHOICE (Vivi's {U}/{R} split), open the
            // picker first and submit the chosen index alongside the
            // mutation instead of firing it directly.
            // CR 605.1a — "{T}, Tap an untapped creature you control"
            // (Springleaf Drum) rides the same tap-other flow: the server's tap
            // route refuses it, `activateManaAbility` pays both legs.
            // CR 701.10f — so does a {T} ability whose mana only its script
            // knows (Doubling Cube).
            const tapsOffTheToggle = tapsSourceOffTheToggle(ability);
            if (
                tapsOffTheToggle &&
                (card.isTapped || isTapLockedBySummoningSickness(card))
            )
                return;
            if (
                (!ability.cost.tap || tapsOffTheToggle) &&
                !ability.cost.sacrifice
            ) {
                // CR 602.1 / 118.8 (issue #2371) — "Tap an untapped artifact
                // you control" as this mana ability's own cost. The server
                // wants the WHOLE pick set up front (`tapOtherIds`), so the
                // picks are collected client-side first: auto-committed when
                // the board leaves no real choice, otherwise parked for the
                // player to click (the "auto-resolve a zero-branch choice"
                // convention every other picker follows).
                if (ability.cost.tapOtherFilter) {
                    const spec = ability.cost.tapOtherFilter;
                    // The SAME view `getManaCostMenuAbility` gated the menu
                    // entry on — see `abilityStateView`.
                    const candidates = tapOtherCostCandidates(
                        spec,
                        card.id,
                        playerId,
                        abilityStateView
                    );
                    // CR 602.5b — unpayable cost, unactivatable ability. The
                    // menu gate (`getManaCostMenuAbility`) already withholds
                    // the entry; this is the belt to its braces, never a
                    // doomed dispatch.
                    if (!canPayTapOtherCost(spec, candidates)) return;
                    if (isTapOtherPickForced(spec, candidates)) {
                        submitManaTapOther(card.id, abilityId, candidates);
                        return;
                    }
                    setManaTapOtherPick({
                        sourceId: card.id,
                        abilityId,
                        spec,
                        candidates,
                        picked: [],
                    });
                    return;
                }
                const nonTapChoices = getNonTapManaChoices(card, manaPlayers);
                if (nonTapChoices) {
                    openActivatedManaChoice(card.id, ability, nonTapChoices);
                    return;
                }
                guardMutation(
                    activateManaAbility({
                        gameId,
                        playerId,
                        cardInstanceId: card.id,
                        abilityId,
                    })
                );
                return;
            }
            if (openManaTapChoice(card)) return;
            guardMutation(
                tapUntap({ gameId, playerId, cardInstanceId: card.id })
            );
            return;
        }
        // CR 107.3 / 601.2b: if the ability has X in its mana cost, the
        // activator chooses X before announcement. Open the in-game cost dialog
        // (same one the spell-cast path uses); the confirm handler dispatches
        // `activateAbility` with the chosen X.
        // CR 700.2 / 601.2b — the mode comes FIRST, before X and before
        // targets: only the chosen mode's target requirement is declared
        // (CR 700.2d), and the server rejects an activation of a modal
        // ability with no `chosenModeId`.
        const hasX =
            ability?.cost.mana?.X !== undefined &&
            typeof ability.cost.mana.X === "string";
        if (ability?.modes && ability.modes.length > 0) {
            setAbilityModeChoiceState({
                cardInstanceId,
                abilityId,
                cardName: def.name,
                modes: ability.modes,
                modeSelection: ability.modeSelection,
                keepPriority,
                hasX,
                oracleText: ability.oracleText,
            });
            return;
        }
        const phyrexianChoices = activationPhyrexianChoices(
            ability,
            viewer.life
        );
        if (phyrexianChoices.length > 0) {
            setAbilityPhyrexianChoiceState({
                cardInstanceId,
                abilityId,
                cardName: def.name,
                oracleText: ability?.oracleText,
                keepPriority,
                hasX,
                choices: phyrexianChoices,
            });
            return;
        }
        if (hasX) {
            setAbilityXChoiceState({
                cardInstanceId,
                abilityId,
                cardName: def.name,
                oracleText: ability?.oracleText,
                keepPriority,
            });
            return;
        }
        // A second activation fired inside the first one's round trip is a
        // doomed dispatch ("Another ability is already being activated") — the
        // menu gate above (`getActivatable`) can only see server state that has
        // already arrived. NOT applied to the mana / payment mutations below:
        // tapping several sources toward one cost is a legitimate burst of
        // concurrent dispatches.
        if (hasPendingGameIntent()) return;
        // CR 733.2a — the plain activation is a choice a shortcut can name.
        recordShortcutStep(
            { kind: "activate-ability", cardInstanceId, abilityId },
            game.stackCount === 0
        );
        withForageHalf(cardInstanceId, abilityId, (forageHalf) =>
            guardMutation(
                activateAbility({
                    gameId,
                    playerId,
                    cardInstanceId,
                    abilityId,
                    keepPriority: keepPriority || undefined,
                    chosenX: undefined,
                    ...(forageHalf ? { forageHalf } : {}),
                })
            )
        );
    }

    // --- Overlays (mana choice + activation dialogs) ---
    // Bundled as one node so each board mounts the interaction surfaces where
    // its layout needs them (classic: battlefield root; spatial: board root).
    const overlays = (
        <>
            {manaTapOtherPick && !isDesktop && (
                <ManaTapOtherBanner
                    pick={manaTapOtherPick}
                    source={player.battlefield.find(
                        (c) => c.id === manaTapOtherPick.sourceId
                    )}
                    onCancel={() => setManaTapOtherPick(null)}
                />
            )}
            {forageChoiceState && (
                <CardChoiceMenu
                    items={(["exile", "sacrifice"] as const).map((half) => ({
                        id: half,
                        oracleText: FORAGE_HALF_LABEL[half],
                        mana: [],
                    }))}
                    anchor={permanentElement(forageChoiceState.cardId)}
                    title="Forage"
                    onSelect={(item) => {
                        const { dispatch } = forageChoiceState;
                        setForageChoiceState(null);
                        dispatch(item.id as ForageHalf);
                    }}
                    onClose={() => setForageChoiceState(null)}
                />
            )}
            {manaChoiceState && (
                <CardChoiceMenu
                    items={manaChoiceState.plan.items}
                    anchor={permanentElement(manaChoiceState.cardId)}
                    onSelect={(ability, _keepPriority, option) => {
                        const { cardId, tapOtherIds } = manaChoiceState;
                        setManaChoiceState(null);
                        const picked = option ?? ability.fixedMana;
                        if (picked)
                            submitManaOption(
                                cardId,
                                ability.id,
                                picked,
                                tapOtherIds
                            );
                    }}
                    onClose={() => setManaChoiceState(null)}
                />
            )}
            {abilityModeChoiceState && (
                <ModePicker
                    modes={abilityModeChoiceState.modes}
                    card={player.battlefield.find(
                        (c) => c.id === abilityModeChoiceState.cardInstanceId
                    )}
                    cardName={abilityModeChoiceState.cardName}
                    anchor={permanentElement(
                        abilityModeChoiceState.cardInstanceId
                    )}
                    onSelect={(modeId) => commitAbilityModes([modeId])}
                    multiSelect={abilityModePickerMultiSelect(
                        abilityModeChoiceState
                    )}
                    onClose={() => setAbilityModeChoiceState(null)}
                />
            )}
            {abilityPhyrexianChoiceState && (
                <PhyrexianPicker
                    choices={abilityPhyrexianChoiceState.choices}
                    cardName={abilityPhyrexianChoiceState.cardName}
                    anchor={permanentElement(
                        abilityPhyrexianChoiceState.cardInstanceId
                    )}
                    onSelect={commitAbilityPhyrexian}
                    onClose={() => setAbilityPhyrexianChoiceState(null)}
                />
            )}
            {abilityXChoiceState && (
                <CastCostDialog
                    open
                    card={player.battlefield.find(
                        (c) => c.id === abilityXChoiceState.cardInstanceId
                    )}
                    cardName={abilityXChoiceState.cardName}
                    subtitle={abilityXChoiceState.oracleText}
                    askX
                    onConfirm={({ chosenX }) => {
                        const s = abilityXChoiceState;
                        setAbilityXChoiceState(null);
                        guardMutation(
                            activateAbility({
                                gameId,
                                playerId,
                                cardInstanceId: s.cardInstanceId,
                                abilityId: s.abilityId,
                                keepPriority: s.keepPriority || undefined,
                                chosenX,
                                phyrexianLifePips: s.phyrexianLifePips,
                                ...(s.chosenModeIds
                                    ? { chosenModeIds: s.chosenModeIds }
                                    : {}),
                            })
                        );
                    }}
                    onCancel={() => setAbilityXChoiceState(null)}
                />
            )}
        </>
    );

    // Whether a per-instance battlefield SELECTION is active for THIS player's
    // board — a mid-resolution `choose-permanents` pick (Frantic Search's untap),
    // a sacrifice cost (Fireblast's two Mountains), an exile additional cost, an
    // activated-ability tap-other cost, or a NON-stack mana ability's tap-other
    // cost (Urza, Lord High Artificer). When true the board must UN-STACK
    // identical permanents (like the divide-target case) so each candidate gets
    // its own slot and its selection ring is visible — a selected card can't read
    // as "picked" while buried in a fan of identical copies.
    //
    // `manaTapOtherPick` is the one member that is CLIENT-LOCAL state (every
    // other picker is server-parked, so opening it also changes `player`, which
    // re-renders the board's card nodes). `board-battlefield.tsx` bakes each
    // card's `getVisualState` / `getActivatable` result into a memoised node
    // keyed partly on this flag, so omitting it left the whole board frozen on
    // its pre-picker nodes: no candidate ring, and every candidate keeping the
    // ability-menu click binding it had before the picker opened (issue #2371
    // follow-up — clicking the artifact opened ITS menu instead of paying).
    const isSelectingOnThisBoard =
        isSelectingChoice ||
        isPickingSacrifice ||
        isPickingAdditionalCost ||
        isPickingActivationCost ||
        isSubstitutingGeneric ||
        !!manaTapOtherPick;

    return {
        getVisualState,
        canInteract,
        handleClick,
        getActivatable,
        getClickPlan,
        handleActivateAbility,
        isSelectingOnThisBoard,
        overlays,
        clicksInert: !viewerOwes,
    };
}

/** The permanent on screen, for a menu glued to it; null when it has none. */
function permanentElement(cardId: string): Element | null {
    return document.querySelector(`[data-arrow-anchor-permanent="${cardId}"]`);
}
