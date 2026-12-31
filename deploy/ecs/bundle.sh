#!/usr/bin/env bash
# 本地打包。仅收录白名单内的运行文件，不把工作区配置、数据或 Git 历史发到 ECS。
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
umask 077
[[ $# -eq 1 || $# -eq 4 ]] ||
  fail '用法: bash deploy/ecs/bundle.sh 版本 [镜像前缀 平台 PostgreSQL-18-镜像]'
check_tag "$1"
if [[ $# -eq 4 ]]; then
  check_prefix "$2"
  [[ "$3" == linux/amd64 || "$3" == linux/arm64 ]] || fail '不支持的目标平台'
  check_postgres_image "$4"
fi
mkdir -p .local/bundles
dest=".local/bundles/$1"
# 在同一文件系统暂存，全部文件校验通过后再移动。写入中断时不留下可被误传的版本。
tmp="$dest.partial"
mkdir "$tmp" || fail '该版本正在归档或有未完成的临时目录'
cleanup() {
  if [[ -d "$tmp" ]]; then
    rm -f "$tmp/stack.tgz" "$tmp/images.tar.gz" "$tmp/SHA256SUMS"
    rmdir "$tmp"
  fi
}
trap cleanup EXIT
[[ ! -e "$dest" && ! -L "$dest" ]] || fail '该版本已有归档，请核对或更换版本号'
export COPYFILE_DISABLE=1
tar -czf "$tmp/stack.tgz" compose.yaml lib.sh stack.sh .env.example init-db.sql \
  nginx.conf.example playwright.seccomp PLAYWRIGHT-LICENSE
tar -tzf "$tmp/stack.tgz" >/dev/null
if [[ $# -eq 4 ]]; then
  # 只保存目标平台，避免 Apple 芯片本地镜像被误送到 x86 ECS。
  docker image save --platform "$3" "$2-web:$1" "$2-admin:$1" "$2-server:$1" "$4" |
    gzip -1 > "$tmp/images.tar.gz"
  gzip -t "$tmp/images.tar.gz"
fi
(
  cd "$tmp"
  files=(stack.tgz)
  if [[ -f images.tar.gz ]]; then files+=(images.tar.gz); fi
  if command -v sha256sum >/dev/null; then
    sha256sum "${files[@]}" > SHA256SUMS
  else
    shasum -a 256 "${files[@]}" > SHA256SUMS
  fi
)
mv "$tmp" "$dest"
trap - EXIT
echo "请从仓库根传输 deploy/ecs/$dest/ 到已核对的目标目录"
