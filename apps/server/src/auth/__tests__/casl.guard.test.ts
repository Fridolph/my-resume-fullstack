import { type ExecutionContext, HttpException } from '@nestjs/common'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { Reflector } from '@nestjs/core'
import { describe, expect, it } from 'vitest'
import { API_ERROR_CODES } from '../../common/error-codes'
import type { AuthUser } from '../../common/http-context'
import { UserController } from '../../user/user.controller'
import { CaslGuard } from '../casl.guard'
import { PERMISSION_KEYS } from '../permission-keys'

const createUserHandler = UserController.prototype.create
const guard = new CaslGuard(new Reflector())

function user(roleKeys: string[], permissionKeys: string[]): AuthUser {
  return { userId: 'user-1', email: null, nickname: null, sessionVersion: 0, roleKeys, permissionKeys }
}

function context(currentUser?: AuthUser, handler: Function = createUserHandler): ExecutionContext {
  return {
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({ user: currentUser, body: { roleKey: 'super_admin' } }),
    }),
  } as ExecutionContext
}

function assertDenied(request: ExecutionContext, status: number, errorCode?: string) {
  try {
    guard.canActivate(request)
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException)
    if (!(error instanceof HttpException)) throw error
    expect(error.getStatus()).toBe(status)
    if (errorCode) expect(error.getResponse()).toMatchObject({ errorCode })
    return
  }

  throw new Error('守卫放行了应被拒绝的请求')
}

describe('POST /user 的 CASL 授权', () => {
  const createPermission = PERMISSION_KEYS.SETTINGS_USERS_CREATE

  it('实际创号路由挂载 CASL，未登录请求仍拒绝', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, createUserHandler)).toEqual([CaslGuard])
    assertDenied(context(), 401, API_ERROR_CODES.AUTH_TOKEN_MISSING)
  })

  it.each([
    { roles: ['admin'], permissions: [createPermission] },
    { roles: ['super_admin'], permissions: [] },
    { roles: ['guest'], permissions: [] },
  ])('请求身份为 $roles 且权限为 $permissions 时拒绝', ({ roles, permissions }) => {
    assertDenied(context(user(roles, permissions)), 403, API_ERROR_CODES.USER_CREATE_FORBIDDEN)
  })

  it('基于当前请求权限放行，撤权后的请求仍返回 403', () => {
    expect(guard.canActivate(context(user(['super_admin'], [createPermission])))).toBe(true)
    assertDenied(context(user(['super_admin'], [])), 403, API_ERROR_CODES.USER_CREATE_FORBIDDEN)
  })

  it('守卫未经策略声明挂载时默认拒绝', () => {
    const handler = UserController.prototype.findMe
    assertDenied(context(user(['super_admin'], [createPermission]), handler), 403)
  })
})
