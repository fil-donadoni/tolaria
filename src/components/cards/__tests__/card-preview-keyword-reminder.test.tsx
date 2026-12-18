// Issue #11690: a keyword on a previewed card shows its player-facing
// sentence (symbols rendered); no registry developer note reaches the player.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { KEYWORD_REMINDERS } from "@convex/cards/keywordReminders";
import { MECHANICS_REGISTRY } from "@convex/cards/mechanicsRegistry";
import type { DisplayAbilities } from "~/lib/card-utils";
import CardPreviewAbilities from "../card-preview-abilities";

afterEach(cleanup);

function abilitiesOf(...names: string[]): DisplayAbilities {
    return {
        statics: [],
        keywords: names.map((name) => ({ name, state: "native" as const })),
        activated: [],
        triggered: [],
    };
}

describe("CardPreviewAbilities — keyword sentence", () => {
    it("shows the sentence under a plain keyword", () => {
        const { container } = render(
            <CardPreviewAbilities abilities={abilitiesOf("flying")} />
        );
        expect(
            container.querySelector("[data-keyword-reminder]")?.textContent
        ).toBe(KEYWORD_REMINDERS.flying.text);
    });

    it("shows the sentence of a parametrized keyword, mana rendered", () => {
        const { container } = render(
            <CardPreviewAbilities abilities={abilitiesOf("ward {2}")} />
        );
        expect(
            container.querySelector("[data-keyword-reminder]")?.textContent
        ).toBe(KEYWORD_REMINDERS.ward.text);
        // The keyword's own `{2}` goes through the symbol formatter.
        expect(container.textContent).not.toContain("{2}");
    });

    it("shows no sentence for an engine slug", () => {
        const { container } = render(
            <CardPreviewAbilities abilities={abilitiesOf("does-not-untap")} />
        );
        expect(container.querySelector("[data-keyword-reminder]")).toBeNull();
    });

    it("no registry developer note is reachable from the rendered preview", () => {
        const names = MECHANICS_REGISTRY.filter(
            (r) => r.kind === "keyword-ability" && r.status === "implemented"
        ).map((r) => r.name.toLowerCase());
        const { container } = render(
            <CardPreviewAbilities abilities={abilitiesOf(...names)} />
        );
        const text = container.textContent ?? "";
        const leaked = MECHANICS_REGISTRY.flatMap((r) => [r.note, r.binding])
            .filter((n): n is string => !!n && n.length > 12)
            .filter((n) => text.includes(n));
        expect(leaked).toEqual([]);
    });
});
