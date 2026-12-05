// The catalogue scale (PRD #11621 §I, issue #11625; style tokens PRD #11670,
// issue #11671): one specimen per token — the seven text steps, three radii,
// three shadow levels, the bevel, the motion vocabulary, the caps tracking,
// the focus ring and the disabled recipe — rendered FROM the typed mirrors
// (`src/lib/catalogue-scale.ts`, `MOTION_TOKENS` in `src/lib/design-tokens.ts`),
// so the page cannot show a token the stylesheet no longer declares.
import { Section, Specimen, Sub } from "./lib";
import { cn } from "@/lib/utils";
import {
    BEVEL_TOKEN,
    CAPS_TRACKING_TOKEN,
    DISABLED_RECIPE_UTILITY,
    FOCUS_RING_TOKENS,
    RADIUS_TOKENS,
    SHADOW_TOKENS,
    TEXT_STEPS,
    themeSuffix,
} from "@/lib/catalogue-scale";
import {
    MOTION_LOOP_TOKENS,
    MOTION_TOKENS,
    isMotionEasing,
    type TokenSpec,
} from "@/lib/design-tokens";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import SegmentedControl from "@/components/ui/segmented-control";

const SEGMENTS = [
    { value: "all", label: "All" },
    { value: "creatures", label: "Creatures" },
    { value: "spells", label: "Spells" },
] as const;

/** The focus recipe drawn at rest, so the specimen shows the ring without a
 *  keyboard: the same three tokens the `:focus-visible` rule reads. */
const STATIC_FOCUS_RING = {
    outline: "var(--focus-ring-width) solid var(--focus-ring-color)",
    outlineOffset: "var(--focus-ring-offset)",
} as const;

/** Literal class names, not `rounded-${suffix}`: Tailwind emits a utility only
 *  for a class it finds spelled out in a source file. */
const RADIUS_CLASS: Readonly<Record<string, string>> = {
    "--radius-control": "rounded-control",
    "--radius-panel": "rounded-panel",
    "--radius-round": "rounded-round",
};
const SHADOW_CLASS: Readonly<Record<string, string>> = {
    "--shadow-resting": "shadow-resting",
    "--shadow-raised": "shadow-raised",
    "--shadow-floating": "shadow-floating",
};

const noop = () => {};

/** The easing each duration is shown with — the pairing the vocabulary
 *  intends (ADR 0103 amendment, issue #11671). */
const DURATION_EASING: Readonly<Record<string, string>> = {
    "--motion-sweep": "--motion-ease-symmetric",
    "--motion-light": "--motion-ease-emphasis",
    "--motion-ritual": "--motion-ease-settle",
    "--motion-breathe": "--motion-ease-symmetric",
    "--motion-ambient": "--motion-ease-symmetric",
};

const MOTION_DURATIONS = MOTION_TOKENS.filter((t) => !isMotionEasing(t));
const MOTION_EASINGS = MOTION_TOKENS.filter(isMotionEasing);

/** The CSS keywords an easing token may hold, as their cubic-bézier points. */
const EASING_KEYWORDS: Readonly<Record<string, readonly number[]>> = {
    ease: [0.25, 0.1, 0.25, 1],
    "ease-in": [0.42, 0, 1, 1],
    "ease-out": [0, 0, 0.58, 1],
    "ease-in-out": [0.42, 0, 0.58, 1],
    linear: [0, 0, 1, 1],
};

/** SVG path of an easing token's curve in a 100×100 box (time →, progress ↑). */
function easingPath(token: TokenSpec): string {
    const points =
        EASING_KEYWORDS[token.value] ??
        (token.value.match(/-?[\d.]+/g) ?? []).map(Number);
    const [x1, y1, x2, y2] = points;
    const px = (x: number) => (x * 100).toFixed(1);
    const py = (y: number) => (100 - y * 100).toFixed(1);
    return `M0 100 C${px(x1)} ${py(y1)} ${px(x2)} ${py(y2)} 100 0`;
}

function motionKind(token: TokenSpec): string {
    return MOTION_LOOP_TOKENS.includes(token.name)
        ? "loop · 0s when motion is reduced"
        : "one-shot · 1ms when motion is reduced";
}

export function CatalogueScaleSection() {
    return (
        <Section
            id="catalogue-scale"
            index="04b"
            title="Catalogue scale"
            blurb={
                <>
                    The named scale every component uses (PRD #11621 §I, PRD
                    #11670): seven text steps, three radii, three shadow levels,
                    one bevel, the motion vocabulary, one uppercase tracking,
                    one focus ring and one disabled recipe. Text steps and radii
                    are today's values; shadows, bevel and motion carry the
                    style PRD's discreet intensity (ADR 0103 amendment). Nothing
                    under 12 px but the uppercase label at 11 px. The card
                    corner is not a radius token: it stays the proportional{" "}
                    <code>--card-radius</code>.
                </>
            }
        >
            <Sub title="Text steps" note="@utility type-* · src/index.css">
                <Specimen label="Seven steps, largest first" tone="plain">
                    <div className="flex flex-col gap-3">
                        {TEXT_STEPS.map((t) => (
                            <div
                                key={t.utility}
                                className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-border-subtle/40 pt-2"
                            >
                                <span
                                    className={cn(t.utility, "text-parchment")}
                                >
                                    {`${t.step[0].toUpperCase()}${t.step.slice(1)}`}
                                </span>
                                <span className="type-secondary text-text-muted">
                                    <code className="text-accent-strong">
                                        {t.utility}
                                    </code>{" "}
                                    · {t.px} px · {t.register} register ·{" "}
                                    {t.role}
                                </span>
                            </div>
                        ))}
                    </div>
                </Specimen>
            </Sub>

            <Sub
                title="Bevel"
                note={`inset-shadow-bevel · ${BEVEL_TOKEN.value}`}
            >
                <Specimen
                    label="One top-lit edge, on any level"
                    tone="plain"
                    note={BEVEL_TOKEN.role}
                >
                    <div className="flex flex-wrap gap-6 py-2">
                        <div className="w-40">
                            <div className="inset-shadow-bevel h-16 w-28 rounded-panel bg-surface-elevated" />
                            <p className="type-secondary mt-2 font-mono text-text">
                                inset-shadow-bevel
                            </p>
                            <p className="type-secondary text-text-muted">
                                alone
                            </p>
                        </div>
                        {SHADOW_TOKENS.map((t) => (
                            <div key={t.name} className="w-40">
                                <div
                                    className={cn(
                                        "inset-shadow-bevel h-16 w-28 rounded-panel bg-surface-elevated",
                                        SHADOW_CLASS[t.name]
                                    )}
                                />
                                <p className="type-secondary mt-2 font-mono text-text">
                                    + {SHADOW_CLASS[t.name]}
                                </p>
                                <p className="type-secondary text-text-muted">
                                    composes in one box-shadow
                                </p>
                            </div>
                        ))}
                    </div>
                </Specimen>
            </Sub>

            <Sub title="Motion" note="--motion-* · src/index.css">
                <Specimen
                    label="Durations, each with its easing"
                    tone="plain"
                    note="hover a row to play it; with motion reduced it jumps"
                >
                    <div className="flex flex-col gap-2">
                        {MOTION_DURATIONS.map((t) => {
                            const easing =
                                DURATION_EASING[t.name] ??
                                "--motion-ease-standard";
                            return (
                                <div
                                    key={t.name}
                                    className="group flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle/40 pt-2"
                                >
                                    <div className="relative h-3 w-48 shrink-0 rounded-round bg-surface-elevated">
                                        <span
                                            className="absolute top-0 left-0 size-3 rounded-round bg-accent-strong transition-transform group-hover:translate-x-[11.25rem]"
                                            style={{
                                                transitionDuration: `var(${t.name})`,
                                                transitionTimingFunction: `var(${easing})`,
                                            }}
                                        />
                                    </div>
                                    <span className="type-secondary text-text-muted">
                                        <code className="text-accent-strong">
                                            {t.name}
                                        </code>{" "}
                                        · {t.value} · {easing} · {motionKind(t)}{" "}
                                        · {t.role}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </Specimen>
                <Specimen label="Easings" tone="plain">
                    <div className="flex flex-wrap gap-6">
                        {MOTION_EASINGS.map((t) => (
                            <div key={t.name} className="w-40">
                                <svg
                                    viewBox="-4 -4 108 108"
                                    className="h-20 w-20 rounded-control bg-surface-elevated text-accent-strong"
                                    aria-hidden="true"
                                >
                                    <path
                                        d={easingPath(t)}
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="3"
                                    />
                                </svg>
                                <p className="type-secondary mt-1 font-mono text-text">
                                    {t.name}
                                </p>
                                <p className="type-secondary text-text-muted">
                                    {t.value} · {t.role}
                                </p>
                            </div>
                        ))}
                    </div>
                </Specimen>
            </Sub>

            <Sub
                title="Uppercase tracking"
                note={`${CAPS_TRACKING_TOKEN.name} · ${CAPS_TRACKING_TOKEN.value}`}
            >
                <Specimen label="One letter-spacing for uppercase" tone="plain">
                    <p className="type-secondary tracking-caps text-text uppercase">
                        tracking-{themeSuffix(CAPS_TRACKING_TOKEN)} —{" "}
                        {CAPS_TRACKING_TOKEN.role}
                    </p>
                </Specimen>
            </Sub>

            <Sub title="Radius" note="rounded-control · -panel · -round">
                <Specimen label="Three radii" tone="plain">
                    <div className="flex flex-wrap gap-4">
                        {RADIUS_TOKENS.map((t) => (
                            <div key={t.name} className="w-40">
                                <div
                                    className={cn(
                                        "h-14 w-20 bg-surface-elevated",
                                        RADIUS_CLASS[t.name]
                                    )}
                                />
                                <p className="type-secondary mt-1 font-mono text-text">
                                    {RADIUS_CLASS[t.name]}
                                </p>
                                <p className="type-secondary text-text-muted">
                                    {t.role}
                                </p>
                            </div>
                        ))}
                        <div className="w-40">
                            <div className="card-corner h-14 w-10 bg-surface-elevated" />
                            <p className="type-secondary mt-1 font-mono text-text">
                                card-corner
                            </p>
                            <p className="type-secondary text-text-muted">
                                not a radius token — the card corner stays
                                proportional
                            </p>
                        </div>
                    </div>
                </Specimen>
            </Sub>

            <Sub title="Shadow" note="shadow-resting · -raised · -floating">
                <Specimen label="Three levels" tone="plain">
                    <div className="flex flex-wrap gap-6 py-2">
                        {SHADOW_TOKENS.map((t) => (
                            <div key={t.name} className="w-40">
                                <div
                                    className={cn(
                                        "h-16 w-28 rounded-panel bg-surface-elevated",
                                        SHADOW_CLASS[t.name]
                                    )}
                                />
                                <p className="type-secondary mt-2 font-mono text-text">
                                    {SHADOW_CLASS[t.name]}
                                </p>
                                <p className="type-secondary text-text-muted">
                                    {t.role}
                                </p>
                            </div>
                        ))}
                    </div>
                </Specimen>
            </Sub>

            <Sub
                title="Focus"
                note={FOCUS_RING_TOKENS.map((t) => `${t.name} ${t.value}`).join(
                    " · "
                )}
            >
                <Specimen
                    label="One ring — the button's"
                    tone="plain"
                    note="drawn at rest on the first control; Tab through the rest to see it live"
                >
                    <div className="flex flex-wrap items-center gap-4">
                        <Button style={STATIC_FOCUS_RING}>Button</Button>
                        <Button variant="secondary">Secondary</Button>
                        <Input
                            aria-label="Focus specimen input"
                            placeholder="Input"
                            className="w-40"
                        />
                        <Checkbox aria-label="Focus specimen checkbox" />
                        <SegmentedControl
                            options={SEGMENTS}
                            value="all"
                            onChange={noop}
                            ariaLabel="Focus specimen segmented control"
                        />
                    </div>
                </Specimen>
            </Sub>

            <Sub title="Disabled" note={`@utility ${DISABLED_RECIPE_UTILITY}`}>
                <Specimen
                    label="One recipe — the button's"
                    tone="plain"
                    note="opaque surface plate, subtle edge, disabled label; a control that is on keeps a control edge"
                >
                    <div className="flex flex-wrap items-center gap-4">
                        <Button disabled>Primary</Button>
                        <Button variant="secondary" disabled>
                            Secondary
                        </Button>
                        <Input
                            aria-label="Disabled specimen input"
                            placeholder="Input"
                            className="w-40"
                            disabled
                        />
                        <Checkbox
                            aria-label="Disabled specimen checkbox"
                            disabled
                        />
                        <Checkbox
                            aria-label="Disabled checked specimen checkbox"
                            defaultChecked
                            disabled
                        />
                        <SegmentedControl
                            options={SEGMENTS}
                            value="creatures"
                            onChange={noop}
                            ariaLabel="Disabled specimen segmented control"
                            disabled
                        />
                    </div>
                </Specimen>
            </Sub>
        </Section>
    );
}
