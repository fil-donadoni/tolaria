import type { ActivatedAbility } from "@convex/cards/types";
import type { CardInstanceState } from "@convex/gre/state";
import {
    getManaTapOptionsDetailed,
    tapsSourceOffTheToggle,
} from "@convex/gre/constants";
import type { CardInstance } from "~/types/game";
import type {
    ActivatableAbility,
    ClickPlan,
    MenuAbility,
    MenuManaOption,
} from "~/types/battlefield";
import {
    getEffectiveClientAbilities,
    getManaChoiceCostLabels,
    getManaChoices,
    getNonTapManaChoices,
    hasIntrinsicLandMana,
    toManaBattlefields,
    type ManaGatePlayer,
} from "~/lib/card-utils";

/** The row for a land's own basic-land-type mana (CR 305.6), which no declared
 *  ability carries an id for. */
export const INTRINSIC_LAND_MANA_ID = "intrinsic-land-mana";

type AbilityCost = ActivatedAbility["cost"];

/** The cost legs a mistaken activation does not lose for good: cancelling
 *  gives the mana back, and what is tapped untaps. An allow-list, so a leg
 *  added later shows its bar first. */
const RECOVERABLE_COST_LEGS: ReadonlySet<keyof AbilityCost> = new Set<
    keyof AbilityCost
>(["tap", "mana", "tapOtherFilter"]);

function spendsMoreThan(
    cost: AbilityCost,
    allowed: ReadonlySet<keyof AbilityCost>
): boolean {
    return (Object.keys(cost) as (keyof AbilityCost)[]).some(
        (leg) => !!cost[leg] && !allowed.has(leg)
    );
}

const TAP_ONLY: ReadonlySet<keyof AbilityCost> = new Set<keyof AbilityCost>([
    "tap",
]);

/** The cost as the ability's text writes it, when it is more than a bare
 *  {T}. */
function costTextOf(ability: ActivatedAbility): string | undefined {
    if (!spendsMoreThan(ability.cost, TAP_ONLY)) return undefined;
    const colon = ability.oracleText.indexOf(":");
    return colon > 0 ? ability.oracleText.slice(0, colon) : undefined;
}

/** CR 605.1a — a mana ability the tap mutations refuse: no {T} and no
 *  self-sacrifice to toggle, or a {T} the toggle has no option for
 *  (`tapsSourceOffTheToggle`). It is paid by
 *  `activateManaAbility`. */
function isActivatedOffTheTap(ability: ActivatedAbility): boolean {
    const { cost } = ability;
    return (!cost.tap || tapsSourceOffTheToggle(ability)) && !cost.sacrifice;
}

/** The tap-for-mana rows of a source, one per ability that makes mana (a land's
 *  own basic types are one), each option keeping its index in the engine's
 *  unified list. */
function manaTapRows(
    card: CardInstance,
    abilities: readonly ActivatedAbility[],
    players: readonly ManaGatePlayer[]
): MenuAbility[] {
    const costLabels = getManaChoiceCostLabels(card, players);
    const groups = new Map<
        string,
        { isChooser: boolean; mana: MenuManaOption[] }
    >();
    getManaTapOptionsDetailed(
        card as unknown as CardInstanceState,
        card.controllerId,
        toManaBattlefields(players)
    ).forEach(({ mana, source, sacrificesSource }, index) => {
        const declared = source.kind === "activated";
        const id = declared ? source.abilityId : INTRINSIC_LAND_MANA_ID;
        const group = groups.get(id) ?? { isChooser: false, mana: [] };
        groups.set(id, group);
        group.isChooser ||= declared && source.choiceIndex !== undefined;
        group.mana.push({
            index,
            mana,
            route: "tap",
            costLabel: optionCostLabel(
                costLabels[index] ?? null,
                sacrificesSource === true
            ),
        });
    });
    return [...groups].map(([id, { isChooser, mana }]) => {
        const ability = abilities.find((a) => a.id === id);
        return {
            id,
            oracleText: ability?.oracleText ?? intrinsicLandManaText(mana),
            ...(ability && { costText: costTextOf(ability) }),
            ...(isChooser || mana.length > 1
                ? { mana }
                : { fixedMana: mana[0] }),
        };
    });
}

/** What picking one option costs beyond the tap (CR 118.1): its price, and
 *  whether it sacrifices the source — a sacrifice land's {G}{G} must not read
 *  like a free second amount (issue #3630). */
function optionCostLabel(
    price: string | null,
    sacrifices: boolean
): string | null {
    const priced = price === "Extra cost" && sacrifices ? null : price;
    if (!sacrifices) return priced;
    return priced ? `${priced}, Sacrifice` : "Sacrifice";
}

/** CR 305.6 — "{T}: Add [mana symbol]." for each basic land type it has. */
function intrinsicLandManaText(options: readonly MenuManaOption[]): string {
    const symbols = options.flatMap(({ mana }) =>
        Object.keys(mana).map((color) => `{${color}}`)
    );
    return `{T}: Add ${symbols.join(" or ")}.`;
}

export type CardClickInput = {
    card: CardInstance;
    /** What the viewer may activate on this permanent now, in menu order
     *  (`getActivatable`). Legality is decided there, never here. */
    activatable: readonly ActivatableAbility[];
    /** Whether a plain click would tap this permanent for mana now: the
     *  viewer's own untapped source, with Priority or while paying. */
    canTapForMana: boolean;
    /** Every player's battlefield: a board-dependent source (Fellwar Stone)
     *  reads its colours off it (CR 106.7). */
    players: readonly ManaGatePlayer[];
};

/** What a left click on this permanent does (PRD #11621 §B). Pure: it groups
 *  what is already legal into rows, it never decides legality. */
export function planCardClick({
    card,
    activatable,
    canTapForMana,
    players,
}: CardClickInput): ClickPlan {
    const abilities = getEffectiveClientAbilities(card);
    const tapNeedsChoice =
        canTapForMana && getManaChoices(card, players) !== null;

    if (activatable.length === 0) {
        if (!tapNeedsChoice) return { kind: "today" };
        const items = manaTapRows(card, abilities, players);
        return items.length > 0 ? { kind: "menu", items } : { kind: "today" };
    }

    const items: MenuAbility[] = [];
    if (tapNeedsChoice) {
        items.push(...manaTapRows(card, abilities, players));
    } else if (
        canTapForMana &&
        hasIntrinsicLandMana(card) &&
        !activatable.some(({ id }) =>
            abilities.some((a) => a.id === id && !a.useStack)
        )
    ) {
        // A basic-typed land whose only declared abilities use the stack: the
        // menu owns the click, so its mana needs a row or nothing reaches it.
        const [row] = manaTapRows(card, abilities, players);
        if (row) items.push({ id: row.id, oracleText: row.oracleText });
    }
    for (const entry of activatable) {
        const ability = abilities.find((a) => a.id === entry.id);
        if (!ability || ability.useStack) {
            items.push({ ...entry });
            continue;
        }
        if (items.some((item) => item.id === entry.id)) continue;
        if (!isActivatedOffTheTap(ability)) {
            // Its options are rows already, unless the tap has none to choose.
            if (!tapNeedsChoice) items.push({ ...entry });
            continue;
        }
        // A cost that taps another permanent is picked before the colour.
        const choices = ability.cost.tapOtherFilter
            ? null
            : getNonTapManaChoices(card, players);
        items.push({
            ...entry,
            costText: costTextOf(ability),
            ...(choices && {
                mana: choices.map((mana, index) => ({
                    index,
                    mana,
                    route: "activate" as const,
                    costLabel: null,
                })),
            }),
        });
    }

    const [lone, ...others] = items;
    const loneAbility = abilities.find((a) => a.id === lone?.id);
    if (
        others.length === 0 &&
        loneAbility?.useStack &&
        !spendsMoreThan(loneAbility.cost, RECOVERABLE_COST_LEGS)
    )
        return { kind: "direct", ability: lone };
    return { kind: "menu", items };
}

/** The plan of a permanent whose abilities no rule reads (a Manual Game's verb
 *  list): every verb a row. */
export function planFromVerbs(verbs: readonly ActivatableAbility[]): ClickPlan {
    return verbs.length === 0
        ? { kind: "today" }
        : { kind: "menu", items: [...verbs] };
}
