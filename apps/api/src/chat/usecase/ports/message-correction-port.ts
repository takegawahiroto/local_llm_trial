/**
 * メッセージ補正ポート
 */
export interface MessageCorrectionPort {
  /**
   * メッセージを補正する
   */
  correctMessage: (
    message: string,
    context: { lastMessages: string[]; documentContent: string }
  ) => Promise<string>;
}