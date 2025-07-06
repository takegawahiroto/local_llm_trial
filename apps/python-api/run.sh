#!/bin/bash

uv run uvicorn api_algo.app:app \
    --host 0.0.0.0 \
    --port 8000

