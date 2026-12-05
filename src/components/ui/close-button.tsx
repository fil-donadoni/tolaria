import { X } from "lucide-react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";

/** THE close button (PRD #11621 § I, gallery row B, issue #11624): the X
 *  icon on the ghost tone's small square, everywhere a surface closes or a
 *  notice is dismissed — dialog, sheet, bottom sheet, game dialog, notices.
 *  No text glyph (✕ / ×), no "Close" label.
 *
 *  Its accessible name is `"Close"` unless the caller names what it closes
 *  ("Dismiss notice", "Close filters"). Every other prop reaches the shared
 *  button, so it also serves as a base-ui `render` target
 *  (`<DialogPrimitive.Close render={<CloseButton />} />`). */
export function CloseButton({
    "aria-label": ariaLabel = "Close",
    ...props
}: Omit<ComponentProps<typeof Button>, "children" | "variant" | "size">) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-small"
            aria-label={ariaLabel}
            {...props}
        >
            <X aria-hidden className="size-4" />
        </Button>
    );
}
