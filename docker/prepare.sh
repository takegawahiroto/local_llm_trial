#!/bin/bash
dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
out_dir="$dir/out"
rm -fr "$out_dir"
mkdir -p "$out_dir" 

# CDKでビルドする際に他のファイルが混ざるとアセットハッシュが変わってしまうので、
# Dockerfileも出力先にコピーする

turbo prune --docker --out-dir="$out_dir/api" @repo/front @repo/api \
  && cp Dockerfile "$out_dir/api"

turbo prune --docker --out-dir="$out_dir/python-api" @repo/python-api \
  && cp Dockerfile "$out_dir/python-api"
