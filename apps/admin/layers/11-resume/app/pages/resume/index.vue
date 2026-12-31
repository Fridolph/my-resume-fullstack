<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ResumeSummary } from '@rs/common'
import MyDataTable from '#layers/ui/app/components/MyDataTable.vue'
import { formatResumeTime as formatUpdatedAt } from '../../utils/resume-time'
import ResumeEntryActions from '../../components/ResumeEntryActions.vue'

/** 本人简历的两种视图共用操作组件。跨账号管理仅由全站清单提供。 */
definePageMeta({
  layout: 'has-sidebar',
  title: '我的简历',
  middleware: 'auth',
})

const { access } = useAuthState()
const {
  summaries,
  total,
  page,
  pageSize,
  status,
  error,
  refresh,
  q,
  published,
  sort,
  order,
  hasQuery,
  clearQuery,
  applySearchNow,
} = useResumeList()

type ResumeViewMode = 'card' | 'list'

/** 视图偏好记在本地：切一次就记住，下次进来保持（与 GS 的项目列表同一套做法） */
const VIEW_STORAGE_KEY = 'admin.resume-view'
const viewMode = ref<ResumeViewMode>('card')

onMounted(() => {
  const saved = localStorage.getItem(VIEW_STORAGE_KEY)
  if (saved === 'card' || saved === 'list') {
    viewMode.value = saved
  }
})

function setViewMode(mode: ResumeViewMode) {
  viewMode.value = mode
  localStorage.setItem(VIEW_STORAGE_KEY, mode)
}

const viewOptions = [
  { value: 'card' as const, icon: 'i-lucide-layout-grid', label: '卡片' },
  { value: 'list' as const, icon: 'i-lucide-table', label: '列表' },
]

// `meta.sortable` 是**给 `MyDataTable` 的唯一信号**：组件不认识业务字段，
// 只按这个开关决定哪些表头可点（见 packages/ui 的 MyDataTable 说明）。
// ⚠️ `meta.sortable` 是给 `MyDataTable` 的信号，但 TanStack 的 `ColumnMeta` 是**空接口**，
// 直接写字面量会触发 excess property 检查。这里用一次断言把"扩展列元数据"显式化，
// 而不是把整列类型降级 —— `#name-cell` 等插槽仍按 `ResumeSummary` 推导。
const columns = [
  { accessorKey: 'name', header: '简历名', meta: { sortable: true } },
  { accessorKey: 'locale', header: '语言' },
  { accessorKey: 'revision', header: '版本' },
  { accessorKey: 'updatedAt', header: '最近改动', meta: { sortable: true } },
  { id: 'actions', header: '操作' },
] as unknown as TableColumn<ResumeSummary>[]

/**
 * 排序回调。
 *
 * `MyDataTable` 在 `packages/ui`，它不可能知道本页的排序白名单，所以回传的是 `string`。
 * 收敛放在页面（知道白名单的一侧），组件保持通用。
 */
function onSortChange(key: string): void {
  if (key === 'updatedAt' || key === 'createdAt' || key === 'name') {
    sort.value = key
  }
}

/** 发布态筛选与排序的可选值（组件持有 UI，状态在 composable 里） */
const PUBLISHED_OPTIONS: Array<{ label: string; value: 'all' | 'published' | 'draft' }> = [
  { label: '全部状态', value: 'all' },
  { label: '已发布', value: 'published' },
  { label: '未发布', value: 'draft' },
]
const SORT_OPTIONS: Array<{ label: string; value: 'updatedAt' | 'createdAt' | 'name' }> = [
  { label: '最近更新', value: 'updatedAt' },
  { label: '最近创建', value: 'createdAt' },
  { label: '按名称', value: 'name' },
]

const isLoading = computed(() => status.value === 'pending')
const hasError = computed(() => status.value === 'error')
const isEmpty = computed(() => status.value === 'success' && summaries.value.length === 0)

function openDetail(id: number) {
  return navigateTo(`/resume/${id}`)
}
</script>

<template>
  <div class="min-w-0 space-y-6 px-4 py-5 sm:px-6 sm:py-6">
    <header class="flex flex-wrap items-center justify-between gap-4">
      <!-- 页面标题由布局的页头按 `route.meta.title` 渲染，这里不再重复写一遍，直接给说明与操作 -->
      <p class="max-w-2xl text-sm leading-6 text-muted">
        {{
          access.edit
            ? '发布后才能设为本账号的默认简历。公开地址和分享链接可在发布管理中查看。'
            : '当前账号为只读体验，可查看本人简历。'
        }}
      </p>

      <div class="flex items-center gap-2">
        <div class="flex items-center gap-0.5 rounded-lg border border-default p-0.5">
          <UButton
            v-for="option in viewOptions"
            :key="option.value"
            :icon="option.icon"
            size="xs"
            :color="viewMode === option.value ? 'primary' : 'neutral'"
            :variant="viewMode === option.value ? 'soft' : 'ghost'"
            :aria-label="`${option.label}视图`"
            :aria-pressed="viewMode === option.value"
            @click="setViewMode(option.value)"
          />
        </div>

        <UButton
          :to="access.edit ? '/resume/new' : undefined"
          :disabled="!access.edit"
          icon="i-lucide-plus"
          label="新建简历"
        />
      </div>
    </header>

    <!-- 加载中 -->
    <!--
        搜索 / 筛选 / 排序：**与视图无关**，所以放在 card/table 分支**之上**。
        （曾经放在 `MyDataTable` 的 `#toolbar` 插槽里 → 切到卡片后搜索就消失了。）
      -->
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="q"
        icon="i-lucide-search"
        maxlength="80"
        aria-label="搜索简历名称"
        placeholder="搜索简历名称（回车立即搜索）"
        class="w-full sm:w-56"
        @keydown.enter.prevent="applySearchNow"
      />
      <USelect
        v-model="published"
        :items="PUBLISHED_OPTIONS"
        value-key="value"
        label-key="label"
        class="w-32"
        aria-label="发布状态"
      />
      <USelect
        v-model="sort"
        :items="SORT_OPTIONS"
        value-key="value"
        label-key="label"
        class="w-36"
        aria-label="排序方式"
      />
      <UButton
        v-if="hasQuery"
        color="neutral"
        variant="ghost"
        icon="i-lucide-list-x"
        label="清除条件"
        @click="clearQuery"
      />
    </div>

    <div v-if="isLoading" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <UCard v-for="index in 3" :key="index" :ui="{ body: 'p-5 sm:p-5' }">
        <USkeleton class="h-4 w-2/3" />
        <USkeleton class="mt-3 h-3 w-1/2" />
      </UCard>
    </div>

    <!-- 失败：请求层已按策略提示过，这里给就地重试的入口 -->
    <UAlert
      v-else-if="hasError"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="简历列表加载失败"
      :description="error?.message ?? '请稍后重试'"
      :actions="[{ label: '重试', onClick: () => refresh() }]"
    />

    <!-- 空态 -->
    <UCard v-else-if="isEmpty" :ui="{ body: 'p-10 sm:p-10' }">
      <div class="flex flex-col items-center gap-3 text-center">
        <span class="grid size-12 place-items-center rounded-2xl bg-elevated text-muted">
          <UIcon name="i-lucide-file-plus-2" class="size-6" />
        </span>
        <p class="text-sm font-medium text-highlighted">{{ hasQuery ? '没有符合条件的简历' : '还没有简历' }}</p>
        <p class="max-w-md text-sm text-muted">
          {{
            hasQuery
              ? '请更换关键词或清除筛选条件。'
              : access.edit
                ? '新建时填写姓名即可保存，其他内容可以稍后补充。'
                : '当前账号暂无可查看的简历。'
          }}
        </p>
        <UButton
          v-if="!hasQuery"
          class="mt-1"
          :to="access.edit ? '/resume/new' : undefined"
          :disabled="!access.edit"
          icon="i-lucide-plus"
          label="新建简历"
        />
      </div>
    </UCard>

    <!-- 卡片视图 -->
    <div v-else-if="viewMode === 'card'" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <UCard
        v-for="item in summaries"
        :key="item.id"
        class="cursor-pointer transition-colors hover:border-primary/40"
        :ui="{ body: 'p-5 sm:p-5' }"
        @click="openDetail(item.id)"
      >
        <div class="flex items-start justify-between gap-3">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <UIcon name="i-lucide-file-text" class="size-5" />
          </span>
          <div class="flex flex-wrap items-center gap-1">
            <UBadge
              :color="item.publishedAt ? 'success' : 'neutral'"
              variant="subtle"
              :label="item.publishedAt ? '已发布' : '未发布'"
            />
            <UBadge color="neutral" variant="subtle" :label="`rev ${item.revision}`" />
          </div>
        </div>

        <div class="mt-4 flex items-center gap-1.5">
          <UIcon
            v-if="item.isDefault"
            name="i-lucide-star"
            class="size-4 shrink-0 text-primary"
            aria-label="默认展示"
          />
          <NuxtLink :to="`/resume/${item.id}`" class="truncate font-medium text-highlighted hover:text-primary">
            {{ item.name }}
          </NuxtLink>
        </div>
        <p class="mt-1 text-xs text-muted">{{ item.locale }} · 更新于 {{ formatUpdatedAt(item.updatedAt) }}</p>

        <ResumeEntryActions :item="item" class="mt-4 border-t border-default pt-3" />
      </UCard>
    </div>

    <!-- 列表视图（UTable：字段与交互都会继续长，表格比手写行更好扩展） -->
    <UCard v-else :ui="{ body: 'p-0 sm:p-0' }">
      <!--
        列表视图走公共组件 `MyDataTable`（`packages/ui`）：表格 + 服务端分页 + "共 N 条"。
        它与审计页是同一份实现 —— 之前这两处各写一套，外观与分页行为已经开始分叉。
      -->
      <MyDataTable
        :data="summaries"
        :columns="columns"
        :total="total"
        :page="page"
        :page-size="pageSize"
        show-page-size
        :sort="sort"
        :order="order"
        empty-text="还没有简历"
        unit="份简历"
        @update:page="page = $event"
        @update:page-size="pageSize = $event"
        @update:sort="onSortChange"
        @update:order="order = $event"
      >
        <template #name-cell="{ row }">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-file-text" class="size-4 shrink-0 text-muted" />
            <NuxtLink
              :to="`/resume/${row.original.id}`"
              class="truncate font-medium text-highlighted hover:text-primary"
            >
              {{ row.original.name }}
            </NuxtLink>
            <UBadge
              size="sm"
              :color="row.original.publishedAt ? 'success' : 'neutral'"
              variant="subtle"
              :label="row.original.publishedAt ? '已发布' : '未发布'"
            />
          </div>
        </template>

        <template #locale-cell="{ row }">
          <UBadge color="neutral" variant="subtle" :label="row.original.locale" />
        </template>

        <template #revision-cell="{ row }">
          <span class="text-muted">rev {{ row.original.revision }}</span>
        </template>

        <template #updatedAt-cell="{ row }">
          <span class="text-muted">{{ formatUpdatedAt(row.original.updatedAt) }}</span>
        </template>

        <template #actions-cell="{ row }">
          <ResumeEntryActions :key="row.original.id" :item="row.original" compact />
        </template>
      </MyDataTable>
    </UCard>

    <!--
      卡片视图的页脚：表格视图由 `MyDataTable` 自带一个，卡片视图原先**完全没有** ——
      切到卡片后既看不到总数、也翻不了页。
      位置在整条 `v-if / v-else` 链之后（不能插在链中间：`v-else` 必须紧邻 `v-if`）。
    -->
    <div
      v-if="viewMode === 'card'"
      class="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-default pt-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <p class="text-sm text-muted">共 {{ total }} 份简历</p>
        <USelect v-model="pageSize" :items="RESUME_PAGE_SIZE_OPTIONS" size="sm" class="w-20" aria-label="每页条数" />
        <span class="text-sm text-muted">条/页</span>
      </div>
      <UPagination v-model:page="page" :items-per-page="pageSize" :total="total" :ui="{ list: 'flex-wrap' }" />
    </div>
  </div>
</template>
