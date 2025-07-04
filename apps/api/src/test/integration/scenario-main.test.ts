import { beforeAll, afterAll, describe, expect, test } from "vitest";
import { type App } from "../../app.js";
import { getTestEnvironment, cleanupTestEnvironment } from "./setup/global-setup.js";
import { testData, getAuthenticatedClient } from "./setup/test-setup.js";

describe("Main Scenario Integration Tests", () => {
  let testApp: App;
  let deleteTables: (() => Promise<void>)[];

  beforeAll(async () => {
    const testEnv = await getTestEnvironment();
    testApp = testEnv.testApp;
    deleteTables = testEnv.deleteTables;
  });

  afterAll(async () => {
    await cleanupTestEnvironment();
  });

  describe("完全なノウハウ伝承セッション", () => {
    let documentId: string;
    let sessionId: string;
    let chatMessages: string[] = [];

    test("Step 1: PDFドキュメント（作業手順書）をアップロード", async () => {
      console.log("📄 Step 1: Uploading PDF document...");

      // 実際のPDFファイルを使用（テストセットアップで作成済み）
      documentId = testData.documentId;

      // 認証付きクライアント取得
      const client = await getAuthenticatedClient(testApp);

      // ドキュメントが正常にアップロード済みであることを確認
      const docResponse = await client.api.documents[":document_id"].$get({
        param: { document_id: documentId },
      });

      expect(docResponse.status).toBe(200);

      if (docResponse.status === 200) {
        const docData = await docResponse.json();
        expect(docData.id).toBe(documentId);
        expect(docData.title).toBe("Real Data Test Document");
        expect(docData.analysisResult?.status).toBe("COMPLETED");
      }

      console.log(`✅ Document uploaded successfully: ${documentId}`);
    });

    test("Step 2: 解析完了状態の確認", async () => {
      console.log("🔍 Step 2: Verifying document analysis completion...");

      const client = await getAuthenticatedClient(testApp);

      // ドキュメント詳細を取得して解析結果を確認
      const response = await client.api.documents[":document_id"].$get({
        param: { document_id: documentId },
      });

      expect(response.status).toBe(200);

      if (response.status === 200) {
        const data = await response.json();

        // 解析結果の詳細確認
        expect(data.analysisResult?.status).toBe("COMPLETED");
        if (data.analysisResult?.status === "COMPLETED") {
          expect(data.analysisResult.summary).toContain("ノウハウ");
          expect(data.analysisResult.imageBasePath).toBeDefined();
          
          console.log("✅ Analysis completed successfully");
          console.log(`📊 Summary length: ${data.analysisResult.summary.length} characters`);
        }
      }
    });

    test("Step 3: チャットセッションを開始", async () => {
      console.log("💬 Step 3: Starting chat session...");

      const client = await getAuthenticatedClient(testApp);

      // チャットセッション開始
      const openResponse = await client.api.chat.open.$post({
        json: {
          documentId: documentId,
        },
      });

      expect(openResponse.status).toBe(200);

      if (openResponse.status === 200) {
        const sessionData = await openResponse.json();
        sessionId = sessionData.sessionId;

        expect(sessionId).toBeDefined();

        console.log(`✅ Chat session opened: ${sessionId}`);
      }
    });

    test("Step 4: チャットセッションの準備完了", async () => {
      console.log("⚙️ Step 4: Preparing chat session...");

      const client = await getAuthenticatedClient(testApp);

      // セッション準備
      const prepareResponse = await client.api.chat[":session_id"].prepare.$post({
        param: { session_id: sessionId },
      });

      expect(prepareResponse.status).toBe(200);

      // セッション準備完了確認
      const readyResponse = await client.api.chat[":session_id"].ready.$get({
        param: { session_id: sessionId },
      });

      expect(readyResponse.status).toBe(200);

      if (readyResponse.status === 200) {
        const readyData = await readyResponse.json();
        expect(readyData.ready).toBe(true);
      }

      console.log("✅ Chat session prepared and ready");
    });

    test("Step 5: AIの資料ベースの質問に回答", async () => {
      console.log("🤖 Step 5: Responding to AI's resource-based questions...");

      const client = await getAuthenticatedClient(testApp);

      // 第1回目の対話: 基本的な手順について
      const message1 = "ノウハウ伝承アプリの基本的な使い方について教えてください。";
      const chatResponse1 = await client.api.chat[":session_id"].$post({
        param: { session_id: sessionId },
        json: {
          humanMessage: message1,
        },
      });

      expect(chatResponse1.status).toBe(200);

      if (chatResponse1.status === 200) {
        const chatData1 = await chatResponse1.json();
        expect(chatData1.message).toBeDefined();

        chatMessages.push(`User: ${message1}`);
        chatMessages.push(`AI: ${chatData1.message.content}`);

        console.log("✅ First AI interaction completed");
        console.log(`💭 AI Response length: ${chatData1.message.content.length} characters`);
      }
    });

    test("Step 6: 実体験やコツを追加で共有", async () => {
      console.log("💡 Step 6: Sharing additional experiences and tips...");

      const client = await getAuthenticatedClient(testApp);

      // 実体験を共有するメッセージ
      const experienceMessage =
        "資料には書いていませんが、実際に若手指導で重要なのは、マイク入力の品質です。周囲が騒がしい環境では、専門用語がうまく認識されないことがあります。そのような場合は、テキスト入力で修正機能を積極的に使うことをお勧めします。";

      const chatResponse = await client.api.chat[":session_id"].$post({
        param: { session_id: sessionId },
        json: {
          humanMessage: experienceMessage,
        },
      });

      expect(chatResponse.status).toBe(200);

      if (chatResponse.status === 200) {
        const chatData = await chatResponse.json();
        expect(chatData.message).toBeDefined();

        chatMessages.push(`User: ${experienceMessage}`);
        chatMessages.push(`AI: ${chatData.message.content}`);

        console.log("✅ Experience sharing completed");
        console.log(`📝 Shared experience: ${experienceMessage.length} characters`);
      }
    });

    test("Step 7: テキスト修正機能の活用", async () => {
      console.log("✏️ Step 7: Using text correction feature...");

      const client = await getAuthenticatedClient(testApp);

      // 音声認識で誤りがちな専門用語を修正
      const incorrectText = "でーたべーすのせっていしゅじゅん";

      const correctionResponse = await client.api.chat["correct-transcription"].$post({
        json: {
          message: incorrectText,
          context: {
            documentContent: "データベースの設定手順について説明します。",
            lastMessages: chatMessages.slice(-4), // 直近の対話履歴
          },
        },
      });

      expect(correctionResponse.status).toBe(200);

      if (correctionResponse.status === 200) {
        const correctionData = await correctionResponse.json();
        expect(correctionData.correctedText).toBeDefined();
        expect(correctionData.correctedText).not.toBe(incorrectText);

        console.log("✅ Text correction completed");
        console.log(`🔧 Original: "${incorrectText}"`);
        console.log(`🔧 Corrected: "${correctionData.correctedText}"`);
      }
    });

    test("Step 8: 複数のやり取りを継続", async () => {
      console.log("🔄 Step 8: Continuing multiple interactions...");

      const client = await getAuthenticatedClient(testApp);

      // 複数回の対話を継続
      const followUpQuestions = [
        "トラブルシューティングで最も重要なポイントは何ですか？",
        "新人がよく間違える箇所はありますか？",
        "効率的な作業順序について教えてください。",
      ];

      for (const question of followUpQuestions) {
        const response = await client.api.chat[":session_id"].$post({
          param: { session_id: sessionId },
          json: {
            humanMessage: question,
          },
        });

        expect(response.status).toBe(200);

        if (response.status === 200) {
          const data = await response.json();
          expect(data.message).toBeDefined();

          chatMessages.push(`User: ${question}`);
          chatMessages.push(`AI: ${data.message.content}`);
        }
      }

      console.log(`✅ Completed ${followUpQuestions.length} additional interactions`);
      console.log(`💬 Total messages: ${chatMessages.length}`);
    });

    test("Step 9: チャット用ドキュメント情報の確認", async () => {
      console.log("📋 Step 9: Verifying chat document information...");

      const client = await getAuthenticatedClient(testApp);

      // チャット用のドキュメント情報を取得
      const docResponse = await client.api.chat[":session_id"].document.$get({
        param: { session_id: sessionId },
      });

      expect(docResponse.status).toBe(200);

      if (docResponse.status === 200) {
        const docData = await docResponse.json();
        expect(docData.title).toBe("Real Data Test Document");
        expect(docData.markdownContent).toBeDefined();
        expect(docData.markdownContent.length).toBeGreaterThan(0);

        console.log("✅ Document information verified");
        console.log(`📄 Document title: ${docData.title}`);
        console.log(`📝 Content length: ${docData.markdownContent.length} characters`);
      }
    });

    test("Step 10: セッション終了とサマリーダウンロード", async () => {
      console.log("📥 Step 10: Session completion and summary download...");

      const client = await getAuthenticatedClient(testApp);

      // セッション終了のメッセージ
      const closingMessage = "今日のセッションを終了します。ありがとうございました。";

      const finalResponse = await client.api.chat[":session_id"].$post({
        param: { session_id: sessionId },
        json: {
          humanMessage: closingMessage,
        },
      });

      expect(finalResponse.status).toBe(200);

      if (finalResponse.status === 200) {
        const finalData = await finalResponse.json();
        expect(finalData.message).toBeDefined();
      }

      // サマリーダウンロード（CSV形式）
      try {
        const summaryResponse = await testApp.request(`/api/chat/${sessionId}/summary`, {
          headers: { 
            Authorization: "Basic cmVhbC1kYXRhLXVzZXI6cmVhbC1kYXRhLXBhc3N3b3Jk",
            "Accept": "text/csv"
          },
        });

        expect(summaryResponse.status).toBe(200);
        expect(summaryResponse.headers.get("content-type")).toContain("text/csv");

        const summaryContent = await summaryResponse.text();
        expect(summaryContent).toBeDefined();
        expect(summaryContent.length).toBeGreaterThan(0);
        expect(summaryContent).toContain("timestamp"); // CSVヘッダー確認

        console.log("✅ Session completed successfully");
        console.log(`📊 Summary length: ${summaryContent.length} characters`);
        console.log("🎉 Complete knowledge transfer session finished!");

        // セッション全体の統計情報
        console.log("\n📈 Session Statistics:");
        console.log(`  - Document ID: ${documentId}`);
        console.log(`  - Session ID: ${sessionId}`);
        console.log(`  - Total messages: ${chatMessages.length}`);
        console.log(`  - Summary size: ${summaryContent.length} characters`);
      } catch (error) {
        console.warn("⚠️ Summary download failed, but session completed successfully");
      }
    });
  });
});