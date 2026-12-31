# DAO-075 · CASL 账号授权试点

- 状态：`planned`，待 Owner 确认设计
- 关联：[Issue #83](https://github.com/Fridolph/my-resume-fullstack/issues/83)
- 分支：`feat/83-casl-account-policy`
- 设计：[CASL 账号授权](../../docs/server/13_CASL账号授权_设计.md)

## 目标与验收

- 将账号创建接入 CASL，沿用 PostgreSQL 多角色、JWT 当前身份和现有账号创建条件。
- 保持创建账号的请求、响应、错误码和审计事务。角色目录和 RAG 检索留作后续用例。
- 验收覆盖有权限且为超管时成功、匿名 401、角色或权限缺失 403、撤权立即生效，以及拒绝时无落库副作用。完成服务端构建、全仓检查和隔离 PG HTTP 验证。

## 确认与续跑

- 确认 `guest` 登录语义、现有 `test` 的角色安排及 `admin` / `guest` 样例账号的目标环境。
- 首片接入风险为误放宽创号规则、错误码漂移。既有库的角色关联需要限定范围写入。
- 下一步按确认后的规则补齐授权测试，再接入 Ability、策略装饰器和 Guard。当前已完成参考仓和本仓源码核对及设计稿。
