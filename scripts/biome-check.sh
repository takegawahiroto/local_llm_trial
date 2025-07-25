#!/bin/bash

# CI環境でなければ自動的にfix
if [ -z "$CI" ]; then
  pnpm biome check --fix
else
  pnpm biome check
fi

