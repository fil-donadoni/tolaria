// Buttons: the one definitive form (issue #11624), then the hand-made
// stragglers still waiting for the shared button.
import { FastForward, Settings, Trash2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import { Keycap } from "@/components/ui/keycap";
import { HOTKEYS } from "~/lib/hotkeys";
import { Section, Specimen, Sub, Where } from "./lib";
import { V4_ZONE_CTA_PLATE } from "~/lib/board-chrome-v4";
import { withSymbols } from "~/lib/oracle-text";

function Row({ children }: { children: React.ReactNode }) {
    return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

const TONES = [
    "primary",
    "pending",
    "secondary",
    "ghost",
    "destructive",
] as const;
const SIZES = ["small", "regular", "large"] as const;
const SQUARES = ["icon-small", "icon-regular", "icon-large"] as const;

export function ButtonsSection() {
    return (
        <Section
            id="buttons"
            index="05"
            title="Buttons"
            blurb={
                <>
                    ONE component, <code>ui/Button</code>: five tones, three
                    sizes (<code>regular</code> is the default), an icon-only
                    square in the same three sizes, an optional keycap, one
                    radius. Colour comes from the <code>.btn-tone-*</code>{" "}
                    plates; base-ui keeps behaviour and accessibility. One close
                    button (<code>ui/CloseButton</code>). Navigation is a real
                    link (<code>.text-link</code>), never a button tone. The
                    hand-made plates below are the stragglers still migrating to
                    it.
                </>
            }
        >
            <Sub
                title="The button — tone × size"
                note="ui/button.tsx · tones primary/pending/secondary/ghost/destructive · sizes small/regular/large (issue #11624)"
            >
                <Specimen
                    label="<Button variant=… size=…>"
                    tone="next"
                    note="regular is the default size; disabled is the shared control-disabled plate"
                >
                    <div className="flex flex-col gap-3">
                        {TONES.map((variant) => (
                            <Row key={variant}>
                                {SIZES.map((size) => (
                                    <Button
                                        key={size}
                                        variant={variant}
                                        size={size}
                                    >
                                        {`${variant} ${size}`}
                                    </Button>
                                ))}
                                <Button variant={variant} disabled>
                                    Disabled
                                </Button>
                            </Row>
                        ))}
                    </div>
                </Specimen>
            </Sub>

            <Sub
                title="Icon-only square and the close button"
                note="sizes icon-small/icon-regular/icon-large · ui/close-button.tsx"
            >
                <Specimen
                    label="Icon-only square in the three sizes; the one close button"
                    tone="next"
                    note="an icon-only button names itself with aria-label; close is the X icon on the ghost small square"
                >
                    <div className="flex flex-col gap-3">
                        <Row>
                            {SQUARES.map((size) => (
                                <Button
                                    key={size}
                                    variant="secondary"
                                    size={size}
                                    aria-label={`Pass turn (${size})`}
                                >
                                    <FastForward />
                                </Button>
                            ))}
                            <Button
                                variant="ghost"
                                size="icon-regular"
                                aria-label="Settings"
                            >
                                <Settings />
                            </Button>
                            <Button
                                variant="destructive"
                                size="icon-regular"
                                aria-label="Delete"
                            >
                                <Trash2 />
                            </Button>
                        </Row>
                        <Row>
                            <CloseButton />
                            <CloseButton aria-label="Dismiss notice" />
                        </Row>
                    </div>
                </Specimen>
            </Sub>

            <Sub
                title="Text link"
                note="index.css .text-link · the retired link tone, on a real <a> / router <Link>"
            >
                <Specimen label="A link navigates; a button acts" tone="next">
                    <Row>
                        <a href="#buttons" className="text-link text-sm">
                            <ArrowLeft
                                aria-hidden
                                className="inline size-3.5 align-text-bottom"
                            />{" "}
                            Back to Limited Events
                        </a>
                    </Row>
                </Specimen>
            </Sub>

            <Sub
                title="System A — .btn-tone-* forged plate"
                note="index.css · hand-made plates still migrating"
            >
                <Specimen label="btn-base + btn-tone-*" tone="now">
                    <Row>
                        <button className="btn-base btn-tone-primary px-3 py-1.5 text-xs">
                            Primary
                        </button>
                        <button className="btn-base btn-tone-secondary px-3 py-1.5 text-xs">
                            Secondary
                        </button>
                        <button className="btn-base btn-tone-destructive px-3 py-1.5 text-xs">
                            Destructive
                        </button>
                        <button className="btn-base btn-tone-ghost px-3 py-1.5 text-xs">
                            Ghost
                        </button>
                        <button
                            disabled
                            className="btn-base control-disabled px-3 py-1.5 text-xs"
                        >
                            Disabled
                        </button>
                    </Row>
                    <Where>lobby, auth, join, limited…</Where>
                </Specimen>
            </Sub>

            <Sub
                title="System C — ad-hoc plates"
                note="~30 bespoke recipes, board-dominant"
            >
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <Specimen
                        label='Bespoke "display plate" (15 uses in 10 files)'
                        tone="now"
                    >
                        <Row>
                            <button className="text-display rounded-sm border border-accent bg-accent-soft px-3 py-1.5 text-xs text-accent-strong hover:bg-accent-soft/80">
                                Confirm
                            </button>
                            <button className="text-display rounded-sm border border-danger bg-danger-soft px-3 py-1.5 text-xs text-danger-strong hover:bg-danger-soft/80">
                                Decline
                            </button>
                        </Row>
                        <Where>
                            pending-choice-prompt ×3, pile-division ×3,
                            target-selection ×2, mulligan…
                        </Where>
                    </Specimen>
                    <Specimen
                        label="success/danger soft plates + circle/pill"
                        tone="now"
                    >
                        <Row>
                            <button className="rounded-sm border border-success bg-success-soft px-3 py-1.5 text-xs text-success-strong">
                                {withSymbols("Pay {G}")}
                            </button>
                            <button className="flex h-8 w-8 items-center justify-center rounded-full border border-accent bg-accent/10 text-accent">
                                1
                            </button>
                            <button
                                className={`rounded-b px-2 py-1 ${V4_ZONE_CTA_PLATE}`}
                            >
                                Card overlay
                            </button>
                            <button className="rounded bg-white/10 px-2 py-1 text-xs text-white/70 hover:bg-white/20">
                                Debug
                            </button>
                            <button className="text-xs text-text-muted hover:underline">
                                text-link
                            </button>
                        </Row>
                        <Where>
                            attack-mana-tax, payment, library-order,
                            companion-summon, debug, lobby-footer
                        </Where>
                    </Specimen>
                </div>
            </Sub>

            <Sub
                title="Keycap — a control's hotkey"
                note="ui/keycap.tsx · from the declarations in lib/hotkeys.ts (issue #9833); a button's keycap option (issue #11624)"
            >
                <Specimen
                    label="Keycap"
                    tone="plain"
                    note="letter · Space · Enter · modifier + click; aria-hidden, hidden under a coarse pointer"
                >
                    <div className="flex flex-col gap-3">
                        <Row>
                            <Keycap hotkey={HOTKEYS.passTurn} />
                            <Keycap hotkey={HOTKEYS.passPriority} />
                            <Keycap hotkey={HOTKEYS.passUntilAction} />
                            <Keycap hotkey={HOTKEYS.keepPriority} />
                        </Row>
                        <Row>
                            <Button
                                size="large"
                                variant="destructive"
                                keycap={HOTKEYS.passTurn}
                            >
                                Pass Turn
                            </Button>
                            <Button size="large" keycap={HOTKEYS.passPriority}>
                                Pass
                            </Button>
                        </Row>
                        {/* The icon-only control's tooltip, drawn static: the
                            live one opens on hover (ControlTooltip). */}
                        <Row>
                            <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 pr-1.5 text-xs text-background">
                                Pass Turn
                                <Keycap hotkey={HOTKEYS.passTurn} />
                            </span>
                        </Row>
                    </div>
                </Specimen>
            </Sub>
        </Section>
    );
}
