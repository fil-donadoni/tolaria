// The local Playbook trial (issue #14996): `VITE_PLAYBOOK_TRIAL=<arm>` in
// `.env.local` makes a locally served game search under a Playbook arm of
// `LADDER_VARIANTS`, so the owner can play against the Bot with the Playbook
// heard. The shipped weight is 0 and stays 0.
//
// DEVELOPMENT ONLY. `import.meta.env.DEV` is a literal `false` in a production
// build, so `PLAYBOOK_TRIAL` is `null` there whatever the variable says. How to
// run the service and load a Policy: `docs/guides/playbook-repo.md`
// § Playing against the Policy locally.

import {
    LADDER_VARIANTS,
    resolveEvalWeights,
    type SearchVariant,
} from "@convex/gre/ai/searchVariant";

/** The arm `env` asks for, or `null`: not a development build, nothing named,
 *  or a name that is no Playbook arm (said in the console, so a typo is never
 *  mistaken for a Bot that listens). */
export function playbookTrialOf(env: {
    DEV: boolean;
    MODE?: string;
    VITE_PLAYBOOK_TRIAL?: string;
}): SearchVariant | null {
    const name = env.VITE_PLAYBOOK_TRIAL;
    // A test run is a development build too, and reads the same `.env.local`.
    if (!env.DEV || env.MODE === "test" || !name) return null;
    if (name.startsWith("playbook-") && Object.hasOwn(LADDER_VARIANTS, name)) {
        return LADDER_VARIANTS[name];
    }
    console.error(
        `[AI] VITE_PLAYBOOK_TRIAL: "${name}" is no Playbook arm; the Bot plays as shipped`
    );
    return null;
}

/** `EvalWeights.playbookRootWeight` under `trial`: what the opening hand,
 *  which no search answers, weighs the Playbook's proposal by. */
export function playbookTrialWeight(trial: SearchVariant | null): number {
    return resolveEvalWeights(trial).playbookRootWeight;
}

/** This build's trial. */
export const PLAYBOOK_TRIAL: SearchVariant | null = import.meta.env.DEV
    ? playbookTrialOf(import.meta.env)
    : null;
