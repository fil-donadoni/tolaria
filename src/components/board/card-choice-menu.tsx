// surface-form: card-menu
import type { MenuAbility, MenuManaOption } from "~/types/battlefield";
import ActionSheet from "~/components/ui/action-sheet";
import {
    CardMenu,
    CardMenuBar,
    CardMenuCaption,
    CardMenuChoiceBar,
    CardMenuContent,
    CardMenuSymbol,
    CardMenuSymbols,
} from "~/components/ui/card-menu";
import { useCoarsePointer } from "~/hooks/useCoarsePointer";
import { manaOptionLabel } from "~/lib/mana-option-label";
import { formatOracleText } from "~/lib/oracle-text";
import ManaPips from "./mana-pips";

type CardChoiceMenuProps<Item extends MenuAbility> = {
    items: readonly Item[];
    /** The card the menu is glued to; null when it is not on screen. */
    anchor: Element | null;
    /** Opened by a touch: rows arrive as a bottom sheet (ADR 0101), as they
     *  always do where the primary pointer is coarse. */
    viaTouch?: boolean;
    /** What the choice is about, when the click that led here is already
     *  behind (a cost or mode asked on the way to the stack): the card's
     *  name, and under it what is being asked. */
    title?: string;
    subtitle?: string;
    onSelect: (
        item: Item,
        keepPriority: boolean,
        option?: MenuManaOption
    ) => void;
    /** The menu is done: dismissed, or right after a pick. */
    onClose: () => void;
};

const holdsPriority = (e: object): boolean =>
    ("ctrlKey" in e && e.ctrlKey === true) ||
    ("metaKey" in e && e.metaKey === true);

function optionName({ mana, costLabel }: MenuManaOption): string {
    const label = manaOptionLabel(mana);
    return costLabel ? `${label}, ${costLabel}` : label;
}

/** Whether the symbols of one ability cost differently: then each says its own
 *  price. One shared price is already in the ability's text. */
function pricesDiffer(mana: readonly MenuManaOption[]): boolean {
    return mana.some((o) => o.costLabel !== mana[0].costLabel);
}

/** THE choice ON one card (PRD #11621 §B): a permanent's abilities, a hand
 *  card's actions, a pile's verbs, a mode, a way to pay. A lone mana choice
 *  floats its symbols over the card, anything else is one bar per row beside
 *  it. It shows what its caller decided (`planCardClick` for a permanent); the
 *  pick goes back through `onSelect`. */
export default function CardChoiceMenu<Item extends MenuAbility>({
    items,
    anchor,
    viaTouch = false,
    title,
    subtitle,
    onSelect,
    onClose,
}: CardChoiceMenuProps<Item>) {
    const coarsePointer = useCoarsePointer();
    const lone = items.length === 1 ? items[0] : undefined;

    if (lone?.mana) {
        return (
            <CardMenu onClose={onClose} orientation="horizontal">
                <CardMenuContent
                    placement="over"
                    anchor={anchor}
                    aria-label="Choose mana"
                >
                    <CardMenuSymbols>
                        {lone.mana.map((option) => (
                            <CardMenuSymbol
                                key={option.index}
                                aria-label={optionName(option)}
                                // The whole ability's price is said once, below.
                                caption={
                                    lone.costText ? undefined : option.costLabel
                                }
                                onClick={(e) =>
                                    onSelect(lone, holdsPriority(e), option)
                                }
                            >
                                <ManaPips
                                    mana={option.mana}
                                    className="size-12"
                                />
                            </CardMenuSymbol>
                        ))}
                    </CardMenuSymbols>
                    {lone.costText && (
                        <CardMenuCaption>
                            {formatOracleText(lone.costText)}
                        </CardMenuCaption>
                    )}
                </CardMenuContent>
            </CardMenu>
        );
    }

    if (viaTouch || coarsePointer) {
        return (
            <ActionSheet
                open
                data-card-choice="sheet"
                onClose={onClose}
                title={title}
                subtitle={subtitle}
                items={items.map((item) => ({
                    key: item.id,
                    label: formatOracleText(item.oracleText),
                    hint: item.hint && formatOracleText(item.hint),
                    choices: item.mana?.map((option) => ({
                        key: String(option.index),
                        name: optionName(option),
                        label: (
                            <>
                                <ManaPips
                                    mana={option.mana}
                                    className="size-7"
                                />
                                {pricesDiffer(item.mana!) && option.costLabel}
                            </>
                        ),
                        onSelect: () => onSelect(item, false, option),
                    })),
                    onSelect: (e) =>
                        onSelect(item, holdsPriority(e), item.fixedMana),
                }))}
            />
        );
    }

    return (
        <CardMenu onClose={onClose}>
            <CardMenuContent
                placement="beside"
                anchor={anchor}
                data-card-choice="menu"
                aria-label={title ?? "Actions"}
            >
                {title && (
                    <CardMenuCaption>
                        {title}
                        {subtitle && (
                            <span className="block text-text-muted">
                                {subtitle}
                            </span>
                        )}
                    </CardMenuCaption>
                )}
                {items.map((item) =>
                    item.mana ? (
                        <CardMenuChoiceBar
                            key={item.id}
                            label={formatOracleText(item.oracleText)}
                        >
                            <CardMenuSymbols>
                                {item.mana.map((option) => (
                                    <CardMenuSymbol
                                        key={option.index}
                                        aria-label={optionName(option)}
                                        caption={
                                            pricesDiffer(item.mana!)
                                                ? option.costLabel
                                                : undefined
                                        }
                                        onClick={(e) =>
                                            onSelect(
                                                item,
                                                holdsPriority(e),
                                                option
                                            )
                                        }
                                    >
                                        <ManaPips
                                            mana={option.mana}
                                            className="size-7"
                                        />
                                    </CardMenuSymbol>
                                ))}
                            </CardMenuSymbols>
                        </CardMenuChoiceBar>
                    ) : (
                        <CardMenuBar
                            key={item.id}
                            data-menu-row={item.id}
                            onClick={(e) =>
                                onSelect(item, holdsPriority(e), item.fixedMana)
                            }
                        >
                            {formatOracleText(item.oracleText)}
                            {item.hint && (
                                <span className="block text-xs text-text-muted">
                                    {formatOracleText(item.hint)}
                                </span>
                            )}
                        </CardMenuBar>
                    )
                )}
            </CardMenuContent>
        </CardMenu>
    );
}
