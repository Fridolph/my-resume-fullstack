<script setup lang="ts">
import { normalizeApiError, resolveApiErrorMessage } from '@rs/common'
import { createResumeApi } from '#layers/resume/app/apis/resume'

definePageMeta({
  layout: 'has-sidebar',
  title: 'Dashboard',
  middleware: 'auth',
})

const api = createResumeApi()
const { session, user, isEditor, signOut } = useAuthState()
const { hasPermission } = usePermission()
const canEdit = computed(() => isEditor.value && hasPermission('Resume.Sections:edit'))
const canEditPrintPreset = computed(() => hasPermission(['Admin.Console:view', 'Resume.Display:edit']))

/**
 * 首页每次进入时读取本人最近更新的简历。总数使用服务端分页 total，
 * 查询键包含账号 ID，避免跨账号复用概要数据。状态和重试由页面统一处理。
 */
const { data, status, error, refresh } = await useLazyAsyncData(
  () => `admin:dashboard:resumes:${session.value?.userId}`,
  async () => {
    try {
      return await api.list({ page: 1, pageSize: 5, sort: 'updatedAt', order: 'desc' })
    } catch (problem) {
      // useAsyncData 会将异常包装成 NuxtError；将业务错误保留在可序列化的 data 中。
      const normalized = normalizeApiError(problem)
      throw createError({ statusCode: normalized.code || 503, data: normalized })
    }
  },
)

const pending = computed(() => status.value === 'pending' || status.value === 'idle')
const errorMessage = computed(() => (error.value ? resolveApiErrorMessage(normalizeApiError(error.value)) : ''))
const requiresLogin = computed(() => Boolean(error.value && normalizeApiError(error.value).code === 401))

async function retry() {
  if (requiresLogin.value) {
    signOut()
    await navigateTo('/login')
    return
  }
  await refresh()
}

/** 固定时区使服务端直出与客户端水合的展示一致。 */
function formatUpdatedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' })
}
</script>

<template>
  <div class="m-2 space-y-6 lg:m-4">
    <section class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-2xl font-semibold tracking-tight text-highlighted">你好，{{ user?.name }}</h2>
        <p class="mt-1 text-sm text-muted">管理你的简历、分享链接与打印预设。</p>
      </div>
      <UButton v-if="canEdit" to="/resume/new" icon="i-lucide-plus" label="新建简历" />
    </section>

    <section class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <h3 class="font-semibold text-highlighted">最近更新的简历</h3>
              <p class="mt-1 text-sm text-muted">
                <template v-if="status === 'success' && data"
                  >共 {{ data.total }} 份，显示最近 {{ data.items.length }} 份</template
                >
                <template v-else>本人简历概览</template>
              </p>
            </div>
            <UButton
              to="/resume"
              color="neutral"
              variant="outline"
              label="查看全部"
              trailing-icon="i-lucide-arrow-right"
            />
          </div>
        </template>

        <div v-if="pending" role="status" aria-label="正在加载简历" class="space-y-4">
          <div v-for="index in 3" :key="index" class="space-y-2">
            <USkeleton class="h-5 w-2/3" />
            <USkeleton class="h-3 w-1/3" />
          </div>
        </div>

        <div v-else-if="status === 'error'" class="space-y-3">
          <UAlert
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="简历加载失败"
            :description="errorMessage"
          />
          <UButton
            color="neutral"
            variant="outline"
            :label="requiresLogin ? '重新登录' : '重新加载'"
            icon="i-lucide-refresh-cw"
            @click="retry"
          />
        </div>

        <div v-else-if="!data?.items.length" class="flex flex-col items-center gap-3 py-10 text-center">
          <span class="grid size-12 place-items-center rounded-xl bg-elevated text-muted">
            <UIcon name="i-lucide-file-text" class="size-6" />
          </span>
          <p class="font-medium text-highlighted">还没有简历</p>
          <p v-if="canEdit" class="text-sm text-muted">创建一份简历，开始完善你的求职资料。</p>
          <UButton v-if="canEdit" to="/resume/new" icon="i-lucide-plus" label="创建第一份简历" />
        </div>

        <ul v-else class="divide-y divide-default">
          <li
            v-for="item in data.items"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"
          >
            <div class="flex min-w-0 flex-1 items-start gap-3">
              <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-elevated text-muted">
                <UIcon name="i-lucide-file-text" class="size-5" />
              </span>
              <div class="min-w-0">
                <NuxtLink
                  :to="`/resume/${item.id}`"
                  class="break-words font-medium text-highlighted hover:text-primary"
                  >{{ item.name }}</NuxtLink
                >
                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <UBadge :color="item.publishedAt ? 'success' : 'neutral'" variant="subtle" size="sm">{{
                    item.publishedAt ? '已发布' : '未发布'
                  }}</UBadge>
                  <UBadge v-if="item.isDefault" color="primary" variant="subtle" size="sm">默认展示</UBadge>
                  <span class="text-xs text-muted"
                    >rev {{ item.revision }} · 更新于 {{ formatUpdatedAt(item.updatedAt) }} (UTC)</span
                  >
                </div>
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <UButton
                :to="`/resume/${item.id}`"
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-lucide-eye"
                label="查看"
                :aria-label="`查看 ${item.name}`"
              />
              <UButton
                v-if="canEdit"
                :to="`/resume/${item.id}/edit`"
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-lucide-pencil"
                label="编辑"
                :aria-label="`编辑 ${item.name}`"
              />
            </div>
          </li>
        </ul>
      </UCard>

      <UCard class="self-start">
        <template #header>
          <h3 class="font-semibold text-highlighted">快捷入口</h3>
        </template>
        <nav aria-label="快捷入口" class="space-y-2">
          <UButton
            to="/shares"
            color="neutral"
            variant="ghost"
            icon="i-lucide-share-2"
            trailing-icon="i-lucide-chevron-right"
            block
            :ui="{ base: 'justify-start', trailingIcon: 'ml-auto' }"
            label="发布管理"
          />
          <UButton
            to="/settings/user"
            color="neutral"
            variant="ghost"
            icon="i-lucide-user-round"
            trailing-icon="i-lucide-chevron-right"
            block
            :ui="{ base: 'justify-start', trailingIcon: 'ml-auto' }"
            label="个人资料"
          />
          <UButton
            v-if="canEditPrintPreset"
            to="/settings/print-config"
            color="neutral"
            variant="ghost"
            icon="i-lucide-printer"
            trailing-icon="i-lucide-chevron-right"
            block
            :ui="{ base: 'justify-start', trailingIcon: 'ml-auto' }"
            label="PDF 与打印预设"
          />
        </nav>
      </UCard>
    </section>
  </div>
</template>
