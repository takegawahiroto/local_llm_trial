# シーケンス図
## 熟練社員との対話
- 対話履歴：ユーザーとAIそれぞれの発話のリスト
- 回答ステータス：あらかじめストックされた質問のリストに対して、それぞれの質問に対する回答が充足されているかを表すブール列
- 質問完了フラグ：対話セッションを終了するかどうかの条件判定フラグ（ブール）

```mermaid
sequenceDiagram
    actor User as ユーザ（熟練社員）
    participant WebApp
    participant STT as Web Speech Recognition
    participant Dialog as 対話モジュール
    participant TTS as Azure Text-to-Speech
    participant S3 as Amazon S3

    Note left of User: 1. ドキュメントを選択
    User ->> WebApp: アクセス
    WebApp ->> S3: ドキュメント一覧の取得
    S3 ->> WebApp: ドキュメント一覧の返却
    WebApp ->> User: ドキュメント一覧の表示
    User ->> WebApp: ドキュメントの選択
    WebApp ->> S3: ドキュメント情報（ページ画像・ノウハウ・質問のリスト）の取得
    S3 ->> WebApp: ドキュメント情報（ページ画像・ノウハウ・質問のリスト）の返却
    WebApp ->> User: ドキュメント情報（ページ画像・ノウハウ・質問のリスト）の表示
    
    Note left of User: 2. トピック全体に関する広めの質問を実施
    loop トピック全体に関する質問が完了するまで対話を継続
        WebApp ->> S3: 対話履歴・回答ステータスの取得
        S3 ->> WebApp: 対話履歴・回答ステータスの返却
        WebApp ->> Dialog: AI発話の生成指示（ドキュメント情報・対話履歴を含む）
        Dialog ->> Dialog: AI発話を生成（内部的にLLM APIを使用）
        Dialog ->> WebApp: AI発話の返却
        WebApp ->> TTS: AI発話の音声変換
        TTS ->> WebApp: 音声データの返却
        WebApp ->> User: AI発話の音声データおよびテキストを出力
        User ->> STT: 音声で回答する
        STT ->> WebApp: User回答を文字起こし
        WebApp ->> Dialog: 対話履歴を送信
        Dialog ->> Dialog: 回答ステータスを更新
        Dialog ->> S3: 対話履歴・回答ステータスを保存
        Dialog ->> Dialog: 質問完了の条件判定
    end
    Dialog ->> Dialog: 対話から得られた追加ノウハウの生成
    Dialog ->> WebApp: 追加ノウハウを送信
    WebApp ->> User: 対話から得られた追加ノウハウを表示
    WebApp ->> S3: 追加ノウハウを保存

    Note left of User: 3. それぞれの画像に対する詳細な質問を実施
    loop 画像を全て読み取り終えるまで
        loop 画像iに対する質問が完了するまで
            WebApp ->> S3: 対話履歴・回答ステータスの取得
            S3 ->> WebApp: 対話履歴・回答ステータスの返却
            WebApp ->> Dialog: AI発話の生成指示（ドキュメント情報・対話履歴を含む）
            Dialog ->> WebApp: AI発話の返却
            WebApp ->> TTS: AI発話の音声変換
            TTS ->> WebApp: 音声データの返却
            WebApp ->> User: AI発話の音声データおよびテキストを出力
            User ->> STT: 音声でのUser回答
            STT ->> WebApp: User回答の文字起こし
            WebApp ->> Dialog: 対話履歴を送信
            Dialog ->> Dialog: 回答ステータスを更新
            Dialog ->> S3: 対話履歴・回答ステータスを保存
            Dialog ->> Dialog: 質問完了の条件判定
        end
        WebApp ->> Dialog: 現在の画像に対する追加ノウハウを生成
        Dialog ->> WebApp: 追加ノウハウを送信
        WebApp ->> User: 追加ノウハウを表示
        WebApp ->> S3: 追加ノウハウを保存
    end

    Note left of User: 4. 最終的に得られたノウハウを出力
    WebApp ->> S3: 追加ノウハウリストを取得
    S3 ->> WebApp: 追加ノウハウリストを返却
    WebApp ->> User: 追加ノウハウリストを表示
```

