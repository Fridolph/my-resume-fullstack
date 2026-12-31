import assert from 'node:assert/strict'
import { test } from 'vitest'
import { updateUserSchema, createUserSchema, changeUserRolesSchema } from '../dto/user.schema'

test('本人资料：只改昵称不要求补全邮箱，缺省字段不变成 null', () => {
  assert.deepEqual(updateUserSchema.parse({ nickname: '新的昵称' }), { nickname: '新的昵称' })
  assert.deepEqual(updateUserSchema.parse({ email: ' Candidate@Example.com ' }), {
    email: 'candidate@example.com',
  })
})

test('本人资料：邮箱和用户名不可清空，响应可空不代表更新输入可空', () => {
  for (const input of [
    { email: null },
    { email: '' },
    { email: '   ' },
    { email: 'not-an-email' },
    { username: null },
    { username: '' },
    { username: '   ' },
  ]) {
    assert.equal(updateUserSchema.safeParse(input).success, false, JSON.stringify(input))
  }
})

test('本人资料：昵称与手机可清空，但空更新和越界字段仍被拒绝', () => {
  assert.deepEqual(updateUserSchema.parse({ nickname: null, phone: null }), { nickname: null, phone: null })
  assert.deepEqual(updateUserSchema.parse({ phone: '' }), { phone: null })
  for (const input of [{}, { nickname: '' }, { nickname: '新的昵称', roleKey: 'super_admin' }]) {
    assert.equal(updateUserSchema.safeParse(input).success, false, JSON.stringify(input))
  }
})

test('可创建、切换独立 guest，拒绝混合可写角色和 HTTP 升级超管', () => {
  const input = { username: 'reader', password: 'local-sample' }
  assert.equal(createUserSchema.parse({ ...input, roleKey: 'guest' }).roleKey, 'guest')
  assert.equal(createUserSchema.safeParse({ ...input, roleKey: 'super_admin' }).success, false)
  assert.deepEqual(changeUserRolesSchema.parse({ roleKeys: ['guest'] }), { roleKeys: ['guest'] })
  for (const roleKeys of [['guest', 'admin'], ['user', 'guest'], ['super_admin']]) {
    assert.equal(changeUserRolesSchema.safeParse({ roleKeys }).success, false)
  }
})
