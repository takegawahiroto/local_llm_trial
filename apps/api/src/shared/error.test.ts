import { describe, expect, test } from "vitest";
import { CustomErrorBase, throwIfCustomError } from "./error";

describe("CustomErrorBase", () => {
  describe("カスタムエラークラス", () => {
    test("CustomErrorBaseを継承したエラークラスが正しく動作する", () => {
      class TestError extends CustomErrorBase {
        name = "TestError";
      }

      const error = new TestError("test message");

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(CustomErrorBase);
      expect(error.name).toBe("TestError");
      expect(error.message).toBe("test message");
    });

    describe("instanceof チェック", () => {
      test("カスタムエラーがCustomErrorBaseのインスタンスである", () => {
        class CustomError extends CustomErrorBase {
          name = "CustomError";
        }

        const error = new CustomError("test");

        expect(error instanceof CustomErrorBase).toBe(true);
        expect(error instanceof CustomError).toBe(true);
        expect(error instanceof Error).toBe(true);
      });

      test("通常のErrorはCustomErrorBaseのインスタンスではない", () => {
        const error = new Error("regular error");

        expect(error instanceof CustomErrorBase).toBe(false);
        expect(error instanceof Error).toBe(true);
      });
    });

    describe("継承", () => {
      test("継承階層が正しく動作する", () => {
        class BaseCustomError extends CustomErrorBase {
          name = "BaseCustomError";
        }

        class SpecificError extends BaseCustomError {
          name = "SpecificError";
        }

        const error = new SpecificError("specific error");

        expect(error instanceof Error).toBe(true);
        expect(error instanceof CustomErrorBase).toBe(true);
        expect(error instanceof BaseCustomError).toBe(true);
        expect(error instanceof SpecificError).toBe(true);
        expect(error.name).toBe("SpecificError");
      });
    });
  });

  describe("throwIfCustomError", () => {
    describe("CustomErrorBaseエラーの場合", () => {
      test("CustomErrorBaseエラーをスローする", () => {
        class TestError extends CustomErrorBase {
          name = "TestError";
        }

        const error = new TestError("test error");

        expect(() => throwIfCustomError(error)).toThrow(TestError);
        expect(() => throwIfCustomError(error)).toThrow("test error");
      });

      test("異なるエラータイプを正しくスローする", () => {
        class ValidationError extends CustomErrorBase {
          name = "ValidationError";
        }

        class NetworkError extends CustomErrorBase {
          name = "NetworkError";
        }

        const validationError = new ValidationError("validation failed");
        const networkError = new NetworkError("network failed");

        expect(() => throwIfCustomError(validationError)).toThrow(ValidationError);
        expect(() => throwIfCustomError(networkError)).toThrow(NetworkError);
      });

      test("継承チェーンが正しく動作してスローする", () => {
        class BaseApiError extends CustomErrorBase {
          name = "BaseApiError";
        }

        class HttpError extends BaseApiError {
          name = "HttpError";
          constructor(
            message: string,
            public status: number,
          ) {
            super(message);
          }
        }

        const httpError = new HttpError("not found", 404);

        expect(() => throwIfCustomError(httpError)).toThrow(HttpError);
        expect(() => throwIfCustomError(httpError)).toThrow("not found");

        try {
          throwIfCustomError(httpError);
        } catch (caught) {
          expect(caught).toBeInstanceOf(HttpError);
          expect(caught).toBeInstanceOf(BaseApiError);
          expect(caught).toBeInstanceOf(CustomErrorBase);
          if (caught instanceof HttpError) {
            expect(caught.status).toBe(404);
          }
        }
      });
    });

    describe("CustomErrorでない場合", () => {
      describe("通常のErrorをスローしない", () => {
        const error = new Error("regular error");

        expect(() => throwIfCustomError(error)).not.toThrow();

        test("文字列をスローしない", () => {
          expect(() => throwIfCustomError("error string")).not.toThrow();
        });

        test("数値をスローしない", () => {
          expect(() => throwIfCustomError(123)).not.toThrow();
        });

        test("nullをスローしない", () => {
          expect(() => throwIfCustomError(null)).not.toThrow();
        });

        test("undefinedをスローしない", () => {
          expect(() => throwIfCustomError(undefined)).not.toThrow();
        });

        test("オブジェクトをスローしない", () => {
          expect(() => throwIfCustomError({ message: "error" })).not.toThrow();
        });
      });

      describe("型安全性", () => {
        test("unknown型を安全に処理する", () => {
          const unknownValues: unknown[] = [
            new Error("regular"),
            "string",
            123,
            null,
            undefined,
            { error: true },
            [],
          ];

          for (const value of unknownValues) {
            expect(() => throwIfCustomError(value)).not.toThrow();
          }
        });

        test("混在した値からCustomErrorのみをスローする", () => {
          class TestError extends CustomErrorBase {
            name = "TestError";
          }

          const mixedValues: unknown[] = [
            new TestError("custom error"),
            new Error("regular error"),
            "string error",
            null,
          ];

          expect(() => throwIfCustomError(mixedValues[0])).toThrow(TestError);
          expect(() => throwIfCustomError(mixedValues[1])).not.toThrow();
          expect(() => throwIfCustomError(mixedValues[2])).not.toThrow();
          expect(() => throwIfCustomError(mixedValues[3])).not.toThrow();
        });
      });
    });
  });
});
