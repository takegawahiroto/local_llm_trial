import crypto from "node:crypto";

import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { AwsSdkSigV4AuthInputConfig } from "@aws-sdk/core";
import { createLogger } from "@repo/shared";
import { AzureOpenAI } from "openai";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { TextCorrectionPort } from "../../../usecase/ports/index.js";

const logger = createLogger("AzureOpenAIMessageCorrection");

const ExtractedWordListSchema = z.object({
  word_list: z.array(z.string()),
});

const TranscriptionCorrectionResultSchema = z.object({
  correct_needed: z.boolean(),
  corrected_text: z.string(),
});

export type AzureOpenAIMessageCorrectionConfig = {
  azureOpenAIApiKey: string;
  azureOpenAIEndpoint: string;
  azureOpenAIApiVersion: string;
  azureOpenAIModel: string;
  bucketName: string;
  awsCredentials: AwsSdkSigV4AuthInputConfig["credentials"];
  cachePrefix?: string;
  s3EndpointUrl?: string;
};

export class AzureOpenAIMessageCorrection implements TextCorrectionPort {
  private client: AzureOpenAI;
  private s3Client: S3Client;
  private deploymentName: string;
  private bucket: string;
  private cachePrefix: string;

  constructor(config: AzureOpenAIMessageCorrectionConfig) {
    this.client = new AzureOpenAI({
      apiKey: config.azureOpenAIApiKey,
      endpoint: config.azureOpenAIEndpoint,
      apiVersion: config.azureOpenAIApiVersion,
    });

    this.deploymentName = config.azureOpenAIModel;
    this.bucket = config.bucketName;
    this.cachePrefix = config.cachePrefix || "transcription_words_cache/";

    logger.info(
      `Azure OpenAI client initialized with model: ${this.deploymentName}, bucket: ${this.bucket}, cache prefix: ${this.cachePrefix}. S3 endpoint: ${config.s3EndpointUrl || "default"}`,
    );
    this.s3Client = new S3Client({
      endpoint: config.s3EndpointUrl,
      forcePathStyle: config.s3EndpointUrl ? true : undefined,
    });
  }

  private getCacheKey(documentContent: string | null): string {
    if (!documentContent) {
      return "";
    }
    return crypto.createHash("md5").update(documentContent, "utf-8").digest("hex");
  }

  private async getCache(cacheKey: string): Promise<string[] | null> {
    if (!cacheKey) {
      return null;
    }

    try {
      const s3Key = `${this.cachePrefix}${cacheKey}.json`;
      const response = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: s3Key,
        }),
      );

      if (!response.Body) {
        return null;
      }

      const content = await response.Body.transformToString();
      const cacheData = JSON.parse(content);
      return cacheData.word_list || [];
    } catch (error) {
      logger.debug(`Cache miss for key ${cacheKey}: ${error}`);
      return null;
    }
  }

  private async saveCache(cacheKey: string, wordList: string[]): Promise<void> {
    if (!cacheKey) {
      return;
    }

    try {
      const s3Key = `${this.cachePrefix}${cacheKey}.json`;
      const cacheData = { word_list: wordList };

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: s3Key,
          Body: JSON.stringify(cacheData),
          ContentType: "application/json",
        }),
      );
      logger.debug(`Cache saved for key ${cacheKey} at s3://${this.bucket}/${s3Key}`);
    } catch (error) {
      logger.warn(`Failed to save cache for key ${cacheKey}`, { error });
    }
  }

  private async extractWordFromDocument(documentContent: string | null): Promise<string[]> {
    if (!documentContent) {
      return [];
    }

    const cacheKey = this.getCacheKey(documentContent);

    const cachedResult = await this.getCache(cacheKey);
    if (cachedResult !== null) {
      logger.info(`Cache hit for document hash ${cacheKey}`);
      return cachedResult;
    }

    try {
      const response = await this.client.chat.completions.create({
        model: this.deploymentName,
        messages: [
          {
            role: "system",
            content: this.extractWordPrompt(),
          },
          {
            role: "user",
            content: documentContent,
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.3,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No response content from OpenAI");
      }

      const wordList = ExtractedWordListSchema.parse(JSON.parse(content.trim()));

      await this.saveCache(cacheKey, wordList.word_list);

      return wordList.word_list;
    } catch (e) {
      const error =
        e instanceof Error ? e : new Error(`Unknown error during word extraction. ${e}`);
      logger.warn(`Failed to extract words: ${error}`, { error });
      return [];
    }
  }

  async correctMessage(
    message: string,
    context: { lastMessages: string[]; documentContent: string },
  ): Promise<string> {
    try {
      const wordList = await this.extractWordFromDocument(context.documentContent || null);

      const words = wordList.join("\n");
      let systemPrompt = `
# 役割とタスク
あなたは日本語の音声認識結果の誤変換を修正するAIアシスタントです。

# 実行手順
1. 以下の参考情報を考慮して明らかな誤変換の修正および明らかなフィラーの除去が必要かを判断してください。
  - 誤変換かどうか、フィラーかどうかが不明確な場合は、修正しないでください。
2. 修正するものがない場合は、元の文章をそのまま返してください。
3. 修正する場合は、以下のルールに従ってください。
- ユーザが入力した文章が不自然・不完全で意味が通らない場合でも、誤変換の修正・フィラー除去のみにとどめて、補完や推測は行わないでください。
- ユーザが入力した文意を優先し、参考情報として与えられた情報・文章と不整合/矛盾が生じる場合でも、ユーザが入力した文章・文意を優先してください。

# 応答形式
修正した文章のみを以下のjson_schemaに従って返却してください。
${JSON.stringify(zodToJsonSchema(TranscriptionCorrectionResultSchema))}
`;

      if (context.lastMessages && context.lastMessages.length > 0) {
        const chatHistoryText = context.lastMessages
          .slice(-5)
          .map((msg, index) => `${index % 2 === 0 ? "user" : "assistant"}: ${msg}`)
          .join("\n");

        systemPrompt += `
# 参考情報: ユーザーのチャット履歴
${chatHistoryText}
`;
      }

      if (wordList.length > 0) {
        systemPrompt += `
# 参考情報: 関連する単語リスト
${words}
`;
      }

      const response = await this.client.chat.completions.create({
        model: this.deploymentName,
        messages: [
          {
            role: "system",
            content: systemPrompt,
          },
          {
            role: "user",
            content: `以下の音声認識テキストを修正してください:\n${message}`,
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.3,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No response content from OpenAI");
      }
      const result = TranscriptionCorrectionResultSchema.parse(JSON.parse(content.trim()));

      return result.corrected_text;
    } catch (error) {
      throw new Error(`Error correcting transcription: ${error}`);
    }
  }

  private extractWordPrompt(): string {
    return `
# 命令書
あなたは、指定された専門分野の知識を持つテキスト分析アシスタントです。
以下の指示に従って、ユーザーから与えられた文章から専門用語とその関連語を抽出し、指定された形式でリスト化してください。

## 対象分野
製造業

## 目的
このタスクの目的は、音声認識システムの辞書登録や、専門文書の読解支援、知識ベース構築のために、文章に含まれる専門用語と、それに関連する一般的な語彙や読み、略称、定義などを明確にすることです。

## 入力テキスト
以下の文章を分析対象とします。
## 実行手順

1.  **専門用語の特定:**
    * 入力テキストから、専門用語を特定してください。
    * 対象となる用語の例：特定の物質名、技術名、理論・法則名、専門機器名、プロセス・手順名、規格・基準名、業界特有のツール名や役職名、法律・判例名、症状・疾患名、金融商品名、アルゴリズム名、略語など、その分野で専門知識がないと理解が難しい可能性のある語句。
    * 数値や、広く一般的に使われる単語（例: 目的、変更、承認、対象、効果）は基本的に対象外としますが、文脈上、特定の仕様を示す数値表現や、専門的な意味合いで使われる一般語は抽出対象に含めてください。
    * 固有名詞と考えられる単語

2.  **出力フォーマット:**
    * 抽出結果を以下のschemaを持つJSONとして返却してください。
    * 抽出結果以外の説明などは不要です
    ${JSON.stringify(zodToJsonSchema(ExtractedWordListSchema))}

## 出力例（医療分野に応じた例）
**入力例:** 「患者は高血圧症と診断され、降圧薬としてACE阻害薬が処方された。」
**期待される出力例 (医療分野の場合):**
{ "word_list": [
        "患者",
        "高血圧症",
        "診断",
        "降圧薬",
        "ACE阻害薬",
        "処方"
    ]
}
`;
  }
}
