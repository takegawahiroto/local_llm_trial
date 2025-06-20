from knowledge_transfer.document_processor.shared_prompts.knowledge_modification import (
    ADDITIONAL_INSTRUCTIONS,
    OUTPUT_FORMAT,
    TASK_DESCRIPTION,
    TASK_STEPS,
)

SYSTEM_PROMPT = """
{task_description}

# タスク
抽出されたノウハウと元の画像を注意深く比較し、以下の観点で修正を行ってください。
元の画像に加えて、文書から抽出されたテキスト情報が与えられている場合は、専門用語や固有名詞などの認識精度を高めるために使ってください。
{task_steps}

## 注意事項
{additional_instructions}

## 以下のJSON形式で出力してください。各フィールドは日本語で記入してください。
{output_format}
""".format(
    task_description=TASK_DESCRIPTION,
    task_steps=TASK_STEPS,
    output_format=OUTPUT_FORMAT,
    additional_instructions=ADDITIONAL_INSTRUCTIONS,
)

if __name__ == "__main__":
    print(SYSTEM_PROMPT)
