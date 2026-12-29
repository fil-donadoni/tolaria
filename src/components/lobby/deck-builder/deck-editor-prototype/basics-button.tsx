// PROTOTYPE — basic lands in one place, with a split worked out from the symbols.
import { Mountain } from "lucide-react";
import ColorMark from "~/components/cards/color-mark";
import { Button } from "~/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import type { DeckColorKey, DeckRow } from "~/lib/deck-page/deckPageTypes";
import CopyControl from "./copy-control";
import type { ProtoEditor } from "./use-proto-editor";

const BASICS: readonly [DeckColorKey, string][] = [
    ["W", "Plains"],
    ["U", "Island"],
    ["B", "Swamp"],
    ["R", "Mountain"],
    ["G", "Forest"],
];

export default function BasicsButton({ editor }: { editor: ProtoEditor }) {
    const { model } = editor;
    // Two cards in five are lands: 24 of 60, 16 of 40.
    const target = Math.round((editor.minMain || 60) * 0.4);
    const room = Math.max(0, target - model.landCount);
    const pips = model.mana.reduce((n, m) => n + m.pips, 0);
    // Largest remainder, so the split always adds up to the room left.
    const shares = model.mana.map((m) => ({
        color: m.color as string,
        exact: (m.pips / Math.max(1, pips)) * room,
    }));
    const split = new Map(shares.map((s) => [s.color, Math.floor(s.exact)]));
    let left = room - [...split.values()].reduce((a, b) => a + b, 0);
    for (const s of [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1)))
        if (left-- > 0) split.set(s.color, split.get(s.color)! + 1);
    const plan = BASICS.filter(([c]) => (split.get(c) ?? 0) > 0);
    return (
        <Popover>
            <PopoverTrigger render={<Button variant="secondary" />}>
                <Mountain aria-hidden />
                Basics
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="w-72"
                aria-label="Basic lands"
            >
                <div className="flex flex-col gap-2">
                    {BASICS.map(([color, name]) => {
                        const card = editor.basic(name);
                        if (!card) return null;
                        const m = model.mana.find((x) => x.color === color);
                        return (
                            <div key={name} className="flex items-center gap-2">
                                <ColorMark color={color} />
                                <span className="type-body text-text">
                                    {name}
                                </span>
                                <span className="mr-auto type-secondary text-text-muted">
                                    {m ? `${m.pips} symbols` : ""}
                                </span>
                                <CopyControl
                                    editor={editor}
                                    row={card as DeckRow}
                                    zone="main"
                                />
                            </div>
                        );
                    })}
                    <Button
                        variant="secondary"
                        disabled={plan.length === 0}
                        onClick={() =>
                            plan.forEach(([c, name]) => {
                                const card = editor.basic(name);
                                if (card)
                                    editor.add(card, "main", split.get(c));
                            })
                        }
                    >
                        {plan.length > 0
                            ? `Up to ${target} lands: ${plan.map(([c, n]) => `${split.get(c)} ${n}`).join(", ")}`
                            : room === 0
                              ? `The deck has its ${target} lands`
                              : "Add spells to get a suggested split"}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
