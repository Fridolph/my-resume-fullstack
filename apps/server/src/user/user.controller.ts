import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common'
import {
  createUserSchema,
  changePasswordSchema,
  changeUserRolesSchema,
  listUserSchema,
  updateUserSchema,
  userIdSchema,
  type CreateUserDto,
  type ChangePasswordDto,
  type ChangeUserRolesDto,
  type UpdateUserDto,
  type UsersDto,
} from './dto/user.schema'
import { UserService } from './user.service'
import { Authorize } from '../auth/casl.guard'
import { CurrentUser } from '../auth/decorators/current-user.decorator'
import { TraceId } from '../common/decorators/trace-id.decorator'
import { API_ERROR_CODES } from '../common/error-codes'
import type { AuthUser } from '../common/http-context'

/**
 * 用户管理 HTTP 入口。
 */
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  /**
   * 读**本人**资料。
   *
   * ⚠️ 必须声明在 `@Get(':id')` **之前**：Nest 按声明顺序匹配，
   * 否则 `/api/user/me` 会命中 `:id` 分支，把 `me` 当成用户 id 去查。
   *
   * 为什么需要它而不复用 `GET :id`：那条是**管理**接口（要用户管理权限），
   * 而"看自己的资料"是每个登录用户的权利 —— 两者的授权面不同，不该共用入口。
   */
  @Get('me')
  findMe(@CurrentUser() currentUser: AuthUser) {
    return this.userService.findMe(currentUser)
  }

  /**
   * 改**本人**资料（用户名 / 昵称 / 邮箱 / 手机 / 头像）。
   *
   * 复用 `UserService.update`：它内部已有"本人恒可改自己、改别人要超管 + 编辑权限"
   * 的分支 —— 一份权限逻辑，两个入口，不会分叉。
   *
   * 用户名 / 邮箱 / 手机都带 `@unique`：冲突由全局 Filter 把 P2002 转成 409，
   * 不在 service 里预查（预查挡不住并发）。
   */
  @Patch('me')
  @Authorize({
    operation: ['edit', 'Account.Profile'],
    message: '当前身份不能修改账号',
    errorCode: API_ERROR_CODES.USER_UPDATE_FORBIDDEN,
  })
  updateMe(@Body({ schema: updateUserSchema }) updateUserDto: UpdateUserDto, @CurrentUser() currentUser: AuthUser) {
    return this.userService.update(currentUser.userId, updateUserDto, currentUser)
  }

  /**
   * 查询用户列表。
   */
  @Get()
  findAll(@Query({ schema: listUserSchema }) usersDto: UsersDto, @CurrentUser() currentUser: AuthUser) {
    return this.userService.findAll(usersDto, currentUser)
  }

  /**
   * 查询单个用户。
   */
  @Get(':id')
  findOne(@Param('id', { schema: userIdSchema }) id: string, @CurrentUser() currentUser: AuthUser) {
    return this.userService.findOne(id, currentUser)
  }

  /**
   * 创建用户。
   *
   * 全局 JWT Guard 恢复身份，CASL 验证超管与创号权限，再由 schema 校验创号输入。
   * Controller 只负责 HTTP 接入，角色查询、哈希与原子写入由 Service 完成。
   * POST 保留 201，返回数据由全局响应 Interceptor 包装，不拼另一套响应。
   *
   * 这里显式取 `@CurrentUser()` 与 `@TraceId()`：审计要记**是谁**、**哪次请求**做的。
   * 二者都来自服务端上下文（`req.user` / `req.traceId`），不接受客户端传入。
   */
  @Post()
  @Authorize({
    operation: ['create', 'Settings.Users'],
    message: '仅超级管理员可创建用户',
    errorCode: API_ERROR_CODES.USER_CREATE_FORBIDDEN,
  })
  create(
    @Body({ schema: createUserSchema }) createUserDto: CreateUserDto,
    @CurrentUser() currentUser: AuthUser,
    @TraceId() traceId: string,
  ) {
    return this.userService.create(createUserDto, currentUser, { requestId: traceId })
  }

  /**
   * 修改用户展示资料。
   *
   * Schema 限定昵称与头像，CurrentUser 读取 JWT 守卫恢复的数据库身份。
   * Controller 不信任请求体中的操作者信息；目标归属与管理权限交给 Service 判断。
   */
  @Patch(':id')
  @Authorize({
    operation: ['edit', 'Account.Profile'],
    message: '当前身份不能修改账号',
    errorCode: API_ERROR_CODES.USER_UPDATE_FORBIDDEN,
  })
  update(
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: updateUserSchema }) updateUserDto: UpdateUserDto,
    @CurrentUser() currentUser: AuthUser,
  ) {
    return this.userService.update(id, updateUserDto, currentUser)
  }

  /**
   * 修改当前登录用户的密码。
   *
   * Service 会把路径 ID 与认证身份比较，再用旧密码校验控制权；
   * 成功后递增会话版本，使该用户已有的访问令牌全部失效。
   */
  @Patch(':id/password')
  @Authorize({
    operation: ['edit', 'Account.Profile'],
    message: '当前身份不能修改账号',
    errorCode: API_ERROR_CODES.USER_PASSWORD_CHANGE_FORBIDDEN,
  })
  changePassword(
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: changePasswordSchema }) changePasswordDto: ChangePasswordDto,
    @CurrentUser() currentUser: AuthUser,
  ) {
    return this.userService.changePassword(id, changePasswordDto, currentUser)
  }

  /**
   * 让指定 user/admin 的现有会话失效，但保留原密码。
   *
   * 这是超管的会话管理动作，不是代替用户设置密码；目标重新登录仍使用原凭据。
   */
  @Post(':id/force-logout')
  forceLogout(@Param('id', { schema: userIdSchema }) id: string, @CurrentUser() currentUser: AuthUser) {
    return this.userService.forceLogout(id, currentUser)
  }

  /**
   * 变更用户角色（**传完整角色集合**）。
   *
   * 权限、目标保护与"无变化不写审计"的判断都在 Service；
   * Controller 只把操作者与请求 id 交给它，不做第二套授权。
   */
  @Patch(':id/roles')
  changeRoles(
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: changeUserRolesSchema }) changeUserRolesDto: ChangeUserRolesDto,
    @CurrentUser() currentUser: AuthUser,
    @TraceId() traceId: string,
  ) {
    return this.userService.changeRoles(id, changeUserRolesDto, currentUser, { requestId: traceId })
  }

  /**
   * 软删除用户。
   *
   * 当前身份由全局 JWT Guard 从数据库恢复，Service 再检查超管角色、删除权限和目标保护规则。
   * Controller 不接收请求体，也不接受调用方传入的操作者 ID 或角色。
   * `@TraceId()` 让这条审计能与那次请求的访问日志对上。
   */
  @Delete(':id')
  remove(
    @Param('id', { schema: userIdSchema }) id: string,
    @CurrentUser() currentUser: AuthUser,
    @TraceId() traceId: string,
  ) {
    return this.userService.remove(id, currentUser, { requestId: traceId })
  }
}
