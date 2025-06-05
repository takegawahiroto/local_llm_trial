import { describe, expect, test } from "vitest";
import { CustomError, defineCustomError } from "./error";

describe("defineCustomError", () => {
  describe("エラークラスの基本機能", () => {
    test("エラーコードを指定してエラーインスタンスが作成できる", () => {
      const UserError = defineCustomError("UserError", {
        USER_NOT_FOUND: true,
        INVALID_EMAIL: true,
      } as const);

      const error = new UserError("ユーザーが見つかりません", UserError.codes.USER_NOT_FOUND);

      expect(error.message).toBe("ユーザーが見つかりません");
      expect(error.code).toBe("USER_NOT_FOUND");
      expect(error.name).toBe("UserError");
    });

    test("codes静的プロパティが正しく生成される", () => {
      const ValidationError = defineCustomError("ValidationError", {
        REQUIRED_FIELD: true,
        INVALID_FORMAT: true,
        TOO_LONG: true,
      } as const);

      expect(ValidationError.codes.REQUIRED_FIELD).toBe("REQUIRED_FIELD");
      expect(ValidationError.codes.INVALID_FORMAT).toBe("INVALID_FORMAT");
      expect(ValidationError.codes.TOO_LONG).toBe("TOO_LONG");
    });
  });

  describe("エラーチェーン機能", () => {
    test("causeオプションで原因エラーを指定できる", () => {
      const DatabaseError = defineCustomError("DatabaseError", {
        CONNECTION_FAILED: true,
      } as const);

      const originalError = new Error("Network timeout");
      const error = new DatabaseError(
        "データベース接続に失敗しました",
        DatabaseError.codes.CONNECTION_FAILED,
        { cause: originalError },
      );

      expect(error.cause).toBe(originalError);
    });

    test("原因エラーが正しく保持される", () => {
      const ApiError = defineCustomError("ApiError", {
        EXTERNAL_SERVICE_ERROR: true,
      } as const);

      const networkError = new Error("Request failed");
      const apiError = new ApiError("外部サービスエラー", ApiError.codes.EXTERNAL_SERVICE_ERROR, {
        cause: networkError,
      });

      expect(apiError.cause).toBe(networkError);
      expect(apiError.message).toBe("外部サービスエラー");
      expect(apiError.code).toBe("EXTERNAL_SERVICE_ERROR");
    });
  });

  describe("コンテキスト追加機能", () => {
    test("addContextでキー・値のペアが追加される", () => {
      const ProcessError = defineCustomError("ProcessError", {
        PROCESSING_FAILED: true,
      } as const);

      const error = new ProcessError("処理に失敗しました", ProcessError.codes.PROCESSING_FAILED);
      error.addContext("userId", "12345");

      expect(error.context.userId).toBe("12345");
    });

    test("メソッドチェーンが正しく動作する", () => {
      const BusinessError = defineCustomError("BusinessError", {
        BUSINESS_RULE_VIOLATION: true,
      } as const);

      const error = new BusinessError(
        "ビジネスルール違反",
        BusinessError.codes.BUSINESS_RULE_VIOLATION,
      )
        .addContext("rule", "max_items")
        .addContext("limit", "100");

      expect(error.context.rule).toBe("max_items");
      expect(error.context.limit).toBe("100");
    });

    test("複数のコンテキストを連続して追加できる", () => {
      const AuthError = defineCustomError("AuthError", {
        UNAUTHORIZED: true,
      } as const);

      const error = new AuthError("認証に失敗しました", AuthError.codes.UNAUTHORIZED);
      error.addContext("ip", "192.168.1.1");
      error.addContext("userAgent", "Mozilla/5.0");
      error.addContext("timestamp", "2024-01-01T00:00:00Z");

      expect(error.context.ip).toBe("192.168.1.1");
      expect(error.context.userAgent).toBe("Mozilla/5.0");
      expect(error.context.timestamp).toBe("2024-01-01T00:00:00Z");
    });

    test("同じキーで上書きできる", () => {
      const ConfigError = defineCustomError("ConfigError", {
        INVALID_CONFIG: true,
      } as const);

      const error = new ConfigError("設定が無効です", ConfigError.codes.INVALID_CONFIG);
      error.addContext("section", "database");
      error.addContext("section", "redis");

      expect(error.context.section).toBe("redis");
    });
  });

  describe("型安全性とインスタンス判定", () => {
    test("instanceofチェックが正しく動作する", () => {
      const FileError = defineCustomError("FileError", {
        FILE_NOT_FOUND: true,
      } as const);

      const error = new FileError("ファイルが見つかりません", FileError.codes.FILE_NOT_FOUND);

      expect(error instanceof FileError).toBe(true);
      expect(error instanceof Error).toBe(true);
      expect(error instanceof CustomError).toBe(true);
    });

    test("Errorのインスタンスでもある", () => {
      const NetworkError = defineCustomError("NetworkError", {
        TIMEOUT: true,
      } as const);

      const error = new NetworkError("タイムアウトしました", NetworkError.codes.TIMEOUT);

      expect(error instanceof Error).toBe(true);
    });

    test("CustomErrorのインスタンスでもある", () => {
      const SystemError = defineCustomError("SystemError", {
        SYSTEM_FAILURE: true,
      } as const);

      const error = new SystemError("システム障害", SystemError.codes.SYSTEM_FAILURE);

      expect(error instanceof CustomError).toBe(true);
    });
  });

  describe("複数のエラークラス定義", () => {
    test("異なるエラーコードセットで複数のクラスを定義できる", () => {
      const UserError = defineCustomError("UserError", {
        USER_NOT_FOUND: true,
        DUPLICATE_EMAIL: true,
      } as const);

      const OrderError = defineCustomError("OrderError", {
        ORDER_NOT_FOUND: true,
        INSUFFICIENT_STOCK: true,
      } as const);

      const userError = new UserError("ユーザーが見つかりません", UserError.codes.USER_NOT_FOUND);
      const orderError = new OrderError("注文が見つかりません", OrderError.codes.ORDER_NOT_FOUND);

      expect(userError.name).toBe("UserError");
      expect(orderError.name).toBe("OrderError");
      expect(userError.code).toBe("USER_NOT_FOUND");
      expect(orderError.code).toBe("ORDER_NOT_FOUND");
    });

    test("それぞれが独立して動作する", () => {
      const ValidationError = defineCustomError("ValidationError", {
        REQUIRED: true,
        INVALID: true,
      } as const);

      const SecurityError = defineCustomError("SecurityError", {
        ACCESS_DENIED: true,
        TOKEN_EXPIRED: true,
      } as const);

      expect(ValidationError.codes.REQUIRED).toBe("REQUIRED");
      expect(ValidationError.codes.INVALID).toBe("INVALID");
      expect(SecurityError.codes.ACCESS_DENIED).toBe("ACCESS_DENIED");
      expect(SecurityError.codes.TOKEN_EXPIRED).toBe("TOKEN_EXPIRED");

      // 異なるクラスのcodesは独立している
      expect(ValidationError.codes).not.toHaveProperty("ACCESS_DENIED");
      expect(SecurityError.codes).not.toHaveProperty("REQUIRED");
    });

    test("異なるクラス間でのinstanceofチェックが正しく動作する", () => {
      const PaymentError = defineCustomError("PaymentError", {
        PAYMENT_FAILED: true,
      } as const);

      const ShippingError = defineCustomError("ShippingError", {
        SHIPPING_FAILED: true,
      } as const);

      const paymentError = new PaymentError(
        "支払いに失敗しました",
        PaymentError.codes.PAYMENT_FAILED,
      );
      const shippingError = new ShippingError(
        "配送に失敗しました",
        ShippingError.codes.SHIPPING_FAILED,
      );

      expect(paymentError instanceof PaymentError).toBe(true);
      expect(paymentError instanceof ShippingError).toBe(false);
      expect(shippingError instanceof ShippingError).toBe(true);
      expect(shippingError instanceof PaymentError).toBe(false);

      // 両方ともCustomErrorとErrorのインスタンス
      expect(paymentError instanceof CustomError).toBe(true);
      expect(paymentError instanceof Error).toBe(true);
      expect(shippingError instanceof CustomError).toBe(true);
      expect(shippingError instanceof Error).toBe(true);
    });
  });

  describe("実用的なユースケース", () => {
    test("switch文でのエラーハンドリングが正しく動作する", () => {
      const UserError = defineCustomError("UserError", {
        USER_NOT_FOUND: true,
        INVALID_EMAIL: true,
        DUPLICATE_USERNAME: true,
      } as const);

      const handleUserError = (error: InstanceType<typeof UserError>) => {
        switch (error.code) {
          case UserError.codes.USER_NOT_FOUND:
            return "ユーザーが見つかりません";
          case UserError.codes.INVALID_EMAIL:
            return "無効なメールアドレスです";
          case UserError.codes.DUPLICATE_USERNAME:
            return "ユーザー名が重複しています";
          default:
            return "不明なエラーです";
        }
      };

      const error1 = new UserError("", UserError.codes.USER_NOT_FOUND);
      const error2 = new UserError("", UserError.codes.INVALID_EMAIL);
      const error3 = new UserError("", UserError.codes.DUPLICATE_USERNAME);

      expect(handleUserError(error1)).toBe("ユーザーが見つかりません");
      expect(handleUserError(error2)).toBe("無効なメールアドレスです");
      expect(handleUserError(error3)).toBe("ユーザー名が重複しています");
    });

    test("エラーコードによる分岐処理が型安全に行える", () => {
      const ApiError = defineCustomError("ApiError", {
        RATE_LIMIT_EXCEEDED: true,
        INVALID_REQUEST: true,
        SERVER_ERROR: true,
      } as const);

      const getRetryDelay = (error: InstanceType<typeof ApiError>): number => {
        if (error.code === ApiError.codes.RATE_LIMIT_EXCEEDED) {
          return 60000; // 1分後にリトライ
        }
        if (error.code === ApiError.codes.INVALID_REQUEST) {
          return 0; // リトライしない
        }
        if (error.code === ApiError.codes.SERVER_ERROR) {
          return 5000; // 5秒後にリトライ
        }
        return 0;
      };

      const rateLimitError = new ApiError("レート制限", ApiError.codes.RATE_LIMIT_EXCEEDED);
      const invalidRequestError = new ApiError("無効なリクエスト", ApiError.codes.INVALID_REQUEST);
      const serverError = new ApiError("サーバーエラー", ApiError.codes.SERVER_ERROR);

      expect(getRetryDelay(rateLimitError)).toBe(60000);
      expect(getRetryDelay(invalidRequestError)).toBe(0);
      expect(getRetryDelay(serverError)).toBe(5000);
    });
  });
});
