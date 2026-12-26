/**
 * DbC contracts module: assertion semantics and the soft-check path.
 */

import {
  PreconditionError,
  assertNever,
  requires,
  resetSoftViolationHandler,
  setSoftViolationHandler,
  softCheck,
} from '../contracts';

describe('requires', () => {
  it('passes silently on true', () => {
    expect(() => requires(true, 'must pass')).not.toThrow();
  });

  it('throws PreconditionError on false', () => {
    expect(() => requires(false, 'must throw')).toThrow(PreconditionError);
  });
});

describe('softCheck', () => {
  it('returns true without notifying on success', () => {
    const handler = jest.fn();
    setSoftViolationHandler(handler);
    try {
      expect(softCheck(true, 'should not fire')).toBe(true);
      expect(handler).not.toHaveBeenCalled();
    } finally {
      resetSoftViolationHandler();
    }
  });

  it('notifies the handler and returns false on violation', () => {
    const handler = jest.fn();
    setSoftViolationHandler(handler);
    try {
      expect(softCheck(false, 'contract drift', { where: 'test' })).toBe(false);
      expect(handler).toHaveBeenCalledWith({ message: 'contract drift', metadata: { where: 'test' } });
    } finally {
      resetSoftViolationHandler();
    }
  });
});

describe('assertNever', () => {
  it('throws on an unexpected member', () => {
    const value = 'surprise' as never;
    expect(() => assertNever(value)).toThrow();
  });
});
