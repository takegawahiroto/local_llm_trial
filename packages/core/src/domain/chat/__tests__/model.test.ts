import { describe, expect, it } from "vitest";
import { DocumentId } from "../../document/index.js";
import { UserId } from "../../user/index.js";
import { ChatSessionModel, type ChatSessionStatus } from "../model.js";

describe("ChatSessionModel", () => {
  const mockUserId = UserId.fromString("user123");
  const mockDocumentId = DocumentId.fromString("doc456");

  describe("create", () => {
    it("新しいセッションを作成できる", () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      expect(session.userId).toBe(mockUserId);
      expect(session.documentId).toBe(mockDocumentId);
      expect(session.deleted).toBe(false);
      expect(session.status).toBe("READY");
      expect(session.id).toBeDefined();
      expect(session.createdAt).toBeInstanceOf(Date);
      expect(session.lastUpdatedAt).toBeInstanceOf(Date);
      expect(session.lastStatusUpdated).toBeInstanceOf(Date);
    });

    it("作成時にステータスがREADYになる", () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      expect(session.status).toBe("READY");
    });

    it("作成時に全ての日時フィールドが同じ値になる", () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      expect(session.createdAt.getTime()).toBe(session.lastUpdatedAt.getTime());
      expect(session.createdAt.getTime()).toBe(session.lastStatusUpdated.getTime());
    });
  });

  describe("updateStatus", () => {
    it("ステータスをPROCESSINGに更新できる", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      // 時間差を作るため少し待つ
      await new Promise((resolve) => setTimeout(resolve, 1));

      const updatedSession = ChatSessionModel.updateStatus(session, "PROCESSING");

      expect(updatedSession.status).toBe("PROCESSING");
      expect(updatedSession.lastStatusUpdated.getTime()).toBeGreaterThan(
        session.lastStatusUpdated.getTime(),
      );
      expect(updatedSession.lastUpdatedAt.getTime()).toBeGreaterThan(
        session.lastUpdatedAt.getTime(),
      );
    });

    it("ステータスをREADYに更新できる", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      await new Promise((resolve) => setTimeout(resolve, 1));
      const processingSession = ChatSessionModel.updateStatus(session, "PROCESSING");

      await new Promise((resolve) => setTimeout(resolve, 1));
      const readySession = ChatSessionModel.updateStatus(processingSession, "READY");

      expect(readySession.status).toBe("READY");
      expect(readySession.lastStatusUpdated.getTime()).toBeGreaterThan(
        processingSession.lastStatusUpdated.getTime(),
      );
    });

    it("他のフィールドは変更されない", () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      const updatedSession = ChatSessionModel.updateStatus(session, "PROCESSING");

      expect(updatedSession.id).toBe(session.id);
      expect(updatedSession.userId).toBe(session.userId);
      expect(updatedSession.documentId).toBe(session.documentId);
      expect(updatedSession.deleted).toBe(session.deleted);
      expect(updatedSession.createdAt).toEqual(session.createdAt);
    });
  });

  describe("markAsProcessing", () => {
    it("セッションをPROCESSING状態に変更できる", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      await new Promise((resolve) => setTimeout(resolve, 1));
      const processingSession = ChatSessionModel.markAsProcessing(session);

      expect(processingSession.status).toBe("PROCESSING");
      expect(processingSession.lastStatusUpdated.getTime()).toBeGreaterThan(
        session.lastStatusUpdated.getTime(),
      );
    });
  });

  describe("markAsReady", () => {
    it("セッションをREADY状態に変更できる", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      await new Promise((resolve) => setTimeout(resolve, 1));
      const processingSession = ChatSessionModel.markAsProcessing(session);

      await new Promise((resolve) => setTimeout(resolve, 1));
      const readySession = ChatSessionModel.markAsReady(processingSession);

      expect(readySession.status).toBe("READY");
      expect(readySession.lastStatusUpdated.getTime()).toBeGreaterThan(
        processingSession.lastStatusUpdated.getTime(),
      );
    });
  });

  describe("fromObject", () => {
    it("有効なオブジェクトからモデルを作成できる", () => {
      const now = new Date();
      const input = {
        id: "session123",
        userId: "user123",
        documentId: "doc456",
        deleted: false,
        status: "READY" as ChatSessionStatus,
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      };

      const session = ChatSessionModel.fromObject(input);

      expect(session.id).toBe(input.id);
      expect(session.userId).toBe(mockUserId);
      expect(session.documentId).toBe(mockDocumentId);
      expect(session.deleted).toBe(false);
      expect(session.status).toBe("READY");
      expect(session.lastStatusUpdated).toEqual(now);
      expect(session.lastUpdatedAt).toEqual(now);
      expect(session.createdAt).toEqual(now);
    });

    it("statusが未指定の場合はREADYがデフォルトになる", () => {
      const now = new Date();
      const input = {
        id: "session123",
        userId: "user123",
        documentId: "doc456",
        deleted: false,
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      };

      const session = ChatSessionModel.fromObject(input);

      expect(session.status).toBe("READY");
    });

    it("不正なstatusでエラーになる", () => {
      const now = new Date();
      const input = {
        id: "session123",
        userId: "user123",
        documentId: "doc456",
        deleted: false,
        status: "INVALID_STATUS" as ChatSessionStatus,
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      };

      expect(() => ChatSessionModel.fromObject(input)).toThrow();
    });
  });

  describe("既存のメソッドとの互換性", () => {
    it("updateLastUpdatedAtが正常に動作する", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      await new Promise((resolve) => setTimeout(resolve, 1));
      const updatedSession = ChatSessionModel.updateLastUpdatedAt(session);

      expect(updatedSession.lastUpdatedAt.getTime()).toBeGreaterThan(
        session.lastUpdatedAt.getTime(),
      );
      expect(updatedSession.status).toBe(session.status);
      expect(updatedSession.lastStatusUpdated).toEqual(session.lastStatusUpdated);
    });

    it("markAsDeletedが正常に動作する", async () => {
      const session = ChatSessionModel.create({
        userId: mockUserId,
        documentId: mockDocumentId,
      });

      await new Promise((resolve) => setTimeout(resolve, 1));
      const deletedSession = ChatSessionModel.markAsDeleted(session);

      expect(deletedSession.deleted).toBe(true);
      expect(deletedSession.lastUpdatedAt.getTime()).toBeGreaterThan(
        session.lastUpdatedAt.getTime(),
      );
      expect(deletedSession.status).toBe(session.status);
      expect(deletedSession.lastStatusUpdated).toEqual(session.lastStatusUpdated);
    });
  });
});
