// PROTOTYPE — a card ring role as a plain colour, for a face that is not a
// card shape (`.card-ring` would draw the printed card's corner).
export function ringShadow(ringClass: string): string | undefined {
    const token = ringClass.includes("candidate")
        ? "target"
        : ringClass.includes("selected")
          ? "self"
          : ringClass.includes("actionable")
            ? "actionable"
            : null;
    return token ? `0 0 0 2px var(--color-signal-${token})` : undefined;
}
