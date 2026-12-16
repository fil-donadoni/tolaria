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
import { manaOptionLabel } from "~/lib/mana-option-label";
import { formatOracleText } from "~/lib/oracle-text";
import ManaPips from "./mana-pips";

type PermanentCardMenuProps = {
    items: readonly MenuAbility[];
    /** The card the menu is glued to; null when it is not on screen. */
    anchor: Element | null;
    /** Opened by a touch: rows arrive as a bottom sheet (ADR 0101). */
    viaTouch?: boolean;
    onSelect: (
        ability: MenuAbility,
        keepPriority: boolean,
        option?: MenuManaOption
    ) => void;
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

/** The choice ON one card (PRD #11621 §B): a lone mana choice floats its
 *  symbols over the card, anything else is one bar per ability beside it. Shows
 *  what `planCardClick` decided; the pick goes back through `onSelect`. */
export default function PermanentCardMenu({
    items,
    anchor,
    viaTouch = false,
    onSelect,
    onClose,
}: PermanentCardMenuProps) {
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

    if (viaTouch) {
        return (
            <ActionSheet
                open
                onClose={onClose}
                items={items.map((item) => ({
                    key: item.id,
                    label: formatOracleText(item.oracleText),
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
                aria-label="Abilities"
            >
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
                            onClick={(e) =>
                                onSelect(item, holdsPriority(e), item.fixedMana)
                            }
                        >
                            {formatOracleText(item.oracleText)}
                        </CardMenuBar>
                    )
                )}
            </CardMenuContent>
        </CardMenu>
    );
}
