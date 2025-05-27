export type Result<T, E = Error> =
  | { success: true; value: T }
  | { success: false; error: E };

export const Result = {
  ok: <T>(value: T): Result<T, never> => ({
    success: true,
    value,
  }),

  err: <E = Error>(error: E): Result<never, E> => ({
    success: false,
    error,
  }),

  map: <T, E, U>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> => {
    if (result.success) {
      return Result.ok(fn(result.value));
    }
    return Result.err(result.error);
  }
}

export const ok = <T>(value: T): Result<T, never> => ({
  success: true,
  value,
});

export const err = <E = Error>(error: E): Result<never, E> => ({
  success: false,
  error,
});

export function withResult<Fn extends (...args: readonly any[]) => any, E>(
  fn: Fn,
  errorFn: (e: unknown) => E,
): (...args: Parameters<Fn>) => Result<ReturnType<Fn>, E> {
  return (...args: any[]) => {
    try {
      const result = fn(...args);
      return ok(result);
    } catch (e) {
      return err(errorFn(e));
    }
  }
}

