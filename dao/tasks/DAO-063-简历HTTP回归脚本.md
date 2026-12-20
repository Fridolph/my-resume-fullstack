# 【DAO-063】简历 HTTP 回归脚本

- 状态：`done`
- Issue：[#73](https://github.com/Fridolph/my-resume-fullstack/issues/73)
- 分支：`fys-dev/73-resume-http`
- 目标：让隔离 HTTP 回归覆盖当前简历 CRUD、所有权和删除契约。
- 范围：HTTP 测试脚本、隔离启动脚本与验收记录。沿用当前数据库结构和接口。

## 验证

- `bash apps/server/scripts/test-resume-isolated.sh` 通过。临时 PostgreSQL 18.6 重放全部 20 份迁移，API 端口 `4059`，3 个合成账号，共 35 个真实 HTTP 请求。临时服务与数据库由脚本退出时清理。
- 覆盖登录、会话、创建、列表搜索、跨作者拒绝、重命名、并发保存、发布前后读取、硬删除。两个窗口提交不同内容，刷新后读到胜出版本；删后草稿、本人默认和公开读取返回 404，数据库中主记录与草稿均消失。
- `pnpm check` 和隔离脚本中的 server 构建通过。server 单测实际执行 151 项，其余单测命中缓存。lint 有 3 条既有警告。

## 收口

通过 `dao-review`。脚本要求隔离数据库 URL 和本机测试 API，直接测试拒绝开发 API 地址。接口契约、业务源码和依赖无改动。回退该提交即可恢复原脚本。证据随 #73 回填，合回 `dev` 后关单。
