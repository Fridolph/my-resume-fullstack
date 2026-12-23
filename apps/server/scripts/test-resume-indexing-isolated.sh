#!/usr/bin/env bash
set -euo pipefail

resume_repo_dir="$(cd "$(dirname "$0")/../../.." && pwd)"
resume_test_dir="$(mktemp -d /tmp/resume-indexing.XXXXXX)"
resume_server_pid=''
resume_test_database_url='postgresql://resume_indexing@127.0.0.1:55438/postgres'
export PGPASSFILE="$resume_test_dir/no-pgpass"

cleanup() {
  if [[ -n "$resume_server_pid" ]]; then
    kill "$resume_server_pid" 2>/dev/null || true
    wait "$resume_server_pid" 2>/dev/null || true
  fi
  pg_ctl -D "$resume_test_dir/data" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$resume_test_dir"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

for resume_command in initdb pg_ctl psql pnpm curl node; do
  command -v "$resume_command" >/dev/null || { printf 'Missing command: %s\n' "$resume_command"; exit 1; }
done
cd "$resume_repo_dir"
node --input-type=module <<'NODE'
import net from 'node:net'
for (const port of [55438, 4068, 4168, 4268]) {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  await new Promise(resolve => server.close(resolve))
}
NODE

initdb -D "$resume_test_dir/data" -U resume_indexing --auth-local=trust --auth-host=trust >/dev/null
pg_ctl -D "$resume_test_dir/data" -l "$resume_test_dir/postgres.log" -o "-h 127.0.0.1 -p 55438 -k $resume_test_dir" start >/dev/null
psql -X "$resume_test_database_url" -v ON_ERROR_STOP=1 -qc 'CREATE DATABASE legacy'
for resume_migration in "$resume_repo_dir"/apps/server/prisma/migrations/*/migration.sql; do
  [[ "$resume_migration" == */20261207000000_resume_indexable/* ]] && continue
  psql -X "${resume_test_database_url%postgres}legacy" -v ON_ERROR_STOP=1 -qf "$resume_migration" >/dev/null
done
psql -X "${resume_test_database_url%postgres}legacy" -v ON_ERROR_STOP=1 -q <<'SQL'
INSERT INTO users (id, username, "passwordHash", "updatedAt") VALUES ('legacy-68', 'legacy-68', 'synthetic', now());
INSERT INTO resume_workspaces (user_id) VALUES ('legacy-68');
INSERT INTO resumes (workspace_user_id, name, locale, updated_at, published_at, is_default)
VALUES ('legacy-68', 'legacy', 'zh-CN', now(), now(), true);
SQL
psql -X "${resume_test_database_url%postgres}legacy" -v ON_ERROR_STOP=1 -qf "$resume_repo_dir/apps/server/prisma/migrations/20261207000000_resume_indexable/migration.sql"
psql -X "${resume_test_database_url%postgres}legacy" -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM resumes WHERE name = 'legacy' AND indexable = false AND is_default = true AND published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'legacy default must be false without altering publication';
  END IF;
END $$;
SQL
printf 'PASS: 旧已发布默认简历迁移后收录关闭\n'
DOTENV_CONFIG_PATH="$resume_test_dir/no-env" DATABASE_URL="$resume_test_database_url" pnpm --filter @rs/server db:migrate:deploy
(
  cd "$resume_test_dir"
  NODE_ENV=test DATABASE_URL="$resume_test_database_url" JWT_SECRET=indexing-68-isolated-secret RESUME_SITE_OWNER_ID=indexing-author PORT=4068 CORS_ORIGINS=http://127.0.0.1:4168,http://127.0.0.1:4268 exec node "$resume_repo_dir/apps/server/dist/main.js"
) >"$resume_test_dir/server.log" 2>&1 &
resume_server_pid=$!
resume_server_ready=false
for resume_attempt in {1..80}; do
  kill -0 "$resume_server_pid" 2>/dev/null || { cat "$resume_test_dir/server.log"; exit 1; }
  if curl --silent --fail http://127.0.0.1:4068/api/health >/dev/null; then resume_server_ready=true; break; fi
  sleep 0.25
done
[[ "$resume_server_ready" == true ]] || { cat "$resume_test_dir/server.log"; exit 1; }
RESUME_TEST_DATABASE_URL="$resume_test_database_url" RESUME_TEST_CWD="$resume_test_dir" pnpm --filter @rs/server exec node scripts/resume-indexing-http.mjs
