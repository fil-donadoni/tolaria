// `/admin/verdicts` — three sections, one tab each (issue #13801): a Playbook
// owner sample read on the board and ruled (issue #11779), each exam Verdict a
// language model answered differently (PRD issue #11330, ADR 0187), and the
// contested positions between testers (issue #3582, PRD #3574, ADR 0128 §6).
//
// A tool page, not a reading one: it fills the shell's `<main>` edge to edge,
// so the review's board takes the whole height left under the header and the
// return banner. The tabs stay in one place on every tab, over the left
// column; the review is held here so a look at another tab keeps it.
import { useNavigate, useSearch } from "@tanstack/react-router";
import PlaybookReview from "@/components/admin/playbook-review";
import VerdictDisagreementPanel from "@/components/admin/verdict-disagreement-panel";
import VerdictReviewPanel from "@/components/admin/verdict-review-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { usePlaybookReview } from "~/hooks/usePlaybookReview";
import { VERDICTS_TABS, verdictsSearch } from "~/lib/verdictsTab";

const SECTION =
    "mx-auto w-full max-w-6xl p-6 lg:col-span-2 lg:row-start-2 lg:min-h-0 lg:overflow-y-auto";

export default function AdminVerdictsRoute() {
    useDocumentTitle("Verdict Review");
    const { tab = "playbook" } = useSearch({ from: "/admin/verdicts/" });
    const navigate = useNavigate();
    const review = usePlaybookReview();

    return (
        <div className="flex shrink-0 flex-col lg:min-h-0 lg:flex-1 lg:shrink">
            <Tabs
                value={tab}
                onValueChange={(next) =>
                    void navigate({
                        to: "/admin/verdicts",
                        search: verdictsSearch({ tab: next }),
                        replace: true,
                    })
                }
                className="gap-0 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[25rem_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]"
            >
                <h1 className="sr-only">Verdict Review</h1>
                <TabsList
                    className={cn(
                        "bg-surface px-3 pt-2 lg:col-start-1 lg:row-start-1",
                        tab === "playbook" ? "lg:border-r" : "lg:col-span-2"
                    )}
                >
                    {VERDICTS_TABS.map((t) => (
                        <TabsTrigger key={t.id} value={t.id}>
                            {t.label}
                        </TabsTrigger>
                    ))}
                </TabsList>
                <TabsContent value="playbook" className="contents">
                    <PlaybookReview review={review} />
                </TabsContent>
                <TabsContent value="disagreements" className={SECTION}>
                    <VerdictDisagreementPanel />
                </TabsContent>
                <TabsContent value="contested" className={SECTION}>
                    <VerdictReviewPanel />
                </TabsContent>
            </Tabs>
        </div>
    );
}
