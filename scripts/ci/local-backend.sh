#!/usr/bin/env bash
# A local Convex backend for one job on a GitHub-hosted runner (issue #12422
# measured it: functions ready in 12–18 s, issue #12433 uses it): the backend
# in anonymous agent mode (no Convex login, no cloud project), throwaway auth
# keys, the Preset Decks (after a `catalogue:pack`, which is its first step). It writes `.env.local` (CONVEX_DEPLOYMENT,
# VITE_CONVEX_URL) and leaves the backend running for the job's later steps.
#
#   scripts/ci/local-backend.sh            # start, auth keys, seed
#
# Logs: $RUNNER_TEMP/convex-dev.log, $RUNNER_TEMP/seed-preset.log.
# Exit 1 when the backend never answers or a step fails.
set -euo pipefail

tmp="${RUNNER_TEMP:?RUNNER_TEMP is the job temp directory}"
log="$tmp/convex-dev.log"

# The tree's committed Definition Index is the base's, and a PR that retires a
# hand-written twin (ADR 0114) leaves it listing a card its module no longer
# exports: the push and the seed both throw "stale". Derived state never rides a
# PR, so the job rebuilds it from this tree's sources.
bun run catalogue:pack >"$tmp/catalogue-pack.log" 2>&1 || {
    echo "local-backend: catalogue:pack failed"
    tail -30 "$tmp/catalogue-pack.log"
    exit 1
}

start=$(date +%s)
CONVEX_AGENT_MODE=anonymous nohup bunx convex dev --local --typecheck disable --tail-logs disable >"$log" 2>&1 &
pid=$!
ready=0
for _ in $(seq 1 300); do
    if grep -q "Convex functions ready" "$log"; then
        ready=1
        break
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
        echo "local-backend: convex dev exited before the first push"
        cat "$log"
        exit 1
    fi
    sleep 1
done
if [ "$ready" != 1 ]; then
    echo "local-backend: no ready line in 300 s"
    tail -50 "$log"
    exit 1
fi
echo "local-backend: functions ready after $(($(date +%s) - start)) s"

# @convex-dev/auth signs sessions with these; a fresh deployment has none. A
# throwaway key pair, minted here, gone with the job.
node -e '
    const { generateKeyPairSync } = require("node:crypto");
    const fs = require("node:fs");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).trimEnd().replace(/\n/g, " ");
    const jwk = publicKey.export({ format: "jwk" });
    fs.writeFileSync(process.env.RUNNER_TEMP + "/jwt.key", pem);
    fs.writeFileSync(process.env.RUNNER_TEMP + "/jwks.json", JSON.stringify({ keys: [{ use: "sig", ...jwk }] }));
'
bunx convex env set JWT_PRIVATE_KEY -- "$(cat "$tmp/jwt.key")"
bunx convex env set JWKS -- "$(cat "$tmp/jwks.json")"
bunx convex env set SITE_URL http://127.0.0.1:5173
rm -f "$tmp/jwt.key"

start=$(date +%s)
if ! bun run seed:preset --all >"$tmp/seed-preset.log" 2>&1; then
    echo "local-backend: seed:preset --all failed"
    tail -30 "$tmp/seed-preset.log"
    exit 1
fi
echo "local-backend: Preset Decks seeded in $(($(date +%s) - start)) s"
# The browser smoke's deck is an in-code preset the sweep above never writes
# (issue #12637).
bun scripts/ci/seed-smoke-preset.ts
