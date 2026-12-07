import { useEffect } from "react";

/**
 * Close a popover menu once one of its items has opened a dialog (issue
 * #11951): the menu sits on the top modal layer, so left open it covers the
 * dialog it just opened — on a sideways phone, its close control. The dialog
 * is portaled out of the menu, so what announces it is focus landing in a
 * `dialog` that is not a popover's own popup. An item that opens nothing (a
 * select, a copy button showing its feedback) leaves the menu open.
 */
export function useCloseOnDialogFocus(
    open: boolean,
    setOpen: (open: boolean) => void
): void {
    useEffect(() => {
        if (!open) return;
        const onFocusIn = (event: FocusEvent) => {
            const dialog = (event.target as Element).closest(
                '[role="dialog"], [role="alertdialog"]'
            );
            if (!dialog) return;
            if (dialog.getAttribute("data-slot") === "popover-content") return;
            setOpen(false);
        };
        document.addEventListener("focusin", onFocusIn);
        return () => document.removeEventListener("focusin", onFocusIn);
    }, [open, setOpen]);
}
