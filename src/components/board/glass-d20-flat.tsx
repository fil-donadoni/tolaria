/** The die without WebGL2 (issue #11681): the same outline and the same seat
 *  colour, flat. The number appears once the die has landed. */
export default function GlassD20Flat({
    value,
    landed,
    won,
    hue,
}: {
    value: number;
    landed: boolean;
    won: boolean;
    hue: string;
}) {
    return (
        <svg
            data-d20-flat
            viewBox="0 0 100 100"
            aria-hidden
            className="absolute inset-0 size-full"
            stroke={hue}
            strokeWidth={1}
            strokeLinejoin="round"
        >
            <path
                d="M50 4 L90 27 V73 L50 96 L10 73 V27 Z"
                fill={`color-mix(in oklab, ${hue} 32%, var(--color-background))`}
            />
            <path
                d="M50 20 L77 66 H23 Z M50 4 V20 M90 27 L50 20 L10 27 L23 66 L10 73 M90 27 L77 66 L90 73 M23 66 L50 96 L77 66"
                fill="none"
            />
            {landed && (
                <text
                    x={50}
                    y={59}
                    textAnchor="middle"
                    stroke="none"
                    fontSize={20}
                    fontWeight={700}
                    fill={won ? hue : "var(--color-text)"}
                >
                    {value}
                </text>
            )}
        </svg>
    );
}
