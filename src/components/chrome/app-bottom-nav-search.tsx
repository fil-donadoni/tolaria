// The bottom nav's card search entry (issue #12184): a button, not a
// destination — it opens the shared overlay and never takes the active state.
import { Search } from "lucide-react";
import { BOTTOM_NAV_ITEM_CLASS } from "./bottom-nav-item-class";
import { useCardSearchControls } from "./card-search-context";

export default function AppBottomNavSearch() {
    const { request } = useCardSearchControls();
    return (
        <button
            type="button"
            className={BOTTOM_NAV_ITEM_CLASS}
            onClick={request}
        >
            <Search className="size-5" aria-hidden="true" />
            <span className="type-label">Search</span>
        </button>
    );
}
