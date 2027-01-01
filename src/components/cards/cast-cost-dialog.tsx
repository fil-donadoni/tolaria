// surface-form: focused-choice
import { useState } from "react";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import type { CardInstance } from "~/types/game";
import CardBesideList from "~/components/cards/card-beside-list";
import CastCostRow from "~/components/cards/cast-cost-row";
import { costKeyword } from "~/lib/cast-cost-line";
import { HOTKEYS } from "~/lib/hotkeys";
import { formatOracleText } from "~/lib/oracle-text";
import { ControlTooltip } from "~/components/ui/control-tooltip";

type CastCostDialogProps = {
    open: boolean;
    /** The card being cast / whose ability is activated, drawn large. */
    card?: CardInstance | { id: string };
    /** The card being cast / ability being activated — the dialog title. */
    cardName: string;
    /** Optional secondary line (e.g. the ability's oracle text). */
    subtitle?: string;
    /** CR 601.2b — render a numeric X stepper (integer ≥ 0) when the spell /
     *  ability has X in its mana cost. */
    askX: boolean;
    /** CR 702.34a / 118.5 / 107.3 — upper bound on {X} for a flashback cast
     *  whose additional cost demands exactly X cards from the graveyard (Flash
     *  of Insight: "Exile X blue cards"). Caps the stepper AND blocks submit
     *  above it, so the caster can't announce an X the exile cost can't cover.
     *  Undefined = X uncapped (an ordinary {X} spell). */
    maxX?: number;
    /** CR 702.33 — the card's optional Kicker additional costs, one entry per
     *  independently payable Kicker (ADR 0079). Each renders its OWN control with
     *  its `description` legible before commit: a yes/no toggle, or — for a
     *  Multikicker (CR 702.33e) — a numeric "times to pay" stepper. Omitted /
     *  empty for a card with no Kicker. `announcesX` marks a Kicker whose cost
     *  carries `{X}` ("Kicker {X}", CR 107.3a): paying it owes the spell's one
     *  announced X, so toggling it on reveals the X stepper (CR 601.2b). */
    kickers?: {
        id: string;
        description: string;
        multi: boolean;
        /** What paying it gives, where the card has several (`kickerEffect`). */
        effect?: string;
        announcesX?: boolean;
        /** CR 107.3a / 601.2h (issue #4506) — this Kicker's `{X}` carries
         *  "spend only colored mana on X, no more than one of each color"
         *  (Emblazoned Golem). While it announces X (`announcesX` +
         *  toggled on), the dialog also asks for X DISTINCT colours instead
         *  of letting the payment step pick generic mana for it. */
        requiresDistinctColorX?: boolean;
        /** CR 107.3 / 601.2b (issue #3248) — the smallest X this Kicker
         *  allows while paid ("X can't be 0", Thieving Skydiver). Raises the
         *  stepper's floor and blocks submit below it. */
        minX?: number;
    }[];
    /** CR 702.27 — true when the card has an optional Buyback cost: a single
     *  yes/no cost, like a non-multi Kicker — Buyback has no repeatable
     *  variant. */
    buyback?: boolean;
    /** CR 601.3c — the conditional-flash SURCHARGE this cast owes, already
     *  rendered ("{2}"). Present only when the server says the surcharge is
     *  required for casting right now, so this is a NOTICE, not a toggle: the
     *  rule prices the flash permission, it does not make the payment
     *  optional, and inside the caster's own sorcery window the field is absent
     *  entirely rather than offering a pointless {2}. Confirming the dialog IS
     *  the acknowledgement; Cancel declines the cast. */
    flashSurcharge?: string;
    onConfirm: (v: {
        chosenX?: number;
        /** CR 702.33 — times to pay EACH Kicker, keyed by `KickerCost.id`. Only
         *  the Kickers the caster chose to pay appear; `undefined` = not kicked,
         *  which is also what an all-declined dialog returns (ADR 0079). */
        kickerPayments?: Record<string, number>;
        buyback?: boolean;
        /** CR 601.3c — the caster acknowledged the mandatory surcharge by
         *  confirming the dialog. Only ever `true`, and only when
         *  `flashSurcharge` was shown; `announceCast` derives the charge itself
         *  and merely validates this declaration. */
        payFlashSurcharge?: boolean;
        /** CR 107.3a / 601.2h (issue #4506) — the DISTINCT colours chosen for
         *  X on a `requiresDistinctColorX` Kicker. Present only when such a
         *  Kicker was toggled on and X > 0. */
        chosenXColors?: string[];
    }) => void;
    onCancel: () => void;
};

/** CR 105.1 — the five coloured mana symbols a caster may pick from for a
 *  "spend only coloured mana" restriction (issue #4506); colourless is never
 *  offered. */
const DISTINCT_X_COLORS = ["W", "U", "B", "R", "G"] as const;

/** Non-negative integer parse: returns the value or `null` when the raw text
 *  isn't a clean base-10 non-negative integer (empty, `-1`, `1.5`, `abc`). */
function parseNonNegInt(raw: string): number | null {
    if (!/^\d+$/.test(raw.trim())) return null;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

/** In-game dialog collecting the caster's cost choices before a spell / ability
 *  is announced — the {X} value (CR 601.2b) and/or the optional Kicker cost
 *  (CR 702.33) — replacing the old native `window.prompt` / `window.confirm`.
 *  Rides the Focused Choice container like every other cast picker; Cancel
 *  dismisses without casting, Enter in a field submits, Escape answers nothing.
 *
 *  ONE yes/no cost is the whole choice, so the two answers carry it: "Cast"
 *  (N) and "Cast with kicker" (Space). Anything more is a list with one Cast
 *  (owner's pick on issue #15260). */
export default function CastCostDialog({
    open,
    card,
    cardName,
    subtitle,
    askX,
    maxX,
    kickers,
    buyback,
    flashSurcharge,
    onConfirm,
    onCancel,
}: CastCostDialogProps) {
    const [xRaw, setXRaw] = useState("");
    const { collapsed, collapse } = useLocalFocusedChoice("Cast", open);
    // Times to pay each Kicker, keyed by `KickerCost.id`, held as RAW stepper text
    // so a half-typed Multikicker value round-trips (CR 702.33e). Absent = "0".
    const [kickerRaw, setKickerRaw] = useState<Record<string, string>>({});
    const [buybackPay, setBuybackPay] = useState(false);
    // CR 107.3a / 601.2h (issue #4506) — the distinct colours picked so far
    // for a `requiresDistinctColorX` Kicker's X, in click order.
    const [xColors, setXColors] = useState<string[]>([]);

    // Reset the form each time the dialog is (re)opened so a previous cast's
    // entries never leak into the next one.
    const [prevOpen, setPrevOpen] = useState(open);
    if (open !== prevOpen) {
        setPrevOpen(open);
        if (open) {
            setXRaw("0");
            setKickerRaw({});
            setBuybackPay(false);
            setXColors([]);
        }
    }

    // CR 702.33 — resolve every Kicker's raw entry to a count. A malformed
    // Multikicker entry (empty, `-1`, `1.5`) blocks submit exactly as a malformed
    // X does; a toggle is 0/1 and can never be malformed.
    const kickerCounts = (kickers ?? []).map((k) => ({
        id: k.id,
        count: parseNonNegInt(kickerRaw[k.id] ?? "0"),
    }));
    // CR 107.3a / 601.2b — a PAID "Kicker {X}" owes the announced X even when
    // the printed cost has none (Verdeloth the Ancient); an unpaid one owes
    // nothing, so the stepper appears only while such a Kicker is toggled on.
    const kickerAsksX = (kickers ?? []).some(
        (k, i) => k.announcesX === true && (kickerCounts[i].count ?? 0) > 0
    );
    const showX = askX || kickerAsksX;
    const xValue = showX ? parseNonNegInt(xRaw) : 0;
    // CR 107.3 / 601.2b (issue #3248) — the largest `minX` among the PAID
    // Kickers that announce X; an unpaid Kicker imposes no floor.
    const minX = (kickers ?? []).reduce(
        (floor, k, i) =>
            k.announcesX === true && (kickerCounts[i].count ?? 0) > 0
                ? Math.max(floor, k.minX ?? 0)
                : floor,
        0
    );
    const xAboveFloor = xValue === null || xValue >= minX;
    const kickersValid = kickerCounts.every((k) => k.count !== null);
    // CR 702.34a / 118.5 — a typed X above the flashback exile cap is invalid,
    // not silently clamped: the stepper buttons already stop at `maxX`, but a
    // hand-typed value must block submit so the caster can't announce an
    // unpayable X.
    const xWithinCap = maxX === undefined || xValue === null || xValue <= maxX;
    // CR 107.3a / 601.2h (issue #4506) — a PAID Kicker whose `{X}` restricts
    // payment to distinct colours (Emblazoned Golem) asks for those colours
    // right here, alongside X itself — mirroring how CR 601.2b already makes
    // the caster announce a hybrid pip's non-hybrid equivalent at this same
    // announcement step.
    const distinctColorXNeeded =
        showX &&
        (kickers ?? []).some(
            (k, i) =>
                k.announcesX === true &&
                k.requiresDistinctColorX === true &&
                (kickerCounts[i].count ?? 0) > 0
        );
    const xColorsValid =
        !distinctColorXNeeded || (xValue !== null && xColors.length === xValue);
    const valid =
        xValue !== null &&
        kickersValid &&
        xWithinCap &&
        xAboveFloor &&
        xColorsValid;

    const toggleXColor = (color: string) => {
        setXColors((prev) => {
            if (prev.includes(color)) return prev.filter((c) => c !== color);
            if (xValue !== null && prev.length >= xValue) return prev;
            return [...prev, color];
        });
    };

    // CR 702.33 — only the PAID Kickers reach the mutation; an all-declined
    // dialog sends `undefined` (not kicked), so declining after seeing the
    // cost casts the spell unkicked.
    const cast = (payments: Record<string, number>, payBuyback: boolean) =>
        onConfirm({
            chosenX: showX ? (xValue as number) : undefined,
            kickerPayments:
                Object.keys(payments).length > 0 ? payments : undefined,
            buyback: buyback ? payBuyback : undefined,
            payFlashSurcharge: flashSurcharge !== undefined ? true : undefined,
            chosenXColors: distinctColorXNeeded ? xColors : undefined,
        });
    const submit = () => {
        if (!valid) return;
        const payments: Record<string, number> = {};
        for (const k of kickerCounts) {
            if (k.count && k.count > 0) payments[k.id] = k.count;
        }
        cast(payments, buybackPay);
    };

    // CR 107.3a / 601.2h (issue #4506) — "spend only colored mana on X, no
    // more than one mana of each color" (Emblazoned Golem's Kicker): asks for
    // X DISTINCT colours right alongside X itself, mirroring how CR 601.2b
    // already makes the caster announce a hybrid pip's non-hybrid equivalent
    // at this same announcement step.
    const xColorPicker = (
        <div className="flex flex-col gap-1.5 pt-2">
            <span className="type-body text-text">
                Choose {xValue} distinct colour{xValue === 1 ? "" : "s"} to
                spend on X ({xColors.length}/{xValue ?? 0})
            </span>
            <div className="flex flex-wrap gap-2">
                {DISTINCT_X_COLORS.map((color) => {
                    const picked = xColors.includes(color);
                    return (
                        <ControlTooltip
                            key={color}
                            label={`Spend {${color}} on X`}
                            trigger={
                                <button
                                    type="button"
                                    aria-pressed={picked}
                                    onClick={() => toggleXColor(color)}
                                    className={`flex items-center justify-center gap-0.5 rounded-full p-2 cursor-pointer ring-1 transition-colors ${
                                        picked
                                            ? "bg-white/25 ring-white/60"
                                            : "bg-white/5 ring-white/15 hover:bg-white/15"
                                    }`}
                                >
                                    <img
                                        src={`/img/symbols/${color}.svg`}
                                        alt={color}
                                        className="size-8 shrink-0"
                                    />
                                </button>
                            }
                        />
                    );
                })}
            </div>
        </div>
    );

    if (!open) return null;

    // The one yes/no cost the two answers carry, when there is nothing else to
    // choose. A Kicker that announces X is not one: paying it asks for X.
    const onlyKicker = kickers?.length === 1 ? kickers[0] : undefined;
    const single = askX
        ? undefined
        : onlyKicker && !buyback && !onlyKicker.multi && !onlyKicker.announcesX
          ? { text: onlyKicker.description, payments: { [onlyKicker.id]: 1 } }
          : buyback && !kickers?.length
            ? { text: "Buyback", payments: {} }
            : undefined;
    const costCount = (kickers?.length ?? 0) + (buyback ? 1 : 0);
    const paid = [
        ...(askX && xValue !== null ? [`X is ${xValue}`] : []),
        ...(kickers ?? []).flatMap((k, i) => {
            const count = kickerCounts[i].count ?? 0;
            if (count === 0) return [];
            return [k.multi ? `${k.description} ×${count}` : k.description];
        }),
        ...(!askX && kickerAsksX && xValue !== null ? [`X is ${xValue}`] : []),
        ...(buybackPay ? ["Buyback"] : []),
    ].join(", ");

    const xRow = (
        <CastCostRow
            label="{X}"
            kind="x"
            value={xRaw}
            onChange={setXRaw}
            min={minX}
            max={maxX}
            autoFocus
            note={
                [
                    ...(minX > 0
                        ? [`X can't be less than ${minX} while kicked.`]
                        : []),
                    ...(maxX !== undefined
                        ? [
                              `Max ${maxX} — you must exile X cards from your graveyard to pay the flashback cost.`,
                          ]
                        : []),
                ].join(" ") || undefined
            }
        >
            {distinctColorXNeeded && xColorPicker}
        </CastCostRow>
    );
    const notice = flashSurcharge !== undefined && (
        <p
            data-testid="cast-cost-flash-surcharge"
            className="type-body text-text"
        >
            Casting this now costs an additional{" "}
            {formatOracleText(flashSurcharge)}.
        </p>
    );
    const rows = !single && (askX || costCount > 0) && (
        /* Enter in a field casts (the answers are outside the form, so implicit
           submission has no button to press). */
        <form
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
            onKeyDown={(e) => {
                if (
                    e.key === "Enter" &&
                    e.target instanceof HTMLInputElement &&
                    e.target.type !== "checkbox"
                ) {
                    e.preventDefault();
                    submit();
                }
            }}
        >
            {askX && xRow}
            {(kickers ?? []).map((k, i) => (
                <CastCostRow
                    key={k.id}
                    label={k.description}
                    effect={k.effect}
                    kind={k.multi ? "count" : "toggle"}
                    value={kickerRaw[k.id] ?? "0"}
                    onChange={(next) =>
                        setKickerRaw((prev) => ({ ...prev, [k.id]: next }))
                    }
                    autoFocus={!askX && i === 0 && k.multi}
                />
            ))}
            {/* A Kicker-only X sits BELOW the toggle that reveals it, so
                turning the Kicker on never shifts the toggle itself. */}
            {!askX && kickerAsksX && xRow}
            {buyback && (
                <CastCostRow
                    label="Buyback"
                    kind="toggle"
                    value={buybackPay ? "1" : "0"}
                    onChange={(next) => setBuybackPay(next !== "0")}
                />
            )}
        </form>
    );

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title={cardName}
            subtitle={
                subtitle ??
                (costCount === 0
                    ? askX
                        ? "Choose X"
                        : undefined
                    : costCount === 1 && !askX
                      ? "Pay its optional cost?"
                      : "Choose which costs to pay")
            }
            cancel={{ label: "Cancel", onClick: onCancel }}
            alternative={
                single && {
                    label: "Cast",
                    hint: `Without ${costKeyword(single.text)}`,
                    keycap: HOTKEYS.skip,
                    onClick: () => cast({}, false),
                }
            }
            confirm={
                single
                    ? {
                          label: `Cast with ${costKeyword(single.text)}`,
                          hint: `Pay ${single.text}`,
                          onClick: () => cast(single.payments, true),
                      }
                    : {
                          label: "Cast",
                          hint:
                              paid ||
                              (costCount > 0
                                  ? "Nothing extra paid"
                                  : undefined),
                          disabled: !valid,
                          onClick: submit,
                      }
            }
        >
            <CardBesideList card={card}>
                {(rows || notice) && (
                    <>
                        {rows}
                        {notice}
                    </>
                )}
            </CardBesideList>
        </FocusedChoice>
    );
}
