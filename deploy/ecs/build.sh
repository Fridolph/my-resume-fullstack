#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
source deploy/ecs/lib.sh

[[ $# -eq 3 || ( $# -eq 4 && $4 == --push ) ]] ||
  fail '用法: bash deploy/ecs/build.sh 镜像前缀 版本 linux/amd64|linux/arm64 [--push]'
prefix=$1
tag=$2
platform=$3
check_prefix "$prefix"
check_tag "$tag"
[[ "$platform" == linux/amd64 || "$platform" == linux/arm64 ]] || fail '请先核对 ECS 架构'
revision=$(git rev-parse HEAD)
if [[ ${4:-} == --push ]]; then
  changes=$(git status --porcelain)
  [[ -z "$changes" ]] || fail '请从干净工作区构建并推送镜像'
fi

# 先在本地完成三端构建，避免某一端编译失败时提前推送其他端。
for app in web admin server; do
  docker buildx build --load --platform "$platform" --target "$app" \
    --build-arg "NODE_IMAGE=${NODE_IMAGE:-node:24-bookworm-slim}" \
    --label "org.opencontainers.image.revision=$revision" \
    -f deploy/ecs/Dockerfile -t "$prefix-$app:$tag" .
done

if [[ ${4:-} == --push ]]; then
  changes=$(git status --porcelain)
  [[ -z "$changes" && "$revision" == "$(git rev-parse HEAD)" ]] || fail '构建中工作区或版本发生变化，取消推送'
  for app in web admin server; do docker push "$prefix-$app:$tag"; done
fi
