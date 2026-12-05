import { Link } from "@tanstack/react-router";

/** The way back to the Limited hub, above the event header. The phase and the
 *  Games Format moved into the header's chips and the stepper (PRD #5383,
 *  issue #5389). Navigation, so a real link (issue #11624 retired the
 *  button's `link` tone). */
export default function LimitedEventToolbar() {
    return (
        <Link to="/limited" className="text-link self-start text-sm">
            ← Back to Limited Events
        </Link>
    );
}
