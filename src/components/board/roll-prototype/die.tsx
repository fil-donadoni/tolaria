// PROTOTYPE (throwaway, issue #11680) — picks the die for a `?die=` variant.
import D20 from "./d20";
import DieIvory, { type DieProps } from "./die-ivory";
import DieTraced from "./die-traced";
import type { DieVariant } from "./die-variant";

type AnyDieProps = DieProps & { variant: DieVariant };

export default function Die({ variant, ...p }: AnyDieProps) {
    if (variant === "A") return <DieIvory {...p} />;
    if (variant === "B" || variant === "C")
        return <DieTraced key={variant} {...p} glass={variant === "C"} />;
    return (
        <D20
            value={p.value}
            hue={p.hue}
            size={p.size}
            delay={p.landed ? -5000 : p.delay}
        />
    );
}
