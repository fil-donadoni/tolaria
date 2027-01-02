// Where this app is production (issue #15714). A production BUILD is not enough:
// `vite preview`, the browser walks and the smoke test serve one from
// `127.0.0.1`, and their errors reached Sentry as a player's.

/** The hosts players use. A new domain is added here, or Sentry hears nothing
 *  from it. */
const PRODUCTION_HOSTS: readonly string[] = [
    "tolaria.io",
    "www.tolaria.io",
    "tolaria.filippodonadoni.it",
];

/** Whether this page may send anything to Sentry. */
export function isProductionSite(
    productionBuild: boolean,
    hostname: string
): boolean {
    return productionBuild && PRODUCTION_HOSTS.includes(hostname);
}
