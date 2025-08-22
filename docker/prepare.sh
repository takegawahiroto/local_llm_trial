#!/bin/bash
dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
out_dir="$dir/out"
rm -fr "$out_dir"
mkdir -p "$out_dir" 

# CDKでビルドする際に他のファイルが混ざるとアセットハッシュが変わってしまうので、 Dockerfileも出力先にコピーする

API_IMAGE_PACKAGES="@repo/api @repo/front"
API_OUT_DIR="$out_dir/api"

turbo prune \
  --docker \
  --out-dir=$API_OUT_DIR \
  $API_IMAGE_PACKAGES

cp $dir/Dockerfile $API_OUT_DIR

# ------------------

PYTHON_API_IMAGE_PACKAGES="@repo/python-api"
PYTHON_API_OUT_DIR="$out_dir/python-api"

turbo prune \
  --docker \
  --out-dir=$PYTHON_API_OUT_DIR \
  $PYTHON_API_IMAGE_PACKAGES

  cp $dir/Dockerfile "$out_dir/python-api"
