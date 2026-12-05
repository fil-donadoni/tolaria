import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { Keycap } from "@/components/ui/keycap";
import { ariaKeyShortcuts, type Hotkey } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";

/**
 * THE button (phase-3 unification; one definitive form, issue #11624).
 *
 * Colour lives in the `.btn-tone-*` plate classes (index.css, issue #594);
 * this cva adds sizes and the shared disabled recipe (`control-disabled`, a
 * utility, so it beats the component-layer tones). Focus is the ONE ring the
 * unlayered `:focus-visible` rule paints (`--focus-ring-*`) — the
 * button's own `focus-visible:outline-*` utilities were always outranked
 * by it, so they were dropped rather than kept as a second recipe.
 * shadcn/base-ui supplies behaviour only, never colour (ADR 0007).
 *
 * The form (PRD #11621 § I, ruled in the component gallery, issue #11664):
 * four tones (primary / secondary / ghost / destructive), three sizes
 * (small / regular / large), an icon-only square in the same three sizes,
 * an optional keycap, one radius (`.btn-base`, no pill). A text link is a
 * real `<a>` / router `<Link>`, never a button tone — the `link` tone and
 * the board's action-button wrapper were retired here. The one close
 * button is `close-button.tsx`, built on this.
 *
 * v4 (ADR 0103 §3, issue #2723) changed the MATERIAL behind the tones:
 * `primary` is the one opaque ivory plate with a resting glow; `secondary`
 * and `destructive` are hairline edges (no fill), `ghost` stays text.
 */
const buttonVariants = cva(
    "btn-base inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap select-none control-disabled [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        variants: {
            variant: {
                primary: "btn-tone-primary",
                secondary: "btn-tone-secondary",
                destructive: "btn-tone-destructive",
                ghost: "btn-tone-ghost",
            },
            // The size names say what each rung is FOR (issue #11624):
            // `regular` is the rung most of the app uses and the default;
            // the values are today's (the rename moved no pixel —
            // `regular` was `sm`, `small` was `xs`, `large` was `default`).
            //
            // Height comes from the pointer token (ADR 0101 §2): `--control-h`
            // is 44px on a coarse pointer and 32px on a fine one,
            // `--control-h-sm` the dense rung 4px under it. `min-h`, not `h`,
            // so a wrapping label still grows the plate instead of
            // overflowing it.
            //
            // The dense rungs (`small`, `icon-*`) keep their fixed-px plate on
            // a fine pointer and add a `--touch-min` floor (0px fine, 44px
            // coarse): the plate grows under touch, glyph/text size stays. A
            // consumer `min-h-*` / `h-*` / `size-*` would win through
            // tailwind-merge, so it must reference `--touch-min` (guarded by
            // button-touch-floor.guard.test.ts, issue #2792).
            //
            // `large` is `max(--control-h,40px)` rather than a flat 40px, so
            // the COARSE pointer keeps its 44px WCAG 2.5.8 target and only the
            // fine-pointer rung moves (32 → 40, ADR 0103).
            size: {
                small: "min-h-[var(--touch-min)] min-w-[var(--touch-min)] px-2 py-0.5 text-xs",
                regular: "min-h-[var(--control-h-sm)] px-3 py-1.5 text-xs",
                large: "min-h-[max(var(--control-h),40px)] px-4 py-2 text-sm",
                "icon-small":
                    "size-6 min-h-[var(--touch-min)] min-w-[var(--touch-min)] p-0 [&_svg:not([class*='size-'])]:size-3",
                "icon-regular":
                    "size-7 min-h-[var(--touch-min)] min-w-[var(--touch-min)] p-0 [&_svg:not([class*='size-'])]:size-3.5",
                "icon-large":
                    "size-8 min-h-[var(--touch-min)] min-w-[var(--touch-min)] p-0",
            },
        },
        defaultVariants: {
            variant: "primary",
            size: "regular",
        },
    }
);

type ButtonProps = ButtonPrimitive.Props &
    VariantProps<typeof buttonVariants> & {
        /** The hotkey that fires this button (issue #11624, the retired
         *  action-button wrapper's one job). Draws its keycap after the
         *  label and declares it as `aria-keyshortcuts`; the cap itself is
         *  `aria-hidden` (issue #9088: "Pass Turn [P]" broke every
         *  exact-name lookup) and hidden below `md` and under a coarse
         *  pointer, where no keyboard presses it. */
        keycap?: Hotkey;
    };

function Button({
    className,
    variant = "primary",
    size = "regular",
    keycap,
    children,
    ...props
}: ButtonProps) {
    // String labels render through the symbol parser (issue #9834): a
    // "Pay {2}{R}" button draws the mana symbols, never the braces.
    const label = withSymbols(children);
    return (
        <ButtonPrimitive
            data-slot="button"
            className={cn(buttonVariants({ variant, size, className }))}
            aria-keyshortcuts={keycap ? ariaKeyShortcuts(keycap) : undefined}
            {...props}
        >
            {keycap ? (
                <span className="inline-flex items-center gap-2">
                    {label}
                    <Keycap hotkey={keycap} className="hidden md:inline-flex" />
                </span>
            ) : (
                label
            )}
        </ButtonPrimitive>
    );
}

// eslint-disable-next-line react-refresh/only-export-components
export { Button, buttonVariants };
