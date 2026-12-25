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
import { Button } from "@/components/ui/button";

/** "Clear saved review", behind a confirm (issue #13801): it stands beside
 *  the download, and it drops the only copy of rulings not downloaded yet. */
export default function PlaybookReviewClear({
    ruled,
    onClear,
}: {
    ruled: number;
    onClear: () => void;
}) {
    return (
        <AlertDialog>
            <AlertDialogTrigger render={<Button variant="ghost" />}>
                Clear saved review
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Clear this review?</AlertDialogTitle>
                    <AlertDialogDescription>
                        The file and its {ruled}{" "}
                        {ruled === 1 ? "ruling" : "rulings"} leave this browser.
                        Download it first to keep them.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel />
                    <AlertDialogAction variant="destructive" onClick={onClear}>
                        Clear
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
