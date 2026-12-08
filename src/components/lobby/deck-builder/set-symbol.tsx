import { setIconUrl, setSymbolClass } from "@convex/cards/setMeta";
import { setIconMaskStyle } from "./setIconMaskStyle";

/**
 * A Set's symbol: the Keyrune glyph, or — for a Set Keyrune draws none for —
 * the vendored Scryfall SVG painted in the text colour through a CSS mask, so
 * both read alike (issue #11858). `aria-hidden`: the surrounding text carries
 * the name.
 */
export default function SetSymbol({ code }: { code: string }) {
    const url = setIconUrl(code);
    if (url === null) return <i className={setSymbolClass(code)} aria-hidden />;
    return (
        <span
            data-set-icon={code.toLowerCase()}
            className="inline-block size-[1em] shrink-0 bg-current align-[-0.125em]"
            style={setIconMaskStyle(url)}
            aria-hidden
        />
    );
}
