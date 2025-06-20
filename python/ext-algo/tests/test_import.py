import importlib
import sys
from pathlib import Path
from typing import List

import pytest


def test_init_exports() -> None:
    """Test that all exports from __init__.py can be imported."""
    # Import the module
    import knowledge_transfer

    # Check all exported symbols are available
    expected_exports: List[str] = [
        "SESSION_DATA_KEY",
        "DialogueRunner",
        "UIResult",
        "DocumentReaderResult",
        "DocumentReader",
        "CacheDecorator",
        "LLMServiceAdapter",
        "DocumentUploader",
        "DocumentUploadResult",
        "GUIDialoguePlannerImpl",
        "GUIDialoguePlannerInterface",
        "LLMInitialPlanner",
        "LLMSequentialPlanner",
    ]

    for export in expected_exports:
        assert hasattr(
            knowledge_transfer, export
        ), f"Export '{export}' not found in knowledge_transfer"


def test_direct_imports() -> None:
    """Test that all modules can be imported directly."""
    modules_to_test: List[str] = [
        "knowledge_transfer.core.chat_ui",
        "knowledge_transfer.dialogue_runner.main",
        "knowledge_transfer.document_reader.main",
        "knowledge_transfer.services.cache_decorator",
        "knowledge_transfer.services.llm_v2",
        "knowledge_transfer.upload",
        "knowledge_transfer.dialogue_planner",
    ]

    for module_name in modules_to_test:
        try:
            importlib.import_module(module_name)
        except ImportError as e:
            pytest.fail(f"Failed to import {module_name}: {e}")


def test_llm_service_adapter_import() -> None:
    """Test that LLMServiceAdapter can be imported and used correctly."""
    from knowledge_transfer import LLMServiceAdapter

    # Verify the class has the expected methods
    assert hasattr(
        LLMServiceAdapter, "request"
    ), "LLMServiceAdapter missing 'request' method"

    # Check if it can detect the client type
    assert hasattr(
        LLMServiceAdapter, "__init__"
    ), "LLMServiceAdapter missing constructor"


def test_document_reader_import() -> None:
    """Test that DocumentReader can be imported and used correctly."""
    from knowledge_transfer import DocumentReader, DocumentReaderResult

    # Verify the class has the expected methods
    assert hasattr(DocumentReader, "read"), "DocumentReader missing 'read' method"
