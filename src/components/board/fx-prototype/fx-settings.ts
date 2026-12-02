// PROTOTYPE (throwaway) — knobs shared by the toolbar and the live driver.
export const fxSettings = {
    /** Play the grammar on REAL zone changes (off = today's behaviour). */
    live: true,
    speed: 0.75,
    /** Interval between two events of one sequence, ms. */
    gap: 250,
    /** A sequence never lasts longer than this, however many cards: the
     *  interval shrinks instead (mass removal). */
    cap: 1500,
    last: "—",
};
