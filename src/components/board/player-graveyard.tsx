// surface-form: card-menu
import { usePlainPriorityWindow } from "~/hooks/usePlainPriorityWindow";
import {
    cardHasLegalAction,
    graveyardActionSources,
} from "~/lib/card-actionable";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import GraveyardIcon from "../icons/graveyard-icon";
import type { Player } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { usePileActions, NO_PILE_ACTIONS } from "~/hooks/usePileActionsContext";
import { usePileBrowseMenu } from "~/hooks/usePileBrowseMenu";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { useMinimizedChoice } from "~/hooks/useMinimizedChoice";
import {
    graveyardChoiceCards,
    isGraveyardChoiceActive,
} from "~/lib/graveyard-choice";
import { isEligibleGraveyardPile } from "~/lib/graveyard-targets";
import {
    buildTriggerStateView,
    getGraveyardStackAbilities,
    mayPayRequiredGraveyardReturns,
} from "~/lib/card-utils";
import CardsPile from "./cards-pile";
import { useZoneTargetCaption } from "~/hooks/useZoneTargetCaption";
import { useArrowNodeHover } from "~/hooks/useArrowNodeHover";
import { zonePileNodeId } from "~/lib/target-arrow-geometry";
import GraveyardFlashbackButton from "./graveyard-flashback-button";
import GraveyardPlayLandButton from "./graveyard-play-land-button";
import GraveyardActivateButton from "./graveyard-activate-button";
import LibrarySearchConfirm from "./library-search-confirm";
import MayPayGraveyardConfirm from "./may-pay-graveyard-confirm";

export default function PlayerGraveyard({
    player,
    open,
    onOpenChange,
}: {
    player: Player;
    /** Controlled-open (portrait chip, #336). When set the collapsed stack is
     *  suppressed and the chip drives the reveal dialog. */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}) {
    const {
        gameId,
        playerId,
        pendingTarget,
        pendingChoices,
        phase,
        activePlayerId,
        allPlayers,
        cannotActivateAbilitiesThisTurn,
        continuousEffects,
        emblems,
        stackItems,
        priorityPlayerId,
    } = useGameContext();
    const selectTarget = useMutation(api.game.selectTarget);
    // Issue #9326 — position numbers (and the targeting sources' thumbnails)
    // while something on the stack targets a card in this graveyard; hovering
    // the pile focuses every relationship pointing into it.
    const targetCaption = useZoneTargetCaption(player, "graveyard");
    const pileHover = useArrowNodeHover(zonePileNodeId("graveyard", player.id));
    const bufferCtx = usePendingChoiceBuffer();
    const { isMinimized, minimize } = useMinimizedChoice();
    // The graveyard tile carries NO built-in context menu on the GRE board —
    // the fallback is the empty set, so absent a `PileActionsProvider` the
    // markup below is byte-for-byte what it was (issue #2169).
    const pileActions = usePileActions(player, "graveyard", NO_PILE_ACTIONS);
    // Issue #2345 — the collapsed tile's own click must defer to this menu
    // (rather than opening the browse dialog itself) whenever the menu
    // exists; browsing becomes the menu's own first item.
    const {
        menuActions,
        open: pileBrowseOpen,
        onOpenChange: pileBrowseOnOpenChange,
        hasContextMenu,
    } = usePileBrowseMenu(pileActions, open, onOpenChange);

    // CR 400.7 / 109.2: this graveyard accepts target clicks only when (a) a
    // target selection is in progress, (b) it's targeting the graveyard zone,
    // (c) the chooser is the local viewer, and (d) this pile's owner matches
    // the controller-relationship filter, per the shared registry check.
    const isGraveyardTarget =
        !!pendingTarget &&
        pendingTarget.zone === "graveyard" &&
        pendingTarget.playerId === playerId &&
        isEligibleGraveyardPile(
            pendingTarget,
            player.id,
            playerId,
            activePlayerId
        );

    // CR 608.2 — mid-resolution graveyard pick (Recall): the active choice
    // returns N cards from this (the chooser's own) graveyard to hand. The
    // pile switches from `selectTarget` routing to the buffered-choice path,
    // mirroring the library search picker (forceOpen modal + Done footer;
    // the ordered fan since issue #9874).
    const head = pendingChoices?.[0];
    const isGraveyardChoice = isGraveyardChoiceActive(head, player, playerId);

    // CR 118.3 / 118.12a — a may-pay graveyard leg picks exactly the leg's
    // `count` (the may-pay entry's own `count` is its yes/no answer, 1).
    const isMayPayGraveyardPick = isGraveyardChoice && head!.kind === "may-pay";
    const choiceCount = isMayPayGraveyardPick
        ? mayPayRequiredGraveyardReturns(head!.cost)
        : isGraveyardChoice
          ? head!.count
          : 1;
    const choiceMin =
        typeof choiceCount === "number" ? choiceCount : choiceCount.min;
    const choiceMax =
        typeof choiceCount === "number" ? choiceCount : choiceCount.max;
    const eligibleIds =
        isGraveyardChoice && head!.candidateIds
            ? new Set(head!.candidateIds)
            : undefined;

    const onCardClick = isGraveyardChoice
        ? (card: { id: string }) => {
              if (eligibleIds && !eligibleIds.has(card.id)) return;
              if (bufferCtx.buffer.includes(card.id)) {
                  bufferCtx.toggle(card.id);
                  return;
              }
              if (bufferCtx.buffer.length >= choiceMax) {
                  if (choiceMax === 1) {
                      bufferCtx.clear();
                      bufferCtx.toggle(card.id);
                  }
                  return;
              }
              bufferCtx.toggle(card.id);
          }
        : isGraveyardTarget
          ? (card: { id: string }) =>
                void selectTarget({
                    gameId,
                    playerId,
                    targetType: "graveyard-card",
                    targetId: card.id,
                    targetPlayerId: player.id,
                })
          : undefined;

    // Issue #6917 — the `actionable` ring: the cards whose Flashback / play /
    // graveyard-ability button below would be enabled, decided by the SAME
    // predicate and source builder those buttons read, in a plain Priority
    // window and never while a graveyard pick or target owns the pile.
    const priorityWindowOpen = usePlainPriorityWindow();
    const graveyardStateView = buildTriggerStateView(
        allPlayers,
        activePlayerId,
        cannotActivateAbilitiesThisTurn,
        undefined,
        undefined,
        continuousEffects,
        emblems,
        // CR 307.1 (issue #10318) — a sorcery-speed graveyard ability is not
        // offered while the stack is non-empty or another player holds priority.
        { stack: stackItems, priorityPlayerId }
    );
    const actionableIds =
        player.id === playerId && !isGraveyardChoice && !isGraveyardTarget
            ? new Set(
                  player.graveyard
                      .filter((card) =>
                          cardHasLegalAction(
                              priorityWindowOpen,
                              graveyardActionSources(
                                  card,
                                  getGraveyardStackAbilities(
                                      card,
                                      phase,
                                      graveyardStateView
                                  ).length
                              )
                          )
                      )
                      .map((card) => card.id)
              )
            : undefined;

    const pile = (
        <CardsPile
            captionFor={isGraveyardChoice ? undefined : targetCaption}
            cards={
                isGraveyardChoice
                    ? graveyardChoiceCards(head, player, allPlayers)
                    : player.graveyard
            }
            actionableIds={actionableIds}
            emptyLabel="Graveyard"
            title={
                isGraveyardChoice
                    ? // The choice carries a card-specific prompt: Recall
                      // returns to hand, Exhume reanimates to the
                      // battlefield. Never assume "to your hand" — that
                      // default mislabels every reanimation pick. Fall
                      // back to a destination-neutral label only when a
                      // choice omits its prompt.
                      (head!.prompt ?? "Choose a card from your graveyard")
                    : "Graveyard"
            }
            zoneIcon={<GraveyardIcon className="w-8 h-8 opacity-60" />}
            onCardClick={onCardClick}
            // Issue #315 parity with the library picker: a blocking
            // graveyard pick owns a forceOpen grid modal (collapsible to
            // the board indicator) with per-card selection rings and a
            // reachable Done button.
            forceOpen={isGraveyardChoice && !isMinimized}
            onMinimize={isGraveyardChoice ? minimize : undefined}
            // Graveyard order is rules-relevant (issue #9874): the dialog is the
            // ordered fan, top on the right, filter keeps hidden slots.
            layout="fan"
            ordered
            selectedIds={
                isGraveyardChoice
                    ? bufferCtx.buffer
                    : isGraveyardTarget
                      ? pendingTarget!.selected
                            .filter((t) => t.type === "graveyard-card")
                            .map((t) => t.id)
                      : undefined
            }
            // Filtered graveyard pick (Exhume "only creatures", issue
            // #933 parity): gate the ring/click affordance to the
            // allow-listed cards, dimming the rest. `eligibleIds` is
            // `undefined` for an unfiltered pick, so every card stays
            // selectable. Mirrors the library search + hand-pick paths.
            eligibleIds={isGraveyardChoice ? eligibleIds : undefined}
            footer={
                isMayPayGraveyardPick ? (
                    <MayPayGraveyardConfirm required={choiceMax} />
                ) : isGraveyardChoice ? (
                    <LibrarySearchConfirm min={choiceMin} max={choiceMax} />
                ) : undefined
            }
            // CR 702.34 — a card in the viewer's own graveyard with a
            // Flashback cost (printed or granted, projected as
            // `legalActions` + `castKind`) surfaces a Flashback/Escape
            // cast button. CR 113.6 — a card with an
            // `activateFromGraveyard` activated ability (Ashen Ghoul)
            // surfaces an Activate button when the ability is
            // currently legal (computed client-side from the bundled
            // card def, same as the battlefield path). CR 305.1-analog
            // (issue #1190) — a LAND tagged `legalActions` with NO
            // `castKind` under an active play-lands-from-graveyard
            // permission (Icetill Explorer) surfaces a Play button
            // instead of the cast button — `castKind` is the
            // discriminant (present only for a Flashback/Escape CAST
            // affordance; a graveyard land's legalActions may
            // legitimately be `[]` while still "playable in
            // principle", so `legalActions.includes("play")` alone
            // can't tell the two apart). All are suppressed while a
            // graveyard target/choice owns the pile so the
            // interactions never collide.
            renderCardAction={
                player.id === playerId &&
                !isGraveyardChoice &&
                !isGraveyardTarget
                    ? (card, onClose) => {
                          const graveyardAbilities = getGraveyardStackAbilities(
                              card,
                              phase,
                              graveyardStateView
                          );
                          if (graveyardAbilities.length > 0) {
                              return (
                                  <GraveyardActivateButton
                                      cardInstanceId={card.id}
                                      abilities={graveyardAbilities}
                                      onCommitted={onClose}
                                  />
                              );
                          }
                          if (card.legalActions === undefined) {
                              return null;
                          }
                          if (card.castKind === undefined) {
                              return (
                                  <GraveyardPlayLandButton
                                      card={card}
                                      onCommitted={onClose}
                                  />
                              );
                          }
                          return (
                              <GraveyardFlashbackButton
                                  card={card}
                                  onCommitted={onClose}
                              />
                          );
                      }
                    : undefined
            }
            // Portrait chip control only drives the normal browse — never
            // while a blocking graveyard pick owns the modal. Issue #2345 —
            // with pile actions present (and outside chip mode),
            // `usePileBrowseMenu` lifts this open state so the menu's
            // "Browse pile…" item can drive it, and `hasContextMenu` tells
            // `CardsPile` to defer its own click to that menu.
            open={isGraveyardChoice ? undefined : pileBrowseOpen}
            onOpenChange={
                isGraveyardChoice ? undefined : pileBrowseOnOpenChange
            }
            hasContextMenu={!isGraveyardChoice && hasContextMenu}
        />
    );

    return (
        <div
            data-arrow-anchor-graveyard={player.id}
            {...pileHover}
            // Inert hit-test handle for a pointer-driven zone drag (#2169) —
            // no listener, no styling, no behaviour on the GRE board.
            data-zone-drop="graveyard"
            data-zone-owner={player.id}
            className="w-(--card-w-sm) aspect-5/7"
        >
            {pileActions.length === 0 ? (
                <div className="relative">{pile}</div>
            ) : (
                <ContextMenu>
                    <ContextMenuTrigger>
                        <div className="relative cursor-pointer">{pile}</div>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-56">
                        {menuActions.map((action) => (
                            <ContextMenuItem
                                key={action.key}
                                inset
                                onClick={action.onSelect}
                            >
                                {action.label}
                            </ContextMenuItem>
                        ))}
                    </ContextMenuContent>
                </ContextMenu>
            )}
        </div>
    );
}
