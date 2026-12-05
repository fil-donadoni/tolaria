import { Spinner } from "@/components/ui/spinner";

export default function CardImageLoader() {
    return (
        <div className="absolute inset-0 flex items-center justify-center bg-surface/60 pointer-events-none">
            <Spinner />
        </div>
    );
}
