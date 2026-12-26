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
  constructor(message: string) {
    super(message);
    this.name = 'PreconditionError';
  }
}

export class InvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvariantError';
  }
}

export class PostconditionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PostconditionError';
  }
}

export interface SoftViolation {
  message: string;
  metadata?: Record<string, unknown>;
}

export type SoftViolationHandler = (violation: SoftViolation) => void;

const defaultSoftViolationHandler: SoftViolationHandler = (violation) => {
  if (typeof console !== 'undefined' && console.warn) {
    console.warn(`[inkbridge soft violation] ${violation.message}`, violation.metadata ?? '');
  }
};

let softViolationHandler: SoftViolationHandler = defaultSoftViolationHandler;

/** Configure a custom telemetry handler for soft contract violations. */
export function setSoftViolationHandler(handler: SoftViolationHandler): void {
  softViolationHandler = handler;
}

/** Restore the default console-logger soft violation handler. */
export function resetSoftViolationHandler(): void {
  softViolationHandler = defaultSoftViolationHandler;
}

function assertionsActive(): boolean {
  const assertLevel = typeof process !== 'undefined' ? process.env?.ASSERT_LEVEL : undefined;
  if (assertLevel === 'none') return false;
  if (assertLevel === 'debug') return true;
  // Release mobile bundles set __DEV__ === false via the RN define; a plain
  // web build leaves it undefined and keeps assertions on.
  const dev = typeof __DEV__ !== 'undefined' ? __DEV__ : true;
  return dev;
}

function evaluateAssert(condition: boolean, errorClass: new (msg: string) => Error, message: string): asserts condition {
  if (!assertionsActive()) return;
  if (!condition) throw new errorClass(message);
}

/** Enforces a function or method precondition. Throws PreconditionError. */
export function requires(condition: boolean, msg = 'Precondition unmet'): asserts condition {
  evaluateAssert(condition, PreconditionError, msg);
}

/** Enforces a class or module invariant. Throws InvariantError. */
export function checks(condition: boolean, msg = 'Invariant violated'): asserts condition {
  evaluateAssert(condition, InvariantError, msg);
}

/** Enforces a method postcondition. Throws PostconditionError. */
export function ensures(condition: boolean, msg = 'Postcondition failed'): asserts condition {
  evaluateAssert(condition, PostconditionError, msg);
}

/**
 * Exhaustiveness guard for closed unions: call from the default branch of a
 * switch that handles every member; the parameter narrows to `never` only
 * when every member is handled. Always-on by contract (never compiled out).
 */
export function assertNever(value: never, msg = 'Unhandled union member'): never {
  throw new InvariantError(`${msg}: ${JSON.stringify(value)}`);
}

/**
 * Non-throwing soft check for telemetry and graceful degradation. Returns
 * true when the condition holds; otherwise notifies the soft violation
 * handler and returns false without throwing or faking type narrowing.
 */
export function softCheck(condition: boolean, msg: string, metadata?: Record<string, unknown>): boolean {
  if (condition) return true;
  softViolationHandler({ message: msg, metadata });
  return false;
}

declare const __DEV__: boolean | undefined;
