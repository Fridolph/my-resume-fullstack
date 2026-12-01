import assert from 'node:assert/strict'
import { test } from 'vitest'
import { UserController } from '../user.controller'
import type { UserService } from '../user.service'
import type { AuthUser } from '../../common/http-context'
import type { UsersDto } from '../dto/user.schema'

const currentUser: AuthUser = {
  userId: 'u-admin',
  email: 'admin@example.com',
  nickname: '管理员',
  sessionVersion: 1,
  roleKeys: ['admin'],
  permissionKeys: ['Settings.Users:view'],
}

test('findAll：Controller 把认证身份传入 Service，而不是让 Service 从查询参数猜操作者', async () => {
  const calls: unknown[][] = []
  const service = {
    findAll: async (...args: unknown[]) => {
      calls.push(args)
      return { items: [], total: 0, page: 1, pageSize: 20 }
    },
  }
  const controller = new UserController(service as unknown as UserService)
  const query = { page: 1, pageSize: 20 } as UsersDto

  await controller.findAll(query, currentUser)

  assert.deepEqual(calls, [[query, currentUser]])
})

test('findOne：Controller 将路径目标与认证身份同时传入 Service', async () => {
  const calls: unknown[][] = []
  const service = {
    findOne: async (...args: unknown[]) => {
      calls.push(args)
      return { id: 'u-target' }
    },
  }
  const controller = new UserController(service as unknown as UserService)

  await controller.findOne('u-target', currentUser)

  assert.deepEqual(calls, [['u-target', currentUser]])
})

test('findMe：仍走本人入口，不把本人请求改成管理详情查询', async () => {
  let calledWith: AuthUser | undefined
  const service = {
    findMe: async (user: AuthUser) => {
      calledWith = user
      return { id: user.userId }
    },
  }
  const controller = new UserController(service as unknown as UserService)

  const result = await controller.findMe(currentUser)

  assert.equal(calledWith, currentUser)
  assert.deepEqual(result, { id: 'u-admin' })
})
