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
export declare class PreconditionError extends Error {
    constructor(message: string);
}
export declare class InvariantError extends Error {
    constructor(message: string);
}
export declare class PostconditionError extends Error {
    constructor(message: string);
}
export interface SoftViolation {
    message: string;
    metadata?: Record<string, unknown>;
}
export type SoftViolationHandler = (violation: SoftViolation) => void;
/** Configure a custom telemetry handler for soft contract violations. */
export declare function setSoftViolationHandler(handler: SoftViolationHandler): void;
/** Restore the default console-logger soft violation handler. */
export declare function resetSoftViolationHandler(): void;
/** Enforces a function or method precondition. Throws PreconditionError. */
export declare function requires(condition: boolean, msg?: string): asserts condition;
/** Enforces a class or module invariant. Throws InvariantError. */
export declare function checks(condition: boolean, msg?: string): asserts condition;
/** Enforces a method postcondition. Throws PostconditionError. */
export declare function ensures(condition: boolean, msg?: string): asserts condition;
/**
 * Exhaustiveness guard for closed unions: call from the default branch of a
 * switch that handles every member; the parameter narrows to `never` only
 * when every member is handled. Always-on by contract (never compiled out).
 */
export declare function assertNever(value: never, msg?: string): never;
/**
 * Non-throwing soft check for telemetry and graceful degradation. Returns
 * true when the condition holds; otherwise notifies the soft violation
 * handler and returns false without throwing or faking type narrowing.
 */
export declare function softCheck(condition: boolean, msg: string, metadata?: Record<string, unknown>): boolean;
