# DAO-071 API 契约对账

- Issue [#72](https://github.com/Fridolph/my-resume-fullstack/issues/72)，分支 `fys-dev/72-openapi`，状态 `done`。
- 目标是以 `dev@7a5e127` 的 Controller 为准，补齐 41 个方法与路径在 OpenAPI 和语雀目录里的记录。范围为文档与对账脚本，回滚可撤销本任务的提交。
- OpenAPI 新增本人资料 PATCH、本人默认草稿、八个分享操作与文件上传。同步 JWT 的默认要求与匿名例外、统一 JSON 包装、两条 PDF 二进制响应、multipart 文件限制，并校准现有接口。强制下线成功为 HTTP 201，业务 `code` 为 200。首页只读取配置绑定作者的唯一已发布默认简历。
- `docs:resume` 从现行 Zod 补全输入和查询，复用 UTC 零点格式，不再重建路径的业务说明。语雀 F05/F06 补充 PDF 预设、资料局部更新与上传后保存头像的接口流程。
- 验证通过。`pnpm --filter @rs/server docs:resume --check` 对齐 41 个 Controller、OpenAPI 与语雀条目，并检查鉴权、成功状态、路径参数、引用、媒体类型、本地链接与代表性输入。故意从临时对象删路由或改匿名鉴权，检查均拒绝。
- OpenAPI 通过 3.0 官方元 schema，36 个 JSON 示例通过各自媒体 schema，完整生成并按仓库格式化后与工作区文件逐字节一致。`pnpm check` 和后端构建通过，后端 151 项单测本轮执行。
- Dao Review 结论为可收口。这里验证的是契约和源码的一致性，真实 HTTP 既有记录见 [三端联合验收](../../docs/dev/18_三端联合验收与运行交接.md)。本轮范围内的新增证据来自静态对账、样例和测试，外部 Apifox 同步另行处理。
