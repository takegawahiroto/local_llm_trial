/**
 * ページ内容情報
 */
export type PageContentInfo = {
  title: string;
  markdownContent: string;
};

/**
 * 対話処理ポート
 * 人間のメッセージとAIの応答、対話時に表示するドキュメント取得を担当
 */
export interface ConversationPort {
  /**
   * 人間メッセージを送信してAI応答を取得
   */
  sendMessage: (sessionId: string, humanMessage: string) => Promise<string>;

  /**
   * 対話セッション時に表示するドキュメント内容を取得
   */
  getPageContent: (userId: string, sessionId: string, documentId: string) => Promise<PageContentInfo>;
}