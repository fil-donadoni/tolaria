// Cast picker specimens — the census's live mounts for the
// `src/components/cards/**` overlays a cast walks through (issue #4420, slice
// of the `check:ui` coverage census debt issue #4402).
//
// WHY THIS SECTION EXISTS. The cost, mode and preview pickers open at one
// instant of one cast — an alternative cost, a Phyrexian split, a Kicker —
// which the lane's board cannot set up on demand, so they were measured at no
// viewport. Each takes plain data props, so this section hands them fixtures,
// the way § 16 does for the board's own dialogs.
//
// THE CARD MENU OPENS BESIDE ITS OPENER, as a real one opens beside the card
// that was cast, and clamps itself to the viewport; its failure shape is a list
// that outgrows the screen, which is only measured if the menu opens from a
// real element of the page rather than centred. Under a coarse pointer it is
// the bottom sheet.
import { GameContext } from "~/hooks/useGameContext";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import CardPreviewYieldMenu from "~/components/cards/card-preview-yield-menu";
import CastCostDialog from "~/components/cards/cast-cost-dialog";
import MultiModePicker from "~/components/cards/multi-mode-picker";
import { Section } from "./lib";
import FocusedChoiceSpecimen from "./focused-choice-specimen";
import OverlaySpecimens, { type OverlaySpecimen } from "./overlay-specimens";
import { GAME_CONTEXT } from "./specimen-fixtures";

/* ── Fixtures ─────────────────────────────────────────────────────────── */

const CRYPTIC_MODES = [
    {
        id: "counter",
        label: "Counter",
        oracleText: "Counter target spell.",
    },
    {
        id: "bounce",
        label: "Bounce",
        oracleText: "Return target permanent to its owner's hand.",
    },
    {
        id: "tap",
        label: "Tap",
        oracleText: "Tap all creatures your opponents control.",
    },
    { id: "draw", label: "Draw", oracleText: "Draw a card." },
];

/* ── The specimen table ───────────────────────────────────────────────── */

const SPECIMENS: OverlaySpecimen[] = [
    {
        slug: "card-choice",
        label: "Card Menu: cast choice",
        file: "board/card-choice-menu.tsx",
        // What the mode, alternative-cost, additional-cost and Phyrexian
        // pickers all are: titled rows with a second line.
        render: (close, _at, opener) => (
            <CardChoiceMenu
                anchor={opener}
                title="Cast choice specimen"
                subtitle="Pay each Phyrexian symbol with mana or 2 life"
                items={[
                    {
                        id: "mana",
                        oracleText: "Pay {1}{B}{B}",
                        hint: "Its mana cost",
                    },
                    {
                        id: "life",
                        oracleText: "Pay {1} + 4 life",
                        hint: "Alternative cost — a different mana cost",
                    },
                    {
                        id: "pump",
                        oracleText: "{B} Swampwalk",
                        hint: "Target creature gains swampwalk until end of turn.",
                    },
                ]}
                onSelect={close}
                onClose={close}
            />
        ),
    },
    {
        slug: "card-preview-yield",
        label: "Card preview with a Yield",
        file: "cards/card-preview-yield-menu.tsx",
        render: (close, at) => (
            <CardPreviewYieldMenu
                position={at}
                yieldItems={[
                    {
                        key: "yield-off",
                        label: "Turn off auto-yield for Lightning Bolt",
                        onSelect: close,
                    },
                ]}
                onPreview={close}
                onClose={close}
            />
        ),
    },
    {
        slug: "cast-cost",
        label: "Cast costs",
        file: "cards/cast-cost-dialog.tsx",
        // Every field the dialog can render at once — X, a Kicker, a
        // Multikicker, buyback and the flash surcharge notice — so the row
        // measures the tallest body it can open with, not the shortest.
        render: (close) => (
            <FocusedChoiceSpecimen>
                <CastCostDialog
                    open
                    cardName="Cast cost specimen"
                    subtitle="Every cast-cost field at once"
                    askX
                    kickers={[
                        {
                            id: "kicker",
                            description: "Kicker {1}{G}",
                            multi: false,
                        },
                        {
                            id: "multikicker",
                            description: "Multikicker {1}{G}",
                            multi: true,
                        },
                    ]}
                    buyback
                    flashSurcharge="{2}"
                    onConfirm={close}
                    onCancel={close}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        slug: "multi-mode",
        label: "Multi-mode picker",
        file: "cards/multi-mode-picker.tsx",
        render: (close) => (
            <FocusedChoiceSpecimen>
                <MultiModePicker
                    modes={CRYPTIC_MODES}
                    cardName="Cryptic Command"
                    constraint={{
                        min: 2,
                        max: 2,
                        repeats: false,
                        legalModeIds: CRYPTIC_MODES.map((m) => m.id),
                        requiredCount: 2,
                        shortfall: false,
                    }}
                    onConfirm={close}
                    onCancel={close}
                />
            </FocusedChoiceSpecimen>
        ),
    },
];

export function CastPickersSection() {
    return (
        <Section
            id="cast-pickers"
            index="18"
            title="Cast pickers"
            blurb={
                <>
                    The cost, mode and preview pickers a cast walks through (
                    <code>src/components/cards/**</code>), mounted from fixture
                    props so each is measured at all five viewports with no game
                    running (issue #4420). One at a time, like § 16; the card
                    menu opens beside its opener. <code>check:ui</code> walks
                    one <code>pick-*</code> surface per opener.
                </>
            }
        >
            <OverlaySpecimens
                specimens={SPECIMENS}
                openerAttribute="data-cast-picker-specimen"
                wrap={(mounted) => (
                    <GameContext.Provider value={GAME_CONTEXT}>
                        {mounted}
                    </GameContext.Provider>
                )}
            />
        </Section>
    );
}
