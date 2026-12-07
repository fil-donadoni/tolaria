/** A change written with its sign: `+3`, `−6` (a true minus sign). */
export function signed(change: number): string {
    return change > 0 ? `+${change}` : `−${Math.abs(change)}`;
}
