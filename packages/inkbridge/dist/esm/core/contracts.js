/**
 * Design-by-Contract primitives, ported minimal from the source product's
 * contracts module. Self-contained: zero product imports, zero framework
 * imports.
 *
 * `requires`/`checks`/`ensures` are development-time assertions: they
 * compile to zero-overhead branches when ASSERT_LEVEL === 'none' or when a
 * release build sets __DEV__ === false. External-input validation (the codec
 * boundary, palm-policy strings) is ALWAYS-ON and lives in ordinary code —
 * never in these assertions, because stored data can always be hostile.
 */
export class PreconditionError extends Error {
    constructor(message) {
        super(message);
        this.name = 'PreconditionError';
    }
}
export class InvariantError extends Error {
    constructor(message) {
        super(message);
        this.name = 'InvariantError';
    }
}
export class PostconditionError extends Error {
    constructor(message) {
        super(message);
        this.name = 'PostconditionError';
    }
}
const defaultSoftViolationHandler = (violation) => {
    if (typeof console !== 'undefined' && console.warn) {
        console.warn(`[inkbridge soft violation] ${violation.message}`, violation.metadata ?? '');
    }
};
let softViolationHandler = defaultSoftViolationHandler;
/** Configure a custom telemetry handler for soft contract violations. */
export function setSoftViolationHandler(handler) {
    softViolationHandler = handler;
}
/** Restore the default console-logger soft violation handler. */
export function resetSoftViolationHandler() {
    softViolationHandler = defaultSoftViolationHandler;
}
function assertionsActive() {
    const assertLevel = typeof process !== 'undefined' ? process.env?.ASSERT_LEVEL : undefined;
    if (assertLevel === 'none')
        return false;
    if (assertLevel === 'debug')
        return true;
    // Release mobile bundles set __DEV__ === false via the RN define; a plain
    // web build leaves it undefined and keeps assertions on.
    const dev = typeof __DEV__ !== 'undefined' ? __DEV__ : true;
    return dev;
}
function evaluateAssert(condition, errorClass, message) {
    if (!assertionsActive())
        return;
    if (!condition)
        throw new errorClass(message);
}
/** Enforces a function or method precondition. Throws PreconditionError. */
export function requires(condition, msg = 'Precondition unmet') {
    evaluateAssert(condition, PreconditionError, msg);
}
/** Enforces a class or module invariant. Throws InvariantError. */
export function checks(condition, msg = 'Invariant violated') {
    evaluateAssert(condition, InvariantError, msg);
}
/** Enforces a method postcondition. Throws PostconditionError. */
export function ensures(condition, msg = 'Postcondition failed') {
    evaluateAssert(condition, PostconditionError, msg);
}
/**
 * Exhaustiveness guard for closed unions: call from the default branch of a
 * switch that handles every member; the parameter narrows to `never` only
 * when every member is handled. Always-on by contract (never compiled out).
 */
export function assertNever(value, msg = 'Unhandled union member') {
    throw new InvariantError(`${msg}: ${JSON.stringify(value)}`);
}
/**
 * Non-throwing soft check for telemetry and graceful degradation. Returns
 * true when the condition holds; otherwise notifies the soft violation
 * handler and returns false without throwing or faking type narrowing.
 */
export function softCheck(condition, msg, metadata) {
    if (condition)
        return true;
    softViolationHandler({ message: msg, metadata });
    return false;
}
