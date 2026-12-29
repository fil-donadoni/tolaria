// PROTOTYPE — in a file of their own: a hot update that re-ran the file creating
// them would cut the open page's cards off from the editor.
import { createContext } from "react";
import type { ProtoEditor, Zone } from "./use-proto-editor";

export const DeckZoneContext = createContext<Zone>("main");
export const DeckEditContext = createContext<ProtoEditor | null>(null);
