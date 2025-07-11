import * as child_process from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as http from "node:http";
import { tmpdir } from "node:os";
import * as path from "node:path";
import type { z } from "zod";
import type { JsonSchema7Type } from "zod-to-json-schema";

/* ========= 型定義 ========= */
export interface EndpointSchema {
  input: z.AnyZodObject;
  output: z.AnyZodObject;
}
export interface EndpointSchemas {
  [key: string]: EndpointSchema;
}
export type Handler<TInput, TOutput> = (input: TInput) => Promise<TOutput> | TOutput;
export type HandlersFor<T extends EndpointSchemas> = {
  [K in keyof T]: Handler<z.infer<T[K]["input"]>, z.infer<T[K]["output"]>>;
};

/* ========= createApp (メインエントリ) ========= */
export function createApp<T extends EndpointSchemas>(schemas: T) {
  return {
    /* Python クライアント生成 */
    async generatePythonClient(opts?: {
      outputPath?: string;
      clientName?: string;
      targetPythonVersion?: string;
      modelVersion?: string;
    }): Promise<string> {
      const gen = new PythonGenerator(schemas, opts);
      const pydanticCode = await gen.generatePydanticModels({
        targetPythonVersion: opts?.targetPythonVersion,
        outputModelType: opts?.modelVersion,
      });
      const builtinClientCode = await gen.generateBuiltinClients();
      const code = `
${pydanticCode}

${builtinClientCode}
`;
      if (opts?.outputPath) {
        const outputPath = opts?.outputPath;
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        await fs.writeFile(outputPath, code);
        console.log(`Python client generated -> ${outputPath}`);
      }
      return code;
    },

    /* ハンドラーをバインドして実行系取得 */
    withHandlers(handlers: HandlersFor<T>): TypedAPI<T> {
      return new TypedAPIImpl(schemas, handlers);
    },

    schemas: () => {
      return schemas;
    },
  };
}

/* ========= 公開 API インターフェイス ========= */
export interface TypedAPI<T extends EndpointSchemas> {
  schemas: T;
  handlers: HandlersFor<T>;

  handle<K extends keyof T>(
    endpointName: K,
    input: z.input<T[K]["input"]>,
  ): Promise<z.output<T[K]["output"]>>;

  simpleHttpServer(port?: number): Promise<SimpleHttpServer<T>>;
  cli(): Promise<CLIRunner<T>>;

  toHonoApp(prefix?: string): Promise<import("hono").Hono>;
}

/* ========= TypedAPI 実装 ========= */
class TypedAPIImpl<T extends EndpointSchemas> implements TypedAPI<T> {
  constructor(
    public schemas: T,
    public handlers: HandlersFor<T>,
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

  async simpleHttpServer(): Promise<SimpleHttpServer<T>> {
    return new SimpleHttpServer(this.schemas, this.handlers);
  }
  async cli() {
    return new CLIRunner(this.schemas, this.handlers);
  }

  /* ---- Hono アプリ (/ or prefix) ---- */
  async toHonoApp(prefix = "") {
    const { Hono } = await import("hono");
    const app = new Hono();
    const route = prefix || "/";
    app.post(route, async (c) => {
      try {
        const env = await c.req.json();
        const data = await this.handle(env.type, env.data);
        return c.json({ type: env.type, data });
      } catch (e) {
        return c.json({ error: { message: e instanceof Error ? e.message : String(e) } }, 500);
      }
    });
    return app;
  }
}

/* ========= Python クライアント生成 ========= */
export class PythonGenerator {
  private clientName: string;
  constructor(
    private schemas: EndpointSchemas,
    private options?: { clientName?: string },
  ) {
    this.clientName = this.options?.clientName || "InternalAPI";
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
        env = {"type": "${ep}", "data": input_data.model_dump()}
        res = self.session.post(self.base_url, json=env)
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
        env = {"type": "${ep}", "data": input_data.model_dump()}
        result = self._run(env)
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
export class SimpleHttpServer<T extends EndpointSchemas> {
  private server: http.Server | null = null;
  constructor(
    private schemas: T,
    private handlers: HandlersFor<T>,
  ) {}

  async start(port = 3000): Promise<http.Server> {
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
          const env = JSON.parse(body);
          const ep = env.type;
          if (!ep || !this.schemas[ep]) throw new Error(`Unknown endpoint: ${ep}`);

          const input = this.schemas[ep].input.safeParse(env.data);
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
          const resp = { type: ep, data: validated };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(resp));
          console.log(JSON.stringify({ type: ep, data: validated, status: 200 }));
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
              error: e instanceof Error ? e.message : String(e),
              status: 500,
            }),
          );
        }
      });
    });
    this.server = server;

    return new Promise((r) =>
      server.listen(port, () => {
        console.log(`HTTP server listening on :${port}`);
        r(server);
      }),
    );
  }

  async stop(): Promise<void> {
    return new Promise((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}

/* ========= CLI ランナー (1 引数 = env json) ========= */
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
      const ep = env.type;
      if (!this.schemas[ep]) throw new Error(`Unknown endpoint: ${ep}`);
      const input = this.schemas[ep].input.parse(env.data);
      const out = await this.handlers[ep](input);
      const validated = this.schemas[ep].output.parse(out);
      const resp = { type: ep, data: validated };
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
