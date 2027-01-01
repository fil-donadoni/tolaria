// PROTOTYPE (issue #15260).
import type { ReactNode, RefObject } from "react";
import type { FocusedChoiceAction } from "~/components/ui/focused-choice";

export type ProtoAction = FocusedChoiceAction & {
    /** One line saying what the answer does (variant C prints it). */
    hint?: string;
};

export type LayoutProps = {
    titleRef: RefObject<HTMLHeadingElement | null>;
    title: string;
    subtitle?: string;
    /** A live line about the rest of the table (the opponent's status). */
    status?: string;
    counter?: string;
    /** Backs out: nothing is answered. */
    cancel?: ProtoAction;
    /** Another real answer, beside the primary one. */
    alternative?: ProtoAction;
    confirm?: ProtoAction;
    onMenu?: () => void;
    onCollapse: () => void;
    /** Print id of the card the choice is about. */
    art?: string;
    children: ReactNode;
};
