/**
 * The Bot-play sweep's pose for an instant that grants the holder's OWN
 * creatures a defensive keyword until end of turn (a `forEach` over a
 * battlefield the holder's creatures sit on, whose body is a `grantAbility` of
 * `$each`): "creatures you control gain reach", "… gain shroud", "choose a
 * color; white creatures you control gain protection from the chosen color"
 * (one `forEach` per `optionChoice` mode).
 *
 * Such a card does nothing in either of the holder's main phases: no flier
 * attacks there for reach to block, no removal spell is on the stack for
 * shroud to answer. Casting it and holding it tie, and the Bot rightly keeps
 * the card, so the verdict read `never-chosen` about a timing the position
 * did not offer. Here the threat the keyword answers is posed:
 *
 *   - reach (CR 702.17b) — the opponent attacks with one more flier than the
 *     holder has flying blockers, and the holder is at as much life as one of
 *     them deals: the unblocked flier is lethal unless a ground creature can
 *     block it.
 *   - shroud, hexproof, indestructible (CR 702.18a, 702.11b, 702.12b) — the
 *     opponent's destroy spell is on the stack, aimed at the holder's biggest
 *     body the grant reaches: the grant in response makes the target illegal
 *     (CR 608.2b) or the destruction impossible.
 *   - protection from a colour of that removal (CR 702.16b) — the same pose:
 *     the protection grant makes the target illegal.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input inside the Bot hash.
 */

import { tryGetCardByName } from "../../cards/catalogue";
import { matchesPermanentFilter } from "../../cards/filters";
import { getCardColors } from "../../cards/colors";
import type { CardDefinition, EffectForEachSelector } from "../../cards/types";
import type {
    ScenarioCard,
    ScenarioSpec,
    ScenarioStackItem,
} from "../../debugScenarioSpec";
import { parseProtectionFromColor } from "../protection";
import { sweepPermanentFilter, UNREADABLE_SWEEP_FILTER } from "./latentBoard";
import { sweepScope } from "./sweepScope";

/** The opponent's flier in the reach pose: a plain 2/2 with flying. */
const ATTACKING_FLIER = "Wind Drake";
/** The holder's ground creature the reach grant lets block a flier — the
 *  position's own filler body. */
const GROUND_BLOCKER = "Grizzly Bears";
/** The holder's bodies the opponent's removal can be aimed at, in order: the
 *  first one the grant reaches is posed. Each is worth more than the card that
 *  saves it; the white one serves a grant filtered to white creatures. */
const PROTECTED_BODIES: readonly string[] = ["Craw Wurm", "Serra Angel"];
/** The opponent's removal: destroy target nonartifact, nonblack creature. */
const REMOVAL_SPELL = "Terror";

/** The keywords whose grant answers the opponent's targeted removal. */
const REMOVAL_ANSWERS: ReadonlySet<string> = new Set([
    "shroud",
    "hexproof",
    "indestructible",
]);

/** What a mass grant adds to the generated position. */
export interface MassGrantPose {
    readonly cards: readonly ScenarioCard[];
    readonly position: Pick<
        ScenarioSpec,
        "phase" | "activePlayer" | "priority" | "combat"
    >;
    readonly life?: { readonly me: number };
    readonly stack?: readonly ScenarioStackItem[];
}

/** A mass keyword grant of the spell script: the keyword and the filter its
 *  members match. */
interface OwnMassGrant {
    readonly ability: string;
    readonly filter: ReturnType<typeof sweepPermanentFilter>;
}

/** Does `node` grant the `forEach`'s iterated permanent (`$each`) a keyword?
 *  The keyword, or `null`. */
function grantedKeyword(node: unknown): string | null {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const found = grantedKeyword(node[i]);
            if (found !== null) return found;
        }
        return null;
    }
    if (node === null || typeof node !== "object") return null;
    const record = node as Record<string, unknown>;
    if (
        record.op === "grantAbility" &&
        typeof record.ability === "string" &&
        (record.target as { ref?: unknown } | undefined)?.ref === "$each"
    )
        return record.ability;
    return null;
}

/** CR 611.2a — the mass grants among `effects`: each `forEach` over a
 *  battlefield the holder's creatures sit on (its own, `controller:
 *  "controller"`, or every player's, no `controller`) whose body grants each
 *  member a keyword. An `optionChoice` ("choose a color") contributes every mode's
 *  grants: the holder picks the one the position asks for. */
function massGrantsIn(
    effects: readonly unknown[],
    found: OwnMassGrant[]
): void {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i] as Record<string, unknown>;
        if (op.op === "optionChoice" && Array.isArray(op.modes)) {
            const modes = op.modes as { effects?: unknown }[];
            for (let m = 0; m < modes.length; m++) {
                const modeEffects = modes[m].effects;
                if (Array.isArray(modeEffects))
                    massGrantsIn(modeEffects, found);
            }
            continue;
        }
        const select = op.select as EffectForEachSelector | undefined;
        if (
            op.op !== "forEach" ||
            select?.set !== "permanents" ||
            (sweepScope(select) !== undefined &&
                sweepScope(select) !== "controller")
        )
            continue;
        const ability = grantedKeyword(op.effects);
        if (ability === null) continue;
        found.push({ ability, filter: sweepPermanentFilter(select.filter) });
    }
}

/** The mass grants in the SPELL script — see `massGrantsIn`. */
function ownMassGrants(def: CardDefinition): OwnMassGrant[] {
    const found: OwnMassGrant[] = [];
    massGrantsIn(def.effects ?? [], found);
    return found;
}

/** Does the keyword answer `removal` aimed at the holder's creature — one of
 *  `REMOVAL_ANSWERS` (see the module header), or a protection grant from one
 *  of the removal's colours (CR 702.16b)? */
function answersRemoval(ability: string, removal: CardDefinition): boolean {
    if (REMOVAL_ANSWERS.has(ability)) return true;
    const color = parseProtectionFromColor(ability);
    return color !== null && getCardColors(removal).includes(color);
}

/** Does the grant reach the named body on the holder's battlefield? */
function reaches(grant: OwnMassGrant, name: string): boolean {
    if (grant.filter === UNREADABLE_SWEEP_FILTER) return false;
    const body = tryGetCardByName(name);
    if (body === null || !body.types.includes("Creature")) return false;
    return (
        grant.filter === undefined ||
        matchesPermanentFilter(
            {
                id: body.id,
                types: body.types,
                subtypes: body.subtypes ?? [],
                supertypes: body.supertypes ?? [],
                colors: getCardColors(body),
                staticAbilities: body.staticAbilities ?? [],
            },
            grant.filter
        )
    );
}

/**
 * The position an instant that grants the holder's own creatures a defensive
 * keyword is posed in, or `null` when `def` is not one (or grants a keyword
 * this pose has no threat for). `holderFliers` is the number of creatures with
 * flying the position already gives the holder — the blockers the reach pose
 * must outnumber.
 */
export function massGrantPose(
    def: CardDefinition,
    holderFliers: number
): MassGrantPose | null {
    if (!def.types.includes("Instant") || def.targetRequirement !== undefined)
        return null;
    const grants = ownMassGrants(def);
    const reach = grants.find(
        (g) => g.ability === "reach" && reaches(g, GROUND_BLOCKER)
    );
    const flier = tryGetCardByName(ATTACKING_FLIER);
    if (reach && flier && typeof flier.power === "number") {
        const attackers = Array<string>(holderFliers + 1).fill(ATTACKING_FLIER);
        return {
            cards: [
                {
                    name: ATTACKING_FLIER,
                    owner: "opp",
                    zone: "battlefield",
                    count: attackers.length,
                },
            ],
            // CR 508.1 + CR 117.1a — the opponent's attack is declared and the
            // holder has priority before blocks.
            position: {
                phase: "DECLARE_ATTACKERS",
                activePlayer: "opp",
                priority: "me",
                combat: { attackers, confirmed: true },
            },
            life: { me: flier.power },
        };
    }
    const removal = tryGetCardByName(REMOVAL_SPELL);
    const shields =
        removal === null
            ? []
            : grants.filter((g) => answersRemoval(g.ability, removal));
    const body = PROTECTED_BODIES.find((name) =>
        shields.some((g) => reaches(g, name))
    );
    if (body !== undefined)
        return {
            cards: [{ name: body, owner: "me", zone: "battlefield" }],
            position: {
                phase: "PRECOMBAT_MAIN",
                activePlayer: "opp",
                priority: "me",
            },
            stack: [
                {
                    kind: "spell",
                    name: REMOVAL_SPELL,
                    controller: "opp",
                    targets: [{ kind: "permanent", name: body, seat: "me" }],
                },
            ],
        };
    return null;
}
