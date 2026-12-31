#!/usr/bin/env bash
# 手动、单机、同版本的三端部署。任何命令都不会启动开发 seed、逆迁移或删除卷。
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
umask 077

usage() {
  fail '用法: bash stack.sh init 前缀 Web域名 Admin域名 API域名 [PostgreSQL-18-镜像] | {check|pull|migrate|bootstrap|deploy} 版本 | {status|rollback|backup}'
}

init_env() {
  [[ $# -eq 4 || $# -eq 5 ]] || usage
  check_prefix "$1"
  check_postgres_image "${5-postgres:18}"
  for host in "$2" "$3" "$4"; do
    [[ "$host" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
      fail '请填写小写域名，不带协议、端口、路径或通配符'
  done
  [[ "$2" != "$3" && "$2" != "$4" && "$3" != "$4" ]] || fail '三个站点需要不同域名'
  [[ ! -e .env && ! -L .env ]] || fail '已有 .env，不覆盖任何配置或凭据'
  local pg app jwt
  pg=$(openssl rand -hex 32)
  app=$(openssl rand -hex 32)
  jwt=$(openssl rand -hex 32)
  (set -C; cat >.env <<EOF
IMAGE_PREFIX=$1
WEB_HOST=$2
ADMIN_HOST=$3
API_HOST=$4
POSTGRES_PASSWORD=$pg
RESUME_DB_PASSWORD=$app
JWT_SECRET=$jwt
RESUME_SITE_OWNER_ID=
POSTGRES_IMAGE=${5-postgres:18}
EOF
  )
  echo '已生成 .env。请妥善保管，首次创建数据库卷后不能只改文件来轮换数据库口令。'
}

compose() { docker compose --env-file .env -f compose.yaml "$@"; }
run_server() { compose run --rm --no-deps -T server "$@"; }

# 所有镜像都必须已拉取或从离线包加载。禁止更新一半才发现下一端缺少镜像。
require_images() {
  local images image expected actual
  images=$(compose config --images)
  expected=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
  while IFS= read -r image; do
    actual=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") || fail "本机缺少镜像 $image"
    [[ "$actual" == "$expected" ]] || fail "$image 平台为 $actual，目标主机为 $expected"
  done <<< "$images"
}

verify() {
  local service port path item address
  for item in 'web 4041 /my-resumes' 'admin 4047 /login' 'server 4049 /api/health'; do
    read -r service port path <<< "$item"
    address=$(compose port "$service" "$port")
    [[ "$address" == 127.0.0.1:* ]] || fail "$service 必须只绑定 IPv4 回环地址"
    [[ $(curl --noproxy '*' -sS --max-time 12 -o /dev/null -w '%{http_code}' "http://$address$path") == 200 ]] ||
      fail "$service 回环检查失败"
    echo "通过 $service $address$path"
  done
  # 指定 ID 公开查询一定经过数据库，空库应为业务 404。首页未绑定时不访问数据库。
  compose exec -T server node -e '
    fetch("http://127.0.0.1:4049/api/resume/public/2147483647", {signal: AbortSignal.timeout(5000)})
      .then(async r => {
        const body = await r.json()
        if (r.status === 404 && body.errorCode === "Resume.Draft:notFound") return
        if (r.status !== 200 || body.code !== 200) process.exit(1)
      }).catch(() => process.exit(1))
  '
}

activate() {
  require_images
  # 不重建或升级数据库。未迁移的版本在切换应用前退出。
  compose up -d --no-build --no-recreate --pull never --wait --wait-timeout 120 db
  if [[ "$action" == deploy ]]; then
    run_server node_modules/.bin/prisma migrate status
  fi
  printf '%s\n' "$IMAGE_TAG" > .local/pending
  compose up -d --no-build --no-deps --pull never --wait --wait-timeout 180 server web admin
  verify
  if [[ "$IMAGE_TAG" != "$current" ]]; then
    printf '%s\n%s\n' "$IMAGE_TAG" "$current" > .local/versions.new
    mv .local/versions.new .local/versions
  fi
  rm -f .local/pending
  echo "已通过三端与数据库读检查，当前版本 $IMAGE_TAG"
}

backup() {
  # 调用方先暂停写入。备份期间不自动停机或更改流量。
  local dir running
  running=$(compose ps -q --status running server)
  [[ -z "$running" ]] || fail '请先进入维护窗口，并显式停止 server 再备份'
  dir=$(mktemp -d ".local/backup-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
  compose exec -T db pg_dump -U postgres -d resume -Fc --no-owner --no-acl > "$dir/resume.dump"
  run_server tar -czf - -C static/upload . > "$dir/uploads.tgz"
  compose exec -T db pg_restore -l < "$dir/resume.dump" >/dev/null
  tar -tzf "$dir/uploads.tgz" >/dev/null
  printf '%s\n' "$current" > "$dir/version"
  echo "备份位于 $dir，请加密异地保存并在隔离环境还原验证"
}

action=${1:-}
[[ $# -ge 1 ]] || usage
shift
if [[ "$action" == init ]]; then init_env "$@"; exit 0; fi
[[ -f .env && ! -L .env ]] || fail '未找到独立部署配置，请先运行 init'
# 配置由部署目录独立提供，避免继承当前 shell 中其他站点的数据库、镜像和 JWT 值。
unset POSTGRES_PASSWORD RESUME_DB_PASSWORD JWT_SECRET POSTGRES_IMAGE IMAGE_PREFIX WEB_HOST ADMIN_HOST API_HOST
unset COMPOSE_FILE COMPOSE_PROFILES
if [[ -n ${COMPOSE_PROJECT_NAME:-} && "$COMPOSE_PROJECT_NAME" != my-resume-fullstack-ecs &&
      ! "$COMPOSE_PROJECT_NAME" =~ ^rs-ecs-test-[a-f0-9]{16}$ ]]; then
  fail '请取消当前 shell 的 COMPOSE_PROJECT_NAME，避免操作其他项目'
fi
# 测试栈用随机端口和合成作者。正式栈只从独立的部署 .env 获取站点配置。
if [[ ${COMPOSE_PROJECT_NAME:-} != rs-ecs-test-* ]]; then
  export COMPOSE_PROJECT_NAME=my-resume-fullstack-ecs
  unset WEB_PORT ADMIN_PORT API_PORT RESUME_SITE_OWNER_ID
fi
mkdir -p .local
# 在读取版本记录前锁定，避免两个部署命令基于同一旧版本分别更新记录。
if [[ "$action" != status && "$action" != check ]]; then
  mkdir .local/lock 2>/dev/null || fail '部署目录已锁定，请先核对其他操作是否完成'
  trap 'rmdir .local/lock' EXIT
fi
current=''
previous=''
if [[ -f .local/versions ]]; then
  current=$(sed -n '1p' .local/versions)
  previous=$(sed -n '2p' .local/versions)
fi

case "$action" in
  check|pull|migrate|bootstrap|deploy)
    [[ $# -eq 1 ]] || usage
    IMAGE_TAG=$1 ;;
  rollback)
    [[ $# -eq 0 ]] || usage
    # 若上次启动失败，应恢复最后一次成功的版本，不能再倒退一版。
    if [[ -f .local/pending ]]; then IMAGE_TAG=$current; else IMAGE_TAG=$previous; fi
    [[ -n "$IMAGE_TAG" ]] || fail '没有可回退的成功版本' ;;
  status|backup)
    [[ $# -eq 0 ]] || usage
    IMAGE_TAG=${current:-unreleased}
    [[ "$action" == status || -n "$current" ]] || fail '尚无已验证的应用版本' ;;
  *) usage ;;
esac

check_tag "$IMAGE_TAG"
export IMAGE_TAG
compose config --quiet

case "$action" in
  check) compose config --images ;;
  pull) compose pull --policy always ;;
  migrate)
    require_images
    compose up -d --no-build --no-recreate --pull never --wait --wait-timeout 120 db
    run_server node_modules/.bin/prisma migrate deploy ;;
  bootstrap)
    if [[ -t 0 ]]; then
      read -r -s -p '首次 super 口令（6–20 位，建议随机）: ' password
      echo
      printf '%s\n' "$password" | run_server node bootstrap.cjs
    else
      run_server node bootstrap.cjs
    fi ;;
  deploy|rollback) activate ;;
  backup) backup ;;
  status)
    printf '当前 %s，前一版 %s\n' "${current:-无}" "${previous:-无}"
    if [[ -f .local/pending ]]; then echo '上次切换未完成，请核实实际容器后再操作'; fi
    compose ps ;;
esac
