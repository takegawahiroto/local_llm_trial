export interface IconGeneratorPort {
  /**
   * アイコンを生成する
   * @param userId ユーザーID
   * @param size アイコンのサイズ（オプション）
   * @return 生成されたアイコンのURL
   */
  generateIcon: (userId: string, size?: number) => Promise<string>;
}
