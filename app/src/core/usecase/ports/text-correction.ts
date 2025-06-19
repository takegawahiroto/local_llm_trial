/**
 * メッセージ補正ポート
 */
export interface TextCorrectionPort {
  /**
   * メッセージを補正する
   */
  correctMessage: (
    message: string,
    context: { lastMessages: string[]; documentContent: string },
  ) => Promise<string>;
}
