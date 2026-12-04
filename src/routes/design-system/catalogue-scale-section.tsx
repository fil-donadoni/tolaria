// The catalogue scale (PRD #11621 §I, issue #11625): one specimen per token —
// the seven text steps, three radii, three shadow levels, the caps tracking,
// the focus ring and the disabled recipe — rendered FROM the typed mirror
// (`src/lib/catalogue-scale.ts`), so the page cannot show a step the
// stylesheet no longer declares.
import { Section, Specimen, Sub } from "./lib";
import { cn } from "@/lib/utils";
import {
    CAPS_TRACKING_TOKEN,
    DISABLED_RECIPE_UTILITY,
    FOCUS_RING_TOKENS,
    RADIUS_TOKENS,
    SHADOW_TOKENS,
    TEXT_STEPS,
    themeSuffix,
} from "@/lib/catalogue-scale";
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

export function CatalogueScaleSection() {
    return (
        <Section
            id="catalogue-scale"
            index="04b"
            title="Catalogue scale"
            blurb={
                <>
                    The named scale every component uses (PRD #11621 §I): seven
                    text steps, three radii, three shadow levels, one uppercase
                    tracking, one focus ring and one disabled recipe. Values are
                    today's — a call site migrating onto a token moves no pixel.
                    Nothing under 12 px but the uppercase label at 11 px. The
                    card corner is not a radius token: it stays the proportional{" "}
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
                        <Button size="sm" style={STATIC_FOCUS_RING}>
                            Button
                        </Button>
                        <Button size="sm" variant="secondary">
                            Secondary
                        </Button>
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
                        <Button size="sm" disabled>
                            Primary
                        </Button>
                        <Button size="sm" variant="secondary" disabled>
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
