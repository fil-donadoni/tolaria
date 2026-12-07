import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const EVENT_PANEL_ID = "event-page-panel";

export type EventPageTab = "event" | "review";

const TABS: { key: EventPageTab; label: string }[] = [
    { key: "event", label: "Event" },
    { key: "review", label: "Review the table" },
];

/** The event page's [Event] [Review the table] switcher (issue #5392). The
 *  caller renders it only once the Play Phase has begun. */
export default function LimitedReviewTabs({
    tab,
    onChange,
}: {
    tab: EventPageTab;
    onChange: (tab: EventPageTab) => void;
}) {
    return (
        <Tabs value={tab} onValueChange={(next) => onChange(next)}>
            <TabsList aria-label="Event page">
                {TABS.map((t) => (
                    <TabsTrigger
                        key={t.key}
                        value={t.key}
                        id={`event-tab-${t.key}`}
                        aria-controls={EVENT_PANEL_ID}
                    >
                        {t.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}
