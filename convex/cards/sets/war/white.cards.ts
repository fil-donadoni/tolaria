// war — white cards (ADR 0043 colour split).
import { defineCard } from "../../types";
import { makeVehicle } from "../../abilities/vehicle";

// Parhelion II — {6}{W}{W} Legendary Artifact — Vehicle (WAR 24, issue #11597).
// Crew 4 is `makeVehicle`'s (CR 702.122a, 301.7). The attack trigger is the
// plain `createToken` Op with `entersAttacking` and NO `entersTapped`: the
// printed text says "that are attacking", not "tapped and attacking" (CR 508.4 —
// the tokens are put onto the battlefield attacking, never declared as
// attackers, so attack triggers do not fire for them; they enter untapped
// because the text does not say "tapped"). The attack-target choice is the shared as-enters funnel.
// hand-tail: Whenever {self} attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking. (#11597)
export const parhelionII = defineCard(() =>
    makeVehicle({
        id: "261ba80e-3aca-423e-a0b7-19c2d4b44dbf", // WAR 24
        name: "Parhelion II",
        rarity: "rare",
        manaCost: { generic: 6, W: 2 },
        supertypes: ["Legendary"],
        oracleText:
            "Flying, first strike, vigilance\nWhenever Parhelion II attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking.\nCrew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
        power: 5,
        toughness: 5,
        crew: 4,
        staticAbilities: ["flying", "first strike", "vigilance"],
        triggerDescriptors: [
            {
                id: "parhelion-ii-attack-angels",
                oracleText:
                    "Whenever Parhelion II attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking.",
                head: { kind: "attacks", scope: "self" },
                effects: [
                    {
                        op: "createToken",
                        token: {
                            name: "Angel",
                            types: ["Creature"],
                            subtypes: ["Angel"],
                            power: 4,
                            toughness: 4,
                            colors: ["W"],
                            staticAbilities: ["flying", "vigilance"],
                            entersAttacking: true,
                        },
                        controller: "controller",
                        count: 2,
                    },
                ],
            },
        ],
    })
);
