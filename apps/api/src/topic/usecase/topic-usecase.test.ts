import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
const require = createRequire(import.meta.url);
const { pushSchema } = require("drizzle-kit/api");

import { DIContainer } from "../../shared";
import { registerDrizzlePgTransactionManager } from "../../shared/transaction/drizzle-pg";
import { users } from "../../user/infra/drizzle-pg/schema";
import { UserId, registerUserManagementModule } from "../../user/module";
import { documents, topics } from "../infra/drizzle-pg/schema";
import {
  type CreateTopicInput,
  TopicId,
  type UpdateTopicInput,
  registerTopicManagementModule,
} from "../module";

describe("Topic.UseCase", () => {
  let container: DIContainer;
  let client: PGlite;

  beforeEach(async () => {
    client = new PGlite();
    const db = drizzle(client);

    // Drizzleスキーマから直接テーブル作成
    const schema = { users, topics, documents };
    const result = await pushSchema(schema, db);
    await result.apply();

    container = new DIContainer();
    registerDrizzlePgTransactionManager(container, db);
    registerUserManagementModule(container, { impl: { type: "drizzlePg" } });
    registerTopicManagementModule(container, { impl: { type: "drizzlePg" } });
  });

  afterEach(async () => {
    await client.close();
  });

  describe("TopicUseCaseImpl", () => {
    test("createTopic でトピックを作成できる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // まずユーザーを作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      });

      const input: CreateTopicInput = {
        title: "Reactパフォーマンス最適化",
        description: "Reactアプリケーションのパフォーマンス最適化に関するノウハウ",
        creatorId: userId,
      };

      const topicId = await topicUseCaseInstance.createTopic(input);

      expect(topicId).toBeDefined();
      expect(typeof topicId).toBe("string");
    });

    test("getTopicById で作成したトピックを取得できる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "佐藤花子",
        roles: ["expert"],
        department: "営業部",
      });

      const input: CreateTopicInput = {
        title: "営業プロセス改善",
        description: "効率的な営業プロセスの構築方法",
        creatorId: userId,
      };

      const topicId = await topicUseCaseInstance.createTopic(input);
      const retrievedTopic = await topicUseCaseInstance.getTopicById(topicId);

      expect(retrievedTopic).not.toBeNull();
      expect(retrievedTopic?.id).toBe(topicId);
      expect(retrievedTopic?.title).toBe("営業プロセス改善");
      expect(retrievedTopic?.description).toBe("効率的な営業プロセスの構築方法");
      expect(retrievedTopic?.creatorId).toBe(userId);
      expect(retrievedTopic?.createdAt).toBeInstanceOf(Date);
      expect(retrievedTopic?.updatedAt).toBeInstanceOf(Date);
    });

    test("存在しないトピックを取得するとnullが返される", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      const nonExistentTopicId = TopicId.fromString("non-existent-id");
      const topic = await topicUseCaseInstance.getTopicById(nonExistentTopicId);

      expect(topic).toBeNull();
    });

    test("updateTopic でトピック情報を更新できる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "山田一郎",
        roles: ["expert"],
      });

      // トピック作成
      const createInput: CreateTopicInput = {
        title: "元のタイトル",
        description: "元の説明",
        creatorId: userId,
      };

      const topicId = await topicUseCaseInstance.createTopic(createInput);

      // トピック更新
      const updateInput: UpdateTopicInput = {
        id: topicId,
        title: "更新されたタイトル",
        description: "更新された説明",
      };

      await topicUseCaseInstance.updateTopic(updateInput, userId);

      // 更新結果確認
      const updatedTopic = await topicUseCaseInstance.getTopicById(topicId);
      expect(updatedTopic?.title).toBe("更新されたタイトル");
      expect(updatedTopic?.description).toBe("更新された説明");
      expect(updatedTopic?.updatedAt.getTime()).toBeGreaterThan(
        updatedTopic?.createdAt.getTime() ?? 0,
      );
    });

    test("updateTopic で作成者以外が更新しようとすると権限エラーになる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成（作成者）
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const creatorId = await userUseCaseInstance.createUser({
        name: "作成者",
        roles: ["expert"],
      });

      // 別のユーザー作成
      const otherId = await userUseCaseInstance.createUser({
        name: "他のユーザー",
        roles: ["expert"],
      });

      // トピック作成
      const createInput: CreateTopicInput = {
        title: "元のタイトル",
        creatorId: creatorId,
      };

      const topicId = await topicUseCaseInstance.createTopic(createInput);

      // 他のユーザーが更新を試行
      const updateInput: UpdateTopicInput = {
        id: topicId,
        title: "更新されたタイトル",
      };

      await expect(topicUseCaseInstance.updateTopic(updateInput, otherId)).rejects.toThrow(
        "Permission denied",
      );
    });

    test("listTopics で全トピック一覧を取得できる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "テストユーザー",
        roles: ["expert"],
      });

      // 複数トピックを作成
      const topic1Id = await topicUseCaseInstance.createTopic({
        title: "トピック1",
        creatorId: userId,
      });

      const topic2Id = await topicUseCaseInstance.createTopic({
        title: "トピック2",
        creatorId: userId,
      });

      const allTopics = await topicUseCaseInstance.listTopics();

      expect(allTopics).toHaveLength(2);
      const topicIds = allTopics.map((t) => t.id);
      expect(topicIds).toContain(topic1Id);
      expect(topicIds).toContain(topic2Id);
    });

    test("listTopics でクリエーター別にフィルタリングできる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // 複数ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const user1Id = await userUseCaseInstance.createUser({
        name: "ユーザー1",
        roles: ["expert"],
      });
      const user2Id = await userUseCaseInstance.createUser({
        name: "ユーザー2",
        roles: ["expert"],
      });

      // 各ユーザーでトピックを作成
      await topicUseCaseInstance.createTopic({
        title: "ユーザー1のトピック",
        creatorId: user1Id,
      });

      await topicUseCaseInstance.createTopic({
        title: "ユーザー2のトピック",
        creatorId: user2Id,
      });

      // ユーザー1のトピックのみを取得
      const user1Topics = await topicUseCaseInstance.listTopics({ creatorId: user1Id });

      expect(user1Topics).toHaveLength(1);
      expect(user1Topics[0].title).toBe("ユーザー1のトピック");
      expect(user1Topics[0].creatorId).toBe(user1Id);
    });

    test("deleteTopicById でトピックを削除できる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      // トピック作成
      const topicId = await topicUseCaseInstance.createTopic({
        title: "削除テストトピック",
        creatorId: userId,
      });

      // 作成確認
      const createdTopic = await topicUseCaseInstance.getTopicById(topicId);
      expect(createdTopic).not.toBeNull();

      // トピック削除
      await topicUseCaseInstance.deleteTopicById(topicId, userId);

      // 削除確認
      const deletedTopic = await topicUseCaseInstance.getTopicById(topicId);
      expect(deletedTopic).toBeNull();
    });

    test("deleteTopicById で作成者以外が削除しようとすると権限エラーになる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      // ユーザー作成
      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const creatorId = await userUseCaseInstance.createUser({
        name: "作成者",
        roles: ["expert"],
      });
      const otherId = await userUseCaseInstance.createUser({
        name: "他のユーザー",
        roles: ["expert"],
      });

      // トピック作成
      const topicId = await topicUseCaseInstance.createTopic({
        title: "削除権限テストトピック",
        creatorId: creatorId,
      });

      // 他のユーザーが削除を試行
      await expect(topicUseCaseInstance.deleteTopicById(topicId, otherId)).rejects.toThrow(
        "Permission denied",
      );
    });

    test("バリデーションエラーが適切にハンドリングされる", async () => {
      const { topicUseCase } = await import("../module");
      const topicUseCaseInstance = await container.resolve(topicUseCase.token);

      const { useCase } = await import("../../user/module");
      const userUseCaseInstance = await container.resolve(useCase.token);
      const userId = await userUseCaseInstance.createUser({
        name: "バリデーションテストユーザー",
        roles: ["expert"],
      });

      // 空のタイトルでトピック作成を試行
      const invalidInput: CreateTopicInput = {
        title: "", // 空文字
        creatorId: userId,
      };

      await expect(topicUseCaseInstance.createTopic(invalidInput)).rejects.toThrow();
    });
  });
});
