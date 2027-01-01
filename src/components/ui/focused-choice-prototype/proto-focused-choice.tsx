// PROTOTYPE (issue #15260): the container's shell, shared by the variants.
import { useRef } from "react";
import { Dialog, DialogContent } from "~/components/ui/dialog";
import { FocusedChoiceProvider } from "~/components/ui/focused-choice-context";
import { useFocusedChoiceConfirmHotkey } from "~/hooks/useFocusedChoiceConfirmHotkey";
import { useSkipHotkey } from "~/hooks/useSkipHotkey";
import type { LayoutProps } from "./layout-props";
import VariantABar from "./variant-a-bar";
import VariantBColumn from "./variant-b-column";
import VariantCPlates from "./variant-c-plates";

const LAYOUT = { A: VariantABar, B: VariantBColumn, C: VariantCPlates };

export default function ProtoFocusedChoice({
    variant,
    collapsed,
    ...props
}: Omit<LayoutProps, "titleRef"> & {
    variant: "A" | "B" | "C";
    collapsed: boolean;
}) {
    const titleRef = useRef<HTMLHeadingElement>(null);
    useFocusedChoiceConfirmHotkey(!collapsed, props.confirm);
    const alt = props.alternative;
    useSkipHotkey(
        !collapsed && alt?.keycap && !alt.disabled ? alt.onClick : null
    );
    const Layout = LAYOUT[variant];
    return (
        <Dialog open={!collapsed}>
            <DialogContent
                keepMounted
                showCloseButton={false}
                initialFocus={titleRef}
                className="flex h-dvh max-h-none w-[calc(100vw-var(--right-piles-w,0px))] max-w-none flex-col gap-0 rounded-none bg-transparent p-0 ring-0"
            >
                <FocusedChoiceProvider value={true}>
                    <Layout titleRef={titleRef} {...props} />
                </FocusedChoiceProvider>
            </DialogContent>
        </Dialog>
    );
}
