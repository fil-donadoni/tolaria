import { TabsList, TabsTrigger } from "~/components/ui/tabs";

export type EventPageTab = "event" | "review";

const TABS: { key: EventPageTab; label: string }[] = [
    { key: "event", label: "Event" },
    { key: "review", label: "Review the table" },
];

/** The event page's [Event] [Review the table] tab bar (issue #5392). The
 *  caller owns the `Tabs` root and the panels, and renders this only once the
 *  Play Phase has begun. */
export default function LimitedReviewTabs() {
    return (
        <TabsList aria-label="Event page">
            {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key}>
                    {t.label}
                </TabsTrigger>
            ))}
        </TabsList>
    );
}
