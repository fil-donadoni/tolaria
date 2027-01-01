// Boards for the conditional-flash surcharge (CR 601.3c) on a cast from a
// NON-hand zone. Rout ({3}{W}{W}, "as though it had flash if you pay {2}
// more") is the rider card; a keyword no printed card combines with the rider
// is supplied by a temporary variant of Rout's own definition.
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";
import type { CardDefinition } from "../../cards/types";
import { rout } from "../../cards/sets/inv/white.cards";
import { openMadnessCastWindow } from "../madness";
import { openReboundCastWindow } from "../rebound";
import type { CardInstanceState, GameState } from "../state";

const plains = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");

type Mechanism = {
    name: string;
    zone: "graveyard" | "exile";
    /** Definition fields added to Rout for this mechanism. */
    variant?: Partial<CardDefinition>;
    /** Instance fields that carry a per-card grant. */
    card?: Partial<CardInstanceState>;
    /** Opens a permission or a cast window on the built board. */
    open?: (state: GameState, card: CardInstanceState) => void;
    /** Mana this mechanism's own cost asks for, surcharge excluded. */
    base: number;
    /** What an off-window cast owes on top of `base`. */
    surcharge: 0 | 2;
};

/** Every mechanism whose cast keeps the card's own timing owes the surcharge
 *  off-window; the two reflexive windows (CR 702.35a, 702.88a) do not. */
export const MECHANISMS: Mechanism[] = [
    {
        name: "a graveyard play permission (Yawgmoth's Will)",
        zone: "graveyard",
        open: (state) => {
            state.graveyardPlayPermissionThisTurn = [
                {
                    playerId: "p1",
                    sourceId: "will",
                    actions: ["play-land", "cast"],
                },
            ];
        },
        base: 5,
        surcharge: 2,
    },
    {
        name: "flashback (CR 702.34a)",
        zone: "graveyard",
        variant: { flashback: { W: 1 } },
        base: 1,
        surcharge: 2,
    },
    {
        name: "escape (CR 702.138a)",
        zone: "graveyard",
        variant: { escape: { mana: { W: 1 }, exile: { count: 1 } } },
        base: 1,
        surcharge: 2,
    },
    {
        name: "a free per-card graveyard grant",
        zone: "graveyard",
        card: {
            castableFromGraveyardBy: "p1",
            castFromGraveyardWithoutPayingManaCost: true,
        },
        base: 0,
        surcharge: 2,
    },
    {
        name: "the card's own graveyard permission",
        zone: "graveyard",
        variant: { castableFromOwnGraveyard: true },
        base: 5,
        surcharge: 2,
    },
    {
        name: "retrace (CR 702.81a)",
        zone: "graveyard",
        variant: { staticAbilities: ["retrace"] },
        base: 5,
        surcharge: 2,
    },
    {
        name: "a free exile grant",
        zone: "exile",
        card: {
            castableFromExileBy: "p1",
            castFromExileWithoutPayingManaCost: true,
        },
        base: 0,
        surcharge: 2,
    },
    {
        name: "an exile grant at the printed cost",
        zone: "exile",
        card: { castableFromExileBy: "p1" },
        base: 5,
        surcharge: 2,
    },
    {
        name: "madness (CR 702.35a)",
        zone: "exile",
        variant: { madness: { W: 1 } },
        card: { madnessExiled: true },
        open: (state, card) => openMadnessCastWindow(state, card, "p1"),
        base: 1,
        surcharge: 0,
    },
    {
        name: "rebound (CR 702.88a)",
        zone: "exile",
        variant: { staticAbilities: ["rebound"] },
        card: { reboundExiled: true },
        open: (state, card) => openReboundCastWindow(state, card, "p1"),
        base: 0,
        surcharge: 0,
    },
];

export const variantOf = (m: Mechanism): CardDefinition => ({
    ...rout(),
    ...m.variant,
});

/** p1 holds the rider card in `m.zone` with `lands` untapped Plains. Off the
 *  sorcery window (p2's turn) unless `ownWindow`. Build it with
 *  `variantOf(m)` registered: the instance reads its definition. */
export function nonHandBoard(
    m: Mechanism,
    lands: number,
    ownWindow = false
): GameState {
    const own = (
        id: string,
        def: string,
        zone: CardInstanceState["zone"],
        extra: Partial<CardInstanceState> = {}
    ) =>
        makeInstance(def, {
            id,
            zone,
            controllerId: "p1",
            ownerId: "p1",
            ...extra,
        });
    const card = own("rider", rout().id, m.zone, m.card);
    const state = makeState({
        players: [
            makePlayer("p1", {
                // The retrace discard and the escape exile.
                hand: [own("spare-land", plains().id, "hand")],
                graveyard: [own("fodder", plains().id, "graveyard")],
                battlefield: Array.from({ length: lands }, (_, i) =>
                    own(`plains-${i}`, plains().id, "battlefield")
                ),
            }),
            makePlayer("p2"),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: ownWindow ? "p1" : "p2",
        priorityPlayerId: "p1",
    });
    state.players[0][m.zone].unshift(card);
    m.open?.(state, card);
    return state;
}

export const riderIn = (state: GameState, m: Mechanism): CardInstanceState =>
    state.players[0][m.zone].find((c) => c.id === "rider")!;
