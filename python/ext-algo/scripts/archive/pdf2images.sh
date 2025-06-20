#!/bin/bash

# poppler-utilsのインストールが必要
# dockerfileに記述してあるが、ローカルでやる場合はこちらを実施
# sudo yum install poppler-utils

cd /home/ec2-user/toyota-knowledge-transfer-algo/src/scripts
data_dir="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント"
filepaths=(
    # "『計測の基礎』.pdf"
    # "★②締付教育.pdf"
    # "マシンゲージの取扱い.pdf"
    "工作図の読み方_01-20.pdf"
    # "工作図の読み方_21-29.pdf"
    # "工作図の読み方_30-50.pdf"
    # "工作図の読み方_51-70.pdf"
)
quality=400
output_dir="$data_dir/images_$quality"

for filepath in "${filepaths[@]}"; do
    echo "Processing file: $data_dir/$filepath"
    poetry run python3 pdf2images.py "$data_dir/$filepath" "$output_dir"
done
