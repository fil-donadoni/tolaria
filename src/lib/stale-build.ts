// Whether this tab runs a build the server no longer serves (issue #15646).
//
// A release replaces every hashed file whose content changed, so a tab opened
// before it can no longer load the chunks and shards it had not fetched yet,
// and no retry brings them back: only a reload does. The failure alone does
// not say so — a lost connection rejects an `import()` with the same message —
// so a failed build file ASKS: the served app shell names its entry script,
// and an entry other than this tab's is a newer build.
//
// It only raises a flag. `NewVersionBanner` tells the player, who reloads when
// it suits them: a choice in progress lives in the page and would be lost.

/** How long a check's answer stands: a dead Worker retries for every consult,
 *  and each failure lands here. */
export const CHECK_COOLDOWN_MS = 10_000;

/** The app shell's entry script, as a build emits it. The dev server's is
 *  `/src/main.tsx`, which never matches: the check is inert there. */
const ENTRY = /<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;

let newer = false;
let checkedAt = -Infinity;
let checking: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setNewer(next: boolean): void {
    if (newer === next) return;
    newer = next;
    for (const listener of [...listeners]) listener();
}

export function subscribeNewerBuild(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Whether a newer build is known and its notice was not put away. */
export function hasNewerBuild(): boolean {
    return newer;
}

/** Put the notice away. The next build file that fails brings it back. */
export function dismissNewerBuild(): void {
    setNewer(false);
}

function runningEntry(): string | null {
    const script = document.querySelector('script[src^="/assets/"]');
    return script?.getAttribute("src") ?? null;
}

async function check(running: string): Promise<void> {
    try {
        const response = await fetch("/", { cache: "no-store" });
        if (!response.ok) return;
        const served = ENTRY.exec(await response.text())?.[1];
        // No entry at all: a captive portal or an error page, not a build.
        if (served !== undefined && served !== running) setNewer(true);
    } catch {
        // Unreachable server: the connection is the problem, and the caller
        // already reports the file that failed.
    }
}

/** A file of this build failed to load: find out whether the server moved on
 *  to another build. Never throws; does nothing in a Worker, whose failures
 *  the page notes when they are posted to it. */
export function noteBuildFileFailure(): Promise<void> {
    if (typeof document === "undefined") return Promise.resolve();
    if (checking !== null) return checking;
    const running = runningEntry();
    if (running === null || Date.now() - checkedAt < CHECK_COOLDOWN_MS) {
        return Promise.resolve();
    }
    checkedAt = Date.now();
    checking = check(running).finally(() => {
        checking = null;
    });
    return checking;
}

/** Note every chunk the page fails to import: Vite raises `vite:preloadError`
 *  for each. Returns the way to stop. */
export function watchPreloadErrors(): () => void {
    const listener = () => void noteBuildFileFailure();
    window.addEventListener("vite:preloadError", listener);
    return () => window.removeEventListener("vite:preloadError", listener);
}

/** TEST-ONLY. */
export function resetStaleBuildForTests(): void {
    newer = false;
    checkedAt = -Infinity;
    checking = null;
}
