#!/usr/bin/env bash
# 只对本机已加载的镜像验收，随机项目、动态端口和一次性卷，不复用任何现存配置。
set -euo pipefail
umask 077
src=$(cd "$(dirname "$0")/.." && pwd)
source "$src/lib.sh"
[[ $# -eq 2 || $# -eq 3 ]] || fail '用法: bash deploy/ecs/__tests__/stack.sh 前缀 版本 [兼容的新版本]'
check_prefix "$1"
check_tag "$2"
if [[ $# -eq 3 ]]; then check_tag "$3"; [[ "$2" != "$3" ]] || fail '需要两个不同版本'; fi

tmp=$(mktemp -d)
cd "$tmp"
cp "$src"/{compose.yaml,stack.sh,lib.sh,init-db.sql,playwright.seccomp} .
# 官方 PG 镜像以 postgres 用户读取挂载的公开 SQL 文件。
chmod 644 init-db.sql
export COMPOSE_PROJECT_NAME="rs-ecs-test-$(openssl rand -hex 8)"
export WEB_PORT=0 ADMIN_PORT=0 API_PORT=0 IMAGE_TAG="$2"
unset IMAGE_PREFIX WEB_HOST ADMIN_HOST API_HOST POSTGRES_PASSWORD RESUME_DB_PASSWORD JWT_SECRET RESUME_SITE_OWNER_ID
unset COMPOSE_FILE COMPOSE_PROFILES
if bash stack.sh init "$1" a.test b.test c.test postgres:17 >/dev/null 2>&1; then fail '不应接受其他 PG 大版本'; fi
bash stack.sh init "$1" resume.test.local admin.test.local api.test.local "${TEST_POSTGRES_IMAGE:-postgres:18}"
unset POSTGRES_IMAGE
dc() { docker compose --env-file .env -f compose.yaml -p "$COMPOSE_PROJECT_NAME" "$@"; }
containers=$(dc ps -aq)
volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
[[ -z "$containers" && -z "$volumes" ]] ||
  fail '测试项目已存在，拒绝复用'
cleanup() {
  if [[ $PWD == "$tmp" && "$COMPOSE_PROJECT_NAME" == rs-ecs-test-* ]]; then
    dc down --volumes --timeout 5
    cd "$src"
    rm -rf "$tmp"
  fi
}
trap cleanup EXIT
if bash stack.sh check latest >/dev/null 2>&1; then fail '禁止 latest'; fi
if bash stack.sh init "$1" a.test b.test c.test >/dev/null 2>&1; then fail '不应覆盖配置'; fi
if COMPOSE_PROJECT_NAME=unexpected-project bash stack.sh check "$2" >/dev/null 2>&1; then fail '未拒绝外部项目名'; fi
mkdir -p .local/lock
if bash stack.sh migrate "$2" >/dev/null 2>&1; then fail '锁定期间不应迁移'; fi
rmdir .local/lock
bash stack.sh check "$2"
bash stack.sh migrate "$2"
openssl rand -hex 10 > password
bash stack.sh bootstrap "$2" < password
if bash stack.sh bootstrap "$2" < password; then fail '不应重复初始化'; fi
owner=$(dc exec -T db psql -U postgres -d resume -Atc 'SELECT id FROM users')
[[ "$owner" =~ ^[a-z0-9]+$ ]] || fail '应仅有一个初始用户'
check_sql="SELECT count(*) FROM pg_roles WHERE rolname='resume' AND NOT (rolsuper OR rolcreatedb OR rolcreaterole)"
[[ $(dc exec -T db psql -U postgres -d resume -Atc "$check_sql") == 1 ]] || fail '应用数据库用户权限过大'
check_sql="SELECT count(*) FROM users WHERE username='super' AND \"passwordHash\" LIKE 'scrypt$%$%$%$%$%'"
[[ $(dc exec -T db psql -U postgres -d resume -Atc "$check_sql") == 1 ]] || fail '初始超管的密码格式不符'
export RESUME_SITE_OWNER_ID="$owner"

bash stack.sh deploy "$2"
smoke=$(cat "$src/__tests__/smoke.cjs")
path=$(dc exec -T server node -e "$smoke" < password)
[[ "$path" == /static/upload/* ]] || fail '隔离文件上传失败'
# 框架的 404 文案会回显 URL。检查访问和异常日志两处均未写入分享凭据、查询参数。
dc exec -T server node -e '
  fetch("http://127.0.0.1:4049/api/share/hidden-share-sample/absent?name=hidden-query-sample")
    .then(r => { if (r.status !== 404) process.exit(1) })
'
logs=$(dc logs --no-color server)
[[ "$logs" == *'/share/[redacted]/absent'* && "$logs" != *hidden-share-sample* && "$logs" != *hidden-query-sample* ]] ||
  fail '异常或访问日志的路径脱敏失败'
unset logs
echo 'PASS 空站、登录、发布与默认、SSR、分享 PDF、文件上传、日志脱敏'

# 失败的准备不能改变成功记录。提供第二个兼容版本时，验证跨版本回退。
if bash stack.sh deploy "$COMPOSE_PROJECT_NAME" >/dev/null 2>&1; then fail '缺镜像应提前退出'; fi
[[ $(head -1 .local/versions) == "$2" ]] || fail '失败覆盖了已验证版本'
if [[ $# -eq 3 ]]; then
  bash stack.sh deploy "$3"
  [[ $(head -1 .local/versions) == "$3" ]] || fail '升级记录不符'
  bash stack.sh rollback
  [[ $(head -1 .local/versions) == "$2" ]] || fail '回退记录不符'
fi
if bash stack.sh backup >/dev/null 2>&1; then fail 'API 运行时不应备份'; fi
dc stop server
bash stack.sh backup
# 仅在本次隔离 PG 内新建恢复库。原数据库和上传卷保持不变。
backups=(.local/backup-*)
[[ ${#backups[@]} -eq 1 ]] || fail '备份数量异常'
dc exec -T db createdb -U postgres --owner=resume restore_verify
dc exec -T db pg_restore -U postgres --role=resume -d restore_verify \
  --exit-on-error --single-transaction --no-owner --no-acl < "${backups[0]}/resume.dump"
check_sql='SELECT count(*) FROM resumes r JOIN resume_drafts d ON d.resume_id = r.id WHERE r.is_default AND r.published_at IS NOT NULL'
[[ $(dc exec -T db psql -U postgres -d restore_verify -Atc "$check_sql") == 1 ]] || fail '恢复库缺少发布内容'
mkdir recovered
tar -xzf "${backups[0]}/uploads.tgz" -C recovered
[[ -s recovered/${path#/static/upload/} ]] || fail '上传文件归档未恢复'
echo 'PASS 隔离恢复库及上传归档'
bash stack.sh deploy "$2"
dc exec -T -e "VERIFY_PERSISTENCE=$path" server node -e "$smoke" < password
echo 'PASS 已验证部署和备份，正在清理本次隔离项目'
