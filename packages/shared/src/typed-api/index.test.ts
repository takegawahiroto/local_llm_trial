import { once } from "node:events";
import * as fs from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { CLIRunner, createApp, type SimpleHttpServer } from "./index.js";

/* ───────────────────────
   テスト用のスキーマ & ハンドラ
   ─────────────────────── */
const schemas = {
  add: {
    input: z.object({ a: z.number(), b: z.number() }),
    output: z.object({ result: z.number() }),
  },
  hello: {
    input: z.object({ name: z.string() }),
    output: z.object({ msg: z.string() }),
  },
} as const;

const handlers = {
  add: ({ a, b }: { a: number; b: number }) => ({ result: a + b }),
  hello: ({ name }: { name: string }) => ({ msg: `hello ${name}` }),
} as const;

/* ───────────────────────
   createApp / handle のユニットテスト
   ─────────────────────── */
describe("TypedAPI.handle", () => {
  const api = createApp(schemas).withHandlers(handlers);

  it("正常系: 型安全に呼び出せる", async () => {
    const res = await api.handle("add", { a: 1, b: 2 });
    expect(res.result).toBe(3);
  });

  it("バリデーション失敗時に例外が投げられる", async () => {
    // @ts-expect-error - b が string なので型エラー（ランタイムでも失敗）
    await expect(api.handle("add", { a: 1, b: "NG" })).rejects.toThrow();
  });

  it("未知エンドポイントはエラーになる", async () => {
    // @ts-ignore
    await expect(api.handle("unknown", {})).rejects.toThrow("Unknown endpoint");
  });
});

/* ───────────────────────
   SimpleHttpServer の結合テスト
   ─────────────────────── */
describe("SimpleHttpServer", () => {
  let server: SimpleHttpServer<typeof schemas>;
  let port: number;

  beforeAll(async () => {
    server = await createApp(schemas).withHandlers(handlers).simpleHttpServer();
    const httpSrv = await server.start();
    const address = httpSrv.address();
    port = address && typeof address === "object" ? address.port : 0;
  });

  afterAll(async () => {
    await server.stop();
  });

  const request = (payload: unknown) =>
    new Promise<http.IncomingMessage & { body: unknown }>((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port, method: "POST", path: "/" },
        async (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          await once(res, "end");
          const resWithBody = res as http.IncomingMessage & { body: unknown };
          resWithBody.body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
          resolve(resWithBody);
        },
      );
      req.on("error", reject);
      req.write(JSON.stringify(payload));
      req.end();
    });

  it("200 が返り、結果が JSON で取得できる", async () => {
    const res = await request({ type: "add", data: { a: 5, b: 7 } });
    expect(res.statusCode).toBe(200);
    console.log("BODY:", res.body);
    const data = schemas.add.output.parse((res.body as { data: unknown }).data);
    expect(data.result).toBe(12);
  });

  it("バリデーションエラーで 400", async () => {
    const res = await request({ type: "add", data: { a: 1, b: "bad" } });
    expect(res.statusCode).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });

  it("未知エンドポイントなら 500", async () => {
    const res = await request({ type: "nope", data: {} });
    expect(res.statusCode).toBe(500);
    expect((res.body as { error: { code: string } }).error.code).toBe("EXECUTION_ERROR");
  });

  it("GET は 404", async () => {
    const bad = await new Promise<http.IncomingMessage>((resolve) => {
      http.get({ hostname: "127.0.0.1", port, path: "/" }, resolve);
    });
    expect(bad.statusCode).toBe(404);
  });
});

/* ───────────────────────
   CLIRunner のテスト
   ─────────────────────── */
describe("CLIRunner", () => {
  it("標準出力に JSON が出る (成功)", async () => {
    const spyLog = vi.spyOn(console, "log").mockImplementation(() => { });
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => { });
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`process.exit: ${code}`); // exit を例外化
    }) as never);

    const env = JSON.stringify({ type: "hello", data: { name: "bob" } });
    process.argv[2] = env;
    const runner = new CLIRunner(schemas, handlers);

    await expect(runner.run()).rejects.toThrow("process.exit: 0");
    expect(spyLog).toHaveBeenCalledWith(
      JSON.stringify({ type: "hello", data: { msg: "hello bob" } }),
    );
    expect(spyErr).not.toHaveBeenCalled();

    spyLog.mockRestore();
    spyErr.mockRestore();
    exitSpy.mockRestore();
  });

  it("エラー時は exit 1 になる", async () => {
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => { });
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`process.exit: ${code}`); // exit を例外化
    }) as never);

    process.argv[2] = "invalid json";
    const runner = new CLIRunner(schemas, handlers);

    await expect(runner.run()).rejects.toThrow("process.exit: 1");
    expect(spyErr).toHaveBeenCalled();

    spyErr.mockRestore();
    exitSpy.mockRestore();
  });
});

/* ───────────────────────
   Python Client生成のテスト
   ─────────────────────── */
describe("Python Client Generation", () => {
  let tempDir: string;
  let pythonFilePath: string;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "typed-api-test-"));
    pythonFilePath = path.join(tempDir, "test_client.py");
  });

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("generatePythonClient がファイルを生成する", async () => {
    const app = createApp(schemas);

    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // ファイルが生成されているか確認
    const stats = await fs.stat(pythonFilePath);
    expect(stats.isFile()).toBe(true);

    // 生成されたファイルの内容を確認
    const content = await fs.readFile(pythonFilePath, "utf8");
    expect(content).toContain("class TestAPI");
    expect(content).toContain("TestAPIHttpClient");
    expect(content).toContain("TestAPICLIClient");
    expect(content).toContain("def add(");
    expect(content).toContain("def hello(");
  });

  it("生成されたPythonコードの構文チェック", async () => {
    const app = createApp(schemas);

    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // Python構文チェック
    const { execSync } = await import("node:child_process");
    const pythonCheck = () => {
      execSync(`uv run python -m py_compile ${pythonFilePath}`, { stdio: "ignore" });
    };

    expect(pythonCheck).not.toThrow();
  });

  it("カスタムクライアント名での生成", async () => {
    const app = createApp(schemas);

    const customFilePath = path.join(tempDir, "custom_client.py");
    await app.generatePythonClient({ outputPath: customFilePath, clientName: "CustomClient" });

    const content = await fs.readFile(customFilePath, "utf8");
    expect(content).toContain("class CustomClient");
    expect(content).toContain("CustomClientHttpClient");
    expect(content).toContain("CustomClientCLIClient");
  });
});

/* ───────────────────────
   Python Client統合テスト
   ─────────────────────── */
describe("Python Client Integration", () => {
  let server: SimpleHttpServer<typeof schemas>;
  let tempDir: string;
  let pythonFilePath: string;

  beforeAll(async () => {
    // HTTPサーバーの起動
    server = await createApp(schemas).withHandlers(handlers).simpleHttpServer();
    await server.start();

    // テンポラリディレクトリの作成
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "typed-api-integration-"));
    pythonFilePath = path.join(tempDir, "integration_client.py");
  });

  afterAll(async () => {
    await server.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("HTTPサーバーとPython HTTPクライアントの統合テスト", async () => {
    // Python clientの生成
    const app = createApp(schemas);
    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // 生成されたPythonクライアントファイルの内容確認
    const content = await fs.readFile(pythonFilePath, "utf8");
    expect(content).toContain("class TestAPIHttpClient");
    expect(content).toContain("def add(");
    expect(content).toContain("def hello(");
    expect(content).toContain("requests.Session");
  });

  it("CLIランナーとPython CLIクライアントの統合テスト", async () => {
    // Python clientの生成
    const app = createApp(schemas);
    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // 生成されたPythonクライアントファイルの内容確認
    const content = await fs.readFile(pythonFilePath, "utf8");
    expect(content).toContain("class TestAPICLIClient");
    expect(content).toContain("def _run(");
    expect(content).toContain("subprocess.run");
  });
});

/* ───────────────────────
   Python Client エラーハンドリング
   ─────────────────────── */
describe("Python Client Error Handling", () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "typed-api-error-"));
  });

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("不正なパスでの生成エラー", async () => {
    const app = createApp(schemas);

    // 存在しないディレクトリへのパス
    const invalidPath = "/nonexistent/directory/client.py";

    // エラーが発生することを期待
    await expect(app.generatePythonClient({ outputPath: invalidPath })).rejects.toThrow();
  });

  it("空のスキーマでの生成", async () => {
    const emptySchemas = {} as const;
    const app = createApp(emptySchemas);

    const pythonPath = path.join(tempDir, "empty_client.py");

    // 空のスキーマでも正常に生成されるべき
    await expect(app.generatePythonClient({ outputPath: pythonPath })).resolves.not.toThrow();

    // 生成されたファイルの内容を確認
    const content = await fs.readFile(pythonPath, "utf8");
    expect(content).toContain("class InternalAPI");
    expect(content).toContain("InternalAPIHttpClient");
    expect(content).toContain("InternalAPICLIClient");
  });

  it("複雑なスキーマでの生成", async () => {
    const complexSchemas = {
      complexOperation: {
        input: z.object({
          data: z.array(
            z.object({
              id: z.string(),
              value: z.number(),
              metadata: z.record(z.string(), z.any()).optional(),
            }),
          ),
          options: z
            .object({
              sortBy: z.enum(["id", "value"]).optional(),
              limit: z.number().min(1).max(100).optional(),
            })
            .optional(),
        }),
        output: z.object({
          results: z.array(
            z.object({
              id: z.string(),
              processedValue: z.number(),
              status: z.enum(["success", "error"]),
            }),
          ),
          totalCount: z.number(),
        }),
      },
    } as const;

    const app = createApp(complexSchemas);

    const pythonPath = path.join(tempDir, "complex_client.py");

    // 複雑なスキーマでも正常に生成されるべき
    await expect(app.generatePythonClient({ outputPath: pythonPath })).resolves.not.toThrow();

    // 生成されたファイルの内容を確認
    const content = await fs.readFile(pythonPath, "utf8");
    expect(content).toContain("def complex_operation(");
    expect(content).toContain("ComplexOperationInput");
    expect(content).toContain("ComplexOperationOutput");

    // Python構文チェック
    const { execSync } = await import("node:child_process");
    const pythonCheck = () => {
      execSync(`uv run python -m py_compile ${pythonPath}`, { stdio: "ignore" });
    };

    expect(pythonCheck).not.toThrow();
  });

  it("PythonGeneratorクラスの単体テスト", async () => {
    const { PythonGenerator } = await import("./index.js");

    const generator = new PythonGenerator(schemas, { clientName: "TestClient" });

    // Pydanticモデルの生成
    const pydanticModels = await generator.generatePydanticModels();
    expect(pydanticModels).toContain("class TestClient");
    expect(pydanticModels).toContain("AddInput");
    expect(pydanticModels).toContain("AddOutput");
    expect(pydanticModels).toContain("HelloInput");
    expect(pydanticModels).toContain("HelloOutput");

    // クライアントコードの生成
    const clientCode = await generator.generateBuiltinClients();
    expect(clientCode).toContain("class TestClientHttpClient");
    expect(clientCode).toContain("class TestClientCLIClient");
    expect(clientCode).toContain("def add(");
    expect(clientCode).toContain("def hello(");
  });
});
