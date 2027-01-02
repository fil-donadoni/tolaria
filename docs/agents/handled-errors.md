# Handled errors (issue #15354)

**A `catch` that hides a failure reports it**: `reportHandledError(cause,
"<source>")` (`src/lib/diagnostics/handled-errors.ts`), or `reportFromWorker`
inside a Worker, whose bundle must not hold the Sentry SDK. A Convex call is
already reported by the client, and one error object is sent once.

**Only the production site sends** (issue #15714): `isProductionSite`
(`src/lib/diagnostics/production-site.ts`) lists its hosts, and Sentry is off
everywhere else, a production build on `localhost` included. A new domain is
added there.

Silent on purpose: a capability probe (storage, clipboard, an optional browser
API), text a person is typing, an engine legality probe, and the guard around
monitoring itself. And a sign-in refused for what the person typed
(`convex/authRefusal.ts`): a fault on the same action is still sent.
