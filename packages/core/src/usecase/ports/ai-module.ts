/**
 * ページ内容情報
 */
export type PageContentInfo = {
  title: string;
  markdownContent: string;
};

/**
 * ユーザーコンテキスト情報
 */
export type UserData = {
  userId: string;
  userName: string;
  userDepartment: string;
};

/**
 * ドキュメントコンテキスト情報
 */
export type DocumentData = {
  documentId: string;
  outputJsonPath: string;
  imageBasePath: string;
};

/**
 * 選択可能ページ情報
 */
export type SelectablePageInfo = {
  pageNumber: number;
  pagePreview: string; // ページ画像URL
  contentMarkdown?: string; // ページ内容のMarkdown
};

export type ChatMessage = {
  content: string;
  displayContent: string;
  chatFinished: boolean;
};

/**
 * 対話処理ポート
 * 人間のメッセージとAIの応答、対話時に表示するドキュメント取得を担当
 */
export interface AIModulePort {
  /**
   * 人間メッセージを送信してAI応答を取得
   */
  sendMessage: (
    userData: UserData,
    sessionId: string,
    humanMessage: string,
    isReloaded: boolean,
  ) => Promise<ChatMessage>;

  /**
   * 対話セッション時に表示するドキュメント内容を取得
   */
  getPageContent: (
    userData: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<string>;

  /**
   * チャット概要を取得
   */
  getChatSummary: (
    userData: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<string>;

  /**
   * チャット準備を指示
   */
  prepareChatSession: (
    userData: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<void>;

  /**
   * チャット準備状況を確認
   */
  checkChatPreparationStatus: (
    userData: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<boolean>;

  /**
   * dialogue_plannerのis_chat_ready()を直接確認
   */
  checkDialoguePlannerChatReady: (
    userData: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<boolean>;

  /**
   * 対話セッションの対象ページを選択
   */
  selectPage: (
    sessionId: string,
    userData: UserData,
    documentContext: DocumentData,
    pageNumber: number,
  ) => Promise<void>;

  /**
   * 対話セッションで選択可能なページ一覧を取得
   */
  getSelectablePages: (
    sessionId: string,
    documentContext: DocumentData,
  ) => Promise<SelectablePageInfo[]>;
}
