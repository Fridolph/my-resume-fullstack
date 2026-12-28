# 基础产品完善：Issue 与推进顺序

日期：2026-11-06。依据：[11-05 产品盘点](14_AI接入前_产品完成度盘点.md)、本日 GitHub 核对及 Owner“挨个建立 Issue 并按流程完善”的授权。源码基线仍为 `dev@9367c32`。本文只记录工作拆分、依赖和推进顺序；实时状态查 Issue，当前关键任务的执行证据查任务卡，不在这里复制状态表。

## 1. 本轮目标和边界

目标是先完成可靠的“作者维护简历 → 访客阅读/分享/PDF”产品，再进入 AI。已建 13 条独立任务，原 [#39](https://github.com/Fridolph/my-resume-fullstack/issues/39) 自定义模块与 [#46](https://github.com/Fridolph/my-resume-fullstack/issues/46) 上传继续复用，不重复建单。

本窗口承接逐项设计与后续确认过的实现；另一窗口继续已分配的真实功能验证和 skill 完善。本文不会向另一窗口自动派单，双方不在同一 worktree 修改文件。若验证窗口已认领某张 Issue，本窗口先核对其证据与文件范围再动手。

建单不表示全部方案已确认，也不表示所有功能都是 AI 的强制前置项。存在取舍的规则进入待确认设计；每次只展开一个可独立验收用例。公开注册、发布快照、多语言、回收站、复制简历和完整用户管理界面暂不自动扩入本轮，Owner 如需纳入，再形成独立需求。

## 2. Issue 映射与依赖

| 盘点项 / 场景 | Issue | 交付及进入实现的条件 |
| --- | --- | --- |
| R01 / F01 查询他人账号 | [#62 用户管理查询授权](https://github.com/Fridolph/my-resume-fullstack/issues/62) | 已按 Owner 确认完成 admin 列表脱敏/详情完整及角色权限矩阵；隔离 HTTP 通过，已合入 dev（2026-12-04） |
| R07 / F06 本人资料 | [#63 资料契约与失败恢复](https://github.com/Fridolph/my-resume-fullstack/issues/63) | 差量保存与失败恢复已合入 dev。已补真实写入、静态头像和侧栏身份同步的桌面/移动验证，见 [DAO-056](../../dao/tasks/DAO-056-头像保存与资料失败恢复.md) |
| R08 / F03 字段显示 | [#64 六项展示开关](https://github.com/Fridolph/my-resume-fullstack/issues/64) | Owner 已实看通过，隔离库保存回读、跨连接冲突及 PDF 内容过滤已验；公开 API 保留原数据。见 [DAO-057](../../dao/tasks/DAO-057-六项展示开关设计与闭环.md) |
| R02 / F04 默认唯一 | [#65 默认简历并发](https://github.com/Fridolph/my-resume-fullstack/issues/65) | `done`：工作区锁与 ReadCommitted、临时真库交错/审计回滚及 HTTP 已验证，2026-12-04 合入 dev；见 [DAO-058](../../dao/tasks/DAO-058-默认简历并发唯一性.md)，不改表或修复日常数据 |
| R03 / F04 首页归属 | [#66 首页作者选择](https://github.com/Fridolph/my-resume-fullstack/issues/66) | `done`：按稳定 userId 绑定站点作者，双作者 HTTP、SSR 与桌面/移动端浏览器验证通过；部署绑定步骤见 [DAO-060](../../dao/tasks/DAO-060-首页作者规则设计.md) |
| R04/R05 / F04 公开承诺 | [#67 发布与分享语义](https://github.com/Fridolph/my-resume-fullstack/issues/67) | `done`：已确认保存即更新公开内容、token 独立限制，完成真实 HTTP/SSR、PDF、冲突与失败恢复。见 [DAO-061](../../dao/tasks/DAO-061-发布内容与分享限制语义.md) |
| R06 / F04 SEO | [#68 收录开关或明确延期](https://github.com/Fridolph/my-resume-fullstack/issues/68) | `done`：独立收录开关、双端设置、SSR robots 与审计已验证，见 [DAO-062](../../dao/tasks/DAO-062-公开简历收录规则.md) |
| R09 / F02 工作入口 | [#69 Dashboard 真实化](https://github.com/Fridolph/my-resume-fullstack/issues/69) | `done`：本人简历总数、最近五份、真实状态及快捷入口已验证，见 [DAO-068](../../dao/tasks/DAO-068-后台简历工作入口.md) |
| R09 / 跨模块承诺 | [#70 帮助与有效入口](https://github.com/Fridolph/my-resume-fullstack/issues/70) | `done`：登录、导航、帮助和 AI 禁用/回退已交付，见 [DAO-065](../../dao/tasks/DAO-065-账号头像与简历页头.md) |
| R08 / F03/F06 素材 | [#71 素材与外链闭环](https://github.com/Fridolph/my-resume-fullstack/issues/71) | `done`：两端真实图片上传、画廊、外链及公开分享回读已验证，见 [DAO-069](../../dao/tasks/DAO-069-简历主视觉素材与外链.md) |
| API 交付 | [#72 OpenAPI 与模块契约](https://github.com/Fridolph/my-resume-fullstack/issues/72) | 按模块补齐 40 条路由及字段/权限/示例；各修复先同步自己的接口，不等此单一次补完 |
| V01/V02 回归入口 | [#73 HTTP 回归脚本](https://github.com/Fridolph/my-resume-fullstack/issues/73) | 已合回 dev，覆盖硬删除、现行 CRUD、草稿冲突与跨作者隔离；见 [DAO-063](../../dao/tasks/DAO-063-简历HTTP回归脚本.md) |
| V01～V07 联合验收 | [#74 三端与运行交接](https://github.com/Fridolph/my-resume-fullstack/issues/74) | `done`：已完成集成回归与运行交接，见 [DAO-070](../../dao/tasks/DAO-070-三端联合验收与运行交接.md)；生产环境条件按部署验收 |

## 3. 建议推进顺序

1. **先做 #62**：授权规则确认 → 最小 Service/Controller 修复 → 单测和 API 文档同步 → 已确认测试环境验证。当前任务卡为 [DAO-053](../../dao/tasks/DAO-053-用户管理查询授权.md)，[设计交接](../server/10_用户管理查询授权_设计.md) 已起草。
2. **#63 → #64**：沿一条“本人更新资料”学习跨端输入，再补展示配置入口。#65～#68 的规则讨论可先进行，但每次实现只取一条任务。
3. **#65/#66/#67 → #68**：确定默认并发和首页/公开语义；SEO 实施与延期都要形成明确决定，不能将默认公开、分享和收录混为一件事。
4. **#69/#70/#71**：去掉用户会误解的占位承诺，补实际需要的素材入口；UI 仍需 Owner 桌面/移动端实看再提交。
5. **#72/#73 随功能持续补，#74 最终验收**：先完善回归入口，不等结束才发现脚本不能跑；每条任务保留“机器通过 / 真实链路通过 / Owner 意图验收 / 已发布”的区别。

这不是工期承诺。优先级随真实复现结果调整，旁支缺陷另建单；涉及数据库、环境、契约或发布的任务，在对应设计中说明影响与回退。个人展示站与多用户平台的验收范围不同，应由 Owner 决定。

## 4. 每条任务的完成方式

使用项目现有流程：讨论和最小设计 → Owner 确认关键规则 → 带 Issue 编号的 dev 短分支 → 每次实现一个场景 → 类型/单测/构建及按风险实测 → dao-review → 文档和证据回填 → 提交/推送 → 按集成规则合入 dev。main/tag/发布由 Owner 执行。

任务卡记录唯一执行状态；Issue 记录范围、验收和工程交付。涉及 UI 的变更需实看确认；未运行的测试不写成通过。功能实现进入 dev、证据与边界齐全后，按 dao/README 收口 Issue 和指针。本轮只完成 backlog 与首项候选设计，不关闭任何业务 Issue。

## 5. 首项确认门

#62 原“仅超管”候选已被 Owner“admin 也可管理查询，列表脱敏、详情允许完整读取”的决定取代。当前实现为 admin 列表联系方式掩码且不按联系方式搜索，详情完整；超管与本人完整资料。Service/Controller 和隔离 HTTP/数据库矩阵已通过，Issue #62 已关闭；`92aaf40` 尚未合入 dev。

## 6. 增量方向与实现缺口

Owner 补充的 [Proposal 展示版规划](16_简历Proposal展示版_规划.md) 已单独记录：首屏招聘摘要、岗位匹配、经历成果、能力证据与可选图表，并支持 PDF。它不改变 #62 的当前优先级。

后续应独立跟进三个实现缺口：同类型模块实例在公开展示中丢失；完整能力内容/图表未贯穿公开展示；分享访客缺少 PDF 下载入口。公开数据投影、默认唯一、首页作者、发布版本及分享限制分别继续由 #64～#67 承接，避免重复建单或提前改表。

| 增量任务 | Issue | 依赖与顺序 |
| --- | --- | --- |
| 同类型模块实例与标题 | [#75](https://github.com/Fridolph/my-resume-fullstack/issues/75) | 先纠正展示寻址，覆盖公开/分享/admin/PDF；与 #64 的投影规则对齐 |
| 完整能力与证据展示 | [#76](https://github.com/Fridolph/my-resume-fullstack/issues/76) | 依赖 #75，复用现有完整组件，评分可选 |
| 分享访客 PDF 入口 | [#77](https://github.com/Fridolph/my-resume-fullstack/issues/77) | 与 #67 对齐授权语义，联合验证 #75/#76 的下载结果 |
| Proposal 展示版 | [#78](https://github.com/Fridolph/my-resume-fullstack/issues/78) | [设计与实现切片](16_简历Proposal展示版_规划.md)；先验证本人草稿的招聘阅读路线，再按确认后的模板语义接入公开、分享和 PDF |

#62 分支交付已完成；2026-12-04 本窗口转入 #63 第一片，Owner 已确认暂不支持清空已有邮箱，见 [DAO-054](../../dao/tasks/DAO-054-本人资料按变更保存.md)。#75/#76 可在进入新模板前逐项完成，#77 在分享/PDF 链路完善时承接；新增任务不意味着本轮同时实现。
