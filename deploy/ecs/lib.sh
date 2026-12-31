# Bash 3.2+。构建端与 ECS 使用相同的镜像名和版本约束。
fail() { printf '%s\n' "$*" >&2; exit 1; }

check_prefix() {
  [[ "$1" =~ ^[a-z0-9][a-z0-9.-]*(:[0-9]+)?(/[a-z0-9][a-z0-9._-]*)+$ ]] ||
    fail '镜像前缀须全小写，包含命名空间，不含协议、标签或尾斜杠'
}

check_postgres_image() {
  [[ "$1" =~ ^([a-z0-9.-]+(:[0-9]+)?/)*postgres:18(-[a-z0-9.-]+)?(@sha256:[0-9a-f]{64})?$ ]] ||
    fail '需要 PostgreSQL 18 镜像，如 postgres:18 或 mirror.gcr.io/library/postgres:18'
}

check_tag() {
  [[ "$1" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ && "$1" != latest ]] ||
    fail '请指定固定版本，如 git-1a2b3c4，不能使用 latest'
}
