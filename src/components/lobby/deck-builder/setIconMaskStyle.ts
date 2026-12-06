import type { CSSProperties } from "react";

/** The CSS mask that paints a vendored Set SVG in `currentColor`
 *  (`set-symbol.tsx`): the SVG is the stencil, the element's background the
 *  ink. */
export function setIconMaskStyle(url: string): CSSProperties {
    const image = `url("${url}")`;
    return {
        maskImage: image,
        WebkitMaskImage: image,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
    };
}
