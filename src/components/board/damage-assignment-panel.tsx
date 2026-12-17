import { Button } from "~/components/ui/button";
import type { CardInstance, Combat, Player } from "~/types/game";
import type { EmblemInstance } from "@convex/cards/types";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import type { Id } from "@convex/_generated/dataModel";
import type { ReactMutation } from "convex/react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { getDefinition } from "@convex/cards";
import {
    assignableEntries,
    damageAssignmentProgress,
} from "@convex/gre/assignableDamage";
import { damageSourcesForPlayer } from "~/lib/combat-graph";
import { effectivePower } from "~/lib/effective-stats";
import { displayCardId } from "~/lib/card-utils";
import {
    assignmentIsRejected,
    damageAssignmentPlan,
} from "~/lib/damage-assignment";
import { Panel } from "~/components/ui/panel";

function DamageRow({
    targetId,
    label,
    dmg,
    assigned,
    power,
    assignments,
    sourceId,
    gameId,
    playerId,
    setDamageAssignment,
    highlight,
    decDisabled,
    incDisabled,
}: {
    targetId: string;
    label: string;
    dmg: number;
    assigned: number;
    power: number;
    assignments: Record<string, number>;
    sourceId: string;
    gameId: Id<"games">;
    playerId: string;
    setDamageAssignment: ReactMutation<typeof api.game.setDamageAssignment>;
    highlight?: boolean;
    /** CR 702.19b — the step would leave a blocker below its lethal threshold
     *  while damage goes to the player/planeswalker, so `setDamageAssignment`
     *  would refuse it. Gated here rather than surfaced as a mutation error. */
    decDisabled?: boolean;
    incDisabled?: boolean;
}) {
    return (
        <div
            className={`flex items-center gap-2 ml-4 ${highlight ? "text-signal-self-strong" : ""}`}
        >
            <span className="flex-1 truncate">{label}</span>
            {/* `w-11 h-11` (44px, #1770 mobile QA sweep touch-target audit):
                was `w-6 h-6` (24px). Flex-centred rather than `leading-6`
                (tuned to the old fixed height) so the glyph stays centred at
                the new size. */}
            <Button
                variant="secondary"
                size="icon-large"
                disabled={decDisabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (dmg <= 0 || decDisabled) return;
                    setDamageAssignment({
                        gameId,
                        playerId,
                        attackerId: sourceId,
                        assignments: {
                            ...assignments,
                            [targetId]: dmg - 1,
                        },
                    });
                }}
            >
                -
            </Button>
            <span className="w-6 text-center font-mono">{dmg}</span>
            <Button
                variant="secondary"
                size="icon-large"
                disabled={incDisabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (assigned >= power || incDisabled) return;
                    setDamageAssignment({
                        gameId,
                        playerId,
                        attackerId: sourceId,
                        assignments: {
                            ...assignments,
                            [targetId]: dmg + 1,
                        },
                    });
                }}
            >
                +
            </Button>
        </div>
    );
}

/**
 * Damage-assignment modal for the local player. Renders every combat-damage
 * source this player is responsible for (CR 510.1c/d, and CR 702.22j-k under
 * banding, which can hand a defending player authority over an attacker's
 * damage or an attacking player authority over a blocker's). Source and target
 * cards are looked up across both battlefields since banding crosses sides.
 */
export default function DamageAssignmentPanel({
    combat,
    allPlayers,
    gameId,
    playerId,
    defenderId,
    emblems,
    continuousEffects,
    activePlayerId,
}: {
    combat: Combat;
    allPlayers: Player[];
    gameId: Id<"games">;
    playerId: string;
    defenderId: string;
    // CR 114 (issue #1221) — command-zone emblems, threaded from the parent
    // ({@link CombatPanels}, which reads game context). Folded into the
    // effective-power budget below, matching server-side validation. Passed as
    // a prop rather than read via context so the panel stays renderable in
    // isolation (its other game data — combat, allPlayers — are props too).
    emblems?: EmblemInstance[];
    /** CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry,
     *  threaded from the parent for the same reason `emblems` is: layer 7's
     *  until-boundary pumps are entries since S6, so the damage budget below
     *  is short by every combat trick without it. */
    continuousEffects?: ContinuousEffect[];
    /** CR 611.3a — turn-gated statics (Kaito's 3/4) read the active player;
     *  threaded from the parent like `emblems` (issue #12194). */
    activePlayerId?: string;
}) {
    const setDamageAssignment = useMutation(api.game.setDamageAssignment);

    const allCards: CardInstance[] = allPlayers.flatMap((p) => p.battlefield);
    const findCard = (id: string) => allCards.find((c) => c.id === id);

    const sourceIds = damageSourcesForPlayer(combat, playerId);
    if (sourceIds.length === 0) return null;

    return (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-modal">
            <Panel density="compact" className="max-w-md p-3 text-sm">
                <div className="font-bold mb-2">Assign Combat Damage</div>
                {sourceIds.map((sourceId) => {
                    const source = findCard(sourceId);
                    if (!source) return null;
                    // CR 510.1c / 613.4: the assignable budget is the source's
                    // EFFECTIVE power (temporary P/T mods from combat tricks
                    // applied), matching the server-side validation in
                    // setDamageAssignment. Reading the raw base power field would
                    // ignore buffs like Giant Growth and clamp the +/- buttons too
                    // low.
                    const power = Math.max(
                        0,
                        effectivePower(
                            allPlayers,
                            source,
                            emblems,
                            continuousEffects,
                            activePlayerId
                        )
                    );
                    // CR 510.1c / 702.19b / 702.2c — the assignable targets, the
                    // lethal-damage thresholds and the excess sink, from the
                    // SAME shared modules `setDamageAssignment` and
                    // `confirmDamage` validate with. Every +/- below is
                    // gated on the assignment it would produce, so the modal can
                    // never offer a click the mutation refuses.
                    const plan = damageAssignmentPlan(
                        combat,
                        allPlayers,
                        sourceId,
                        defenderId,
                        emblems,
                        continuousEffects,
                        activePlayerId
                    );
                    // Only entries naming a currently assignable target count,
                    // and only they are sent back.
                    const assignments = assignableEntries(
                        plan,
                        combat.damageAssignments?.[sourceId] ?? {}
                    );
                    const { complete, assigned } = damageAssignmentProgress(
                        plan,
                        assignments,
                        power
                    );
                    const rowGating = (targetId: string, dmg: number) => ({
                        decDisabled: assignmentIsRejected(plan, {
                            ...assignments,
                            [targetId]: dmg - 1,
                        }),
                        incDisabled: assignmentIsRejected(plan, {
                            ...assignments,
                            [targetId]: dmg + 1,
                        }),
                    });
                    // CR 702.19f — a trampler attacking a planeswalker assigns
                    // its excess to that planeswalker, never to the defending
                    // player, so the row is labelled for whichever it is.
                    const { targetIds, excessSinkId } = plan;
                    const sinkCard =
                        excessSinkId === undefined
                            ? undefined
                            : findCard(excessSinkId);
                    // CR 510.1c — nothing left in combat with this source: it
                    // has no assignment to make.
                    const noTargets = targetIds.length === 0;

                    return (
                        <div key={sourceId} className="mb-2 last:mb-0">
                            <div className="flex items-center gap-2 mb-1">
                                <span className="font-medium">
                                    {getDefinition(displayCardId(source))
                                        .name ?? "Source"}{" "}
                                    ({power} dmg)
                                </span>
                                {!noTargets && (
                                    <span
                                        className={
                                            complete
                                                ? "text-success-strong"
                                                : "text-danger-strong"
                                        }
                                    >
                                        {assigned}/{power}
                                    </span>
                                )}
                            </div>
                            {noTargets && (
                                <div className="ml-4 text-text-muted">
                                    No creatures left to assign damage to
                                </div>
                            )}
                            {targetIds.map((targetId) => {
                                const target = findCard(targetId);
                                if (!target) return null;
                                const dmg = assignments[targetId] ?? 0;
                                return (
                                    <DamageRow
                                        key={targetId}
                                        targetId={targetId}
                                        label={
                                            // CR 702.22j-k banding (issue
                                            // #1735 review round 2 finding 4)
                                            // — under banding this viewer can
                                            // be assigning a blocker's damage
                                            // among their OWN attackers, which
                                            // can be face-down morphs; repoint
                                            // for the same reason `source`
                                            // above is.
                                            getDefinition(displayCardId(target))
                                                .name
                                        }
                                        dmg={dmg}
                                        assigned={assigned}
                                        power={power}
                                        assignments={assignments}
                                        sourceId={sourceId}
                                        gameId={gameId}
                                        playerId={playerId}
                                        setDamageAssignment={
                                            setDamageAssignment
                                        }
                                        {...rowGating(targetId, dmg)}
                                    />
                                );
                            })}
                            {!noTargets && excessSinkId !== undefined && (
                                <DamageRow
                                    targetId={excessSinkId}
                                    label={
                                        sinkCard
                                            ? getDefinition(
                                                  displayCardId(sinkCard)
                                              ).name
                                            : "Defending Player"
                                    }
                                    dmg={assignments[excessSinkId] ?? 0}
                                    assigned={assigned}
                                    power={power}
                                    assignments={assignments}
                                    sourceId={sourceId}
                                    gameId={gameId}
                                    playerId={playerId}
                                    setDamageAssignment={setDamageAssignment}
                                    highlight
                                    {...rowGating(
                                        excessSinkId,
                                        assignments[excessSinkId] ?? 0
                                    )}
                                />
                            )}
                        </div>
                    );
                })}
            </Panel>
        </div>
    );
}
