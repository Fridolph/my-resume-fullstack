-- 仅官方 PostgreSQL 镜像初始化新数据目录时执行。应用连接不得使用 postgres 管理账号。
\getenv app_password RESUME_DB_PASSWORD
CREATE ROLE resume LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
ALTER DATABASE resume OWNER TO resume;
