import { createContext, useContext } from "react";

/** Whether the viewer may see the card preview's Capabilities section (issue
 *  #13164). Defaults to CLOSED, like `EngineViewAccessContext`: a render with
 *  no provider shows nothing, which is also what the predicate gives while the
 *  user query is in flight. */
export const CapabilitiesAccessContext = createContext<boolean>(false);

export function useCanViewCapabilities(): boolean {
    return useContext(CapabilitiesAccessContext);
}
