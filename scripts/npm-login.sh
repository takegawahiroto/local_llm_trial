#!/bin/bash

aws_opts="codeartifact login --tool npm --repository ags-swe-packages --domain ags-swe --domain-owner 039612869228 --region ap-northeast-1 --namespace @ags-swe"

if command -v awsume &> /dev/null; then
  echo "Using awsume to set up credentials"
  source awsume ags-shared-packages
  aws $aws_opts
else
  echo "Using AWS CLI directly to set up credentials"
  aws $aws_opts --profile ags-shared-packages
fi
