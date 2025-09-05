import { expect } from "@playwright/test";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

const API_URL = process.env.API_URL || "http://localhost:3000/";

describe("E2E Tests", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch();
  });

  afterAll(async () => {
    await browser.close();
  });

  beforeEach(async () => {
    const context = await browser.newContext({
      httpCredentials: {
        username: "admin",
        password: "admin",
      },
    });
    page = await context.newPage();
  });

  afterEach(async () => {
    await page.close();
  });

  it("should show a index page", async () => {
    console.log("API_URL", API_URL);
    await page.goto(API_URL, { waitUntil: "networkidle" });
    expect(page.url()).toBe(API_URL);
    const heading = page.getByRole("heading", { name: "ユーザー情報" });
    await expect(heading).toBeVisible();
  }, 20000); // CI環境を考慮して20秒のタイムアウトを設定

  it("should show search result", async () => {
    await page.goto(`${API_URL}search`, { waitUntil: "networkidle" });
    const input = page.getByLabel("検索クエリ");
    await input.fill("test");
    await page.getByRole("button", { name: "検索" }).click();

    const header = page.getByText("検索結果", { exact: false });
    await header.waitFor({ state: "visible" });
    expect(header).toBeVisible();
  }, 15000); // CI環境を考慮して15秒のタイムアウトを設定
});
