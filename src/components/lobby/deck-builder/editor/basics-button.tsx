// surface-form: dialog
import { Mountain } from "lucide-react";
import { LAND_SUBTYPE_MANA } from "@convex/gre/constants";
import type { Color } from "@convex/cards/types";
import { BASIC_LAND_SUBTYPES } from "~/components/deckbuilder/basicLands";
import { Button } from "~/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import { suggestedLands } from "~/lib/suggestedLands";
import BasicLandRow from "./basic-land-row";
import type { DeckEditor } from "./useDeckEditor";

/** The basic lands in one place, with a split worked out from the deck's mana
 *  symbols (issue #15196). */
export default function BasicsButton({ editor }: { editor: DeckEditor }) {
    const { target, room, split } = suggestedLands(
        editor.model,
        editor.minMain
    );
    const plan = BASIC_LAND_SUBTYPES.flatMap((subtype) => {
        const count = split.get(LAND_SUBTYPE_MANA[subtype] as Color);
        return count ? [{ subtype, count }] : [];
    });
    return (
        <Popover>
            <PopoverTrigger render={<Button variant="secondary" />}>
                <Mountain aria-hidden />
                Basics
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="w-76"
                aria-label="Basic lands"
            >
                <div className="flex flex-col gap-2">
                    {BASIC_LAND_SUBTYPES.map((subtype) => (
                        <BasicLandRow
                            key={subtype}
                            editor={editor}
                            subtype={subtype}
                        />
                    ))}
                    <Button
                        variant="secondary"
                        className="h-auto py-2 whitespace-normal"
                        disabled={plan.length === 0}
                        // Edits of one press are one undo step.
                        onClick={() =>
                            plan.forEach(({ subtype, count }) => {
                                const card = editor.basicOf(subtype);
                                if (card) editor.add(card, "main", count);
                            })
                        }
                    >
                        {plan.length > 0
                            ? `Up to ${target} lands: ${plan.map((p) => `${p.count} ${p.subtype}`).join(", ")}`
                            : room === 0
                              ? `The deck has its ${target} lands`
                              : "Add spells to get a suggested split"}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
