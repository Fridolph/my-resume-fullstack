# CASL 账号授权设计

首个账号创建用例已确认，关联 [Issue #83](https://github.com/Fridolph/my-resume-fullstack/issues/83)。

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

预计涉及 `apps/server/src/auth/` 的 Ability、策略装饰器和 Guard、`apps/server/src/user/` 的创号接线与用例测试，以及服务端的 `@casl/ability` 依赖和工作区锁文件。全局 JWT、响应与异常注册沿用当前入口；PDF 流式响应仍由既有 Interceptor 处理。此试点使用现有 Prisma 模型，适用既有 API 和错误码；按需同步 [OpenAPI](./openapi.json)。

## 三类样例账号

- 保留现有 `test` 账号和权限。另开 `admin` 与 `guest` 用于本地测试。
- `admin` 复用已有管理角色和现有授权规则。
- 登录型 `guest` 提供只读体验，默认没有编辑及 AI 权限。Admin 的写操作入口显示禁用，Web 按权限隐藏操作。匿名访客继续使用公开读取入口。

登录型 guest 的下一片需核对应用全部写入入口，包括本人资料、上传和分享。后端以业务动作授权，同时保留登录和按既有规则允许的只读 API。CASL 首片保持创号的既有权限条件和目标角色范围。

本地测试库的旧文档曾记录初始账号改名。复制简历前核对库、源账号与目标登录名。复制时给简历分配新 ID，草稿随主体在同一事务创建，副本默认私有且不收录。已有记录与源数据保留，记录新旧 ID 映射供核对和回滚。账号开通和复制采用限定范围的写入。

## 验证与回退

- 覆盖缺少凭证、普通 admin/user、缺创建权限的超管、只有权限的非超管、同时满足的超管，以及策略遗漏默认拒绝。
- 用同一枚令牌验证撤权后的下一次请求按数据库新权限处理。拒绝请求应无用户、角色关联或成功审计写入；成功路径验证响应投影和事务审计。
- 运行 `pnpm check`、服务端构建及经确认的隔离 PG HTTP 测试。回退时恢复原专用 Guard 并撤销 CASL 依赖变更。
- 后续 RAG 策略检查调用方是否可以操作资源。检索和向量召回在 PostgreSQL 查询中按可信 workspace 条件过滤，再对允许的候选排序和取 Top K。

## 单人站点的角色与发布管理（#86、#87、#88）

本节取代首片样例账号的旧权限安排，按 #86、#87、#89、#88 依次交付权限、发布清单、全站管理与概览。接口沿用 JWT 恢复的身份、CASL 策略和服务层资源条件。角色键仍用字符串，增加 guest 无需改表。超管只在受信任的本地初始化中开通，不放宽创号接口。

```text
身份恢复 → 读取当前角色与权限
  无有效会话 → 401；匿名仅走公开路由
  guest 独占角色 → 可读本人范围，无上传、账号写入、简历写入、分享管理和 AI
  HTTP 创号/分配角色 → 拒绝超管，拒绝 guest 与可写角色混合
  审计读取 → super_admin 且含 Audit.Log:view，缺任一条件返回 403
  admin / super_admin + Resume.Sections:edit → 可完整编辑、发布、下架、设默认、分享和删除本人简历
  超管且具备 Admin.Console:view、Resume.Sections:edit → 可进入独立全站管理与操作其他有效账号的简历
    资源 id → 解析所属工作区 → 锁定该工作区再复核目标，原作者不变，updatedBy 和审计仍为操作者
  发布清单 → 管理身份与权限同时满足，按有效账号、已发布、存在草稿查询
  概览 → 在当前可见范围聚合，用最新简历已有的求职字段，不以更新时间推断求职意图
  设默认 → 校验授权，锁定目标所属工作区，重新读取发布状态
    未发布 → 400 Resume.Publish:required，禁止自动发布
    已发布 → 只清除同工作区的旧默认，写入新默认和真实操作者审计，同事务提交
```

本机开通顺序为核对角色、备份、定向创建、验证登录，再切换已有账号。回滚以原有角色关系为准，新的管理入口在确认原管理入口恢复可用后再停用。保留审计、简历归属与公开地址，不对存量库执行全量 seed。应用回退时先停止体验账号访问，避免旧版本重新放开写入。
