import type { Tally } from "@convex/lib/userActivity";
import Facts from "./facts";

const MOST = 5;

/** One ranked preference: a heading and its first few entries with their
 *  Match count. Nothing when there is nothing to rank. */
export default function TallyFacts({
    heading,
    tallies,
    name,
}: {
    heading: string;
    tallies: readonly Tally[];
    name: (key: string) => string;
}) {
    if (tallies.length === 0) return null;
    return (
        <section className="flex flex-col gap-2">
            <h3 className="type-label">{heading}</h3>
            <Facts
                rows={tallies
                    .slice(0, MOST)
                    .map((t) => [name(t.key), t.matches] as const)}
            />
        </section>
    );
}
