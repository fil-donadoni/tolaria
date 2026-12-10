/** The game route: gameplay and Sideboarding both run inside it, and the
 *  board owns its keyboard — the card search overlay stands down there
 *  (issue #12184). */
export function isCardSearchRoute(pathname: string): boolean {
    return pathname !== "/game";
}
