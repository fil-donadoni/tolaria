// PROTOTYPE (throwaway) — the seat medallion on a PHONE, `?phone=A|B|C`
// (+ `mc=1` six counters), issue #11698. The desktop medallion (`?medal=`)
// floated over the board on a phone (issue #11676); these are three phone
// layouts for the owner to choose from, at portrait 390×844 and landscape
// 844×390. Rules every variant keeps:
//   - nothing covers the piles, either hand or the battlefield: each variant
//     makes its own room (a hand row gives up one column; a bar cell changes
//     job) instead of floating over the board;
//   - every tappable element is ≥ 44 px;
//   - life is shown ONCE per seat (the bar already shows both totals);
//   - no hover on a phone: counters open on a TAP, in a sheet that says what
//     each one is (phone-counter-sheet.tsx).
//
//   A  ring in the bar — the viewer's ring REPLACES the bar's life tab (life
//      on the portrait); the opponent's ring sits at the end of their hand
//      row, left of their piles. Landscape: both rings in the left rail.
//   B  ring by the hand — each ring at the end of its own hand row, life in a
//      pill under it; the bar's life tab is gone and the zone chips take its
//      column. Landscape: both rings in the left rail (as A, life below).
//   C  counters only — no portrait on a phone: today's plates and the bar's
//      life tab stay; a counters badge marks each seat and a tap on the life
//      tab opens both seats' counters. Landscape: a 44 px counters button
//      beside each plate in the left rail.
import { useState } from "react";
import { createPortal } from "react-dom";
import { useGameContext } from "~/hooks/useGameContext";
import { useViewportMode } from "~/hooks/useViewportMode";
import { artSrc } from "../board-ground-prototype/ground-proto-params";
import { counterSpecimens } from "./counter-specimens";
import PhoneCounterSheet, { type SheetSeat } from "./phone-counter-sheet";
import PhoneCountersButton from "./phone-counters-button";
import { usePhoneGeometry } from "./phone-plate-geometry";
import PhoneRing from "./phone-ring";
import { usePlateProto } from "./plate-variant";

const SELF = "#34d399";
const OPP = "#fb7185";
const RING = 44;
/** the opponent's piles column (GY/LIB/EXL) on a portrait phone: 44 px wide,
 *  8 px off the right edge — the ring stops 4 px short of it */
const PILES_CLEAR = 56;
/** room one hand row gives up for a ring (ring + margins) */
const HAND_GIVE = 60;

const HIDE_PLATES = `[data-arrow-anchor-player]{background:none!important;box-shadow:none!important;border-color:transparent!important;backdrop-filter:none!important}[data-arrow-anchor-player]>*{visibility:hidden}`;
const handRow = (owner: string, side: "left" | "right", px: number) =>
    `[data-zone-drop="hand"][data-zone-owner="${owner}"] [data-hand-scrolls]{padding-${side}:${px}px!important}`;
const LIFE_TAB = `[data-controller-bottom-bar] button:has([data-controller-self-life])`;

function variantCss(
    phone: "A" | "B" | "C",
    landscape: boolean,
    selfId: string,
    oppId: string
): string {
    if (phone === "C") return "";
    if (landscape) return HIDE_PLATES;
    const opp = handRow(oppId, "right", PILES_CLEAR + HAND_GIVE - 8);
    if (phone === "A")
        return `${HIDE_PLATES}${opp}${LIFE_TAB}>*{visibility:hidden}`;
    return `${HIDE_PLATES}${opp}${handRow(selfId, "left", HAND_GIVE)}${LIFE_TAB}{display:none!important}[data-testid="controller-bar-zone-chips"]{grid-column:span 4/span 4!important}`;
}

export default function PhonePlateProto() {
    const { phone, crowded } = usePlateProto();
    const mode = useViewportMode();
    const { allPlayers, playerId, activePlayerId } = useGameContext();
    const self = allPlayers.find((p) => p.id === playerId);
    const opp = allPlayers.find((p) => p.id !== playerId);
    const onPhone = import.meta.env.DEV && mode !== "desktop";
    const g = usePhoneGeometry(self?.id, opp?.id, onPhone);
    const [sheet, setSheet] = useState<string[] | null>(null);

    if (!onPhone || !self || !opp || !g) return null;
    const landscape = mode === "landscape-compact";
    const counters = counterSpecimens(crowded);
    const seat = (p: typeof self, hue: string): SheetSeat => ({
        id: p.id,
        name: p.name,
        life: p.life,
        hue,
        counters,
    });
    const seats = { [self.id]: seat(self, SELF), [opp.id]: seat(opp, OPP) };
    const lifeAt = phone === "A" ? "inside" : "below";
    const boxH = lifeAt === "below" ? RING + 14 : RING;
    const ring = (p: typeof self, top: number, left: number) => (
        <PhoneRing
            key={p.id}
            art={artSrc(p.id === self.id ? 3 : 6)}
            name={p.name}
            life={p.life}
            lit={activePlayerId === p.id}
            hue={p.id === self.id ? SELF : OPP}
            counters={counters.length}
            lifeAt={lifeAt}
            size={RING}
            onOpen={() => setSheet([p.id])}
            style={{ top, left }}
        />
    );

    let pieces: React.ReactNode = null;
    if (phone !== "C" && landscape && g.oppPlate && g.selfPlate) {
        // the left rail (4rem): stacked around the midline, as the plates were
        const mid = (g.oppPlate.bottom + g.selfPlate.top) / 2;
        pieces = (
            <>
                {ring(opp, mid - 4 - boxH, 10)}
                {ring(self, mid + 4, 10)}
            </>
        );
    } else if (phone !== "C" && g.oppHand) {
        const oppRing = ring(
            opp,
            g.oppHand.top +
                Math.max(4, (g.oppHand.bottom - g.oppHand.top - boxH) / 2),
            g.vw - PILES_CLEAR - RING
        );
        if (phone === "A" && g.lifeTab) {
            const t = g.lifeTab;
            pieces = (
                <>
                    {oppRing}
                    <PhoneRing
                        art={artSrc(3)}
                        name={self.name}
                        life={self.life}
                        lit={activePlayerId === self.id}
                        hue={SELF}
                        counters={counters.length}
                        lifeAt="inside"
                        size={RING - 4}
                        onOpen={() => setSheet([self.id])}
                        style={{
                            top: t.top,
                            left: t.left,
                            width: t.right - t.left,
                            height: t.bottom - t.top,
                            justifyContent: "center",
                        }}
                    />
                </>
            );
        } else if (phone === "B" && g.selfHand) {
            pieces = (
                <>
                    {oppRing}
                    {ring(self, g.selfHand.top + 8, 8)}
                </>
            );
        }
    } else if (phone === "C") {
        if (landscape && g.oppPlate && g.selfPlate) {
            const open = (id: string) => () => setSheet([id]);
            pieces = (
                <>
                    <PhoneCountersButton
                        count={counters.length}
                        label={`${opp.name}: ${counters.length} counters`}
                        onOpen={open(opp.id)}
                        style={{ top: g.oppPlate.top - 48, left: 10 }}
                    />
                    <PhoneCountersButton
                        count={counters.length}
                        label={`${self.name}: ${counters.length} counters`}
                        onOpen={open(self.id)}
                        style={{ top: g.selfPlate.bottom + 4, left: 10 }}
                    />
                </>
            );
        } else if (g.lifeTab) {
            const t = g.lifeTab;
            pieces = (
                <>
                    <PhoneCountersButton
                        overlay
                        count={counters.length}
                        label="Counters, both players"
                        onOpen={() => setSheet([opp.id, self.id])}
                        style={{
                            top: t.top,
                            left: t.left,
                            width: t.right - t.left,
                            height: t.bottom - t.top,
                        }}
                    />
                    {g.oppPlate && (
                        <span
                            aria-hidden
                            className="pointer-events-none fixed z-[46] flex size-[15px] items-center justify-center rounded-full bg-[#efe9da] text-[9px] font-bold leading-none text-[#0b0d11]"
                            style={{
                                // a notification badge on the plate's corner,
                                // not a pill beside it (that sat on the hand)
                                top: g.oppPlate.top - 3,
                                left: g.oppPlate.right - 11,
                            }}
                        >
                            {counters.length}
                        </span>
                    )}
                </>
            );
        }
    }

    return createPortal(
        <>
            <style>{variantCss(phone, landscape, self.id, opp.id)}</style>
            {pieces}
            {sheet && (
                <PhoneCounterSheet
                    seats={sheet.map((id) => seats[id])}
                    landscape={landscape}
                    onClose={() => setSheet(null)}
                />
            )}
        </>,
        document.body
    );
}
