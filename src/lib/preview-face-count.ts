import {
    previewFaceCount,
    type PreviewFaceShape,
} from "./card-preview-placement";
import { getPreviewPreferenceDefault } from "./preview-preference-store";
import type { PreviewBodyContent } from "./preview-body";

// Face counting for the Card Preview panel width (issue #13746).

export function previewFaceShape(
    content: PreviewBodyContent,
    originalBody: PreviewBodyContent | null | undefined
): PreviewFaceShape {
    return {
        hasOriginal: Boolean(originalBody),
        hasBack: Boolean(content.otherFaceHalf?.printedImageId),
        hasPrint: Boolean(content.printedImageId),
    };
}

/** Faces the panel shows at open, before the body's own mode is known: the
 *  user's saved default mode seeds it, as it seeds the body. */
export function initialPreviewFaces(
    props: PreviewBodyContent & { originalBody?: PreviewBodyContent | null }
): number {
    return previewFaceCount(
        getPreviewPreferenceDefault(),
        previewFaceShape(props, props.originalBody)
    );
}
