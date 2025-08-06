import { createRequire } from "node:module";

import type { IconGeneratorPort } from "../../ports/icon-generator.js";

const require = createRequire(import.meta.url);
const jdenticon = require("jdenticon");

/** Jdenticonライブラリを使用したアイコンジェネレーターの実装 */
export class JdenticonGenerator implements IconGeneratorPort {
  generateIcon(userId: string, size?: number): Promise<string> {
    const icon = jdenticon.toPng(userId, size || 100);
    return Promise.resolve(icon.toString("base64"));
  }
}
