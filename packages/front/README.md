# Frontend Routes Structure

このパッケージは TanStack Router のファイルベースルーティングを用いています。

## ディレクトリ構造

```
src/routes/
├── __root.tsx
├── index.tsx
├── -components/          # ルート間で共有されるUI/レイアウト
│   └── RouteLayout.tsx
├── edit/                 # 編集ページ
│   ├── index.tsx
│   ├── -components/
│   ├── -hooks/
│   └── -utils/
└── search/               # 検索ページ
    ├── index.tsx
    └── -components/
```

注意: `-` で始まるディレクトリはルーティングに含まれません（コロケーション用）。

## 追加ノート
- ルートの再生成は `pnpm dev` / `pnpm build` 時に自動で行われます。
- ページ固有のテストは各ページ配下に配置します（例: `edit/index.test.tsx`）。


