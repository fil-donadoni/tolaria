import { PREFERENCE_MATCHES } from "@convex/lib/userActivity";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import {
    endingLabel,
    formatName,
    originName,
    type UserHabits,
} from "@/lib/adminUsers";
import { DIFFICULTY_LABEL } from "@/lib/difficultyLabels";
import TallyFacts from "./tally-facts";

const OPPONENT: Record<string, string> = {
    human: "Players",
    bot: "Bot",
    solo: "Solo",
};
const same = (key: string) => key;

/** What the User plays, over their latest Matches. */
export default function UserPreferences({ habits }: { habits: UserHabits }) {
    const s = habits.summary;
    const devices = (["desktop", "phone"] as const)
        .map((key) => ({
            key: key === "phone" ? "Phone" : "Desktop or tablet",
            matches: habits.days.filter((d) => d[key]).length,
        }))
        .filter((d) => d.matches > 0);
    return (
        <Panel>
            <PanelHeader title="Preferences" />
            <PanelBody>
                <div className="grid gap-x-12 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
                    <TallyFacts heading="Decks" tallies={s.decks} name={same} />
                    <TallyFacts
                        heading="Formats"
                        tallies={s.formats}
                        name={formatName}
                    />
                    <TallyFacts
                        heading="Opponents"
                        tallies={s.opponents}
                        name={(k) => OPPONENT[k] ?? k}
                    />
                    <TallyFacts
                        heading="How matches end"
                        tallies={s.endings}
                        name={endingLabel}
                    />
                    <TallyFacts
                        heading="Length"
                        tallies={s.bestOf}
                        name={(k) => `Best of ${k}`}
                    />
                    <TallyFacts
                        heading="Bot difficulty"
                        tallies={s.botDifficulties}
                        name={(k) =>
                            (DIFFICULTY_LABEL as Record<string, string>)[k] ?? k
                        }
                    />
                    <TallyFacts
                        heading="Limited"
                        tallies={s.limitedOrigins}
                        name={originName}
                    />
                    <TallyFacts
                        heading="Days by device"
                        tallies={devices}
                        name={same}
                    />
                </div>
                <p className="type-secondary text-text-muted">
                    {s.matches === PREFERENCE_MATCHES
                        ? `Over the latest ${PREFERENCE_MATCHES} matches.`
                        : `Over ${s.matches} ${s.matches === 1 ? "match" : "matches"}.`}
                </p>
            </PanelBody>
        </Panel>
    );
}
