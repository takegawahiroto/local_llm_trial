export class CustomError<Code> extends Error {
  public readonly code: Code;
  public readonly context: Record<string, string> = {};

  constructor(message: string, code: Code, options?: { cause?: Error }) {
    super(message, options);
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype); // restore prototype chain
  }

  addContext(key: string, value: string): this {
    this.context[key] = value;
    return this;
  }
}

export const defineCustomError = <Codes extends Record<string, true>>(
  name: string,
  codes: Codes,
) => {
  class CustomErrorClass extends CustomError<keyof Codes> {
    static readonly codes: { [P in keyof Codes]: P } = Object.fromEntries(
      Object.keys(codes).map((key) => [key, key]),
    ) as { [P in keyof Codes]: P };
    readonly name = name;
  }

  return CustomErrorClass;
};

/**
 * 単一のメソッドをラップし、エラー発生時に mapError 関数でエラーを変換するユーティリティ関数。
 *
 * @param originalMethod - ラップ対象のメソッド。
 * @param mapError - エラーをキャッチした際に呼び出されるエラー変換関数。
 * @param self - originalMethod を呼び出す際の 'this' コンテキスト。
 * @returns ラップされた新しい関数。
 */
export function wrapWithMapError<
  MappedErrorType,
  OriginalMethodType extends (...args: unknown[]) => unknown,
  ErrorMapperFunc extends (error: unknown) => MappedErrorType,
>(
  originalMethod: OriginalMethodType,
  mapError: ErrorMapperFunc,
  self: ThisParameterType<OriginalMethodType>,
): OriginalMethodType {
  const wrappedMethod = (...args: Parameters<OriginalMethodType>) => {
    try {
      const result = originalMethod.apply(self, args);
      if (result instanceof Promise) {
        return (result as Promise<Awaited<ReturnType<OriginalMethodType>>>).catch(
          (error: unknown) => {
            throw mapError(error);
          },
        );
      }
      return result as ReturnType<OriginalMethodType>;
    } catch (error: unknown) {
      throw mapError(error);
    }
  };
  return wrappedMethod as OriginalMethodType;
}

export function createErrorMappedClass<
  ClassType extends new (
    // biome-ignore lint/suspicious/noExplicitAny: <explanation>
    ...args: any[]
    // biome-ignore lint/suspicious/noExplicitAny: <explanation>
  ) => any,
  MappedErrorType,
  ErrorMapperFunc extends (error: unknown) => MappedErrorType,
>(BaseClass: ClassType, mapError: ErrorMapperFunc, methodsToExclude: string[] = []): ClassType {
  const excludeSet = new Set(methodsToExclude);

  // メソッド情報を事前に収集
  const methodsInfo = {
    prototype: new Map<string, PropertyDescriptor>(),
    static: new Map<string, PropertyDescriptor>(),
  };

  // プロトタイプメソッドを収集
  let proto = BaseClass.prototype;
  while (proto && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (!methodsInfo.prototype.has(name) && name !== "constructor") {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (descriptor && typeof descriptor.value === "function") {
          methodsInfo.prototype.set(name, descriptor);
        }
      }
    }
    proto = Object.getPrototypeOf(proto);
  }

  class ErrorMappedClass extends BaseClass {
    // biome-ignore lint/suspicious/noExplicitAny: <explanation>
    constructor(...args: any[]) {
      super(...args);

      // インスタンスメソッドとアロー関数を処理
      const instanceProps = Object.getOwnPropertyNames(this);
      const prototypeProps = Array.from(methodsInfo.prototype.keys());
      const allProps = new Set([...instanceProps, ...prototypeProps]);

      for (const prop of allProps) {
        if (excludeSet.has(prop)) return;

        let descriptor: PropertyDescriptor | undefined;

        const originalMethod = (() => {
          if (instanceProps.includes(prop)) {
            descriptor = Object.getOwnPropertyDescriptor(this, prop);
            return descriptor?.value;
          }
          // プロトタイプメソッド
          descriptor = methodsInfo.prototype.get(prop);
          return descriptor?.value;
        })();

        if (descriptor && typeof originalMethod === "function") {
          Object.defineProperty(this, prop, {
            value: wrapWithMapError(originalMethod, mapError, this),
            writable: descriptor.writable ?? true,
            enumerable: descriptor.enumerable ?? false,
            configurable: descriptor.configurable ?? true,
          });
        }
      }
    }
  }

  // メタデータを維持
  Object.defineProperty(ErrorMappedClass, "name", {
    value: BaseClass.name,
    configurable: true,
  });

  return ErrorMappedClass as ClassType;
}
