// surface-form: card-menu
import { useArrowNodeHover } from "~/hooks/useArrowNodeHover";
import { useState } from "react";
import type { Player } from "~/types/game";
import type { PlayerInteraction } from "~/hooks/usePlayerInteraction";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { medallionStateShadow, plaqueState } from "~/lib/board-chrome-v4";
import AnimatedLifeTotal from "./animated-life-total";
import SeatMedallion from "./seat-medallion";
import SeatMatchPips from "./seat-match-pips";
import { useSeatAvatar } from "~/hooks/useSeatAvatar";
import PlayerPoisonCounters from "./player-poison-counters";
import PlayerSpeed from "./player-speed";
import PlayerEnergyCounters from "./player-energy-counters";
import PlayerExperienceCounters from "./player-experience-counters";
import PlayerCastLock from "./player-cast-lock";
import PlayerLifeGainLock from "./player-life-gain-lock";
import PlayerMatchClock from "./player-match-clock";
import ViewerRoundDeadline from "./viewer-round-deadline";
import { Input } from "~/components/ui/input";

type PlayerNameplateProps = {
    player: Player;
    interaction: PlayerInteraction;
    /** Extra classes appended by the layout (e.g. absolute positioning on the
     *  spatial board). */
    className?: string;
    /** CR 506.2 — attackers are declared and this seat is the defending
     *  player, so the plaque wears the `attacked` state (ADR 0103 §3: the
     *  signal hues are the only colour left on the chrome, and they carry
     *  meaning). Derived by the caller from the projected combat state
     *  (`isUnderAttack`, `~/lib/board-chrome-v4`) rather than read from a
     *  context here, so the presentational component stays renderable without
     *  a game provider — the classic `player-life.tsx` chrome simply omits it
     *  and gets the resting plaque. */
    underAttack?: boolean;
    /** Which hue the FULL plaque's seat medallion ring is lit in — the seat
     *  whose turn it is (`seatMedallionRing`, `~/lib/board-chrome-v4`, issue
     *  #11676). Derived by the caller from the projected turn state, for the
     *  same reason as `underAttack`; the provider-free classic chrome omits it
     *  and gets a dark ring. */
    medallionRing?: "self" | "opponent" | null;
};

/** Presentational life total + nameplate shared by the classic life chrome
 *  (`player-life.tsx`) and the spatial board (`board-player.tsx`), slice
 *  #280: the {@link SeatMedallion} plus its wiring. The seat's state (priority,
 *  attacked, low life, targetable) is a shadow round the medallion's ring, from
 *  the flags computed by {@link usePlayerInteraction}; the click handler is
 *  wired by the caller via `interaction.handleClick`.
 *
 *  Carries `data-arrow-anchor-player` so a spell/ability that targets a player
 *  (e.g. Lightning Bolt to the face) can attach its arrow
 *  (`target-arrows-overlay.tsx` / `board-arrows.tsx`).
 *
 *  A phone never draws this plaque: it draws the seat as a ring
 *  (`phone-seat-ring.tsx`, issue #13112). */
export default function PlayerNameplate({
    player,
    interaction,
    className = "",
    underAttack = false,
    medallionRing = null,
}: PlayerNameplateProps) {
    const { hasPriority, isTargetable, isDamageTargetPickable } = interaction;
    // Hover seed (issue #9500): pointing at a player lights every arrow into
    // them — each attacker, each spell targeting them. No-op without the
    // board's highlight provider (classic chrome).
    const nodeHover = useArrowNodeHover(player.id);
    const avatar = useSeatAvatar(player.id);

    // Manual Board life editing (PRD #2162 / issue #2169). Both affordances
    // are OPT-IN through fields the GRE `usePlayerInteraction` never sets, so
    // on the real board `lifeEditable` is false, `onLifeWheel` is undefined,
    // and every branch below collapses to exactly the markup shipped before:
    // no wheel listener, no wrapper element, no input.
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const onLifeCommit = interaction.onLifeCommit;
    const lifeEditable = interaction.lifeEditable === true && !!onLifeCommit;
    const onLifeWheel = interaction.onLifeWheel;
    const onLifeStep = interaction.onLifeStep;
    const menuActions = interaction.menuActions ?? [];

    function commitLife() {
        setEditing(false);
        const next = Number.parseInt(draft, 10);
        if (!Number.isNaN(next) && next !== player.life) onLifeCommit?.(next);
    }

    /** The life total, wrapped in its click-to-edit affordance when the
     *  injected interaction offers one. Not a component — a render helper, so
     *  the stepper row and the plain total share one definition. */
    function lifeTotal() {
        const total = <AnimatedLifeTotal key={player.id} life={player.life} />;
        if (!lifeEditable) return total;
        if (editing) {
            return (
                <Input
                    autoFocus
                    aria-label="Life total"
                    data-life-input={player.id}
                    className="h-7 w-11 px-0 text-center text-2xl font-semibold tabular-nums md:text-2xl"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={commitLife}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") commitLife();
                        if (e.key === "Escape") setEditing(false);
                    }}
                />
            );
        }
        return (
            <span
                className="cursor-pointer"
                data-life-editable={player.id}
                onClick={(e) => {
                    e.stopPropagation();
                    setDraft(String(player.life));
                    setEditing(true);
                }}
            >
                {total}
            </span>
        );
    }

    /** One life-step button (manual-mode QA round 3, item 4). */
    function lifeStepButton(delta: number) {
        if (!onLifeStep) return null;
        return (
            <button
                type="button"
                aria-label={delta > 0 ? "Gain 1 life" : "Lose 1 life"}
                data-life-step={`${player.id}:${delta > 0 ? "+" : "-"}`}
                onClick={(e) => {
                    e.stopPropagation();
                    onLifeStep(delta);
                }}
                className="shrink-0 rounded-sm px-1 text-base leading-none text-text-muted transition-colors hover:bg-surface-strong hover:text-text"
            >
                {delta > 0 ? "+" : "−"}
            </button>
        );
    }

    /** The life total with its − / + flanking buttons, when the injected
     *  interaction offers stepping. Without `onLifeStep` this is exactly the
     *  bare life total the GRE board has always rendered. */
    function lifeRow() {
        if (!onLifeStep) return lifeTotal();
        return (
            <span className="inline-flex items-center justify-center gap-1">
                {lifeStepButton(-1)}
                {lifeTotal()}
                {lifeStepButton(1)}
            </span>
        );
    }

    const interactive =
        (isTargetable && !interaction.isDivideTarget) || isDamageTargetPickable;
    // The three ambient plaque states of ADR 0103 / issue #2727, ranked once in
    // a pure helper so the precedence is unit-testable away from React.
    const state = plaqueState({
        hasPriority,
        underAttack,
        life: player.life,
    });
    const stateShadow = medallionStateShadow(
        state,
        isTargetable,
        isDamageTargetPickable,
        interaction.isPlayerPicked
    );

    const box = (
        <div
            data-arrow-anchor-player={player.id}
            {...nodeHover}
            data-plaque-state={state ?? undefined}
            onClick={interaction.handleClick}
            onWheel={onLifeWheel ? (e) => onLifeWheel(e.deltaY) : undefined}
            // No panel and no box around the seat, in any state (issues #13134,
            // #13159): the state is painted round the ring. No clip: it would
            // cut the ring's halo.
            className={`relative shrink-0 text-center ${interactive ? "cursor-pointer" : ""} ${className}`}
        >
            {/* key by player.id so a solo-mode viewer swap (different player
             *  rendered at the same seat position) remounts the animator with a
             *  fresh baseline instead of animating a phantom life delta — the
             *  swap is only a change of view, not a real life change. */}
            {/* FULL seat (desktop / classic chrome): the seat medallion
             *  (issues #11676, #13134) — no panel, the ring with the life on
             *  a pill over its lower edge, the name and the counter chips to
             *  its right. The wrapper keeps only the arrow anchor and the
             *  clicks. */}
            <SeatMedallion
                name={player.name}
                life={lifeRow()}
                ring={medallionRing}
                stateShadow={stateShadow}
                avatar={avatar}
                pips={<SeatMatchPips playerId={player.id} tooltip />}
                counters={
                    // Six live chips wrap onto a second row beside the ring;
                    // the medallion's fixed height keeps the seat still.
                    <span
                        data-counter-pills
                        className="flex max-w-full flex-wrap items-center gap-1"
                    >
                        <PlayerPoisonCounters
                            count={player.poisonCounters}
                            compact
                        />
                        <PlayerSpeed speed={player.speed} compact />
                        <PlayerEnergyCounters
                            count={player.energyCounters}
                            compact
                        />
                        <PlayerExperienceCounters
                            count={player.experienceCounters}
                            compact
                        />
                        <PlayerLifeGainLock playerId={player.id} compact />
                        <PlayerCastLock playerId={player.id} compact />
                        <PlayerMatchClock playerId={player.id} compact />
                        <ViewerRoundDeadline playerId={player.id} chip />
                    </span>
                }
            />
            {/* The Monarch designation moved off the nameplate to a marker-card
             *  tile beside the piles (`player-monarch-tile.tsx`, #1305). */}
            {/* CR 601.2d — a divide-target player keeps its candidate ring (via
             *  `isTargetable`) but the [−] N [+] stepper now lives inside the
             *  divide dialog (`divide-target-list.tsx`), not on the nameplate. */}
        </div>
    );

    // No injected menu actions ⇒ no menu chrome at all, so the GRE nameplate
    // renders the exact element tree it always has. With actions (Manual
    // Board), the box becomes a left-click menu trigger, the same gesture the
    // battlefield cards and pile tiles already use for their verbs — a genuine
    // right-click stays with the card preview (`ui/context-menu.tsx`). The
    // life total's own click handler calls `stopPropagation`, so clicking the
    // NUMBER still opens the inline editor rather than the menu.
    if (menuActions.length === 0) return box;
    return (
        <ContextMenu>
            <ContextMenuTrigger render={<span className="contents" />}>
                {box}
            </ContextMenuTrigger>
            <ContextMenuContent className="w-56">
                {menuActions.map((action) => (
                    <ContextMenuItem key={action.key} onClick={action.onSelect}>
                        {action.label}
                    </ContextMenuItem>
                ))}
            </ContextMenuContent>
        </ContextMenu>
    );
}
