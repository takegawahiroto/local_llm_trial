#!/bin/bash

uv run python -c 'import document_parser.main; document_parser.main.main()' "$@"
