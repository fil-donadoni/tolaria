// The wire shape of a NUMERIC binding (CR 107.1b / 107.3f, issue #1701).
//
// Every mid-resolution answer is persisted into the resolving stack item's
// `collectedChoices` as a `string[]`, and three families already occupy the
// SINGLE-ELEMENT shape: a may-pay's `["yes"]` / `["no"]`, a `name-card`'s
// `[<card name>]`, and a `choice` Op's `[<instance id>]`. A numeric nomination
// is read back in a NUMBER position (`{ ref: "$paid" }` as an `EffectValue`),
// so it must be impossible to confuse with any of them — an untagged `["3"]`
// would be indistinguishable from a card whose name happens to be numeric, and
// worse, a bare `ref` to an OBJECT snapshot would silently read as `NaN`.
//
// Hence the leading tag: a numeric binding is `[NUMBER_BINDING_TAG, "<n>"]`, or
// the SECRET form at the end of this module, and nothing else in the engine
// writes either first element. The writers and the one reader live in their own
// module
// because both `gre/state.ts` (the `SpellContext` replay read) and
// `gre/effects/interpreter.ts` (the `EffectValue` read) need them, and the
// interpreter deliberately does not import `gre/state.ts`.

/** First element of a numeric binding's persisted payload.
 *
 *  The guarantee for an open number is the CONJUNCTION
 *  `length === 2 && stored[0] === "#n"`, not
 *  `#` on its own: the engine already writes `#` payloads and keys of its own
 *  (`CASCADE_NO_HIT = "#none"`, the `#forEach:<pos>:` member-set key). What
 *  makes the tag unambiguous is that every other writer of `collectedChoices`
 *  produces either a single-element payload (`["yes"]`/`["no"]`, a card name,
 *  one instance id, one player id), a 10-slot `SNAP_*` snapshot, or a frozen
 *  member list — none of them a 2-element array whose head is `"#n"`. Nothing
 *  mechanical protects that; `numberBinding.test.ts` asserts it against the
 *  real writers so a new payload shape cannot quietly collide. */
export const NUMBER_BINDING_TAG = "#n";

/** The persisted payload for `amount`. */
export function writeTaggedNumber(amount: number): string[] {
    return [NUMBER_BINDING_TAG, String(amount)];
}

/** Reads a numeric binding back, or `undefined` when `stored` is not one —
 *  an untagged payload (a boolean, a name, a picks list) or a malformed tail.
 *  `undefined` is the standard uncaptured-binding contract (CR 608.2b): the
 *  Op reading it skips. */
export function readTaggedNumber(
    stored: readonly string[] | undefined
): number | undefined {
    if (!stored) return undefined;
    const isOpen = stored.length === 2 && stored[0] === NUMBER_BINDING_TAG;
    if (!isOpen && !isSecretNumber(stored)) return undefined;
    // `Number("")` is 0 and `Number("  ")` is 0, so an EMPTY tail would read as
    // a legitimate decline rather than as a malformed payload. Reject it
    // explicitly: fail-closed is an uncaptured binding (CR 608.2b) and the
    // reading Op skips, which is the contract every other binding family has.
    const tail = stored[1];
    if (tail.trim().length === 0) return undefined;
    const value = Number(tail);
    return Number.isInteger(value) ? value : undefined;
}

// A SECRET number (a choice made hidden and revealed together with the others,
// CR 101.1 over CR 101.4b) is `[SECRET_NUMBER_TAG, "<n>", <ownerId>]`. It
// reads like any numeric binding; what differs is who may see it — the wire
// projection blanks the digits for everyone but the owner, and a searched world
// samples them again.

/** First element of a secret numeric binding's persisted payload. */
export const SECRET_NUMBER_TAG = "#secret-n";

/** Ceiling of the numbers a searched world samples for another player's
 *  hidden choice. A modelling constant, not a rule. */
export const SECRET_NUMBER_SAMPLE_MAX = 5;

function isSecretNumber(stored: readonly string[]): boolean {
    return stored.length === 3 && stored[0] === SECRET_NUMBER_TAG;
}

/** The persisted payload for `amount`, secret to `ownerId`. */
export function writeSecretNumber(amount: number, ownerId: string): string[] {
    return [SECRET_NUMBER_TAG, String(amount), ownerId];
}

/** `choices` with every secret number owned by none of `viewers` rewritten by
 *  `replace`. Returns the input itself when nothing is hidden from them. */
function mapHiddenNumbers(
    choices: Record<string, string[]>,
    viewers: readonly string[],
    replace: (ownerId: string) => string[]
): Record<string, string[]> {
    let out = choices;
    const keys = Object.keys(choices);
    for (let i = 0; i < keys.length; i++) {
        const stored = choices[keys[i]];
        if (!isSecretNumber(stored) || viewers.includes(stored[2])) continue;
        out = { ...out, [keys[i]]: replace(stored[2]) };
    }
    return out;
}

/** The wire form of `choices` for `viewers`: the digits of another player's
 *  secret number never leave the server. They read back as 0, so a client that
 *  resolves the redacted state still moves on. */
export function redactSecretNumbers(
    choices: Record<string, string[]>,
    viewers: readonly string[]
): Record<string, string[]> {
    return mapHiddenNumbers(choices, viewers, (ownerId) =>
        writeSecretNumber(0, ownerId)
    );
}

/** One searched world's guess for every number hidden from `observerId`,
 *  uniform on 1..{@link SECRET_NUMBER_SAMPLE_MAX}. */
export function sampleSecretNumbers(
    choices: Record<string, string[]>,
    observerId: string,
    rng: () => number
): Record<string, string[]> {
    return mapHiddenNumbers(choices, [observerId], (ownerId) =>
        writeSecretNumber(
            1 + Math.floor(rng() * SECRET_NUMBER_SAMPLE_MAX),
            ownerId
        )
    );
}
