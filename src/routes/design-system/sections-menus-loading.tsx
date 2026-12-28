// Menus, confirm, divider, badge and loading (PRD #11621 §I, issue #11623):
// the dropdown menu on the one menu row, the shadcn alert dialog, the
// separator on the hairline, the badge on project tokens, and the three
// loading forms — skeleton, progress, spinner — in the FORM the owner ruled
// on in the component gallery (issue #11664, rows G, J, L) and today's look.
import { Check, Copy, Pencil, Play, Trash2 } from "lucide-react";
import { HOTKEYS } from "~/lib/hotkeys";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Section, Specimen } from "./lib";

export function MenusLoadingSection() {
    return (
        <Section
            id="menus-loading"
            index="21"
            title="Menus, confirm, badge, loading"
            blurb="One menu row for the dropdown, the context menu and the select list (row J): icon, label, shortcut keycap, separator, destructive item last; a check only marks a selected state, on the right. The confirm is the shadcn alert dialog in the shared modal frame. The badge is on project tokens (row G). Loading is placeholders where the shape is known, the spinner only for waits with no shape (row L)."
        >
            <Specimen
                tone="next"
                label="Dropdown menu — icon, shortcut, checkbox, radio, submenu, disabled, destructive"
                note="Opens on click, Enter, Space or ArrowDown; arrows move; Escape closes and returns focus."
            >
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={<Button variant="secondary" />}
                    >
                        Deck actions
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <DropdownMenuGroup>
                            <DropdownMenuLabel>Mono Red Burn</DropdownMenuLabel>
                            <DropdownMenuItem>
                                <Pencil /> Edit deck
                            </DropdownMenuItem>
                            <DropdownMenuItem>
                                <Play /> Play with this deck
                                <DropdownMenuShortcut
                                    hotkey={HOTKEYS.passTurn}
                                />
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled>
                                <Copy /> Duplicate (disabled)
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuCheckboxItem defaultChecked>
                            Featured on the home page
                        </DropdownMenuCheckboxItem>
                        <DropdownMenuRadioGroup defaultValue="shelf">
                            <DropdownMenuRadioItem value="shelf">
                                Shelf view
                            </DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="row">
                                Row view
                            </DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                Export as
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <DropdownMenuItem>Text list</DropdownMenuItem>
                                <DropdownMenuItem>
                                    Arena format
                                </DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive">
                            <Trash2 /> Delete deck
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </Specimen>
            <Specimen
                tone="next"
                label="Confirm — alert dialog, primary and destructive action"
                note="No close button; Escape cancels; an outside press does not dismiss."
            >
                <div className="flex flex-wrap gap-3">
                    <AlertDialog>
                        <AlertDialogTrigger
                            render={<Button variant="secondary" />}
                        >
                            Leave the draft
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>
                                    Leave the draft?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                    Your seat is kept for two minutes.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel />
                                <AlertDialogAction>Leave</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                    <AlertDialog>
                        <AlertDialogTrigger
                            render={<Button variant="destructive" />}
                        >
                            Delete deck
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>
                                    Delete this deck?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                    Mono Red Burn is removed for good.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel />
                                <AlertDialogAction variant="destructive">
                                    Delete
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            </Specimen>
            <Specimen tone="next" label="Separator — horizontal, vertical">
                <div className="flex flex-col gap-3 text-sm">
                    <span>Above the rule</span>
                    <Separator />
                    <div className="flex h-5 items-center gap-3">
                        <span>Decks</span>
                        <Separator orientation="vertical" />
                        <span>Events</span>
                        <Separator orientation="vertical" />
                        <span>History</span>
                    </div>
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Badge — status, count, on-card icon; neutral and danger"
            >
                <div className="flex flex-wrap items-center gap-3">
                    <Badge variant="status">In progress</Badge>
                    <Badge variant="status" tone="danger">
                        Not legal
                    </Badge>
                    <Badge variant="count">20</Badge>
                    <Badge variant="count" tone="danger">
                        3
                    </Badge>
                    <Badge variant="icon" role="img" aria-label="Selected">
                        <Check />
                    </Badge>
                </div>
            </Specimen>
            <Specimen
                label="Badge — legacy aliases on project tokens"
                note="The six stock names, recoloured; the call-site migration retires them."
            >
                <div className="flex flex-wrap items-center gap-3">
                    <Badge variant="default">default</Badge>
                    <Badge variant="secondary">secondary</Badge>
                    <Badge variant="destructive">destructive</Badge>
                    <Badge variant="outline">outline</Badge>
                    <Badge variant="ghost">ghost</Badge>
                    <Badge variant="link">link</Badge>
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Loading — skeleton, progress (value and indeterminate), spinner"
            >
                <div className="grid gap-6 sm:grid-cols-3">
                    <div aria-busy="true" className="flex flex-col gap-2">
                        <Skeleton className="h-20 w-full" />
                        <Skeleton className="h-3 w-2/3" />
                        <Skeleton className="h-3 w-1/3" />
                    </div>
                    <div className="flex flex-col gap-4">
                        <Progress value={64} aria-label="Importing the deck" />
                        <Progress
                            value={null}
                            aria-label="Preparing the draft"
                        />
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                        <Spinner size="sm" label="Loading" />
                        <span className="flex items-center gap-2">
                            <Spinner /> Entering the game…
                        </span>
                        <Spinner size="large" label="Building the board" />
                    </div>
                </div>
            </Specimen>
        </Section>
    );
}
