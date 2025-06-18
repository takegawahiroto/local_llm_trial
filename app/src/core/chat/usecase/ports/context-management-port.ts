/**
 * 選択可能ページ情報
 */
export type SelectablePageInfo = {
  pageNumber: number;
  pagePreview: string; // ページ画像URL
};

/**
 * コンテキスト管理ポート
 * ページ選択と選択可能ページ一覧取得を担当
 */
export interface ContextManagementPort {
  /**
   * 対話セッションの対象ページを選択
   */
  selectPages: (userId: string, sessionId: string, documentId: string, pageNumbers: number[]) => Promise<void>;

  /**
   * 対話セッションで選択可能なページ一覧を取得
   */
  getSelectablePages: (userId: string, sessionId: string, documentId: string) => Promise<SelectablePageInfo[]>;

  /**
   * チャット概要を取得
   */
  getChatSummary: (sessionId: string) => Promise<string>;

  /**
   * チャット準備を指示
   */
  prepareChatSession: (sessionId: string) => Promise<void>;

  /**
   * チャット準備状況を確認
   */
  checkChatPreparationStatus: (sessionId: string) => Promise<boolean>;
}