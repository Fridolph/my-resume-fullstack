<script setup lang="ts">
import { normalizeApiError, resolveApiErrorMessage } from '@rs/common'
import { useResumeCatalog } from '../composables/useResumeCatalog'
import { RESUME_PAGE_SIZE_OPTIONS } from '../composables/useResumeList'
import { formatResumeTime } from '../utils/resume-time'
import ResumeEntryActions from './ResumeEntryActions.vue'
import ResumePublicationActions from './ResumePublicationActions.vue'

const props = defineProps<{ mode: 'managed' | 'published' }>()
const managed = props.mode === 'managed'
const { access } = useAuthState()
const {
  public: { webOrigin },
} = useRuntimeConfig()
const { data, status, error, refetch, page, pageSize, q, published, search, clear } = useResumeCatalog(props.mode)
const filters = [
  { label: '全部状态', value: 'all' },
  { label: '已发布', value: 'published' },
  { label: '未发布', value: 'draft' },
]
const filtering = computed(() => Boolean(q.value.trim()) || published.value !== 'all')
const title = managed ? '全站简历' : '已发布简历'
const prompt = managed ? '搜索简历名、登录名或昵称' : '搜索已发布简历名称'
</script>

<template>
  <section class="min-w-0 space-y-4" :aria-label="title">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="max-w-2xl text-sm leading-6 text-muted">
        {{
          managed
            ? '查看所有账号的简历及草稿。编辑与发布保留原作者，设为默认只影响所属账号。'
            : access.manageAll
              ? '这里展示全站已发布简历。下架会永久撤销对应的分享链接。'
              : '这里展示全站已发布简历。你可以管理自己的简历，其他账号的简历仅供公开查看。'
        }}
      </p>
      <UButton v-if="!managed" to="/resume" icon="i-lucide-files" color="neutral" variant="outline" label="我的简历" />
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="q"
        class="w-full sm:w-72"
        :placeholder="prompt"
        :aria-label="prompt"
        icon="i-lucide-search"
        maxlength="80"
        @keydown.enter.prevent="search"
      />
      <USelect v-if="managed" v-model="published" class="w-32" :items="filters" aria-label="发布状态" />
      <UButton
        v-if="filtering"
        color="neutral"
        variant="ghost"
        icon="i-lucide-list-x"
        label="清除条件"
        @click="clear"
      />
      <UButton color="neutral" variant="soft" icon="i-lucide-refresh-cw" label="刷新" @click="refetch()" />
    </div>

    <div v-if="status === 'pending'" class="space-y-3" role="status" aria-label="正在读取简历">
      <USkeleton v-for="i in 3" :key="i" class="h-20 w-full" />
    </div>
    <UAlert
      v-else-if="error"
      color="error"
      icon="i-lucide-circle-alert"
      title="简历加载失败"
      :description="resolveApiErrorMessage(normalizeApiError(error))"
      :actions="[{ label: '重新加载', onClick: () => refetch() }]"
    />
    <div v-else-if="!data?.items.length" class="rounded-xl border border-dashed border-default py-14 text-center">
      <UIcon name="i-lucide-files" class="size-7 text-muted" />
      <p class="mt-2 text-sm text-muted">
        {{ filtering ? '没有符合条件的简历' : managed ? '暂无简历' : '暂无已发布简历' }}
      </p>
      <UButton v-if="filtering" class="mt-3" color="neutral" variant="outline" label="清除条件" @click="clear" />
    </div>
    <ul v-else class="divide-y divide-default rounded-xl border border-default bg-default">
      <li
        v-for="item in data.items"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 p-4 sm:px-5"
      >
        <div class="min-w-0 grow basis-64 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <NuxtLink
              v-if="'ownerName' in item"
              :to="'/resume/' + item.id + '?from=managed'"
              class="wrap-anywhere font-semibold text-highlighted hover:text-primary"
              >{{ item.name }}</NuxtLink
            >
            <span v-else class="wrap-anywhere font-semibold text-highlighted">{{ item.name }}</span>
            <UBadge v-if="managed" size="sm" :color="item.publishedAt ? 'success' : 'neutral'" variant="subtle">
              {{ item.publishedAt ? '已发布' : '未发布' }}
            </UBadge>
            <UBadge v-else-if="'ownedByMe' in item && item.ownedByMe" color="primary" size="sm" variant="subtle"
              >我的</UBadge
            >
            <UBadge v-if="item.isDefault" size="sm" color="neutral" variant="subtle" icon="i-lucide-star"
              >作者默认</UBadge
            >
          </div>
          <div v-if="'ownerName' in item" class="flex flex-wrap items-center gap-1.5 text-sm">
            <UIcon name="i-lucide-user-round" class="size-4 text-muted" />
            <span class="wrap-anywhere">{{ item.ownerName }}</span>
            <UBadge v-for="role in item.ownerRoles" :key="role" size="sm" color="primary" variant="subtle">{{
              role
            }}</UBadge>
          </div>
          <p class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            <span>#{{ item.id }} · {{ item.locale }}</span>
            <span v-if="!managed && item.publishedAt">发布于 {{ formatResumeTime(item.publishedAt) }}</span>
            <span>更新于 {{ formatResumeTime(item.updatedAt) }}</span>
          </p>
        </div>
        <ResumeEntryActions v-if="'ownerName' in item" :item="item" />
        <div v-else class="flex flex-wrap items-center gap-1">
          <UButton
            :to="webOrigin + '/resume/' + item.id"
            external
            target="_blank"
            rel="noopener noreferrer"
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-external-link"
            class="min-h-8"
            label="查看公开页"
          />
          <UButton
            v-if="access.manageAll || (access.edit && item.ownedByMe)"
            :to="'/resume/' + item.id + '/edit?from=published'"
            size="xs"
            class="min-h-8"
            color="neutral"
            variant="ghost"
            icon="i-lucide-pencil"
            label="编辑"
            :aria-label="'编辑「' + item.name + '」'"
          />
          <ResumePublicationActions :item="item" :allowed="access.manageAll || (access.edit && item.ownedByMe)" />
        </div>
      </li>
    </ul>

    <footer v-if="data && !error" class="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <div class="flex items-center gap-2">
        <span>共 {{ data.total }} 份</span>
        <USelect v-model="pageSize" :items="RESUME_PAGE_SIZE_OPTIONS" size="sm" class="w-20" aria-label="每页条数" />
        <span>条 / 页</span>
      </div>
      <UPagination v-model:page="page" :items-per-page="pageSize" :total="data.total" :ui="{ list: 'flex-wrap' }" />
    </footer>
  </section>
</template>
