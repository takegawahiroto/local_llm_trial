import type { TextCorrectionPort } from "../../../usecase/ports/index.js";

export class MockTextCorrectionPort implements TextCorrectionPort {
  private shouldFail = false;

  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async correctMessage(
    message: string,
    _context: { lastMessages: string[]; documentContent: string },
  ): Promise<string> {
    if (this.shouldFail) {
      throw new Error("Message correction failed");
    }
    return `Corrected: ${message}`;
  }
}
