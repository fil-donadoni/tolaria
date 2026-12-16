/** What the game is blocked on the viewer for: the one input they owe. */
export type ControllerRequest =
    | "pay-cast"
    | "pay-activation"
    | "pay-attack-tax"
    | "attack-target"
    | "attackers"
    | "blockers"
    | "damage"
    | "targets"
    | "sacrifice"
    | "tap-other"
    | "mulligan"
    | "choice";

/** The pod band's message for each request (issue #11645). */
export const CONTROLLER_REQUEST_COPY: Record<ControllerRequest, string> = {
    "pay-cast": "Pay for your spell",
    "pay-activation": "Pay for your ability",
    "pay-attack-tax": "Pay to attack",
    "attack-target": "Choose what it attacks",
    attackers: "Declare attackers",
    blockers: "Declare blockers",
    damage: "Assign combat damage",
    targets: "Choose a target",
    sacrifice: "Sacrifice to attack",
    "tap-other": "Tap permanents to pay",
    mulligan: "Keep or mulligan",
    choice: "Answer the open prompt",
};
