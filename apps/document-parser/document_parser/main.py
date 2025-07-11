import os
import sys
import json
import boto3
import logging
import shutil
import traceback
import unicodedata
import tempfile
from typing import Union

import requests
import dotenv

from knowledge_transfer import DocumentUploadResult, DocumentUploader, LLMServiceAdapter
from anthropic import AnthropicBedrock
from pydantic import BaseModel

from .settings import load_from_env, load_from_ssm
from .internal_api_client import (
    InternalAPIHttpClient,
    Result,
    Result1,
    UpdateDocumentStatusInput,
)

from mypy_boto3_s3 import S3Client


class Args(BaseModel):
    pdf_s3_uri: str
    output_s3_uri: str
    document_id: str


logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)


def main():
    if os.getenv("ENVIRONMENT") == "development":
        dirname = os.path.dirname(__file__)
        env_path = os.path.join(dirname, "..", "..", "..", ".env.gen")
        dotenv.load_dotenv(dotenv_path=env_path, override=True)
        settings = load_from_env("DOCUMENT_PARSER_CONFIG")
    else:
        settings = load_from_ssm(
            parameter_name=os.getenv("SSM_PARAMETER_NAME", "not-set")
        )

    s3_client = boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        aws_access_key_id="dummy" if settings.s3_endpoint_url else None,
        aws_secret_access_key="dummy" if settings.s3_endpoint_url else None,
    )

    arg1 = sys.argv[1]
    args = Args.model_validate_json(arg1)
    intput_s3_uri = args.pdf_s3_uri
    if not intput_s3_uri.startswith("s3://"):
        log.error("The file path must start with 's3://'.")
        sys.exit(1)

    output_s3_uri = args.output_s3_uri
    if not output_s3_uri.startswith("s3://"):
        log.error("The output path must start with 's3://'.")
        sys.exit(1)
    if output_s3_uri.endswith("/"):
        output_s3_uri = output_s3_uri[:-1]

    document_id = args.document_id

    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            print(f"Temporary directory created: {tmpdir}")
            local_pdf_path = os.path.join(tmpdir, os.path.basename(intput_s3_uri))
            download_from_s3(s3_client, intput_s3_uri, local_pdf_path)

            local_images_dir = os.path.join(tmpdir, "images")
            if os.path.exists(local_images_dir):
                shutil.rmtree(local_images_dir)
            os.makedirs(local_images_dir, exist_ok=True)

            local_json_path = os.path.join(tmpdir, "document_upload_result.json")

            client = AnthropicBedrock(aws_region=settings.aws_bedrock_region)
            llm_service = LLMServiceAdapter(client)
            document_uploader = DocumentUploader(
                llm_service=llm_service,
                model_name=settings.aws_bedrock_model_id_sonnet,
                batch_size=40,
                max_workers=40,
            )

            result = document_uploader.run(
                pdf_path=local_pdf_path,
                image_save_dir=local_images_dir,
            )
            result.to_json_file(local_json_path)
            replace_local_paths_in_json(local_json_path, output_s3_uri, tmpdir)

            upload_file_to_s3(s3_client, local_json_path, output_s3_uri)
            upload_directory_to_s3(
                s3_client, local_images_dir, f"{output_s3_uri}/images/"
            )

            # Call internal API to update document status
            update_document_analysis_status(
                settings.internal_api_base_url,
                document_id,
                Result(
                    status="COMPLETED",
                    summary=content_summary_from_result(result),
                    outputJsonPath=f"{output_s3_uri}/document_upload_result.json",
                    imageBasePath=f"{output_s3_uri}/images/",
                ),
            )

    except Exception as e:
        log.error(f"Document processing failed: {e}", exc_info=True)
        with open("/tmp/error.log", "w", encoding="utf-8") as f:
            f.write(traceback.format_exc())
        upload_file_to_s3(s3_client, "/tmp/error.log", output_s3_uri)

        # Call internal API to update document status as failed
        try:
            update_document_analysis_status(
                settings.internal_api_base_url,
                document_id,
                Result1(
                    status="FAILED",
                    errorMessage=str(e),
                ),
            )
        except Exception as api_error:
            log.error(f"Failed to update document status via API: {api_error}")

        sys.exit(1)


# S3オブジェクト名のUnicodeの差異をチェックし、正確な一致でファイルをダウンロードする
def download_from_s3(s3_client: S3Client, s3_path: str, local_path: str):
    bucket, prefix = s3_path[5:].split("/", 1)
    prefix_dir = unicodedata.normalize("NFC", os.path.dirname(prefix)) + "/"
    filename = unicodedata.normalize("NFC", os.path.basename(prefix))

    objects = s3_client.list_objects_v2(Bucket=bucket, Prefix=prefix_dir)
    if "Contents" not in objects:
        raise FileNotFoundError(f"No files found in prefix: {prefix_dir}")
    for obj in objects["Contents"]:
        if "Key" not in obj:
            continue
        s3_key = obj["Key"]
        s3_dir = os.path.dirname(s3_key)
        s3_filename = os.path.basename(s3_key)
        if (
            unicodedata.normalize("NFC", s3_dir) == prefix_dir.rstrip("/")
            and unicodedata.normalize("NFC", s3_filename) == filename
        ):
            s3_client.download_file(bucket, s3_key, local_path)
            return
    raise FileNotFoundError(f"{filename} not found in S3 bucket under {prefix_dir}")


def upload_file_to_s3(s3_client: S3Client, local_path: str, s3_path: str):
    bucket, folder = s3_path[5:].split("/", 1)
    s3_key = f"{folder.rstrip('/')}/{os.path.basename(local_path)}"
    s3_client.upload_file(local_path, bucket, s3_key)


def upload_directory_to_s3(s3_client: S3Client, local_dir: str, s3_dir: str):
    bucket, folder = s3_dir[5:].split("/", 1)
    for root, _, files in os.walk(local_dir):
        for file in files:
            local_file = os.path.join(root, file)
            rel_path = os.path.relpath(local_file, local_dir).replace(os.sep, "/")
            s3_key = f"{folder.rstrip('/')}/{rel_path}"
            s3_client.upload_file(local_file, bucket, s3_key)


def replace_local_paths_in_json(json_path: str, s3_base: str, tmp_dir: str):
    with open(json_path, encoding="utf-8") as f:
        data = json.load(f)

    data = process_paths(data, s3_base, tmp_dir)
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def process_paths(obj: str, base: str, tmp_dir: str):
    if isinstance(obj, str) and obj.startswith(tmp_dir):
        replaced = (
            f"{base.rstrip('/')}/{os.path.relpath(obj, tmp_dir).replace(os.sep, '/')}"
        )
        log.info(f"Replacing path: {obj} -> {replaced}")
        return replaced
    elif isinstance(obj, dict):
        return {k: process_paths(v, base, tmp_dir) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [process_paths(i, base, tmp_dir) for i in obj]
    return obj


def content_summary_from_result(result: DocumentUploadResult) -> str:
    page_numbers = result.get_page_numbers()
    snippets: list[str] = []
    for i in range(min(5, len(page_numbers))):
        content = result.get_page_content(page_number=page_numbers[i])
        if content.strip():
            snippets.append(content.strip())
        if len(snippets) >= 3:
            break
    if snippets:
        return "\n".join(snippets)

    raise ValueError("No content found in the document.")


def update_document_analysis_status(
    api_base_url: str, document_id: str, result: Union[Result, Result1]
):
    """Call internal API to update document analysis status"""
    client = InternalAPIHttpClient(api_base_url + "/internal-api")
    try:
        client.update_document_status(
            UpdateDocumentStatusInput(
                documentId=document_id,
                result=result,
            )
        )
        log.info(f"Successfully updated document status for {document_id}")
    except requests.exceptions.RequestException as e:
        log.error(f"Failed to update document status: {e}")
        raise


if __name__ == "__main__":
    main()
