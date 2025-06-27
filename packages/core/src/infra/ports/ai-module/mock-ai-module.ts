import type {
  AIModulePort,
  ChatMessage,
  DocumentData,
  PageContentInfo,
  SelectablePageInfo,
  UserData,
} from "../../../usecase/ports/index.js";

/**
 * AIModulePortのモック実装
 * テスト用に使用する
 */
export class MockAIChatModule implements AIModulePort {
  private chatSummary = "Mock chat summary";
  private chatPrepared = true;
  private selectedPage: number | null = null;
  private shouldFail = false;

  /**
   * チャット概要を設定（テスト用）
   */
  setChatSummary(summary: string) {
    this.chatSummary = summary;
  }

  /**
   * チャット準備状況を設定（テスト用）
   */
  setChatPrepared(prepared: boolean) {
    this.chatPrepared = prepared;
  }

  /**
   * 選択されたページを取得（テスト用）
   */
  getSelectedPage(): number | null {
    return this.selectedPage;
  }

  /**
   * 失敗フラグを設定（テスト用）
   */
  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async sendMessage(
    _userData: UserData,
    _sessionId: string,
    _humanMessage: string,
    _isReloaded: boolean,
  ): Promise<ChatMessage> {
    if (this.shouldFail) {
      throw new Error("AI module failed");
    }
    return {
      content: "Mock AI response",
      displayContent: "Mock AI display response",
      chatFinished: false,
    };
  }

  async getPageContent(
    _userData: UserData,
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<PageContentInfo> {
    return {
      title: "Sample Page Title",
      markdownContent: "# Sample Content\n\nThis is a sample markdown content.",
    };
  }

  async getChatSummary(
    _userData: UserData,
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<string> {
    return this.chatSummary;
  }

  async prepareChatSession(
    _userData: UserData,
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<void> {
    this.chatPrepared = true;
  }

  async checkChatPreparationStatus(
    _userData: UserData,
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<boolean> {
    return this.chatPrepared;
  }

  async checkDialoguePlannerChatReady(
    _userData: UserData,
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<boolean> {
    return this.chatPrepared;
  }

  async selectPage(
    _sessionId: string,
    _userData: UserData,
    _documentContext: DocumentData,
    pageNumber: number,
  ): Promise<void> {
    this.selectedPage = pageNumber;
  }

  async getSelectablePages(
    _sessionId: string,
    _documentContext: DocumentData,
  ): Promise<SelectablePageInfo[]> {
    return [
      {
        pageNumber: 1,
        pagePreview: "https://example.com/page1.jpg",
      },
      {
        pageNumber: 2,
        pagePreview: "https://example.com/page2.jpg",
      },
      {
        pageNumber: 3,
        pagePreview: "https://example.com/page3.jpg",
      },
    ];
  }
}
