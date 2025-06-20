#!/bin/bash

set -e
cd /home/ec2-user/toyota-knowledge-transfer-algo/

DOCUMENT_DIR="/home/ec2-user/toyota-knowledge-transfer-algo/data/サンプルドキュメント"
IMAGE_DIR="${DOCUMENT_DIR}/images_400"

# ファイル名と対応するページ番号を定義
declare -A document_pages=(
  ["【2】ねじ締結"]="42 43 44 45"
  ["工作図の読み方_01-20"]="3 8 11 12"
  ["工作図の読み方_30-50"]="3 4"
  ["マシンゲージの取扱い"]="4 5 6 14 40 41"
  ["★②締付教育"]="5 13 22 30"
  ["『計測の基礎』"]="10 11 14 16 38"
  ["デフ・ハイポイドギヤの基礎_01_26"]="10"
  #["加工GEL完成度向上活動_カム穴Bo精度向上"]="1"
)

# 各ドキュメントに対して処理を実行
for document in "${!document_pages[@]}"; do
  echo "Processing document: $document"
  echo "Pages: ${document_pages[$document]}"
  
  poetry run python scripts/image2knowhow_20240919.py \
    --image_dir "${IMAGE_DIR}/${document}" \
    --pdf_path "${DOCUMENT_DIR}/${document}.pdf" \
    --pages ${document_pages[$document]}
done
