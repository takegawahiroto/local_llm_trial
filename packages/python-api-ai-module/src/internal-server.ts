import http from "node:http";
import { createLogger } from "@repo/shared";

const logger = createLogger("InternalAPIServer");

/**
 * シンプルなInternal APIサーバー
 * テスト用にセッション状態更新エンドポイントをモック化
 */
export class InternalAPIServer {
  private server: http.Server | null = null;
  private port: number;

  constructor(port: number = 3001) {
    this.port = port;
  }

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        if (req.method === "POST" && req.url === "/internal/update-session-status") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk.toString();
          });
          req.on("end", async () => {
            try {
              const input = JSON.parse(body);
              logger.info("Mock: Session status update received", {
                context: {
                  sessionId: input.sessionId,
                  status: input.status,
                },
              });

              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ success: true }));
            } catch (error) {
              logger.error("Failed to parse session status update request", { error });
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Bad Request" }));
            }
          });
        } else if (req.method === "GET" && req.url === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "ok", service: "internal-api" }));
        } else {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Not Found" }));
        }
      });

      this.server.listen(this.port, () => {
        logger.info(`Internal API server is running on port ${this.port}`);
        resolve();
      });

      this.server.on("error", (error) => {
        reject(error);
      });
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          logger.info(`Internal API server stopped`);
          this.server = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
