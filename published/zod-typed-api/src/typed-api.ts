import * as child_process from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as http from "node:http";
import { tmpdir } from "node:os";
import * as path from "node:path";

import type { z } from "zod";
import type { JsonSchema7Type } from "zod-to-json-schema";

/* ========= 型定義 ========= */
/** エンドポイントスキーマの定義 */
export interface EndpointSchema {
  description?: string;
  input: z.AnyZodObject;
  output: z.AnyZodObject;
}
/** エンドポイントスキーマのコレクション */
export interface EndpointSchemas {
  [key: string]: EndpointSchema;
}
/** エンドポイントハンドラーの型 */
export type Handler<TInput, TOutput> = (input: TInput) => Promise<TOutput>;
/** エンドポイントスキーマに対応するハンドラーの型 */
export type HandlersFor<T extends EndpointSchemas> = {
  [K in keyof T]: Handler<z.infer<T[K]["input"]>, z.infer<T[K]["output"]>>;
};

/** RPCリクエストボディの型 */
export type RequestBody = {
  functionName: string;
  params: Record<string, unknown>;
};

/** RPCレスポンスボディの型 */
export type ResponseBody = {
  data: Record<string, unknown>;
};

/** TypedApiからクライアント型を推論するユーティリティ型 */
export type InferApiClient<T> = T extends TypedApi<infer S> ? TypedAPIClient<S> : never;

/** 型安全なAPI定義インターフェース */
export interface TypedApi<T extends EndpointSchemas> {
  schemas: () => T;

  /** Python APIクライアントを生成
   *
   **/
  generatePythonClient(opts?: {
    outputPath?: string;
    clientName?: string;
    targetPythonVersion?: string;
    modelVersion?: string;
  }): Promise<string>;

  /** FastAPI アプリケーションコードを生成
   *
   **/
  generateFastApi(
    outputDir: string,
    endpoint?: string,
  ): Promise<{
    models: string;
    rpc: string;
    handlers: string;
    app: string;
  }>;

  /** API クライアントに変換
   *
   * @param opts.endpoint API URL
   * @returns TypedAPIClient<T> API クライアント
   */
  toApiClient(opts: { endpoint: string }): TypedAPIClient<T>;

  /** モック API クライアントに変換
   *
   * @param handlers 指定しない場合は、各エンドポイントの出力スキーマに基づいてモックデータを生成
   * @returns TypedAPIClient<T> モックAPIクライアント
   **/
  toMockApiClient(handlers?: HandlersFor<T>): TypedAPIClient<T>;

  /** ハンドラーをバインドしてNodeJs上で実行するServerGeneratorを取得
   *
   * @param handlers 各エンドポイントのハンドラーを指定
   * @return ServerGenerator<T> サーバーGenerator
   **/
  toServerGenerator(handlers: HandlersFor<T>): ServerGenerator<T>;
}

/** 
RPCエンドポイントを作成します。

@param schemas - エンドポイントスキーマの定義
@returns TypedApiインスタンス
 */
export function createRpcEndpoint<T extends EndpointSchemas>(schemas: T): TypedApi<T> {
  return {
    /** Python APIクライアントを生成 */
    async generatePythonClient(opts?: {
      outputPath?: string;
      clientName?: string;
      targetPythonVersion?: string;
      modelVersion?: string;
    }): Promise<string> {
      return new PythonGenerator(schemas, opts).generatePythonClient(opts);
    },

    /** FastAPI アプリケーションを生成 */
    async generateFastApi(outputDir: string, endpoint: string = "/rpc") {
      return new PythonGenerator(schemas).generateFastApi(outputDir, endpoint);
    },

    toApiClient(opts: { endpoint: string }): TypedAPIClient<T> {
      return new TypedAPIClientImpl(schemas, opts);
    },

    toMockApiClient(handlers?: HandlersFor<T>): TypedAPIClient<T> {
      return new MockTypedApiClientImpl(schemas, handlers);
    },

    /** ハンドラーをバインドして実行系取得 */
    toServerGenerator(handlers: HandlersFor<T>): ServerGenerator<T> {
      return new ServerGeneratorImpl(schemas, handlers);
    },

    schemas: () => {
      return schemas;
    },
  };
}

/* ========= 公開 API インターフェイス ========= */
/** サーバージェネレーターインターフェース */
export interface ServerGenerator<T extends EndpointSchemas> {
  schemas: T;

  handle<K extends keyof T>(
    endpointName: K,
    input: z.input<T[K]["input"]>,
  ): Promise<z.output<T[K]["output"]>>;

  toNodeServer(): SimpleHttpServer<T>;
  toHonoApp(prefix?: string): Promise<import("hono").Hono>;
  toCli(): Promise<CLIRunner<T>>;
}

class ServerGeneratorImpl<T extends EndpointSchemas> implements ServerGenerator<T> {
  constructor(
    public schemas: T,
    private handlers: HandlersFor<T>,
  ) {}

  async handle<K extends keyof T>(
    endpointName: K,
    input: z.input<T[K]["input"]>,
  ): Promise<z.output<T[K]["output"]>> {
    if (!this.schemas[endpointName]) throw new Error(`Unknown endpoint: ${String(endpointName)}`);
    const vIn = this.schemas[endpointName].input.parse(input);
    const res = await this.handlers[endpointName](vIn);
    return this.schemas[endpointName].output.parse(res);
  }

  toNodeServer(): SimpleHttpServer<T> {
    return new SimpleHttpServer(this.schemas, this.handlers);
  }
  async toCli() {
    return new CLIRunner(this.schemas, this.handlers);
  }

  async toHonoApp(prefix = "") {
    const { Hono } = await import("hono");
    const app = new Hono();
    const route = prefix || "/";
    app.post(route, async (c) => {
      const body: RequestBody = await c.req.json();
      const data = await this.handle(body.functionName, body.params);
      return c.json({ data } satisfies ResponseBody);
    });
    return app;
  }
}

/** 型安全なAPIクライアントインターフェース */
export interface TypedAPIClient<T extends EndpointSchemas> {
  request<K extends keyof T>(
    functionName: K,
    input: z.input<T[K]["input"]>,
    init?: Omit<RequestInit, "method" | "body">,
  ): Promise<z.output<T[K]["output"]>>;
}

/** 型安全なAPIクライアントの実装 */
export class TypedAPIClientImpl<T extends EndpointSchemas> implements TypedAPIClient<T> {
  private endpoint: string;

  constructor(
    private schemas: T,
    opts: { endpoint: string },
  ) {
    this.endpoint = opts.endpoint;
  }

  async request<K extends keyof T>(
    functionName: K,
    input: z.input<T[K]["input"]>,
    init?: Omit<RequestInit, "method" | "body">,
  ): Promise<z.output<T[K]["output"]>> {
    if (!this.schemas[functionName]) {
      throw new Error(`Unknown endpoint: ${String(functionName)}`);
    }

    const params = this.schemas[functionName].input.parse(input);
    const body: RequestBody = { functionName: String(functionName), params };
    const headers = {
      "Content-Type": "application/json",
      ...init?.headers,
    };
    const res = await fetch(this.endpoint, {
      ...init,
      headers,
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`HTTP error! status: ${res.status}`);
    }
    const json = (await res.json()) as ResponseBody;
    return this.schemas[functionName].output.parse(json.data);
  }
}

/** モックAPIクライアントの実装 */
export class MockTypedApiClientImpl<T extends EndpointSchemas> implements TypedAPIClient<T> {
  constructor(
    private schemas: T,
    private handlers?: HandlersFor<T>,
  ) {}

  async request<K extends keyof T>(
    functionName: K,
    input: z.input<T[K]["input"]>,
    _init?: Omit<RequestInit, "method" | "body">,
  ): Promise<z.output<T[K]["output"]>> {
    if (!this.schemas[functionName]) {
      throw new Error(`Unknown endpoint: ${String(functionName)}`);
    }
    const handlers =
      this.handlers ??
      (Object.fromEntries(
        Object.keys(this.schemas).map((ep) => [
          ep,
          async (input: z.input<T[typeof ep]["input"]>) => {
            this.schemas[ep].input.parse(input);
            const { generateMock } = await import("@anatine/zod-mock");
            return generateMock(this.schemas[ep].output);
          },
        ]),
      ) as HandlersFor<T>);

    const params = this.schemas[functionName].input.parse(input);
    return handlers[functionName](params);
  }
}

/* ========= Python クライアント生成 ========= */
/** Pythonコードジェネレーター */
export class PythonGenerator {
  private clientName: string;
  constructor(
    private schemas: EndpointSchemas,
    private options?: { clientName?: string },
  ) {
    this.clientName = this.options?.clientName || "InternalAPI";
  }

  public async generatePythonClient(opts?: {
    outputPath?: string;
    clientName?: string;
    targetPythonVersion?: string;
    modelVersion?: string;
  }): Promise<string> {
    const gen = new PythonGenerator(this.schemas, opts);
    const pydanticCode = await gen.generatePydanticModels({
      targetPythonVersion: opts?.targetPythonVersion,
      outputModelType: opts?.modelVersion,
    });
    const builtinClientCode = await gen.generateBuiltinClients();
    const code = `${pydanticCode}

${builtinClientCode}
`;
    if (opts?.outputPath) {
      const outputPath = opts?.outputPath;
      await fs.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.writeFile(outputPath, code);
      console.log(`Python client generated -> ${outputPath}`);
    }
    return code;
  }

  async generatePydanticModels(options?: {
    targetPythonVersion?: string;
    outputModelType?: string;
  }): Promise<string> {
    const { zodToJsonSchema } = await import("zod-to-json-schema");

    const workDir = await fs.mkdtemp(path.join(tmpdir(), `z2py-${randomUUID()}-`));
    try {
      const defs: Record<string, JsonSchema7Type> = {};
      Object.entries(this.schemas).forEach(([ep, s]) => {
        defs[`${ep}Input`] = zodToJsonSchema(s.input);
        defs[`${ep}Output`] = zodToJsonSchema(s.output);
      });
      const jsonSchema = {
        $schema: "http://json-schema.org/draft-07/schema#",
        definitions: defs,
      };
      const jsonPath = path.join(workDir, "schema.json");
      await fs.writeFile(jsonPath, JSON.stringify(jsonSchema, null, 2));

      const pyPath = path.join(workDir, "models.py");
      child_process.execFileSync(
        "uvx",
        [
          "--from",
          "datamodel-code-generator",
          "datamodel-codegen",
          "--custom-file-header",
          `# DO NOT EDIT: This file is auto-generated`,
          "--use-subclass-enum",
          "--input",
          jsonPath,
          "--input-file-type",
          "jsonschema",
          "--output",
          pyPath,
          "--class-name",
          `${this.clientName}Models`,
          "--target-python-version",
          options?.targetPythonVersion || "3.10",
          "--output-model-type",
          options?.outputModelType || "pydantic_v2.BaseModel",
        ],
        { stdio: "inherit" },
      );

      return await fs.readFile(pyPath, "utf8");
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }

  async generateBuiltinClients(): Promise<string> {
    const httpMethods = Object.keys(this.schemas)
      .map((ep) => {
        const inp = `${this.toClassName(ep)}Input`;
        const out = `${this.toClassName(ep)}Output`;
        const meth = this.camelToSnake(ep);
        return `
    def ${meth}(self, input_data: ${inp}) -> ${out}:
        body = {"functionName": "${ep}", "params": input_data.model_dump()}
        res = self.session.post(self.base_url, json=body)
        res.raise_for_status()
        return ${out}(**res.json()["data"])`;
      })
      .join("\n");

    const cliMethods = Object.keys(this.schemas)
      .map((ep) => {
        const inp = `${this.toClassName(ep)}Input`;
        const out = `${this.toClassName(ep)}Output`;
        const meth = this.camelToSnake(ep);
        return `
    def ${meth}(self, input_data: ${inp}) -> ${out}:
        body = {"functionName": "${ep}", "params": input_data.model_dump()}
        result = self._run(body)
        return ${out}(**result["data"])`;
      })
      .join("\n");

    const clientCode = `
class ${this.clientName}HttpClient:
    def __init__(self, base_url: str):
        import requests

        self.base_url = base_url
        self.session = requests.Session()
${httpMethods}

class ${this.clientName}CLIClient:
    def __init__(self, commands: list[str]):
        self.commands = commands

    def _run(self, env: dict) -> dict:
        import subprocess
        import json

        proc = subprocess.run(
            [*self.commands, json.dumps(env)],
            capture_output=True, text=True
        )
        if proc.returncode != 0:
            raise RuntimeError(f"cmd failed: {proc.stderr}")
        return json.loads(proc.stdout)
${cliMethods}
`;
    return clientCode;
  }

  public async generateFastApi(outputBaseDir?: string, endpoint: string = "/rpc") {
    const modelsCode = await this.generatePydanticModels();
    const rpcCode = await generateFastApiRpcEndpoint(this.schemas, endpoint);
    const handlerTemplatecode = await generateFastApiImplementation(this.schemas);
    const appExampleCode = await generateFastApiApp();

    const writeIfNotExists = async (filePath: string, content: string) => {
      if (!existsSync(filePath)) {
        await fs.writeFile(filePath, content);
      }
    };

    if (outputBaseDir) {
      const outputDir = path.join(outputBaseDir, "generated", "rpc");
      const outputTemplateDir = path.join(outputDir, "templates");
      await fs.rm(outputDir, { recursive: true, force: true });
      await fs.mkdir(outputDir, { recursive: true });
      await fs.mkdir(outputTemplateDir, { recursive: true });
      await fs.writeFile(path.join(outputDir, "models.py"), modelsCode);
      await fs.writeFile(path.join(outputDir, "router.py"), rpcCode);

      await writeIfNotExists(path.join(outputBaseDir, "handlers.py"), handlerTemplatecode);
      await fs.writeFile(path.join(outputTemplateDir, "handlers.py.template"), handlerTemplatecode);

      await writeIfNotExists(path.join(outputBaseDir, "app.py"), appExampleCode);
      await fs.writeFile(path.join(outputTemplateDir, "app.py.template"), appExampleCode);
    }

    return {
      models: modelsCode,
      rpc: rpcCode,
      handlers: handlerTemplatecode,
      app: appExampleCode,
    };
  }

  /* camelCase → snake_case */
  private camelToSnake(str: string): string {
    return str
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
      .toLowerCase();
  }

  private toClassName(ep: string): string {
    return ep[0].toUpperCase() + ep.slice(1);
  }
}

/* ========= 内蔵 HTTP サーバー (1 エンドポイント) ========= */
/** シンプルHTTPサーバーの実装 */
export class SimpleHttpServer<T extends EndpointSchemas> {
  private server: http.Server | null = null;
  constructor(
    private schemas: T,
    private handlers: HandlersFor<T>,
  ) {}

  async start(port = 0): Promise<http.Server> {
    const server = http.createServer(async (req, res) => {
      if (req.method !== "POST") {
        res.writeHead(404);
        res.end();
        console.log(
          JSON.stringify({
            method: req.method,
            url: req.url,
            message: "Method not allowed",
            status: 404,
          }),
        );
        return;
      }

      /* ---- DoS: 1 MB サイズ制限 ---- */
      const MAX = 1_048_576;
      let body = "";
      req.on("data", (ch) => {
        body += ch;
        if (body.length > MAX) {
          res.writeHead(413);
          res.end(JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE" } }));
          req.destroy();
        }
      });
      req.on("end", async () => {
        try {
          const parsedBody: RequestBody = JSON.parse(body);
          const ep = parsedBody.functionName;
          if (!ep || !this.schemas[ep]) throw new Error(`Unknown endpoint: ${ep}`);

          const input = this.schemas[ep].input.safeParse(parsedBody.params);
          if (!input.success) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({ error: { code: "VALIDATION_ERROR", message: input.error.message } }),
            );
            console.log(JSON.stringify({ type: ep, error: input.error.message, status: 400 }));
            return;
          }

          const output = await this.handlers[ep](input.data);
          const validated = this.schemas[ep].output.parse(output);
          const resp: ResponseBody = { data: validated };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(resp));
          console.log(JSON.stringify({ resp, status: 200 }));
        } catch (e) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: {
                code: "EXECUTION_ERROR",
                message: e instanceof Error ? e.message : String(e),
              },
            }),
          );
          console.log(
            JSON.stringify({
              status: 500,
              error: { message: e instanceof Error ? e.message : String(e) },
            }),
            e,
          );
        }
      });
    });
    this.server = server;

    return new Promise((r) =>
      server.listen(port, () => {
        const actualPort = (server.address() as { port?: number })?.port || port;
        console.log(`HTTP server listening on :${actualPort}`);
        r(server);
      }),
    );
  }

  async stop(): Promise<void> {
    return new Promise((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}

/* ========= CLI ランナー (1 引数 = env json) ========= */
/** CLIランナーの実装 */
export class CLIRunner<T extends EndpointSchemas> {
  constructor(
    private schemas: T,
    private handlers: HandlersFor<T>,
  ) {}
  async run(): Promise<void> {
    const arg = process.argv[2];
    if (!arg) {
      console.error("Usage: <json-value>");
      process.exit(1);
    }
    try {
      const env = JSON.parse(arg);
      const ep = env.functionName;
      if (!this.schemas[ep]) throw new Error(`Unknown endpoint: ${ep}`);
      const input = this.schemas[ep].input.parse(env.params);
      const out = await this.handlers[ep](input);
      const validated = this.schemas[ep].output.parse(out);
      const resp: ResponseBody = { data: validated };
      console.log(JSON.stringify(resp));
      process.exit(0);
    } catch (e) {
      // Don't catch process.exit errors from tests
      if (e instanceof Error && e.message.startsWith("process.exit: ")) {
        throw e;
      }
      console.error(
        JSON.stringify({ error: { message: e instanceof Error ? e.message : String(e) } }),
      );
      process.exit(1);
    }
  }
}

const generateFastApiRpcEndpoint = async (api: EndpointSchemas, endpoint: string) => {
  let code = `from __future__ import annotations
import logging
from fastapi import APIRouter, HTTPException
from typing import Callable, Any, TypeVar, Protocol
from pydantic import BaseModel, ValidationError
from .models import (
  ${getAllPythonModelNames(api).join(",\n  ")}
)

log = logging.getLogger(__name__)
router = APIRouter()

# RPC関数の型定義
F = TypeVar('F', bound=Callable)

class RpcRequest(BaseModel):
    functionName: str
    params: dict[str, Any]

class RpcResponse(BaseModel):
    data: Any | None = None

# ハンドラーの型定義（型ヒント用）
`;

  // 各関数のProtocolを生成
  Object.entries(api).forEach(([funcName, funcDef]) => {
    const typeName = funcName[0].toUpperCase() + funcName.slice(1);
    if (funcDef.input) {
      code += `
class ${typeName}_Handler(Protocol):
    async def __call__(self, params: ${typeName}Input) -> ${typeName}Output: ...
`;
    } else {
      code += `
class ${typeName}_Handler(Protocol):
    async def __call__(self) -> ${typeName}Output: ...
`;
    }
  });

  code += `
# 登録された関数
_handlers: dict[str, Callable] = {}

def register(name: str) -> Callable[[F], F]:
    """デコレータとして使用"""
    def decorator(func: F) -> F:
        _handlers[name] = func
        return func
    return decorator

@router.post("${endpoint}", response_model=RpcResponse)
async def rpc_endpoint(request: RpcRequest) -> RpcResponse:
    """統一RPCエンドポイント"""
    if request.functionName not in _handlers:
        raise HTTPException(status_code=404, detail=f"Function '{request.functionName}' not found")
    
    handler = _handlers[request.functionName]
    log.debug(f"Handling request for function: {request.functionName}, handler: {handler}")
    
    try:`;

  Object.entries(api).forEach(([funcName, _]) => {
    const typeName = funcName[0].toUpperCase() + funcName.slice(1);
    code += `
        if request.functionName == "${funcName}":
            params = ${typeName}Input(**request.params)
            result = await handler(params)
            if isinstance(result, ${typeName}Output):
                return RpcResponse(data=result.model_dump())
            else:
                validated = ${typeName}Output(**result)
                return RpcResponse(data=validated.model_dump())
`;
  });
  code += `
    except ValidationError as e:
        raise HTTPException(status_code=400, detail=f"Validation error: {e.errors()}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

    raise HTTPException(status_code=500, detail="Unknown error occurred")
    
`;

  return code;
};

const generateFastApiImplementation = async (
  api: EndpointSchemas,
  generatedImportPath: string = "generated.rpc",
) => {
  let code = `from __future__ import annotations
from .${generatedImportPath}.router import register
from .${generatedImportPath}.models import (
  ${getAllPythonModelNames(api).join(",\n  ")}
)

`;
  Object.entries(api).forEach(([funcName, funcDef]) => {
    const typeName = funcName[0].toUpperCase() + funcName.slice(1);
    const desc = funcDef.description ? `${funcDef.description}` : `# ${typeName}の実装`;

    code += `async def ${funcName}(params: ${typeName}Input) -> ${typeName}Output:
    """
    ${desc}
    
    Args:
        params: ${typeName}Input - 入力パラメータ
    
    Returns:
        ${typeName}Output - 処理結果
    """
    raise NotImplementedError("This function is not implemented yet")


`;
  });

  const registrationLines = Object.keys(api).map((ep) => `register("${ep}")(${ep})`);
  code += `def register_handlers():
    """ハンドラーを登録"""
    ${registrationLines.join("\n    ")}
`;

  return code;
};

// FastAPIアプリケーションを生成
const generateFastApiApp = async (generatedImportPath: string = "generated.rpc") => {
  const code = `import os
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .${generatedImportPath}.router import router

from .handlers import register_handlers

register_handlers()

app = FastAPI(
    title="RPC API",
    description="Type-safe RPC API generated from Zod schemas",
    version="1.0.0"
)

if os.getenv("ENVIRONMENT") == "development":
  # CORS設定（開発用）
  app.add_middleware(
      CORSMiddleware,
      allow_origins=["*"],
      allow_methods=["*"],
      allow_headers=["*"],
  )

# RPCルーターを登録
app.include_router(router)

@app.get("/health")
async def health():
    """ヘルスチェック"""
    return {"status": "ok"}


class HealthCheckFilter(logging.Filter):
    "/healthエンドポイントの200応答ログをフィルタする"

    def filter(self, record: logging.LogRecord) -> bool:
        is200 = record.getMessage().endswith("200")
        isHealth = record.getMessage().find("/health") != -1
        return not (is200 and isHealth)


logging.getLogger("uvicorn.access").addFilter(HealthCheckFilter())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)
`;

  return code;
};

const getAllPythonModelNames = (api: EndpointSchemas): string[] => {
  return Object.keys(api).flatMap((ep) => {
    const typeName = ep[0].toUpperCase() + ep.slice(1);
    return [`${typeName}Input`, `${typeName}Output`];
  });
};
