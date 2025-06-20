from knowledge_transfer.document_processor.shared_prompts.knowledge_extraction import (
    INPUT_INFORMATION,
    INPUT_INFORMATION_WITHOUT_PARSED_TEXT,
    OUTPUT_FORMAT,
    TASK_DESCRIPTION,
    TASK_STEPS,
    TASK_STEPS_WITHOUT_PARSED_TEXT,
)

TASK_STEPS_STR = "\n".join(
    [f"{i+1}. {step.lstrip()}" for i, step in enumerate(TASK_STEPS)]
)

TASK_STEPS_STR_WITHOUT_PARSED_TEXT = "\n".join(
    [f"{i+1}. {step.lstrip()}" for i, step in enumerate(TASK_STEPS_WITHOUT_PARSED_TEXT)]
)

SYSTEM_PROMPT = """
{task_description}

## 入力情報
このタスクを実行する際、以下の情報が提供されます：
{input_information}

## タスク手順
以下の手順に従ってタスクを完了してください：
{task_steps}

## 以下のJSON形式で出力してください。各フィールドは日本語で記入してください。
{output_format}
""".format(
    task_description=TASK_DESCRIPTION,
    input_information=INPUT_INFORMATION,
    task_steps=TASK_STEPS_STR,
    output_format=OUTPUT_FORMAT,
)

SYSTEM_PROMPT_WITHOUT_PARSED_TEXT = """
{task_description}

## 入力情報
このタスクを実行する際、以下の情報が提供されます：
{input_information_without_parsed_text}

## タスク手順
以下の手順に従ってタスクを完了してください：
{task_steps_without_parsed_text}

## 以下のJSON形式で出力してください。各フィールドは日本語で記入してください。
{output_format}
""".format(
    task_description=TASK_DESCRIPTION,
    input_information_without_parsed_text=INPUT_INFORMATION_WITHOUT_PARSED_TEXT,
    task_steps_without_parsed_text=TASK_STEPS_STR_WITHOUT_PARSED_TEXT,
    output_format=OUTPUT_FORMAT,
)


if __name__ == "__main__":
    print(SYSTEM_PROMPT)
    print(SYSTEM_PROMPT_WITHOUT_PARSED_TEXT)
