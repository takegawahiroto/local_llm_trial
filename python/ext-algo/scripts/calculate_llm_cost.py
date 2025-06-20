import argparse

from knowledge_transfer.document_processor.steps.interface import (
    PipelineContext,
    StepResult,
)


def calculate_total_tokens(
    step_results: list[StepResult],
) -> tuple[int, int, list[int]]:
    """Calculate total input and output tokens across all steps"""
    total_input_tokens = 0
    total_output_tokens = 0
    page_numbers = []

    for result in step_results:
        total_input_tokens += result.metrics.get("input_tokens", 0)
        total_output_tokens += result.metrics.get("output_tokens", 0)
        page_numbers.extend(result.page_numbers)

    return total_input_tokens, total_output_tokens, sorted(list(set(page_numbers)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("yaml_path", type=str, help="Path to the YAML file")
    args = parser.parse_args()

    # Load YAML into PipelineContext
    context = PipelineContext.from_yaml_file(args.yaml_path)

    # Calculate total tokens across all steps
    total_input = 0
    total_output = 0

    for step_name, step_results in context.step_results.items():
        input_tokens, output_tokens, pages = calculate_total_tokens(step_results)
        total_input += input_tokens
        total_output += output_tokens
        print(f"\nStep: {step_name}")
        print(f"Pages processed: {pages}")
        print(f"Input tokens: {input_tokens}")
        print(f"Output tokens: {output_tokens}")
        print(f"Average input tokens per page: {input_tokens / len(pages):.1f}")
        print(f"Average output tokens per page: {output_tokens / len(pages):.1f}")

    print("\n" + "=" * 50)
    print(f"Total input tokens: {total_input}")
    print(f"Total output tokens: {total_output}")


if __name__ == "__main__":
    main()
