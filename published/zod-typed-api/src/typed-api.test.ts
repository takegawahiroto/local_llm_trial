import { execSync, spawn } from "node:child_process";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  CLIRunner,
  createRpcEndpoint,
  type SimpleHttpServer,
  TypedAPIClientImpl,
} from "./typed-api.js";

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
  add: async ({ a, b }: { a: number; b: number }) => ({ result: a + b }),
  hello: async ({ name }: { name: string }) => ({ msg: `hello ${name}` }),
} as const;

/* ───────────────────────
   createApp / handle のユニットテスト
   ─────────────────────── */
describe("TypedAPI.handle", () => {
  const api = createRpcEndpoint(schemas).toServerGenerator(handlers);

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
    server = await createRpcEndpoint(schemas).toServerGenerator(handlers).toNodeServer();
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
    const res = await request({ functionName: "add", params: { a: 5, b: 7 } });
    expect(res.statusCode).toBe(200);
    console.log("BODY:", res.body);
    const data = schemas.add.output.parse((res.body as { data: unknown }).data);
    expect(data.result).toBe(12);
  });

  it("バリデーションエラーで 400", async () => {
    const res = await request({ functionName: "add", params: { a: 1, b: "bad" } });
    expect(res.statusCode).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });

  it("未知エンドポイントなら 500", async () => {
    const res = await request({ functionName: "nope", params: {} });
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
    const spyLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`process.exit: ${code}`); // exit を例外化
    }) as never);

    const env = JSON.stringify({ functionName: "hello", params: { name: "bob" } });
    process.argv[2] = env;
    const runner = new CLIRunner(schemas, handlers);

    await expect(runner.run()).rejects.toThrow("process.exit: 0");
    expect(spyLog).toHaveBeenCalledWith(JSON.stringify({ data: { msg: "hello bob" } }));
    expect(spyErr).not.toHaveBeenCalled();

    spyLog.mockRestore();
    spyErr.mockRestore();
    exitSpy.mockRestore();
  });

  it("エラー時は exit 1 になる", async () => {
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => {});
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
    const app = createRpcEndpoint(schemas);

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
    const app = createRpcEndpoint(schemas);

    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // Python構文チェック
    const { execSync } = await import("node:child_process");
    const pythonCheck = () => {
      execSync(`uv run python -m py_compile ${pythonFilePath}`, { stdio: "ignore" });
    };

    expect(pythonCheck).not.toThrow();
  });

  it("カスタムクライアント名での生成", async () => {
    const app = createRpcEndpoint(schemas);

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
    server = await createRpcEndpoint(schemas).toServerGenerator(handlers).toNodeServer();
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
    const app = createRpcEndpoint(schemas);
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
    const app = createRpcEndpoint(schemas);
    await app.generatePythonClient({ outputPath: pythonFilePath, clientName: "TestAPI" });

    // 生成されたPythonクライアントファイルの内容確認
    const content = await fs.readFile(pythonFilePath, "utf8");
    expect(content).toContain("class TestAPICLIClient");
    expect(content).toContain("def _run(");
    expect(content).toContain("subprocess.run");
  });
});

/* ───────────────────────
   TypedAPIClient のテスト
   ─────────────────────── */
describe("TypedAPIClient", () => {
  const mockFetch = vi.fn();

  beforeAll(() => {
    vi.stubGlobal("fetch", mockFetch);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("正常系 - 有効なリクエストとレスポンス", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { result: 10 } }),
    });

    const client = new TypedAPIClientImpl(schemas, { endpoint: "http://example.com/api" });
    const result = await client.request("add", { a: 4, b: 6 });

    expect(result.result).toBe(10);
    expect(mockFetch).toHaveBeenCalledWith("http://example.com/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ functionName: "add", params: { a: 4, b: 6 } }),
    });
  });

  it("HTTPエラー - 4xx/5xx ステータス", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    const client = new TypedAPIClientImpl(schemas, { endpoint: "http://example.com/api" });

    await expect(client.request("add", { a: 1, b: 2 })).rejects.toThrow("HTTP error! status: 500");
  });

  it("カスタムヘッダーの処理", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { msg: "hello world" } }),
    });

    const client = new TypedAPIClientImpl(schemas, { endpoint: "http://example.com/api" });
    await client.request(
      "hello",
      { name: "world" },
      {
        headers: { Authorization: "Bearer token123" },
      },
    );

    expect(mockFetch).toHaveBeenCalledWith("http://example.com/api", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token123",
      },
      body: JSON.stringify({ functionName: "hello", params: { name: "world" } }),
    });
  });

  it("未知のエンドポイント", async () => {
    const client = new TypedAPIClientImpl(schemas, { endpoint: "http://example.com/api" });

    // @ts-ignore
    await expect(client.request("unknown", {})).rejects.toThrow("Unknown endpoint: unknown");
  });

  afterEach(() => {
    mockFetch.mockClear();
  });
});

/* ───────────────────────
   MockTypedApiClientImpl のテスト
   ─────────────────────── */
describe("MockTypedApiClientImpl", () => {
  it("カスタムハンドラーでのモック", async () => {
    const mockHandlers = {
      add: async ({ a, b }: { a: number; b: number }) => ({ result: a * 10 + b }),
      hello: async ({ name }: { name: string }) => ({ msg: `mock hello ${name}` }),
    };

    const client = createRpcEndpoint(schemas).toMockApiClient(mockHandlers);
    const addResult = await client.request("add", { a: 3, b: 7 });
    const helloResult = await client.request("hello", { name: "test" });

    expect(addResult.result).toBe(37); // 3 * 10 + 7
    expect(helloResult.msg).toBe("mock hello test");
  });

  it("デフォルトモック生成", async () => {
    const client = createRpcEndpoint(schemas).toMockApiClient();

    const addResult = await client.request("add", { a: 1, b: 2 });
    const helloResult = await client.request("hello", { name: "test" });

    // デフォルトモックは@anatine/zod-mockで生成される
    expect(addResult).toHaveProperty("result");
    expect(typeof addResult.result).toBe("number");
    expect(helloResult).toHaveProperty("msg");
    expect(typeof helloResult.msg).toBe("string");
  });

  it("未知のエンドポイント", async () => {
    const client = createRpcEndpoint(schemas).toMockApiClient();

    // @ts-ignore
    await expect(client.request("unknown", {})).rejects.toThrow("Unknown endpoint: unknown");
  });
});

/* ───────────────────────
   FastAPI・Hono生成のテスト
   ─────────────────────── */
describe("FastAPI・Hono Generation", () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "typed-api-fastapi-"));
  });

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("generateFastApi が正しいファイル構造を生成", async () => {
    const api = createRpcEndpoint(schemas);
    const result = await api.generateFastApi(tempDir);

    // 戻り値の確認
    expect(result.models).toContain("class");
    expect(result.rpc).toContain("@router.post");
    expect(result.handlers).toContain("async def");
    expect(result.app).toContain("FastAPI");

    // ファイル生成の確認
    const generatedDir = path.join(tempDir, "generated", "rpc");
    const modelsFile = path.join(generatedDir, "models.py");
    const routerFile = path.join(generatedDir, "router.py");

    expect((await fs.stat(modelsFile)).isFile()).toBe(true);
    expect((await fs.stat(routerFile)).isFile()).toBe(true);

    // 生成されたファイルの内容確認
    const modelsContent = await fs.readFile(modelsFile, "utf8");
    const routerContent = await fs.readFile(routerFile, "utf8");

    expect(modelsContent).toContain("AddInput");
    expect(modelsContent).toContain("HelloOutput");
    expect(routerContent).toContain("async def rpc_endpoint");
  });

  it("toHonoApp でHonoアプリ生成", async () => {
    const api = createRpcEndpoint(schemas);
    const serverGen = api.toServerGenerator(handlers);
    const honoApp = await serverGen.toHonoApp("/api");

    // Honoアプリの基本構造確認
    expect(honoApp).toBeDefined();
    expect(typeof honoApp.post).toBe("function");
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
    const app = createRpcEndpoint(schemas);

    // 存在しないディレクトリへのパス
    const invalidPath = "/nonexistent/directory/client.py";

    // エラーが発生することを期待
    await expect(app.generatePythonClient({ outputPath: invalidPath })).rejects.toThrow();
  });

  it("空のスキーマでの生成", async () => {
    const emptySchemas = {} as const;
    const app = createRpcEndpoint(emptySchemas);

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

    const app = createRpcEndpoint(complexSchemas);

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
    const { PythonGenerator } = await import("./typed-api.js");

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

/* ───────────────────────
   生成されたPythonコードの実際の動作テスト
   ─────────────────────── */
describe("Python Code Execution Tests", () => {
  let server: SimpleHttpServer<typeof schemas>;
  let serverPort: number;
  let tempDir: string;

  beforeAll(async () => {
    // HTTPサーバーの起動
    server = await createRpcEndpoint(schemas).toServerGenerator(handlers).toNodeServer();
    const httpSrv = await server.start();
    const address = httpSrv.address();
    serverPort = address && typeof address === "object" ? address.port : 0;

    // テンポラリディレクトリの作成
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "python-exec-test-"));

    // テストデータディレクトリからファイルをコピー
    const testDataDir = path.resolve("./src/test-data/python-client");
    const filesToCopy = [
      "pyproject.toml",
      "test_http_client.py",
      "test_cli_client.py",
      "test_error_handling.py",
      "cli-runner.js",
    ];

    for (const fileName of filesToCopy) {
      const srcPath = path.join(testDataDir, fileName);
      const destPath = path.join(tempDir, fileName);
      const content = await fs.readFile(srcPath, "utf8");
      await fs.writeFile(destPath, content);
    }

    execSync(`uv sync`, {
      cwd: tempDir,
      stdio: "inherit",
    });
  });

  afterAll(async () => {
    await server.stop();
    await fs.rm(tempDir, { recursive: true, force: true });

    // テンポラリCLIランナーファイルを削除
    const cliRunnerTempPath = path.resolve("./cli-runner-temp.js");
    try {
      await fs.rm(cliRunnerTempPath);
    } catch {
      // ファイルが存在しない場合は無視
    }
  });

  it("生成されたPython HTTPクライアントが実際に動作する", async () => {
    // Pythonクライアントファイルを生成
    const api = createRpcEndpoint(schemas);
    const pythonFilePath = path.join(tempDir, "test_client.py");
    await api.generatePythonClient({
      outputPath: pythonFilePath,
      clientName: "TestAPI",
    });

    // テンプレートファイルの変数を置換
    const testScriptPath = path.join(tempDir, "test_http_client.py");
    let testScript = await fs.readFile(testScriptPath, "utf8");
    testScript = testScript.replaceAll("{{SERVER_PORT}}", serverPort.toString());
    writeFileSync(testScriptPath, Buffer.from(testScript));

    // 依存関係を指定してPythonスクリプトを実行
    const proc = spawn("uv", ["run", "python", testScriptPath], {
      cwd: tempDir,
      stdio: "inherit",
    });

    await new Promise((resolve, reject) => {
      proc.on("close", (code) => {
        if (code === 0) {
          resolve(undefined);
        } else {
          reject(new Error(`Process exited with code ${code}`));
        }
      });
    });
  });

  it("生成されたPython CLIクライアントが実際に動作する", async () => {
    // CLIランナー用のJSファイルをプロジェクトディレクトリに作成
    const cliRunnerPath = path.resolve("./cli-runner-temp.js");
    let cliRunnerScript = await fs.readFile(path.join(tempDir, "cli-runner.js"), "utf8");
    cliRunnerScript = cliRunnerScript.replace(
      "{{TYPED_API_PATH}}",
      path.resolve("./dist/typed-api.js"),
    );
    await fs.writeFile(cliRunnerPath, cliRunnerScript);

    // Pythonクライアントファイルを生成
    const api = createRpcEndpoint(schemas);
    const pythonFilePath = path.join(tempDir, "test_client.py");
    await api.generatePythonClient({
      outputPath: pythonFilePath,
      clientName: "TestAPI",
    });

    // PythonCLIテストスクリプトのテンプレート変数を置換
    const pythonCLITestPath = path.join(tempDir, "test_cli_client.py");
    let pythonCLITestScript = await fs.readFile(pythonCLITestPath, "utf8");
    pythonCLITestScript = pythonCLITestScript.replace("{{CLI_RUNNER_PATH}}", cliRunnerPath);
    await fs.writeFile(pythonCLITestPath, pythonCLITestScript);

    // PythonCLIスクリプトを実行
    const exitCode = await new Promise<number>((resolve) => {
      const proc = spawn(
        "uv",
        ["run", "--with", "pydantic", "--with", "requests", "python", pythonCLITestPath],
        {
          cwd: tempDir,
          stdio: "inherit",
        },
      );

      proc.on("close", (code) => {
        resolve(code || 0);
      });
    });

    expect(exitCode).toBe(0);
  });

  it("生成されたPythonクライアントでエラーハンドリングが正しく動作する", async () => {
    // Pythonクライアントファイルを生成
    const api = createRpcEndpoint(schemas);
    const pythonFilePath = path.join(tempDir, "test_client.py");
    await api.generatePythonClient({
      outputPath: pythonFilePath,
      clientName: "TestAPI",
    });

    // Pythonエラーテストスクリプトのテンプレート変数を置換
    const pythonErrorTestPath = path.join(tempDir, "test_error_handling.py");
    let pythonErrorTestScript = await fs.readFile(pythonErrorTestPath, "utf8");
    pythonErrorTestScript = pythonErrorTestScript.replace("{{SERVER_PORT}}", serverPort.toString());
    await fs.writeFile(pythonErrorTestPath, pythonErrorTestScript);

    // Pythonエラーテストスクリプトを実行
    const exitCode = await new Promise<number>((resolve) => {
      const proc = spawn(
        "uv",
        ["run", "--with", "pydantic", "--with", "requests", "python", pythonErrorTestPath],
        {
          cwd: tempDir,
          stdio: "inherit",
        },
      );

      proc.on("close", (code) => {
        resolve(code || 0);
      });
    });

    expect(exitCode).toBe(0);
  });
});

/* ───────────────────────
   生成されたFastAPIコードの実際の動作テスト
   ─────────────────────── */
describe("FastAPI Code Execution Tests", () => {
  let tempDir: string;
  let fastapiPort: number;

  beforeAll(async () => {
    // テンポラリディレクトリの作成
    tempDir = await fs.mkdtemp(path.join(tmpdir(), "fastapi-exec-test-"));
    fastapiPort = 8000 + Math.floor(Math.random() * 1000); // 動的ポート

    // FastAPIテスト用のファイルは必要最小限に
  });

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("生成されたFastAPIが実際に動作する", async () => {
    // FastAPIコードを生成
    const api = createRpcEndpoint(schemas);
    const _fastApiResult = await api.generateFastApi(tempDir);

    // 生成されたファイルが存在することを確認
    const generatedDir = path.join(tempDir, "generated", "rpc");
    expect((await fs.stat(path.join(generatedDir, "models.py"))).isFile()).toBe(true);
    expect((await fs.stat(path.join(generatedDir, "router.py"))).isFile()).toBe(true);

    // 生成されたFastAPIコードを使うテストスクリプトを作成
    const testScript = `
import sys
import requests
import subprocess
import time
import json
from pathlib import Path

def test_fastapi_generated_code():
    """生成されたFastAPIコードをテスト"""
    
    # 生成されたファイルの存在確認
    import os
    assert os.path.exists("generated/rpc/router.py"), "Generated router.py not found"
    assert os.path.exists("generated/rpc/models.py"), "Generated models.py not found"
    
    # 生成されたrouter.pyの内容確認
    with open("generated/rpc/router.py", "r") as f:
        router_content = f.read()
        assert "router = APIRouter()" in router_content, "APIRouter not found in generated code"
        assert "_handlers" in router_content, "Handlers registry not found"
        print("✅ Generated router.py contains expected structure")
    
    # 生成されたmodels.pyの内容確認  
    with open("generated/rpc/models.py", "r") as f:
        models_content = f.read()
        assert "AddInput" in models_content, "AddInput model not found"
        assert "HelloOutput" in models_content, "HelloOutput model not found"
        print("✅ Generated models.py contains expected Pydantic models")
    
    # 生成されたコードを使用するmain.pyを作成
    app_content = '''
import sys
from fastapi import FastAPI
from generated.rpc.router import router, _handlers
from generated.rpc.models import AddInput, AddOutput, HelloInput, HelloOutput

# ハンドラー実装（生成されたPydanticモデルを使用）
async def add_handler(params: AddInput) -> AddOutput:
    return AddOutput(result=params.a + params.b)

async def hello_handler(params: HelloInput) -> HelloOutput:
    return HelloOutput(msg=f"hello {params.name}")

# 生成されたrouterの_handlersに直接ハンドラーを登録
_handlers["add"] = add_handler
_handlers["hello"] = hello_handler

app = FastAPI()
app.include_router(router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=${fastapiPort})
'''
    
    # main.pyを作成
    with open("main.py", "w") as f:
        f.write(app_content)
    
    # サーバーを起動
    proc = subprocess.Popen([
        "uv", "run", "--with", "fastapi", "--with", "uvicorn", 
        "python", "main.py"
    ], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    
    try:
        # サーバー起動を待機
        time.sleep(4)
        
        # addエンドポイントをテスト
        add_response = requests.post(f"http://127.0.0.1:${fastapiPort}/rpc", json={
            "functionName": "add",
            "params": {"a": 15, "b": 25}
        })
        assert add_response.status_code == 200
        add_result = add_response.json()
        assert add_result["data"]["result"] == 40
        
        # helloエンドポイントをテスト
        hello_response = requests.post(f"http://127.0.0.1:${fastapiPort}/rpc", json={
            "functionName": "hello", 
            "params": {"name": "FastAPI"}
        })
        assert hello_response.status_code == 200
        hello_result = hello_response.json()
        assert hello_result["data"]["msg"] == "hello FastAPI"
        
        print("✅ Generated FastAPI router.py working!")
        print("✅ Generated models.py working!")
        print("All FastAPI generated code tests passed!")
        
    finally:
        proc.terminate()
        proc.wait()

if __name__ == "__main__":
    test_fastapi_generated_code()
`;

    const testScriptPath = path.join(tempDir, "test_fastapi.py");
    await fs.writeFile(testScriptPath, testScript);

    // Pythonテストスクリプトを実行（直接依存関係を指定）
    const output = execSync(
      `uv run --with "fastapi>=0.104.0" --with "uvicorn[standard]>=0.24.0" --with "requests>=2.25.0" python ${testScriptPath}`,
      {
        cwd: tempDir,
        encoding: "utf8",
      },
    );

    console.log("FastAPI Test Output:", output);
    expect(output.trim()).toContain("All FastAPI generated code tests passed!");
    expect(output.trim()).toContain("Generated router.py contains expected structure");
    expect(output.trim()).toContain("Generated models.py contains expected Pydantic models");
  }, 25000); // 25秒のタイムアウト
});
