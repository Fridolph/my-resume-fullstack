<script setup lang="ts">
import { normalizeApiError, resolveApiErrorMessage } from '@rs/common'
import { createResumeApi } from '#layers/resume/app/apis/resume'
import ResumeOverviewStats from '#layers/resume/app/components/ResumeOverviewStats.vue'
import ResumeCareerSummary from '#layers/resume/app/components/ResumeCareerSummary.vue'
import { formatResumeTime } from '#layers/resume/app/utils/resume-time'

definePageMeta({
  layout: 'has-sidebar',
  title: '工作台',
  middleware: 'auth',
})

const api = createResumeApi()
const { session, user, access, signOut } = useAuthState()
const { hasPermission } = usePermission()
const site = computed(() => access.value.manageAll)

const { data, status, error, refresh } = await useLazyAsyncData(
  () => `admin:overview:${session.value?.userId}:${site.value ? 'site' : 'mine'}`,
  async () => {
    try {
      return await api.overview()
    } catch (problem) {
      const normalized = normalizeApiError(problem)
      throw createError({ statusCode: normalized.code || 503, data: normalized })
    }
  },
)

const latest = computed(() => data.value?.recent[0])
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

function resumePath(id: number, edit = false) {
  return '/resume/' + id + (edit ? '/edit' : '') + (site.value ? '?from=managed' : '')
}
</script>

<template>
  <div class="min-w-0 space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <h2 class="wrap-anywhere text-2xl font-semibold tracking-tight text-highlighted">你好，{{ user?.name }}</h2>
        <p class="flex flex-wrap items-center gap-2 text-sm text-muted">
          {{ site ? '全站简历概览' : '我的简历概览' }}
          <UBadge v-if="!access.edit" size="sm" color="neutral" variant="subtle">只读体验</UBadge>
        </p>
      </div>
      <UButton
        :to="access.edit ? '/resume/new' : undefined"
        :disabled="!access.edit"
        icon="i-lucide-plus"
        label="新建简历"
      />
    </header>

    <div v-if="pending" role="status" aria-label="正在加载工作台" class="grid gap-4 md:grid-cols-2">
      <USkeleton v-for="index in 4" :key="index" class="h-44 w-full rounded-xl" />
    </div>
    <div v-else-if="error" class="space-y-3">
      <UAlert
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="工作台加载失败"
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

    <template v-else-if="data">
      <ResumeOverviewStats :overview="data" :browse-published="access.browsePublished" />
      <div class="grid min-w-0 gap-4" :class="latest ? 'xl:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)]' : ''">
        <UCard class="min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="flex items-center gap-2 font-semibold text-highlighted">
              <UIcon name="i-lucide-clock-3" class="size-5 text-primary" />最近更新
            </h3>
            <UButton
              v-if="data.total > data.recent.length"
              :to="site ? '/manage-resumes' : '/resume'"
              color="neutral"
              variant="link"
              size="sm"
              trailing-icon="i-lucide-arrow-right"
              :label="'查看全部 ' + data.total + ' 份'"
            />
          </div>
          <div v-if="!latest" class="flex flex-col items-center gap-2 py-10 text-center">
            <UIcon name="i-lucide-file-text" class="mb-2 size-8 text-muted" />
            <p class="font-medium text-highlighted">还没有简历</p>
            <p class="text-sm text-muted">
              {{
                access.edit
                  ? '创建第一份简历，记录你的求职意向和工作经历。'
                  : '当前账号暂无简历，可前往个人资料查看账号信息。'
              }}
            </p>
            <UButton
              v-if="!access.edit"
              to="/settings/user"
              class="mt-2"
              color="neutral"
              variant="outline"
              label="查看个人资料"
            />
          </div>
          <ul v-else class="mt-2 divide-y divide-default">
            <li v-for="item in data.recent" :key="item.id" class="flex min-w-0 items-center gap-2 py-3.5 last:pb-0">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <NuxtLink
                    :to="resumePath(item.id)"
                    class="wrap-anywhere font-medium text-highlighted hover:text-primary"
                    >{{ item.name }}</NuxtLink
                  >
                  <UBadge :color="item.publishedAt ? 'success' : 'neutral'" variant="subtle" size="sm">
                    {{ item.publishedAt ? '已发布' : '未发布' }}
                  </UBadge>
                  <UBadge v-if="item.isDefault" color="primary" variant="subtle" size="sm" icon="i-lucide-star"
                    >作者默认</UBadge
                  >
                </div>
                <p class="mt-1 text-xs text-muted">
                  #{{ item.id }} · 版本 {{ item.revision }} ·
                  <time :datetime="item.updatedAt">{{ formatResumeTime(item.updatedAt) }}</time>
                </p>
              </div>
              <UTooltip text="编辑简历">
                <UButton
                  :to="access.edit ? resumePath(item.id, true) : undefined"
                  :disabled="!access.edit"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-pencil"
                  :aria-label="'编辑「' + item.name + '」'"
                />
              </UTooltip>
            </li>
          </ul>
        </UCard>
        <ResumeCareerSummary
          v-if="latest && session"
          :actor-id="session.userId"
          :latest="latest"
          :career="data.career"
          :detail-path="resumePath(latest.id)"
        />
      </div>

      <section v-if="hasPermission('AiTalk.Chat:create')" aria-label="规划中的功能" class="grid gap-4 md:grid-cols-2">
        <div
          v-for="entry in [
            { icon: 'i-lucide-library', title: 'RAG 知识库' },
            { icon: 'i-lucide-sparkles', title: 'AI 简历助手' },
          ]"
          :key="entry.title"
          class="flex items-center gap-2.5 rounded-xl border border-dashed border-default px-5 py-4 text-sm text-muted"
        >
          <UIcon :name="entry.icon" class="size-5" />
          {{ entry.title }}
          <UBadge class="ml-auto" size="sm" color="neutral" variant="subtle">暂未开放</UBadge>
        </div>
      </section>
    </template>
  </div>
</template>
