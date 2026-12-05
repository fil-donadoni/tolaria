import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";

import { cn } from "@/lib/utils";
import { withSymbols } from "~/lib/oracle-text";
import { Button } from "@/components/ui/button";
import {
    DIALOG_DESCRIPTION_CLASS,
    DIALOG_FOOTER_CLASS,
    DIALOG_HEADER_CLASS,
    DIALOG_OVERLAY_CLASS,
    DIALOG_POPUP_CLASS,
    DIALOG_TITLE_CLASS,
} from "@/components/ui/dialog-recipes";

/**
 * THE confirm (PRD #11621 §I "Confirm: shadcn alert dialog", issue #11623):
 * a forced choice before an action that cannot be taken back. base-ui owns
 * the behaviour — `role="alertdialog"`, focus trapped inside and returned to
 * the trigger, Escape cancels, an outside press does NOT dismiss — and the
 * frame is the shared modal's (`dialog-recipes.ts`): same scrim, same popup,
 * same footer. A forced choice has no close button (owner ruling C on issue
 * #11664); the actions sit in the fixed footer, Cancel first and the action
 * on the right.
 *
 * `AlertDialogAction` closes the dialog after its `onClick` by default; an
 * async confirm keeps the dialog `open` controlled and closes it itself.
 */
function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
    return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
    return (
        <AlertDialogPrimitive.Trigger
            data-slot="alert-dialog-trigger"
            {...props}
        />
    );
}

function AlertDialogContent({
    className,
    ...props
}: AlertDialogPrimitive.Popup.Props) {
    return (
        <AlertDialogPrimitive.Portal>
            <AlertDialogPrimitive.Backdrop
                data-slot="alert-dialog-overlay"
                className={DIALOG_OVERLAY_CLASS}
            />
            <AlertDialogPrimitive.Popup
                data-slot="alert-dialog-content"
                className={cn(
                    DIALOG_POPUP_CLASS,
                    // The normal dialog width (ruling C), never past the
                    // viewport's side margins.
                    "w-full max-w-[min(26rem,calc(100vw-2rem))]",
                    className
                )}
                {...props}
            />
        </AlertDialogPrimitive.Portal>
    );
}

function AlertDialogHeader({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-header"
            className={cn(DIALOG_HEADER_CLASS, className)}
            {...props}
        />
    );
}

function AlertDialogFooter({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-footer"
            className={cn(DIALOG_FOOTER_CLASS, className)}
            {...props}
        />
    );
}

function AlertDialogTitle({
    className,
    children,
    ...props
}: AlertDialogPrimitive.Title.Props) {
    return (
        <AlertDialogPrimitive.Title
            data-slot="alert-dialog-title"
            className={cn(DIALOG_TITLE_CLASS, className)}
            {...props}
        >
            {withSymbols(children)}
        </AlertDialogPrimitive.Title>
    );
}

function AlertDialogDescription({
    className,
    children,
    ...props
}: AlertDialogPrimitive.Description.Props) {
    return (
        <AlertDialogPrimitive.Description
            data-slot="alert-dialog-description"
            className={cn(DIALOG_DESCRIPTION_CLASS, className)}
            {...props}
        >
            {withSymbols(children)}
        </AlertDialogPrimitive.Description>
    );
}

type ButtonLook = Pick<React.ComponentProps<typeof Button>, "variant" | "size">;

/** The confirming action: the primary plate by default, `destructive` for
 *  an irreversible loss. Closes the dialog after its own `onClick`. */
function AlertDialogAction({
    variant = "primary",
    size = "regular",
    ...props
}: AlertDialogPrimitive.Close.Props & ButtonLook) {
    return (
        <AlertDialogPrimitive.Close
            data-slot="alert-dialog-action"
            render={<Button variant={variant} size={size} />}
            {...props}
        />
    );
}

function AlertDialogCancel({
    variant = "secondary",
    size = "regular",
    children = "Cancel",
    ...props
}: AlertDialogPrimitive.Close.Props & ButtonLook) {
    return (
        <AlertDialogPrimitive.Close
            data-slot="alert-dialog-cancel"
            render={<Button variant={variant} size={size} />}
            {...props}
        >
            {children}
        </AlertDialogPrimitive.Close>
    );
}

export {
    AlertDialog,
    AlertDialogTrigger,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogFooter,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogAction,
    AlertDialogCancel,
};
