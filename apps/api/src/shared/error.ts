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
