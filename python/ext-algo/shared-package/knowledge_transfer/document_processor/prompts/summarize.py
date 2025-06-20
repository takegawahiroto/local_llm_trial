from knowledge_transfer.document_processor.shared_prompts.summarize import (
    INPUT_INFORMATION,
    OUTPUT_FORMAT,
    TASK_DESCRIPTION,
    TASK_STEPS,
)

SYSTEM_PROMPT = """
{task_description}

## 入力情報
{input_information}

## タスク
{task_steps}

## 出力形式
以下の形式で出力してください。
{output_format}
""".format(
    task_description=TASK_DESCRIPTION,
    input_information=INPUT_INFORMATION,
    task_steps=TASK_STEPS,
    output_format=OUTPUT_FORMAT,
)

if __name__ == "__main__":
    print(SYSTEM_PROMPT)
