# CASL 账号授权设计

状态为讨论稿，关联 [Issue #83](https://github.com/Fridolph/my-resume-fullstack/issues/83)。

## 当前入口

PostgreSQL 已通过 `UserRole` 和 `RolePermission` 保存多角色和权限关系。JWT Strategy 每次请求通过 Prisma 恢复身份，供现有业务授权使用。全局响应 Interceptor、异常 Filter 和 TraceId 中间件已装配。

参考仓 `nestjs-server-temp` 的 CASL 提交 `8022e3f` 提供三处参考：`src/common/guards/casl.guard.ts` 的策略执行、`src/common/decorators/casl.decorator.ts` 的策略声明、`src/auth/casl.alibity.service.ts` 的 Ability 构建。当前参考仓 HEAD `ed0fcbf` 对应补充 Redis 依赖。

## 首个用例

将 `POST /api/user` 接入 CASL，保持创建账号现在的授权条件和 HTTP 契约。模块内 Controller 声明创建策略并校验 DTO，Service 继续编排账号、角色关联和审计的事务，PrismaService 提供持久化。

```text
输入：Authorization: Bearer <token> 与现有 CreateUserDto
全局 JwtAuthGuard：
  验签并恢复当前数据库身份
  身份缺失、失效或已撤销 → 401，沿用现有错误码

UserController.create 的策略与 CaslGuard：
  读取路由声明的 create / Settings.Users 和 USER_CREATE_FORBIDDEN
  同一请求从恢复的 roleKeys、permissionKeys 构建 Ability
  角色包含 super_admin 且权限包含 Settings.Users:create → 授予 create
  无策略或 Ability 拒绝请求 → 403，在账号写入前结束

Zod Pipe 执行当前 DTO 规则；Controller 将输入和操作者交给 UserService
  查询目标角色；缺少初始化记录 → 400
  事务外计算密码哈希
  同一事务写入 User、UserRole、审计
  唯一约束处理并发同名注册；冲突 → 409
  任一步写入失败 → 回滚；成功 → 201 与既有公开投影
```

预计涉及 `apps/server/src/auth/` 的 Ability 和模块装配、`apps/server/src/common/` 的策略装饰器与 Guard、`apps/server/src/user/` 的创号接线与用例测试，以及服务端的 `@casl/ability` 依赖和工作区锁文件。全局 JWT、响应与异常注册沿用当前入口；PDF 流式响应仍由既有 Interceptor 处理。此试点使用现有 Prisma 模型，适用既有 API 和错误码；按需同步 [OpenAPI](./openapi.json)。

## 三类账号待定

| 账号    | 候选安排                                                                         |
| ------- | -------------------------------------------------------------------------------- |
| `test`  | 保留现有权限，待确认它在三类账号中的定位                                         |
| `admin` | 复用已有管理角色，保持其业务权限和账号管理限制                                   |
| `guest` | 候选为可登录的只读体验角色，只读公开简历和本人资料，默认没有后台、编辑或 AI 权限 |

[现有身份设计](./07_账号权限与会话_设计.md) 把 `guest` 定义为匿名访客，已存在可登录浏览者角色 `user`。若新增登录型 `guest`，下一片需明确本人资料、改密及各敏感入口怎样落实只读限制，然后再决定新增角色键或复用 `user`。样例账号先用隔离本地 PG 验证。若要在既有开发库保留账号，先确认目标和回滚，使用限定范围的写入。全量 seed 会重建角色的权限关联。

## 验证与回退

- 覆盖缺少凭证、普通 admin/user、缺创建权限的超管、只有权限的非超管、同时满足的超管，以及策略遗漏默认拒绝。
- 用同一枚令牌验证撤权后的下一次请求按数据库新权限处理。拒绝请求应无用户、角色关联或成功审计写入；成功路径验证响应投影和事务审计。
- 运行 `pnpm check`、服务端构建及经确认的隔离 PG HTTP 测试。回退时恢复原专用 Guard 并撤销 CASL 依赖变更。
- 后续 RAG 策略检查调用方是否可以操作资源。检索和向量召回在 PostgreSQL 查询中按可信 workspace 条件过滤，再对允许的候选排序和取 Top K。
