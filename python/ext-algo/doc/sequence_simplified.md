# シーケンス図

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant WebApp as ウェブアプリ
    participant STT as 音声認識API
    participant TTS as 音声合成API
    participant Dialog as 対話モジュール
    participant S3 as データベース

    User ->> WebApp: アクセスし、ドキュメントを選択
    WebApp ->> S3: ドキュメント情報の取得
    S3 ->> WebApp: ドキュメント情報の返却
    WebApp ->> User: ドキュメント情報の表示
    WebApp ->> Dialog: 会話の開始
    
    loop 質問が完了するまで対話を継続
        Dialog ->> S3: 対話履歴の取得
        S3 ->> Dialog: 対話履歴の返却
        Dialog ->> Dialog: AI発話の生成
        Dialog ->> WebApp: AI発話の返却
        WebApp ->> TTS: AI発話の音声変換
        TTS ->> WebApp: 音声データの返却
        WebApp ->> User: AI発話の音声データおよびテキストを出力
        User ->> STT: AI発話に対して音声で返答
        STT ->> WebApp: ユーザーの返答を文字起こし
        WebApp ->> Dialog: 返答のテキスト情報を送信
        Dialog ->> S3: 対話履歴を書き込み
        Dialog ->> Dialog: 対話状態の判定
    end

    Dialog ->> Dialog: 対話から得られた追加ノウハウの生成
    Dialog ->> WebApp: 追加ノウハウを送信
    WebApp ->> User: 対話から得られた追加ノウハウを表示
    WebApp ->> S3: 追加ノウハウを保存
```
