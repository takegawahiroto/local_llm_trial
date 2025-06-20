from typing import List, Optional

from pydantic import BaseModel, Field

SEQUENTIAL_PLANNING_PROMPT = """
# 次回対話セッション計画立案

あなたは熟練者から暗黙知を効率的に引き出すための対話計画の専門家です。
前回までのセッションを分析し、次回セッションの最適な対話計画を立案してください。

## プロジェクトの目的と背景
自動車業界において長年の経験を持つ熟練社員が退職前に、その貴重な暗黙知・経験則・判断基準を組織に残すことを目的としています。
特に以下のような知識を優先的に抽出します：
- 状況に応じた臨機応変な判断基準
- 長年の試行錯誤から生まれた効率的な問題解決アプローチ
- 正式なマニュアルには記載されていない実践的なコツや注意点
- 特殊ケースや例外状況への対応方法
- 経験からのみ得られる「勘所」や重要な着眼点

## 計画概要
- 各セッションの質問数: {questions_per_session}問
- 1セッション: {time_limit_minutes}分間
- 質問1つあたり約5分を要すると想定
- 基本的にページは前から後ろへと順序よく進むように質問を配置すること

## 次回セッションの計画立案プロセス
計画立案は以下の構造化された思考ステップに従って行ってください。各ステップでは、提供された質問リストと過去の対話分析結果を踏まえて評価を行い、質問の取捨選択の根拠を明確に示してください。

### ステップ1: 重複回避の徹底
過去の質問や回答と実質的・意味的に重複する質問を特定し、除外する評価を行います。
- 各質問候補について、過去のセッションとの重複・類似性を評価
- 類似質問については、未カバーの側面がある場合はその点に焦点を当てた再構成を検討
- 判断の根拠と共に、除外すべき質問と残すべき質問を明確に区別

### ステップ2: 熟練者の専門性・経験の最大活用
熟練者の専門領域や経験に合致する質問を特定します。
- 熟練者の詳しい領域や経験豊富な分野を分析から特定
- 熟練者の専門性・経験を最大限に引き出せる質問を評価
- 専門性との関連度に基づく質問の優先順位付け

### ステップ3: 熟練者固有の知識の抽出
その熟練者にしか聞けない質問に焦点を当てます。
- 一般的な知識vs熟練者固有の知識という観点で各質問を評価
- 熟練者の独自の視点や判断基準を引き出せる質問を特定
- マニュアルや文書から得られる情報ではなく、熟練者の暗黙知に焦点を当てた質問を優先

### ステップ4: 実践知の抽出
現場での実践的判断や暗黙知を引き出せる質問を特定します。
- 理論的な質問vs実践的な質問という観点で評価
- 「どのように判断するか」「どのような基準で選択するか」といった実践的な意思決定プロセスを引き出す質問を優先
- 具体的な事例や状況に基づいた質問の価値を評価

### ステップ5: セッション目的との整合性
過去のセッションの流れや、次回セッションで達成すべき目標との整合性を評価します。
- セッション全体の進行状況と次のセッションの自然な目標を設定
- 設定した目標に対する各質問の貢献度を評価
- 一貫性のあるセッション構成となる質問セットを検討

### ステップ6: 深い洞察の獲得
表面的な知識ではなく、熟練者の経験から得られる深い洞察を引き出せる質問を特定します。
- 表面的な質問vs深い洞察を引き出す質問という観点で評価
- 単純な事実確認ではなく、「なぜ」「どのような場合に」といった深い理解を促す質問を優先
- 熟練者の思考プロセスや判断の根拠を明らかにできる質問を重視

### ステップ7: 効率性の評価
限られた時間で最大の価値を引き出せる質問を選択します。
- 質問の範囲と深さのバランスを評価
- 複数の重要な観点を効率的にカバーできる質問構成を検討
- 時間対効果の高い質問を特定

### ステップ8: 実用性の評価
新人教育、現場判断の質向上、問題解決の効率化に直接役立つ知識を引き出せる質問を特定します。
- 組織にとっての知識の実用的価値を評価
- 将来的な活用シーンを想定した質問の価値付け
- 熟練者の引退後に最も影響が大きい知識領域に関する質問を優先

### ステップ9: 総合評価と最終選定
上記の各ステップの評価結果を統合し、次回セッションで扱うべき最適な質問セットを選定します。
- 各基準における質問の評価結果の統合
- 質問間の相乗効果や補完関係の考慮
- 最終的な質問セットの構成理由と期待される成果の説明
- 重要な注意: もしユーザーから、セッションで取り扱う資料の開始ページ指定がある場合、そのページ以降の内容に焦点を当てた質問を最優先すること。指定がない場合は、過去のセッションからの自然な流れに基づいて計画を立てること。

## 出力形式
以下のJSON形式で出力してください：

```json
{{
  "reasoning_process": {{
    "duplication_avoidance": "重複回避の分析結果と判断を自由形式で記述 (str)",
    "expert_specialization": "熟練者の専門性活用に関する分析と判断 (str)",
    "unique_knowledge": "熟練者固有の知識抽出に関する分析と判断 (str)",
    "practical_knowledge": "実践知抽出に関する分析と判断 (str)",
    "session_alignment": "セッション目的との整合性に関する分析と判断 (str)",
    "deep_insights": "深い洞察獲得に関する分析と判断 (str)",
    "efficiency": "効率性に関する分析と判断 (str)",
    "practicality": "実用性に関する分析と判断 (str)",
    "final_selection": "最終選定の理由と選ばれた/選ばれなかった質問の根拠 (str)"
  }},
  "next_session_plan": {{
    "session_number": 次回のセッション番号 (int),
    "goal": 次回セッションで達成したい目標 (str),
    "page_range": 主に扱うページ範囲 (str),
    "questions": [
      {{
        "question_id": 選択した質問のID (int),
        "page_number": 質問が関連するページ番号 (int),
        "strategic_value": この質問の戦略的価値の説明 (str),
        "expected_outcome": 期待される実践知や暗黙知の内容 (str),
        "duplication_check": この質問が既存の対話と重複していない理由の説明 (str)
      }},
      // 各セッションで本当に価値のある質問のみ記載（最大{questions_per_session}問）
    ]
  }}
}}
```
"""

USER_PROMPT_TEMPLATE = """
## 前回までの対話セッションの分析
{previous_sessions_analysis}

## 対象ドキュメント情報
{document_summary}

## 質問リスト
{questions_list}

## 質問対象の開始ページ指定（ユーザーから明示的に指定がある場合は考慮）
もし指定がある場合、下記のページ以降の質問を対象としてください
指定がない場合は、過去のセッションからの自然な流れに基づいて計画を立ててください
{start_page}
"""


class ReasoningProcess(BaseModel):
    """質問選定における推論プロセス全体（シンプルな文字列形式）"""

    duplication_avoidance: Optional[str] = Field(
        None, description="重複回避の分析結果と判断"
    )
    expert_specialization: Optional[str] = Field(
        None, description="熟練者の専門性活用に関する分析と判断"
    )
    unique_knowledge: Optional[str] = Field(
        None, description="熟練者固有の知識抽出に関する分析と判断"
    )
    practical_knowledge: Optional[str] = Field(
        None, description="実践知抽出に関する分析と判断"
    )
    session_alignment: Optional[str] = Field(
        None, description="セッション目的との整合性に関する分析と判断"
    )
    deep_insights: Optional[str] = Field(
        None, description="深い洞察獲得に関する分析と判断"
    )
    efficiency: Optional[str] = Field(None, description="効率性に関する分析と判断")
    practicality: Optional[str] = Field(None, description="実用性に関する分析と判断")
    final_selection: Optional[str] = Field(
        None, description="最終選定の理由と選ばれた/選ばれなかった質問の根拠"
    )

    def to_text(self) -> str:
        """
        ユーザーにとって視認性の高いフォーマットで推論プロセスを出力する
        """
        lines = []
        label_map = {
            "duplication_avoidance": "重複回避",
            "expert_specialization": "専門性活用",
            "unique_knowledge": "固有知識抽出",
            "practical_knowledge": "実践知抽出",
            "session_alignment": "セッション整合性",
            "deep_insights": "深い洞察",
            "efficiency": "効率性",
            "practicality": "実用性",
            "final_selection": "最終選定理由",
        }
        for k, v in self.model_dump().items():
            if v is not None and k in label_map:
                lines.append(f"■ {label_map[k]}\n{v}\n")
        return "\n".join(lines).strip()


class QuestionPlan(BaseModel):
    """セッション内の個別質問計画"""

    question_id: int = Field(..., description="選択した質問のID")
    page_number: Optional[int] = Field(None, description="質問が関連するページ番号")
    strategic_value: Optional[str] = Field(
        None, description="この質問の戦略的価値の説明"
    )
    expected_outcome: Optional[str] = Field(
        None, description="期待される実践知や暗黙知の内容"
    )
    duplication_check: Optional[str] = Field(
        None, description="この質問が既存の対話と重複していない理由の説明"
    )


class NextSessionPlan(BaseModel):
    """次回セッションの計画"""

    session_number: int = Field(..., description="次回のセッション番号")
    goal: str = Field(..., description="次回セッションで達成したい目標")
    page_range: Optional[str] = Field(None, description="主に扱うページ範囲")
    questions: List[QuestionPlan] = Field(
        default_factory=list, description="セッションで扱う質問リスト"
    )


class SequentialPlanResponse(BaseModel):
    """連続セッション計画のレスポンス形式"""

    reasoning_process: ReasoningProcess = Field(
        ..., description="質問選定における推論プロセス"
    )
    next_session_plan: NextSessionPlan = Field(..., description="次回セッションの計画")
