// 仅在首次 migrate deploy 后显式运行。文件随 server 镜像复制到应用工作目录。
const { readFileSync } = require('node:fs')
const { PrismaPg } = require('@prisma/adapter-pg')
const { PrismaClient } = require('./dist/generated/prisma/client')
const { ALL_PERMISSION_KEYS, ROLE_PERMISSION_PRESETS } = require('./dist/auth/permission-keys')
const { hashPassword } = require('./dist/common/password')
const { createUserSchema } = require('./dist/user/dto/user.schema')

const names = { super_admin: '超级管理员', admin: '管理员', user: '普通用户', guest: '只读体验' }

/**
 * 复用创号约束和权限预设。非空库拒绝初始化，事务内锁住授权表以串行化首次开通，
 * 不允许用初始化替代密码重置或存量权限同步。任何失败都不打印输入或 Prisma 参数。
 */
async function main() {
  const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
  const account = createUserSchema.safeParse({ username: 'super', password })
  if (!account.success || /[\r\n]/.test(password)) {
    console.error('请通过标准输入提供单行 6–20 位口令，建议随机生成。')
    process.exitCode = 1
    return
  }
  const passwordHash = await hashPassword(password)
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })
  try {
    const result = await db.$transaction(async tx => {
      await tx.$executeRaw`LOCK TABLE users, roles, permissions IN SHARE ROW EXCLUSIVE MODE`
      const counts = await Promise.all([
        tx.user.count(),
        tx.role.count(),
        tx.permission.count(),
        tx.resume.count(),
        tx.auditLog.count(),
        tx.uploadedFile.count(),
      ])
      if (counts.some(count => count !== 0)) return null

      await tx.permission.createMany({ data: ALL_PERMISSION_KEYS.map(key => ({ key })) })
      for (const [key, keys] of Object.entries(ROLE_PERMISSION_PRESETS)) {
        await tx.role.create({
          data: {
            key,
            name: names[key],
            permissions: { create: keys.map(value => ({ permission: { connect: { key: value } } })) },
          },
        })
      }
      return tx.user.create({
        data: {
          username: account.data.username,
          nickname: '超管',
          passwordHash,
          roles: { create: { role: { connect: { key: 'super_admin' } } } },
        },
        select: { id: true },
      })
    })

    if (!result) {
      console.error('目标库已有数据，未执行初始化。请核对部署项目和数据库。')
      process.exitCode = 1
      return
    }
    console.log('已创建 super。用户主键为', result.id)
  } finally {
    await db.$disconnect()
  }
}

main().catch(() => {
  console.error('初始化未完成。请检查数据库、迁移状态和权限，不要运行开发 seed。')
  process.exitCode = 1
})
