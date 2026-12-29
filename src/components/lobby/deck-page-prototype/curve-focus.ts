// PROTOTYPE — throwaway. Picking a mana value: what lights up, where it jumps.
import {
    focusOf,
    type DeckModel,
    type Focus,
    type SetFocus,
} from "./deck-model";

export const LANDS = 99;
export const SIDE = 100;
export const pileId = (bucket: number) => `pile-${bucket}`;

const titleOf = (model: DeckModel, i: number) =>
    `Mana value ${model.buckets[i].label}`;

export function litBucket(model: DeckModel, focus: Focus | null) {
    return (
        model.buckets.find((b) => focus?.title === titleOf(model, b.index))
            ?.index ?? null
    );
}

export function toggleBucket(
    model: DeckModel,
    focus: Focus | null,
    setFocus: SetFocus,
    i: number
) {
    setFocus(
        litBucket(model, focus) === i
            ? null
            : {
                  ...focusOf(titleOf(model, i), model.buckets[i].rows),
                  inPlace: true,
              }
    );
}

export function jumpTo(i: number) {
    document
        .getElementById(pileId(i))
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
}
