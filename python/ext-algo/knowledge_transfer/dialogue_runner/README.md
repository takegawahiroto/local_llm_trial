## ディレクトリ構造

```
dialogue_runner/
├── agent/                  # 対話エージェントの実装
│   ├── dialogue_agent_impl.py       # 実際の対話エージェント実装
│   ├── dialogue_agent_interface.py  # エージェントインターフェース
│   └── dialogue_agent_mock.py       # テスト用モック実装
├── state/                  # 状態管理の基盤クラス
│   ├── state_processor.py           # 状態処理の基底クラス
│   ├── state_types.py               # 対話状態の定義
│   └── transition.py                # 状態遷移の管理
├── state_impl/             # 状態の具体的な実装
│   ├── processors/                  # 各状態のプロセッサ実装
│   ├── prompts/                     # LLMへのプロンプト定義
│   └── processor_factory.py         # プロセッサのファクトリー
└── main.py                 # メインの実行モジュール
```

## 主要コンポーネント

### DialogueRunner (main.py)

対話システムの中核クラスで、以下の責務を持ちます：
- セッション管理：対話の状態と履歴を保持
- UIとの連携：ユーザーインターフェースへの結果提供
- 対話の前処理/後処理：入出力の整形や保存

### DialogueAgent (agent/dialogue_agent_impl.py)

実際の対話処理を実行するクラスで、以下を担当します：
- LLMを使った対話生成の実装
- 適切な状態プロセッサの選択と実行

### 状態マシン (state/)

対話をステートマシンとして管理するコンポーネントです：
- `DialogueState`：対話の状態を表す列挙型（PERSONA_HEARING, QUESTION_START など）
- `BaseStateProcessor`：各状態の処理を定義する抽象基底クラス
- `TransitionManager`：状態間の遷移ルールを管理

## 対話の流れ

対話は以下の状態を順番に遷移しながら進行します：

1. **PERSONA_HEARING**：ユーザーのペルソナ情報（名前、部署など）を収集
2. **QUESTION_START**：対話の開始確認と導入
3. **QUESTION**：資料に関する質問応答
4. **SUPPLEMENTARY_CONFIRMATION**：補足情報の確認
5. **KNOWHOW_GENERATION**：収集した情報からノウハウの生成
6. **EXPERT_STORY_START**：専門家の経験談を聞くための導入
7. **EXPERT_STORY**：専門家の経験談の収集
8. **WRAPUP**：対話のまとめと終了
9. **SESSION_END**：セッションの完全終了

## 状態プロセッサー

各状態には対応するプロセッサークラスが実装されており、以下の2つの主要メソッドを持ちます：

- `process_input(session_data)`：ユーザー入力を処理し、状態遷移の判断に必要なメタデータを返します
- `generate_response(session_data, metadata)`：現在の状態に基づき、適切な応答を生成します

## プロンプト管理

`state_impl/prompts/` ディレクトリには、LLMへのプロンプトテンプレートが定義されています。各状態や目的に応じたプロンプトが用意されており、対話の質を高めるために最適化されています。


## 拡張方法

新しい対話状態を追加する場合：
1. `state/state_types.py` の `DialogueState` に新しい状態を追加
2. `state_impl/processors/` に新しい状態プロセッサーを実装
3. `state_impl/processor_factory.py` のファクトリー関数に新しいプロセッサーを登録
