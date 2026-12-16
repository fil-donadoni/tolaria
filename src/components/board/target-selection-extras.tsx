import type { Id } from "@convex/_generated/dataModel";
import type { PendingTarget, Player, StackItem } from "~/types/game";
import { usePromptBannerPosition } from "~/hooks/usePromptBannerPosition";
import { useDivideBuffer } from "~/hooks/useDivideBuffer";
import { Panel } from "~/components/ui/panel";
import { keepTargetRows } from "~/lib/keep-target-rows";
import { announcedTargetRoleRows } from "~/lib/announced-target-roles";
import DivideTargetList from "./divide-target-list";
import KeepTargetButtons from "./keep-target-buttons";
import TargetRoleRows from "./target-role-rows";

/** What a target request owes the board beyond the pod's band (issue #11647):
 *  the divide steppers (CR 601.2d), the keep-current-target buttons (CR
 *  115.7d / 707.10c) and the per-target role rows (CR 601.2c). The band says
 *  what is asked and the pod holds Done / Cancel; these three are pick
 *  surfaces, so they stay on the board. Renders nothing when none applies. */
export default function TargetSelectionExtras({
    pendingTarget,
    players,
    stack,
    gameId,
    playerId,
}: {
    pendingTarget: PendingTarget;
    players: Player[];
    stack: StackItem[];
    gameId: Id<"games">;
    playerId: string;
}) {
    const { outerClassName, outerStyle, innerClassName } =
        usePromptBannerPosition({ pinned: true });
    const divide = useDivideBuffer();
    const roleRows = announcedTargetRoleRows(
        pendingTarget.announcedTargetRoles,
        pendingTarget.selected.length
    );
    const hasKeeps = keepTargetRows(pendingTarget, players, stack).length > 0;
    if (!divide.active && !hasKeeps && roleRows.length === 0) return null;
    return (
        <div className={outerClassName} style={outerStyle}>
            <div className={innerClassName}>
                <Panel
                    density="compact"
                    className="flex flex-col gap-3 px-5 py-3"
                >
                    <TargetRoleRows rows={roleRows} />
                    {divide.active && <DivideTargetList />}
                    <KeepTargetButtons
                        pendingTarget={pendingTarget}
                        players={players}
                        stack={stack}
                        gameId={gameId}
                        playerId={playerId}
                    />
                </Panel>
            </div>
        </div>
    );
}
