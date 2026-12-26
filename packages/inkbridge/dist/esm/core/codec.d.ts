/**
 * Ink page codec (repository write-boundary validator).
 *
 * Encode/decode between InkPageData and the JSON string stored in the
 * `inkPages/{id}.data` field and inside backup entry payloads. decodeInkPage
 * is a write-boundary validator: an undecodable or out-of-contract `data`
 * string throws InkPageValidationError and the caller rejects the write,
 * never stores raw. Platform-neutral, no browser APIs.
 *
 * Validation here is ALWAYS-ON (not a DbC assertion): stored documents are
 * external input and can always be hostile or stale.
 */
import { type InkPageData } from './model';
/**
 * Machine-readable discriminators for ink page validation failures; call
 * sites branch or log on the reason, not on message prose. 'notebook_budget'
 * is never thrown by this codec: it names the notebook-wide budget check,
 * which stays application-side (application payloads have their own totals
 * to bound); the reason member is exported so applications can reuse this
 * error type for that check without inventing a second error class.
 */
export type InkPageValidationReason = 'not_json' | 'shape' | 'page_size' | 'stroke_id' | 'tool' | 'color' | 'size' | 'points_shape' | 'coord' | 'pressure' | 'notebook_budget';
/**
 * Typed rejection of an ink page document. `reason` names the violated rule
 * machine-readably; `detail` carries the failing stroke id or index for
 * diagnostics.
 */
export declare class InkPageValidationError extends Error {
    readonly reason: InkPageValidationReason;
    readonly detail?: string;
    constructor(reason: InkPageValidationReason, detail?: string);
}
/** JSON-encode an ink page document for the `data` field. */
export declare function encodeInkPage(data: InkPageData): string;
/**
 * Decode and fully validate an ink page document. Throws
 * InkPageValidationError with a machine-readable reason on any contract
 * violation. Unknown tools fail closed: opening and saving a partial page
 * would change compositing order and risk corrupting future-version
 * sketches. The codec is strictness-based (no version field): a document
 * this build cannot fully understand is rejected rather than partially
 * loaded.
 */
export declare function decodeInkPage(raw: string): InkPageData;
