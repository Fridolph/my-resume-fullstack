# ECS 三端镜像部署

## 设计与范围

只复用参考项目的镜像发布思路。当前仓库由 Nuxt 4 输出两个独立 Nitro 服务，NestJS 使用 Prisma 7 和 PostgreSQL，上传文件写到 API 工作目录的 `static/upload`。ECS 用独立目录、网络和数据卷，原有站点和开发 Compose 保持原状。

| 流量 | 宿主回环端口 | 检查入口 |
| --- | --- | --- |
| Web | 4041 | `/my-resumes` |
| Admin | 4047 | `/login` |
| Nest API 与上传文件 | 4049 | `/api/health` 和 `/static/upload/` |

Nginx 终止 TLS 并保留请求路径。浏览器使用公开 API 地址，两个 Nuxt 进程在 SSR 期间使用容器网络内的 API 地址。后端按 Web、Admin 的完整来源配置 CORS。公开首页需要站点作者已有发布且设为默认的简历，空站的 404 是正常业务状态。

## 上线顺序与失败出口

```text
本地构建 → 固定同一版本，确认镜像架构、启动路径与依赖 → 显式推送或制作离线包
ECS → 校验配置和版本，拉取或导入完整镜像组，任何失败均停止
首次部署 → 核对数据目标，执行已有迁移，空库单独初始化首个超管
升级 → 先备份数据库和上传目录，再显式应用经过审核的兼容迁移
启动 → 无构建启动，校验三端及数据库读路径，成功才记录当前版本和上一版本
回滚 → 检查历史镜像和数据库兼容性，恢复应用镜像，保留数据和上传文件
```

## 上 ECS 前核对

- 准备三个 HTTPS 站点和匹配证书。示例分别用 `resume.example.com`、`admin.example.com`、`api.example.com`。复用原有域名时，先按下文“替换已有站点”核对并备份。若是新域名，可先用 `curl --resolve` 指定目标 IP 验收，再切换 DNS。
- 用 `uname -m` 确认 ECS 的 CPU 架构。x86_64 对应 `linux/amd64`，aarch64 对应 `linux/arm64`。Apple 芯片 Mac 的本机镜像不能直接当作 x86 服务器镜像。
- 准备 Docker Engine、Docker Compose 插件（建议 v2.26.1 以上，支持 `up --wait --wait-timeout` 和 `pull --policy`）、Bash、OpenSSL、curl、tar 和宿主机 Nginx。部署账号需要 Docker 权限，按主机管理员保护。使用镜像仓库时，构建机和 ECS 分别登录，ECS 账号仅需拉取权限。
- 确认安全组仅向公网开放站点 HTTP/HTTPS，SSH 仅限管理来源。不要开放 4041、4047、4049 和 PostgreSQL 端口。若 40xx 被占用，先核实所属服务，不自动停止进程。
- 预留新旧两组镜像、数据库、上传及备份空间。API 按需启动 Chromium，最多并行处理两份 PDF，验收时要观察峰值内存。PDF 需要中文字体、非 root 进程和可用的 Chromium 沙箱。
- 部署前检查镜像和站点将公开的内容。生产库使用独立凭据。不要复制学习账号、真实简历样本、旧站运行配置或开发机上的 `.env`。

```bash
# 在 ECS 上检查。ss 只列出端口，不主动结束占用的进程。
uname -m
docker version
docker compose version
docker system df
df -h
ss -lnt '( sport = :4041 or sport = :4047 or sport = :4049 )'
```

## 在构建机准备同版本三端镜像

从干净、已验收的提交构建。以下假设在仓库根执行，构建机有 Docker Buildx 和 Bash。示例使用私有 GHCR，也可以换为 ECS 可达的私有镜像仓库。选用全小写的独立前缀，避免覆盖旧站的镜像。版本使用提交号或其他唯一标识，不创建 Git tag。禁止重推已上线的同名版本。

```bash
PREFIX=ghcr.io/your-account/my-resume-fullstack
VERSION=git-$(git rev-parse --short=12 HEAD)
PLATFORM=linux/amd64  # 按目标 ECS 选择，ARM 主机改成 linux/arm64
docker buildx ls
bash deploy/ecs/build.sh "$PREFIX" "$VERSION" "$PLATFORM"
```

`build.sh` 默认只加载到构建机。三个目标均使用仓库的锁文件。Web、Admin 用 Node 运行独立的 Nitro 产物，API 保留 Prisma CLI、已编译客户端、`@rs/ui/pdf`、Playwright 的 Chromium 和中文字体。构建上下文由仓库根的 [白名单](../../.dockerignore) 限制，开发 seed、测试夹具、根目录个人资料、上传目录、宿主依赖和真实环境文件都不发送。应用源码中的演示内容仍属于程序，公开前请审查浏览器资源。

如果 Docker Hub 不可达，核对可信镜像源的多平台清单后，可在上述命令前设置 `export NODE_IMAGE=mirror.gcr.io/library/node:24-bookworm-slim`。若本机选中了停用的构建器，在 `docker buildx ls` 中找到对应当前 Docker 上下文的构建器，例如 macOS Docker Desktop 的 `export BUILDX_BUILDER=desktop-linux`。构建需要访问 npm、Prisma、Debian、Playwright 和前端字体来源，ECS 无需安装 Node 或 pnpm。

### 先做本机隔离验收

```bash
# 使用本机原生架构和一个独立版本。需要本机已加载 postgres:18。
docker pull postgres:18
bash deploy/ecs/build.sh local/resume-smoke verify-a linux/arm64
bash deploy/ecs/__tests__/stack.sh local/resume-smoke verify-a
# 另有一个兼容的新版本时，追加第二个标签可验证升级和回退
# bash deploy/ecs/__tests__/stack.sh local/resume-smoke verify-a verify-b
```

测试脚本新建随机 Compose 项目和回环端口，只用合成数据。覆盖迁移、超管加盐哈希、重复初始化、登录、CORS、SSR、发布与默认、分享 PDF、静态上传、日志脱敏、备份恢复和重启，退出时只清理测试项目。测试机是 x86_64 时使用 `linux/amd64`。测试镜像和正式镜像的前缀应分开。使用其他仓库的 PostgreSQL 18 时，可用 `TEST_POSTGRES_IMAGE` 指定本机已有的镜像引用。

### 方式 A，通过镜像仓库交付

```bash
docker login ghcr.io
bash deploy/ecs/build.sh "$PREFIX" "$VERSION" "$PLATFORM" --push
bash deploy/ecs/bundle.sh "$VERSION"
```

三端都构建成功后才开始推送。若任一推送失败，先核对仓库权限和三个标签，禁止切流。ECS 需单独登录以拉取镜像。建议为已部署的版本开启不可覆盖策略，并保留上一个版本。

### 方式 B，通过 SSH 传输离线镜像

构建机执行完不带 `--push` 的构建后，改用以下命令打包。两种方式二选一，同一版本的归档目录不会被自动覆盖。构建机需要支持 `docker image save --platform` 的 Docker 版本（API 1.48 以上）。跨架构打包时给数据库选择独立的镜像引用，避免影响开发机上的 `postgres:18`。ECS 初始化时使用同一个引用。

```bash
PG_IMAGE=mirror.gcr.io/library/postgres:18
docker pull --platform "$PLATFORM" "$PG_IMAGE"
bash deploy/ecs/bundle.sh "$VERSION" "$PREFIX" "$PLATFORM" "$PG_IMAGE"
```

### 把部署包放到 ECS

只传输本次版本目录下的运行文件和校验清单。首次执行前核对 SSH 地址、主机指纹、目录归属、磁盘和 Compose 项目名，切勿沿用旧站部署目录。命令假设当前 SSH 用户有目标目录写权限和 Docker 权限。不要把 SSH 私钥、密码或 token 写入命令行。

```bash
TARGET=your-ssh-alias
ROOT=/opt/my-resume-fullstack
ssh "$TARGET" "umask 077 && mkdir -p $ROOT/incoming && mkdir $ROOT/incoming/$VERSION"
rsync -avP "deploy/ecs/.local/bundles/$VERSION/" "$TARGET:$ROOT/incoming/$VERSION/"
```

在 ECS 上设置同一个版本号和前缀。下例的 `git-0123456789ab`、`your-account` 和域名均须替换。先审核差异，已运行的站点按后文的升级步骤先备份。传输中断可重复执行 rsync，复用这个版本的目录。

```bash
cd /opt/my-resume-fullstack
VERSION=git-0123456789ab
PREFIX=ghcr.io/your-account/my-resume-fullstack
(cd "incoming/$VERSION" && sha256sum -c SHA256SUMS) || exit 1
tar -tzf "incoming/$VERSION/stack.tgz"
tar -xzf "incoming/$VERSION/stack.tgz"
```

归档白名单只含 Compose、运维脚本、`.env.example`、初始化 SQL、Nginx 示例、Playwright 策略和许可。已有的 `.env`、`.local/`、数据库和上传卷均保留。

## 首次初始化和启动

在 ECS 上的 `/opt/my-resume-fullstack` 下执行。生产项目名固定为 `my-resume-fullstack-ecs`，本地开发项目名为 `my-resume-fullstack`。不要继承其他项目的 `COMPOSE_PROJECT_NAME`。启动前确认这个项目以及它的数据库卷、上传卷没有被其他部署占用。

```bash
cd /opt/my-resume-fullstack
docker compose ls
docker volume ls --filter label=com.docker.compose.project=my-resume-fullstack-ecs
# 仅首次执行。最后一个参数与打包或拉取的镜像引用一致
PG_IMAGE=postgres:18
# 若使用上面的离线包，改用 PG_IMAGE=mirror.gcr.io/library/postgres:18
bash stack.sh init "$PREFIX" resume.example.com admin.example.com api.example.com "$PG_IMAGE"
chmod 600 .env
chmod 644 init-db.sql
bash stack.sh check "$VERSION"
```

`init` 只创建一次 `.env`，使用 OpenSSL 为数据库管理用户、受限应用用户、JWT 分别生成 32 字节随机值。配置样例见 [部署环境示例](../../deploy/ecs/.env.example)。请单独加密保存该文件，不要提交配置、粘贴完整 `docker compose config` 或对脚本开启命令跟踪。修改已有卷的数据库口令需要在数据库内和部署配置中协调轮换。仅修改文件不会更改已有数据库角色。

| 变量 | 作用范围 |
| --- | --- |
| `IMAGE_PREFIX` 和版本参数 | 三端分别使用 `<前缀>-web`、`<前缀>-admin`、`<前缀>-server`。版本通过 `stack.sh` 传入 |
| `WEB_HOST`、`ADMIN_HOST`、`API_HOST` | Compose 拼出两个允许跨域的 HTTPS 来源、Admin 分享链接和浏览器使用的 `https://<API_HOST>/api`。SSR 私有的 `NUXT_API_BASE_INTERNAL` 走 `http://server:4049/api` |
| `POSTGRES_IMAGE` | 默认 `postgres:18`。若使用镜像源或固定摘要，请先在这里设置同一个引用。首次启动时官方镜像执行 [init-db.sql](../../deploy/ecs/init-db.sql)，将应用库交给非超级用户 `resume` |
| `POSTGRES_PASSWORD`、`RESUME_DB_PASSWORD`、`JWT_SECRET` | 管理口令只进数据库容器。API 使用应用账号连接，登录密钥只进 API。前端不接收任何一项 |
| `RESUME_SITE_OWNER_ID` | 仅后端使用。填写站点作者的 `User.id`，不填用户名、邮箱或角色。留空保留首页 404 |
| `TRUST_PROXY_HOPS` | 本地默认 0。生产 Compose 仅信任一层入口，前提是宿主机 Nginx 覆盖转发头，后端只绑定回环地址 |

### 1. 准备镜像

```bash
# 只执行本次选择的交付方式。离线包已在上一步验证 SHA256SUMS
if [ -f "incoming/$VERSION/images.tar.gz" ]; then
  docker image load -i "incoming/$VERSION/images.tar.gz"
else
  docker login ghcr.io
  bash stack.sh pull "$VERSION"
fi
```

`check` 仅渲染并列出镜像名。迁移和启动还会核对本机是否具备同一版本的三个镜像、数据库镜像以及正确的 CPU 平台，缺失时退出。应用启动始终使用 `--no-build --pull never`。一次性迁移和备份容器沿用 Compose 的 `pull_policy: never`。只有 `stack.sh pull` 显式指定 `--policy always`，因此 Compose 2.26 也可以在离线环境执行 `run`。

### 2. 显式迁移，再开通第一个账号

```bash
bash stack.sh migrate "$VERSION"
bash stack.sh bootstrap "$VERSION"
```

- `migrate` 启动独立 PG18 并等待健康，然后运行 API 镜像中的 `prisma migrate deploy`。只应用仓库已有 SQL，不执行开发 seed。初始化时数据库目录挂载到 `/var/lib/postgresql`，禁止指向旧数据目录。
- `bootstrap` 交互式读取一次 `super` 口令，输入不回显。沿用账号契约的 6–20 位限制，推荐密码管理器生成 20 位随机密码。项目的 `hashPassword` 为每次写入生成独立随机盐并计算 scrypt 哈希。不要在命令行参数、环境变量或部署文件中记录该口令。
- 账号、四个角色和权限关联在同一个事务创建。非空库拒绝初始化，不覆盖用户或重置权限。存量库升级跳过此步。首次登录后及时更换初始密码。调用本人接口 `PATCH /api/user/<用户主键>/password`，使用登录返回的 Bearer 凭据，提交 `oldPassword` 和 `newPassword`。成功后旧会话失效，重新登录。
- 输出的用户主键仅供核实。若由该账号维护公开首页，设置 `.env` 中的 `RESUME_SITE_OWNER_ID` 为此主键。若由其他作者维护，先在后台开通作者账号，确认其主键后再绑定。站点作者和超管是独立概念。

### 3. 启动并检查

```bash
bash stack.sh deploy "$VERSION"
bash stack.sh status
```

`deploy` 在应用切换前执行 `prisma migrate status`，未应用迁移时退出。通过三端健康、回环端口和实际数据库读取后，才更新 `.local/versions`。修改站点作者后，用原版本再执行一次 `deploy` 使运行配置生效。仅执行 `restart` 不会重建环境变量。

API 的工作目录为 `/app/apps/server`。上传数据保存在单独的 `uploads` 卷。PDF 使用锁文件对应的 Chromium、中文字体与非 root 用户，仅 API 加载 [Playwright 官方 seccomp 配置](../../deploy/ecs/playwright.seccomp)，来源和许可见 [PLAYWRIGHT-LICENSE](../../deploy/ecs/PLAYWRIGHT-LICENSE)。升级 Playwright 时同步复核策略和浏览器版本。若主机内核另有限制，先解决用户命名空间兼容性，再开放导出。

## 接入宿主机 Nginx

[nginx.conf.example](../../deploy/ecs/nginx.conf.example) 供宿主机的 Nginx 使用。它假设三个站点共用一张同时覆盖三个域名的证书，且 Nginx 直接接收公网请求。部署目录和本机旧站分开，不必改旧站的容器名、端口、网络或证书。

1. 新站先在 DNS 或证书服务申请证书，已有站点优先复用仍有效且域名匹配的证书。在示例中替换三个域名、证书链与私钥路径。若用 HTTP-01 首次签发，先仅启用 `map`、`log_format` 和 80 端口块，核实校验目录为 `/var/www/letsencrypt`。证书签发成功后再启用 443 块。不要把证书私钥放进镜像或 Git。
2. 将文件放在 Nginx 的 `http` 块包含的目录。以下命令假设部署目录为 `/opt/my-resume-fullstack`，目标是全新的独立站点配置。如果目标已存在，先备份并比较。避免与旧站抢占相同的 `server_name`。
3. `nginx -t` 成功且没有域名冲突再 reload。下例适用于由 systemd 管理的 Nginx。如果实际监听 80/443 的 Nginx 独立运行，先核实主进程、可执行文件和启动配置。PID 文件正确时可用 `nginx -s reload`，否则只向已核对的 Nginx 主进程发送 HUP。确认新 worker 正常接管后再验收站点。不要在已有服务运行时再启动一个实例。

```bash
cd /opt/my-resume-fullstack
# 在副本中替换示例域名与证书路径，保留模板供以后对照
mkdir -p .local
cp -n nginx.conf.example .local/nginx.conf
vi .local/nginx.conf
sudo install -m 0644 .local/nginx.conf /etc/nginx/conf.d/my-resume-fullstack.conf
sudo nginx -t && sudo systemctl reload nginx
```

`proxy_pass` 不附加 URI，API 请求保持 `/api/…`，上传文件保持 `/static/upload/…`。访问日志仅记录域名、方法、状态、耗时、字节数和上游请求 ID 等元数据。不要额外开启带完整 URL 的访问日志。Nginx 错误日志和应用日志仍需限权，排障时不要直接外发原始日志。

### 替换已有站点

已有站点先并行运行两套应用，核实当前 Nginx 实际加载的文件与三个域名。若证书分开签发，保留原来的三个 TLS 块和证书路径，分别调整上游与转发头。不要同时启用两份相同的 `server_name`。不在公共文档记录真实主机配置。

1. 用 `sudo nginx -t` 和 `sudo nginx -T` 在目标机核对加载路径、域名、证书和上游。不要外发完整输出。分别记录旧站三个路径的状态和服务名，确认 4041、4047、4049 未占用。
2. 备份生效文件、包含文件和符号链接指向的真实目标，存到权限为 700 且不会被 Nginx 扫描的目录。每次使用独立时间戳。不要把备份留在 `sites-enabled/*` 目录。
3. 新栈完成回环验收后，先确认空站是否适合切换。旧站数据不会迁移，空站首页将按业务规则返回 404。若需要首页持续展示，请先让作者完成发布与默认绑定。
4. 把旧站专属配置逐行注释保留，或仅注释共用文件中这三个站点的旧块，再接入新配置。保留其他站点和证书续期规则。先检查语法和重复域名警告，再平滑重载。保留旧容器、目录和数据。
5. 逐项复核下节的公网链路。失败时撤下新增片段，恢复备份到原路径并重新 `nginx -t` 和 reload。若已开放新站写入，先暂停写入，旧系统不会自动拥有新站数据。

## 首次上线验收

以下步骤按顺序进行。先验证回环服务，再验证 Nginx、域名和浏览器，方便定位是哪一层失败。检查时不要把令牌、带口令的连接串、完整分享链接或真实简历贴到工单。

```bash
curl -fsS http://127.0.0.1:4049/api/health
curl -fsS -o /dev/null -w 'web %{http_code}\n' http://127.0.0.1:4041/my-resumes
curl -fsS -o /dev/null -w 'admin %{http_code}\n' http://127.0.0.1:4047/login

# 替换为已配置的真实域名。证书校验不要加 -k 跳过。
curl -fsS https://api.example.com/api/health
curl -fsS -o /dev/null -w 'web %{http_code}\n' https://resume.example.com/my-resumes
curl -fsS -o /dev/null -w 'admin %{http_code}\n' https://admin.example.com/login
curl -sS -i -X OPTIONS https://api.example.com/api/auth/login \
  -H 'Origin: https://admin.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type'
```

| 检查 | 通过条件 |
| --- | --- |
| 三端进程 | 两端页面返回 200，API 的 `data.status` 为 `ok`。心跳只证明进程可用 |
| 网络与身份 | 预检响应的 `Access-Control-Allow-Origin` 与发起端完全相同。换成 Web 域名再验一次。匿名访问 `GET /api/auth/info` 返回 401。浏览器登录后刷新，能恢复身份、读取本人简历列表 |
| 站点内容 | 核对站点作者主键。作者在 Admin 的“我的简历”创建内容，先发布，再设为默认。匿名打开 Web 的 `/` 和 `/resume/<id>`，页面源码里能看到已发布内容。未发布的简历返回 404 |
| 跨域地址 | 浏览器发往公网 API，不应出现 `localhost` 或 Compose 服务名。Admin 生成的分享地址指向 Web。分享口令按原业务校验，页面不被整页缓存 |
| 上传与导出 | 用合成图片做一次上传，从 API 的 `/static/upload/…` 访问。更新应用后对比文件。用已登录账号导出包含中文的 PDF，核对分页和字形 |
| 持久性 | 复核版本记录、登录、草稿、默认发布、上传文件及备份恢复。验证回滚前检查旧应用是否兼容新数据库 |

Nginx 直接接收客户端请求时，用连接来源覆盖 `X-Forwarded-For` 和 `X-Real-IP`。Nuxt SSR 仅在配置内网 API 时把入口提供的单个真实 IP 传给 API。若前面另有 CDN 或负载均衡，先在 Nginx 中按已核实的代理地址配置真实 IP 来源，不可直接信任公网提交的转发头。运维日志和备份限权保管，分享路径中含访问凭据。

参考 [三端联合验收与运行交接](./18_三端联合验收与运行交接.md) 了解业务回归入口和历史隔离测试边界。

## 升级、备份与回退

### 先备份旧版本

在当前已运行目录操作，**先备份再覆盖运行文件**。使用维护窗口暂停站点写入，本流程包含短暂停机。除日常留存外，每次迁移前都要留一份可还原副本。停机前确认旧镜像仍在，主机和异地备份空间充足。

```bash
cd /opt/my-resume-fullstack
bash stack.sh status
export IMAGE_TAG=$(head -n 1 .local/versions)
# 先从站点入口暂停写入，再显式停掉当前 API
docker compose --env-file .env -f compose.yaml stop server
bash stack.sh backup
# 仅例行备份时，用旧版本立即恢复服务。升级时转到下一步
# bash stack.sh deploy "$IMAGE_TAG"
```

`backup` 会拒绝在 API 仍运行时执行。成功后输出权限受限的备份目录，包含 `resume.dump`、`uploads.tgz` 和 `version`。脚本核对归档目录可读性，完整恢复能力还要通过隔离还原来验证。保留对应版本的镜像、运行文件和单独加密保管的配置，备份应加密并异地存放，不能只留在 ECS 同一块盘上。失败时先排查原因，在原数据库仍兼容时恢复旧版本，切勿带着失败的备份继续迁移。

### 再升级应用

```bash
# 按上面传包步骤校验并展开新版本的 stack.tgz。VERSION 使用新版本号
bash stack.sh check "$VERSION"
bash stack.sh pull "$VERSION"   # 离线模式改用 docker image load
# 审核新迁移和旧版兼容性。没有新迁移可跳过
bash stack.sh migrate "$VERSION"
bash stack.sh deploy "$VERSION"
bash stack.sh status
```

数据库镜像升级、数据库大版本迁移和密钥轮换需要独立计划。本脚本不会自动重建已有数据库容器。上线失败时，检查 `bash stack.sh status` 和对应版本的日志。仅在确认没有其他运维命令运行后才可清理异常中断留下的空目录 `.local/lock`。

```bash
IMAGE_TAG="$VERSION" docker compose --env-file .env -f compose.yaml logs --tail 80 server web admin
```

### 回退应用

确认当前数据库向后兼容，旧镜像与对应的运行文件、配置均可用，再执行以下命令。首次上线没有历史版本，需按上面的 Nginx 切回流程恢复旧站。

```bash
bash stack.sh rollback
bash stack.sh status
```

版本记录在 `.local/versions`，第一行为最近一次成功版本，第二行为上一个成功版本。已有成功记录时，若应用切换中断、`.local/pending` 尚在，优先恢复最近一次成功版本。若准备阶段如 pull 或迁移检查失败而尚未切换，不要再回退一版。保留数据库卷和上传卷。若配置或 Compose 结构也有变化，需根据备份还原对应版本的运行文件和配置，脚本只负责换应用镜像。

### 数据恢复演练

务必使用**独立的新目标**。启动一套新的 PG18 和空的上传卷，先核对项目名、卷和连接目标。新库只执行官方镜像的角色初始化，不要先跑业务迁移或超管初始化。以下命令假设已经在恢复专用的隔离主机中，配置和镜像均已准备好，`IMAGE_TAG` 为备份记录的版本。

```bash
# 只在隔离恢复主机执行。替换以下路径为同一时点的备份
BACKUP=/path/to/verified-backup
export IMAGE_TAG=$(cat "$BACKUP/version")
docker compose up -d --no-build --pull never --wait db
docker compose exec -T db pg_restore -U postgres --role=resume -d resume \
  --exit-on-error --single-transaction --no-owner --no-acl < "$BACKUP/resume.dump"
docker compose run --rm -T --no-deps server tar -xzf - -C static/upload < "$BACKUP/uploads.tgz"
bash stack.sh deploy "$IMAGE_TAG"
```

复核迁移历史、登录、默认简历和上传字节后再决定是否切换。禁止把 `down -v`、全量清库或逆迁移当作应用回退命令。已写入新版本的数据与回退版本不兼容时，持续暂停写入，单独制定恢复和增量补偿方案。

## 常见故障

| 现象 | 定位顺序 |
| --- | --- |
| `unauthorized`、`denied` 或找不到版本 | 分别在构建机、ECS 核实仓库地址、权限、镜像名小写、三个镜像的版本一致。只向 ECS 发放拉取权限 |
| `no matching manifest`、`exec format error` | 对比 ECS 的 `uname -m` 与镜像平台，按目标平台重新构建。不要仅修改镜像标签 |
| 拉取 Node 基础镜像出现 `EOF`、超时 | 分开检查 Docker 守护进程和 BuildKit 所在网络。可用 `docker buildx imagetools inspect mirror.gcr.io/library/node:24-bookworm-slim` 核对候选镜像平台和摘要，再选择可信来源。查到清单并不保证镜像层能下载 |
| Nginx 返回 502 | 先测回环端口和容器健康，核对 upstream 端口及进程监听地址。反代配置通过 `nginx -t` 后再 reload。确认主机访问策略允许 Nginx 连接上游 |
| HTML 正常，浏览器请求失败 | 看开发者工具的实际请求地址、预检响应、HTTPS 和证书。API 地址应以 `/api` 结尾。来源只含协议、域名和可选端口 |
| 浏览器成功但 SSR 报错 | 在 Web 容器检查内部 API 地址和服务名解析。容器内 `127.0.0.1` 只指向该容器 |
| 首页 404 | 检查 `RESUME_SITE_OWNER_ID` 是有效用户主键，该作者恰有一份已发布且为默认的简历。匿名检查 `GET /api/resume/public` 与指定 ID 的公开接口，区分站点绑定和内容状态 |
| 登录后缺少菜单或 403 | 核对用户的角色和角色权限关联。生产库禁止执行开发 seed，存量库缺权限应先备份并审查增量修复方案 |
| 上传返回 413 或图片丢失 | 核对代理请求体上限与应用的 10 个文件、单个 5 MiB 限制。检查挂载路径、文件权限和 API 域名的 `/static/upload/` 转发 |
| PDF 返回 503 或缺字 | 核对浏览器与 Playwright 版本、中文字体、用户命名空间、内存和并发。不要关闭沙箱或设为特权容器 |

生产排障优先记录时间、应用版本、HTTP 状态和 `x-request-id`。日志可能包含请求路径，分享链接和查询参数要脱敏。保留故障现场后再决定重试或回退。
