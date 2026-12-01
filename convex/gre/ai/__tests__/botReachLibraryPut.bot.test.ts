// Bot-play sweep (issue #4832) — a spell that searches the holder's library
// and puts the card onto the battlefield (CR 701.23a), on top of it, or into
// the hand (issue #8854) is posed with a card the search can take in that
// library. Verdicts go through the real
// `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { botReachSpec, playBotReach } from "../botReach";
import { libraryPutPose } from "../botReachLibraryPut";

describe("libraryPutPose", () => {
    it("poses a green creature in the library for Natural Order", () => {
        const pose = libraryPutPose(getCardByName("Natural Order")!);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({
            name: "Craw Wurm",
            owner: "me",
            zone: "library",
        });
    });

    it("poses an artifact in the library for Tinker", () => {
        const pose = libraryPutPose(getCardByName("Tinker")!);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({
            name: "Juggernaut",
            owner: "me",
            zone: "library",
        });
    });

    // Issue #4843 — a search that puts the card on top of the library is
    // posed with a card BELOW the top, so the swap changes the next draw.
    it("poses a card below the top for a put-on-top search with no filter", () => {
        const pose = libraryPutPose(getCardByName("Imperial Seal")!);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({
            owner: "me",
            zone: "library",
            position: 2,
        });
    });

    // Issue #8854 — a search into the HAND is posed with a card the holder's
    // lands can cast once the spell (or a delayed payment) is paid for.
    it("poses the strongest castable match for a hand tutor", () => {
        const lands = Array<string>(6).fill("Forest");
        const pose = libraryPutPose(getCardByName("Eladamri's Call")!, lands);
        expect(pose).toEqual([
            { name: "Juggernaut", owner: "me", zone: "library", position: 1 },
        ]);
    });

    it("reads the lands a Pact's upkeep payment leaves for the find", () => {
        const lands = [...Array<string>(4).fill("Forest"), "Plains", "Plains"];
        const pose = libraryPutPose(getCardByName("Summoner's Pact")!, lands);
        expect(pose).toEqual([
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "library",
                position: 1,
            },
        ]);
    });

    // CR 601.2h — a find the lands cannot cast is posed with the lands that
    // cast it: a card found and never cast is worth less than the mana spent.
    it("adds the lands a hand tutor's uncastable find needs", () => {
        expect(libraryPutPose(getCardByName("Summoner's Pact")!, [])).toEqual([
            { name: "Craw Wurm", owner: "me", zone: "library", position: 1 },
            // The Pact's upkeep payment (4) is paid first: 4 + Craw Wurm's 6.
            ...Array(10).fill({
                name: "Forest",
                owner: "me",
                zone: "battlefield",
            }),
        ]);
    });

    // A filter no creature candidate meets — a card type or subtype — is
    // posed with a typed candidate that meets it.
    it.each([
        ["Fabricate", 5, "Island", "Bonesplitter"],
        ["Steelshaper's Gift", 3, "Plains", "Bonesplitter"],
        ["Cateran Summons", 3, "Swamp", "Cateran Persuader"],
        ["Solve the Equation", 5, "Island", "Ancestral Recall"],
    ])(
        "poses a castable typed match for %s on %i lands",
        (name, count, land, find) => {
            // The generated position's lands: the spell's mana value + 2.
            const lands = Array<string>(count).fill(land);
            expect(libraryPutPose(getCardByName(name)!, lands)).toEqual([
                { name: find, owner: "me", zone: "library", position: 1 },
            ]);
        }
    );

    it("adds the coloured and generic lands a typed find needs", () => {
        const lands = Array<string>(5).fill("Plains");
        expect(
            libraryPutPose(getCardByName("Call the Gatewatch")!, lands)
        ).toEqual([
            {
                name: "Karn, Scion of Urza",
                owner: "me",
                zone: "library",
                position: 1,
            },
            { name: "Plains", owner: "me", zone: "battlefield" },
            { name: "Plains", owner: "me", zone: "battlefield" },
        ]);
        const islands = Array<string>(5).fill("Island");
        expect(
            libraryPutPose(getCardByName("Idyllic Tutor")!, islands)
        ).toEqual([
            {
                name: "Glorious Anthem",
                owner: "me",
                zone: "library",
                position: 1,
            },
            // Its two white symbols; the Islands cover the generic one.
            { name: "Plains", owner: "me", zone: "battlefield" },
            { name: "Plains", owner: "me", zone: "battlefield" },
        ]);
    });

    it("poses a typed card below the top for a put-on-top typed search", () => {
        expect(libraryPutPose(getCardByName("Personal Tutor")!)).toEqual([
            { name: "Divination", owner: "me", zone: "library", position: 2 },
        ]);
    });

    // Issue #10965 — CR 608.2h. "Mana value X or less, where X is 2 plus the
    // sacrificed creature's mana value": the find is bounded by the largest
    // victim the holder controls (Grizzly Bears, X = 4), so Craw Wurm (6) is
    // never posed and Juggernaut (4) is.
    it("bounds a sacrificed-victim ceiling by the holder's own creatures", () => {
        const evolution = getCardByName("Eldritch Evolution")!;
        expect(
            libraryPutPose(evolution, [], ["Grizzly Bears", "Ornithopter"])
        ).toEqual([
            { name: "Juggernaut", owner: "me", zone: "library", position: 1 },
        ]);
        expect(libraryPutPose(evolution, [], ["Ornithopter"])).toEqual([]);
    });

    it("the generated position hands the pose the holder's battlefield", () => {
        const library = botReachSpec(
            getCardByName("Eldritch Evolution")!
        ).cards.filter((c) => c.owner === "me" && c.zone === "library");
        expect(library.map((c) => c.name)).toEqual(["Juggernaut"]);
    });

    // CR 205.3m — a filter naming a creature type no other candidate carries
    // ("a Dragon permanent card") is posed with a creature of that type.
    it("poses a Dragon for a search whose filter names the Dragon subtype", () => {
        expect(libraryPutPose(getCardByName("Dragonstorm")!)).toEqual([
            { name: "Dragon Whelp", owner: "me", zone: "library", position: 1 },
        ]);
    });

    it("poses nothing for a search split into per-category filters", () => {
        expect(libraryPutPose(getCardByName("Gaea's Balance")!)).toEqual([]);
    });

    it("poses nothing for a spell that searches no library", () => {
        expect(libraryPutPose(getCardByName("Lightning Bolt")!)).toEqual([]);
    });
});

describe("playBotReach on a library search", () => {
    it.each([
        "Natural Order",
        "Tinker",
        "Imperial Seal",
        // Issue #8854 — a tutor Pact: payment lands, a castable find, and no
        // game-losing decline branch in the tree.
        "Summoner's Pact",
        // A tutor that reveals its find before putting it into the hand.
        "Gaea's Bounty",
        // Typed tutors: a card type or subtype no creature carries.
        "Call the Gatewatch",
        "Cateran Summons",
        "Fabricate",
        "Idyllic Tutor",
        "Personal Tutor",
        "Plea for Guidance",
        "Solve the Equation",
        "Steelshaper's Gift",
        // A battlefield search whose filter names a creature subtype.
        "Dragonstorm",
    ])("plays %s", (name) => {
        expect(playBotReach(getCardByName(name)!).outcome).toBe("played");
    });
});
