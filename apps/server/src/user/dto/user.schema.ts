import { z } from 'zod'

/**
 * 用户输入校验与 DTO 类型；类型由 schema 推导。
 */

export const assignableRoles = ['admin', 'user', 'guest'] as const
const assignableRoleSchema = z.enum(assignableRoles, { error: '角色只能是 admin、user 或 guest' })

export const listUserSchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** 关键词：admin 按用户名/昵称；super_admin 另可按邮箱/手机号匹配 */
  q: z.string().trim().max(80).optional(),
})

export const userIdSchema = z.string().trim().min(1, '用户 ID 不能为空')

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, '用户名至少 3 个字符')
  .max(32, '用户名最多 32 个字符')
  .regex(/^[\p{Script=Han}A-Za-z0-9_]+$/u, '用户名只能包含中文、字母、数字和下划线')

const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(64, '邮箱最多 64 个字符')
  .pipe(z.email({ error: '邮箱格式不正确' }))
  .optional()

const nicknameSchema = z.string().trim().min(2, '昵称至少 2 个字符').max(32, '昵称最多 32 个字符')

const avatarSchema = z
  .string()
  .trim()
  .max(2048, '头像地址最多 2048 个字符')
  .pipe(z.url({ protocol: /^https?$/, error: '头像必须是 HTTP 或 HTTPS 地址' }))

/**
 * 超管创号的输入边界：username 与 email 至少提供一个，昵称仅用于展示。
 *
 * strictObject 拒绝 phone 及客户端指定的 id、passwordHash；
 * roleKey 限制为 admin/user/guest，公开注册尚未开放，不能通过本接口创建超管。
 * 格式校验改善输入体验，username/email 唯一性仍由数据库约束保证。
 */
export const createUserSchema = z
  .strictObject({
    username: usernameSchema.optional(),
    nickname: nicknameSchema.optional(),
    password: z.string().min(6, '密码至少 6 个字符').max(20, '密码最多 20 个字符'),
    email: optionalEmailSchema,
    avatar: avatarSchema.optional(),
    roleKey: assignableRoleSchema.default('user'),
  })
  .refine(input => input.username !== undefined || input.email !== undefined, {
    message: '用户名和邮箱至少填写一个',
    path: ['username'],
  })

/**
 * 局部更新展示资料，不接受登录标识、角色或密码。
 *
 * optional 表示未传时保留原值，nullable 表示允许主动清空。
 * 不从创建 schema 整体 partial：避免把创号专用字段开放给修改接口。
 * 至少提供一个字段，空字符串仍须通过昵称或头像格式校验。
 */
/** 手机号：可为空；空串视为"清空"，与 `null` 同义 */
const optionalPhoneSchema = z
  .union([
    /**
     * ⚠️ 服务端的手机号规则**刻意比前端宽松**（前端用 `@rs/utils` 的 `zPhone`
     * 做 libphonenumber 严格校验，负责给出好的提示）。
     *
     * 两者顺序不能反：服务端一旦比前端更严，就会出现"前端放行、提交被拒"——
     * 用户没有任何办法自救。服务端的职责是**挡住明显非法**（长度/字符集），
     * 不是比客户端更懂电话号码。
     *
     * 这里之所以不直接复用 `zPhone`：server 的 `moduleResolution` 是 `node`，
     * **解析不了 `@rs/utils/zodFunc` 这种子路径导出**（只有根导出可用）。
     */
    z
      .string()
      .trim()
      .regex(/^\+?[0-9\-\s]{6,20}$/, '手机号格式不正确'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform(value => (value === '' || value === null ? null : value))

/**
 * 局部更新展示资料与联系方式。
 *
 * 用户名 / 邮箱 / 手机三列都带 `@unique`：冲突由全局 Filter 把 P2002 转成 409，
 * 不在 service 里预查 —— 预查挡不住并发（两个人同时改成同一个邮箱）。
 *
 * **`/me` 与 `PATCH :id` 复用这一条 schema**：权限差别在 service（本人恒可改自己，
 * 改别人要超管 + 编辑权限），而不是靠两份 schema 表达。
 */
export const updateUserSchema = z
  .strictObject({
    username: usernameSchema.optional(),
    nickname: nicknameSchema.nullable().optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    avatar: avatarSchema.nullable().optional(),
  })
  .refine(
    updateUserDto =>
      updateUserDto.username !== undefined ||
      updateUserDto.nickname !== undefined ||
      updateUserDto.email !== undefined ||
      updateUserDto.phone !== undefined ||
      updateUserDto.avatar !== undefined,
    {
      message: '至少提供一个需要修改的字段',
      path: ['nickname'],
    },
  )

/**
 * 本人修改密码的输入边界；旧密码用于证明当前账号控制权，新密码用于生成新的哈希。
 *
 * 不接受 userId、sessionVersion 或角色字段；确认密码属于前端表单，不进入 API。
 */
export const changePasswordSchema = z.strictObject({
  oldPassword: z.string({ error: '旧密码必须是字符串' }).min(6, '旧密码至少 6 个字符').max(20, '旧密码最多 20 个字符'),
  newPassword: z.string({ error: '新密码必须是字符串' }).min(6, '新密码至少 6 个字符').max(20, '新密码最多 20 个字符'),
})

/**
 * 超管调整某个用户的角色集合。
 *
 * **传的是完整集合，不是增量**：`before` / `after` 都能直接从请求与当前状态得到，
 * 不需要服务端去猜"这两个键是加还是减"；重放同一请求也是幂等的。
 *
 * `roleKeys` 限制为 admin/user/guest —— 与 `createUserSchema` 同口径：
 * 超管身份不能经由接口授予（改超管的角色也被服务端拒绝），否则一个被窃取的超管会话
 * 就能给自己或同伙复制出更多超管，而"谁能提权"的边界会彻底失守。
 * 至少保留一个角色：空集合等于把人锁在系统外面，属于删除语义而非改角色。
 */
export const changeUserRolesSchema = z.strictObject({
  roleKeys: z
    .array(assignableRoleSchema, { error: 'roleKeys 必须是数组' })
    .min(1, '至少要保留一个角色')
    .max(2, '角色集合最多两项')
    .refine(keys => !keys.includes('guest') || keys.length === 1, '只读体验角色必须单独分配'),
})

export type UsersDto = z.infer<typeof listUserSchema>
export type CreateUserDto = z.infer<typeof createUserSchema>
export type UpdateUserDto = z.infer<typeof updateUserSchema>
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>
export type ChangeUserRolesDto = z.infer<typeof changeUserRolesSchema>
