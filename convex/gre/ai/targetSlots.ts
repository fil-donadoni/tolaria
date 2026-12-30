// The announced target slots an Effect Script's `{ target: n }` indexes into
// (CR 601.2c), read off the requirements the announcing object declares.
//
// A LEAF module on purpose: the board lens (`latentBoard.ts`, which reads the
// rules engine) and the context-free script walk (`cardScriptValue.ts`,
// `opValuers.ts`) both read slots, and the walk must not import the lens.
import type { TargetRequirement } from "../../cards/types";
import { withIsSelf, type GroundingContext } from "./grounding";

/** The object whose announcement fills the slots: a card, an ability, one
 *  mode of either, or a trigger a script creates. */
export interface TargetAnnouncement {
    targetRequirement?: TargetRequirement;
    additionalTargetRequirements?: readonly TargetRequirement[];
}

/** How many flat slots a requirement group fills, when the DEFINITION states
 *  a ceiling. A fixed `count: N` fills N; the object form's numeric `max` is
 *  an authored ceiling too (Force of Vigor's `{ min: 0, max: 2 }`), and every
 *  one of those slots belongs to THIS requirement. `undefined` for a genuinely
 *  open-ended count — `"X"` in either position, or a `{ min }` with no `max`
 *  — which is resolved against `chosenX` at announcement (CR 601.2c,
 *  `resolveTargetRequirementCount`) and has no ceiling a pre-announcement
 *  valuation can read.
 *
 *  Emitting ONE slot for a bounded range was the phantom-victim bug the
 *  issue-#3398 review caught: Force of Vigor's script names `{ target: 0 }`
 *  AND `{ target: 1 }`, slot 1 fell off the end of the list, and the lens
 *  answered "unknown" — which the valuer reads as one full representative
 *  victim. The card then priced at 160 in hand against a board holding
 *  nothing it could legally destroy, with the `base + MV` floor lifted
 *  underneath it because slot 0 HAD answered. */
function authoredSlotCount(req: TargetRequirement): number | undefined {
    if (typeof req.count === "number") return Math.max(1, req.count);
    if (req.count === "X") return undefined;
    const max = req.count.max;
    return typeof max === "number" ? Math.max(1, max) : undefined;
}

/** The FLAT target-slot list an Effect Script's `{ target: n }` indexes into:
 *  `targetRequirement` first (repeated for each slot its count authorises),
 *  then each `additionalTargetRequirements` group in array order — the same
 *  order `announceCast` concatenates the picks in (CR 601.2c), and the same
 *  order `moves.ts`' `groupsFor` enumerates them. An open-ended group
 *  contributes ONE slot here and absorbs every higher index through
 *  {@link openEndedSlotRequirement}. A card with no requirement yields an
 *  empty list. */
export function targetSlotRequirements(
    site: TargetAnnouncement
): TargetRequirement[] {
    const slots: TargetRequirement[] = [];
    const reqList = targetRequirementGroups(site);
    for (let j = 0; j < reqList.length; j++) {
        const req = reqList[j];
        for (let i = 0; i < (authoredSlotCount(req) ?? 1); i++) slots.push(req);
    }
    return slots;
}

/** The requirement a slot index PAST {@link targetSlotRequirements}' list
 *  belongs to: the last OPEN-ENDED group, since only such a group can produce
 *  more slots than the definition authorises. `undefined` when every group is
 *  bounded — a script naming a slot beyond that list names a requirement the
 *  card does not declare, and the lens must answer "unknown" (keep the
 *  representative victim) rather than invent one. */
export function openEndedSlotRequirement(
    site: TargetAnnouncement
): TargetRequirement | undefined {
    let openEnded: TargetRequirement | undefined;
    const reqList = targetRequirementGroups(site);
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        if (authoredSlotCount(req) === undefined) openEnded = req;
    }
    return openEnded;
}

/** The card's target-requirement GROUPS in flat-slot order (CR 601.2c). */
function targetRequirementGroups(
    site: TargetAnnouncement
): TargetRequirement[] {
    const groups: TargetRequirement[] = [];
    if (site.targetRequirement) groups.push(site.targetRequirement);
    const extraList = site.additionalTargetRequirements ?? [];
    for (let i = 0; i < extraList.length; i++) {
        const extra = extraList[i];
        groups.push(extra);
    }
    return groups;
}

/** The slot index no announcement fills: the grounding answers it, as any
 *  slot whose requirement says nothing, with the valuer's own assumption. */
const UNDECLARED_SLOT = -1;

/** `ctx` for a script whose `{ target: n }` slots `site` announces: a player
 *  slot whose requirement admits only opponents ("target opponent") IS the
 *  opponent, whatever the valuer assumes of an announced player. Every other
 *  slot keeps the valuer's assumption. Applied where a script is entered, so
 *  every valuer that asks `isSelf` reads it. `ctx` itself when no slot is
 *  confined that way. */
export function withAnnouncedOpponents(
    ctx: GroundingContext,
    site: TargetAnnouncement
): GroundingContext {
    // Asked per script per leaf, and almost always answered here.
    const first = site.targetRequirement;
    if (
        !(first && admitsOnlyOpponents(first)) &&
        !site.additionalTargetRequirements?.some(admitsOnlyOpponents)
    )
        return ctx;
    const slots = targetSlotRequirements(site);
    const openEnded = openEndedSlotRequirement(site);
    return withIsSelf(ctx, (ref, cfAssumption) => {
        if (typeof ref === "object" && "target" in ref) {
            const requirement = slots[ref.target] ?? openEnded;
            if (requirement && admitsOnlyOpponents(requirement)) return false;
        }
        return ctx.isSelf(ref, cfAssumption);
    });
}

/** `ctx` for the body of a trigger the resolving script creates with targets
 *  of its own (CR 603.3d): its `{ target: n }` slots are announced by the
 *  trigger, so the outer announcement says nothing about them. */
export function withOwnAnnouncement(
    ctx: GroundingContext,
    site: TargetAnnouncement
): GroundingContext {
    if (!site.targetRequirement) return ctx;
    return withAnnouncedOpponents(
        withIsSelf(ctx, (ref, cfAssumption) =>
            ctx.isSelf(
                typeof ref === "object" && "target" in ref
                    ? { target: UNDECLARED_SLOT }
                    : ref,
                cfAssumption
            )
        ),
        site
    );
}

/** CR 115.1 — whether every player `requirement` can name is an opponent of
 *  the one who announces it. A `controller` clause on a requirement that
 *  admits no player speaks of a permanent's controller, and a script's player
 *  ref never names that slot. */
function admitsOnlyOpponents(requirement: TargetRequirement): boolean {
    return requirement.controller === "opponent";
}
