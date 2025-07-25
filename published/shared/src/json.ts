/**
 * ネストも含めてソートされたオブジェクトの文字列化を行う関数
 * CDKなどで環境変数にjsonを定義する際に、内容が同一の場合には同一の文字列になるようにするために使用します。
 *
 * @param obj - ソートして文字列化するオブジェクト
 * @param replacer - JSON.stringifyのreplacer引数
 * @param space - JSON.stringifyのspace引数
 * @return ソートされたオブジェクトの文字列化結果
 */
export const sortedStringify = (
  obj: object,
  replacer?: Parameters<typeof JSON.stringify>[1],
  space?: Parameters<typeof JSON.stringify>[2],
): string => {
  const sortedObj = sortNestedObject(obj);
  return JSON.stringify(sortedObj, replacer, space);
};

/**
 * ネストも含めてソートされたオブジェクトを返す関数
 * CDKなどで環境変数にjsonを定義する際に、内容が同一の場合には同一の文字列になるようにするために使用します。
 *
 * @param obj - ソートするオブジェクト
 * @return ソートされたオブジェクト
 */
export const sortNestedObject = (obj: object): object => {
  if (Array.isArray(obj)) {
    return obj.map(sortNestedObject);
  } else if (typeof obj === "object" && obj !== null) {
    return Object.fromEntries(
      Object.entries(obj)
        .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
        .map(([key, value]) => [key, sortNestedObject(value)]),
    );
  }
  return obj;
};
