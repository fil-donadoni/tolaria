// The one switch of the Verdict Proposal funnel measurement (ADR 0129 §8),
// apart from the measurement itself so the game-end path can read it without
// loading the probe: off unless this tab's storage says "1".

/** The client-storage key that turns the measurement on ("1"). */
export const VERDICT_FUNNEL_FLAG = "tolaria.verdictFunnel";

/** Whether this tab measures the funnel. A storage that cannot be read
 *  (private mode, no window) is off. */
export function verdictFunnelEnabled(
    storage?: Pick<Storage, "getItem">
): boolean {
    try {
        const read = storage ?? globalThis.localStorage;
        return read?.getItem(VERDICT_FUNNEL_FLAG) === "1";
    } catch {
        return false;
    }
}
