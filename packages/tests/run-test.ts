import concurrently from 'concurrently';

const debug = process.argv.includes("--debug");

concurrently(
  [
    {
      name: "turbo-dev",
      command: "turbo run dev --filter=@repo/api --filter=@repo/python-api",
      env: {
        API_URL: "http://localhost:3000/",
      }
    }, {
      name: "test",
      command: "wait-on tcp:localhost:3000 && wait-on tcp:localhost:8000 && vitest run",
    }
  ], {
  // [test]などを先頭に付けない
  raw: debug ? false : true,
  // "turbo-dev"の出力は隠す
  hide: debug ? undefined : ["turbo-dev"],
  // どれかが終了したらほかもkill
  killOthersOn: ["failure", "success"],
  // 最初に終わったプロセスのexit codeを使う
  successCondition: "first",
}
);
