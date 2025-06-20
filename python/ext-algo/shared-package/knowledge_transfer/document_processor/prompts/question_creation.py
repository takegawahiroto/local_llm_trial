from knowledge_transfer.document_processor.shared_prompts.question_creation import (
    OUTPUT_FORMAT,
    TASK_DESCRIPTION,
    TASK_STEPS,
)

TASK_STEPS_STR = "\n".join(
    [f"{i+1}. {step.lstrip()}" for i, step in enumerate(TASK_STEPS)]
)

SYSTEM_PROMPT = """
{task_description}

以下の手順に従ってタスクを完了してください：
{task_steps}

以下の JSON 形式で質問リストを提示してください。各フィールドは日本語で記入してください：
{output_format}
""".format(
    task_description=TASK_DESCRIPTION,
    task_steps=TASK_STEPS_STR,
    output_format=OUTPUT_FORMAT,
)

if __name__ == "__main__":
    print(SYSTEM_PROMPT)
