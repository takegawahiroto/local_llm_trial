#!/bin/bash
rm -fr out 
turbo prune --docker --out-dir=out/api @repo/front @repo/api && cp Dockerfile out/api
turbo prune --docker --out-dir=out/python-api @repo/python-api && cp Dockerfile out/python-api
