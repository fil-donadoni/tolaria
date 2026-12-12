// Whether this process runs on a GitHub-hosted Actions runner. A LEAF module,
// no imports. The runner sets both variables itself, so on the owner's
// machines (a self-hosted job, a shell profile, a `.env`) it is always false.
// A hosted runner holds no Verdict Store read key (ADR 0156 §8) and no oracle
// corpus cache, so the steps that need either degrade there — and only there.
// Not a switch: nothing sets it by hand (issue #12431 deleted the one that did).

export function onHostedRunner(env: NodeJS.ProcessEnv = process.env): boolean {
    return (
        env.GITHUB_ACTIONS === "true" &&
        env.RUNNER_ENVIRONMENT === "github-hosted"
    );
}
