/** biome-ignore-all lint/suspicious/noExplicitAny: expectの簡略化 */
import { describe, expect, test } from "vitest";
import { sortedStringify, sortNestedObject } from "./json.js";

describe("sortNestedObject", () => {
  test("オブジェクトのキーをソートする", () => {
    const input = { c: 1, a: 2, b: 3 };
    const result = sortNestedObject(input);

    expect(Object.keys(result)).toEqual(["a", "b", "c"]);
    expect(result).toEqual({ a: 2, b: 3, c: 1 });
  });

  test("ネストしたオブジェクトを再帰的にソートする", () => {
    const input = {
      z: { c: 1, a: 2 },
      a: { z: 9, x: 8 },
    };

    const result = sortNestedObject(input);

    expect(Object.keys(result)).toEqual(["a", "z"]);
    expect(Object.keys((result as any).z)).toEqual(["a", "c"]);
    expect(Object.keys((result as any).a)).toEqual(["x", "z"]);
  });

  test("配列の各要素を処理する", () => {
    const input = [{ c: 1, a: 2 }, "string", 42];
    const result = sortNestedObject(input) as any[];

    expect(Array.isArray(result)).toBe(true);
    expect(Object.keys(result[0])).toEqual(["a", "c"]);
    expect(result[1]).toBe("string");
    expect(result[2]).toBe(42);
  });

  test("プリミティブ値はそのまま返す", () => {
    expect(sortNestedObject("string" as any)).toBe("string");
    expect(sortNestedObject(42 as any)).toBe(42);
    expect(sortNestedObject(null as any)).toBe(null);
  });

  test("空オブジェクト・空配列を処理する", () => {
    expect(sortNestedObject({})).toEqual({});
    expect(sortNestedObject([])).toEqual([]);
  });
});

describe("sortedStringify", () => {
  test("同じ内容で順序が異なるオブジェクトが同じ文字列になる", () => {
    const obj1 = { c: 1, a: 2, b: 3 };
    const obj2 = { a: 2, b: 3, c: 1 };

    const result1 = sortedStringify(obj1);
    const result2 = sortedStringify(obj2);

    expect(result1).toBe(result2);
    expect(result1).toBe('{"a":2,"b":3,"c":1}');
  });

  test("ネストしたオブジェクトで一貫性を保つ", () => {
    const obj1 = {
      z: { c: 1, a: 2 },
      a: { y: 3, x: 4 },
    };
    const obj2 = {
      a: { x: 4, y: 3 },
      z: { a: 2, c: 1 },
    };

    const result1 = sortedStringify(obj1);
    const result2 = sortedStringify(obj2);

    expect(result1).toBe(result2);
  });

  test("JSON.stringifyのパラメータを使用できる", () => {
    const input = { c: 1, a: 2, b: 3 };

    // replacer
    const withReplacer = sortedStringify(input, ["a", "c"]);
    expect(withReplacer).toBe('{"a":2,"c":1}');

    // space
    const withSpace = sortedStringify({ c: 1, a: 2 }, undefined, 2);
    expect(withSpace).toBe('{\n  "a": 2,\n  "c": 1\n}');
  });
});
