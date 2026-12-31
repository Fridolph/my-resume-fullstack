<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { AuditAction } from '@rs/common'
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_OPTIONS,
  AUDIT_RESOURCE_LABELS,
  summarizeAudit,
} from '../../config/audit-labels'
import { toRangeBounds, useAuditLog } from '../../composables/useAuditLog'
import type { AuditLogRow } from '../../apis/audit'
import MyDataTable from '#layers/ui/app/components/MyDataTable.vue'

/**
 * 审计日志（`/audit`）—— **仅超级管理员**。
 *
 * ## 授权分三层，这里只是第一层
 *
 * | 层 | 做什么 | 失败表现 |
 * | --- | --- | --- |
 * | 本页声明 | `roles` + `permissions` → `middleware/permission.ts` | 403 错误页（`app/error.vue`） |
 * | 接口 | 后端 `assertAuditViewer`（角色 + `Audit.Log:view` 缺一不可） | 403 → 同样落到错误页 |
 * | 数据 | —— | —— |
 *
 * 前端这层只挡"直接敲 URL"，**不替代后端**。两层都挡是刻意的：
 * 前端的权限数据来自登录那一刻的会话，可能已经过期；真正作数的是接口。
 *
 * 导航只对具备审计权限的超管可见，直达地址和接口分别核验身份。
 */
definePageMeta({
  title: '审计日志',
  /**
   * ⚠️ 必须显式声明：admin 没有 `default` 布局，不写这个页面会落在 Nuxt 内置的空布局里
   * —— 没有侧栏、没有 sticky 页头，看起来像"跑到了另一个站点"。
   */
  layout: 'has-sidebar',
  middleware: ['auth', 'permission'],
  roles: ['super_admin'],
  permissions: ['Audit.Log:view'],
})

const { filters, page, pageSize, items, total, pending, error, refresh, applyFilters, setPage, clearAll } =
  useAuditLog()

/** 表格列：时间 / 操作者 / 行为 / 资源 / 摘要 / 请求 */
const columns: TableColumn<AuditLogRow>[] = [
  { accessorKey: 'occurredAt', header: '时间' },
  { accessorKey: 'actorId', header: '操作者' },
  { accessorKey: 'action', header: '行为' },
  { accessorKey: 'resourceId', header: '资源' },
  { accessorKey: 'metadata', header: '摘要' },
  { accessorKey: 'requestId', header: '请求' },
]

/**
 * 显式格式化，不用 `toLocaleString()` 的默认选项：
 * SSR（Node）与浏览器默认值可能不同，会造成 hydration 警告（本仓已踩过）。
 */
function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function actorName(row: AuditLogRow): string {
  return row.actorSnapshot?.nickname?.trim() || row.actorId.slice(0, 8)
}

/** 有任意筛选条件时给"清除"入口 —— 否则用户会以为"系统只有这几条" */
const hasFilters = computed(() =>
  Boolean(
    filters.value.action ||
    filters.value.actorId ||
    filters.value.resourceType ||
    filters.value.resourceId ||
    filters.value.from ||
    filters.value.to,
  ),
)

const actionOptions = [{ label: '全部行为', value: 'all' }, ...AUDIT_ACTION_OPTIONS]
const actionModel = computed({
  get: () => filters.value.action ?? 'all',
  set: (value: string) => void applyFilters({ action: value === 'all' ? undefined : (value as AuditAction) }),
})

// URL 保留 ISO 时间点，日历输入则按浏览器时区显示对应日期。
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})

function toLocalDateInput(value?: string): string {
  if (!mounted.value || !value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const startDate = computed(() => toLocalDateInput(filters.value.from))
const endDate = computed(() => toLocalDateInput(filters.value.to))

function onDateChange(bound: 'from' | 'to', event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.validity.valid) {
    input.value = bound === 'from' ? startDate.value : endDate.value
    return
  }

  const bounds = toRangeBounds(bound === 'from' ? { start: input.value } : { end: input.value })
  void applyFilters({ [bound]: bounds[bound] })
}

/** 下钻：点操作者 → 只看这个人干过什么（比"先想好查谁"更贴合排查动作） */
function drillActor(row: AuditLogRow) {
  return applyFilters({ actorId: row.actorId })
}

function drillResource(row: AuditLogRow) {
  return applyFilters({ resourceType: row.resourceType, resourceId: row.resourceId })
}

/** 复制请求 id：与访问日志对齐时要用 */
async function copyRequestId(requestId: string | null) {
  if (!requestId || !import.meta.client) return
  await navigator.clipboard?.writeText(requestId)
}
</script>

<template>
  <div class="content-pad space-y-6">
    <p class="max-w-2xl text-sm leading-6 text-muted">
      关键操作的只增日志：谁在什么时候、对什么、做了什么。记录里不含邮箱等隐私字段，
      操作者与资源以写入时刻的快照保存，账号被清理后仍可查看。
    </p>

    <UCard :ui="{ body: 'p-4 sm:p-4' }">
      <div role="search" aria-label="审计日志筛选" class="flex flex-wrap items-end gap-4">
        <UFormField label="行为" class="w-full min-w-0 sm:w-52 sm:shrink-0">
          <USelect
            v-model="actionModel"
            :items="actionOptions"
            value-key="value"
            class="w-full"
            :ui="{ itemLabel: 'whitespace-normal wrap-anywhere' }"
          />
        </UFormField>

        <fieldset class="w-full min-w-0 sm:w-auto">
          <legend class="mb-1.5 text-sm font-medium">时间范围</legend>
          <div class="grid grid-cols-2 gap-2">
            <UInput
              :model-value="startDate"
              :max="endDate || undefined"
              type="date"
              aria-label="开始日期"
              class="w-full min-w-0 sm:w-40"
              @change="onDateChange('from', $event)"
            />
            <UInput
              :model-value="endDate"
              :min="startDate || undefined"
              type="date"
              aria-label="结束日期"
              class="w-full min-w-0 sm:w-40"
              @change="onDateChange('to', $event)"
            />
          </div>
        </fieldset>

        <div class="flex flex-wrap gap-2 sm:ms-auto">
          <UButton
            v-if="hasFilters"
            icon="i-lucide-filter-x"
            color="neutral"
            variant="outline"
            label="清除筛选"
            @click="clearAll()"
          />
          <UButton icon="i-lucide-refresh-cw" color="neutral" variant="outline" label="刷新" @click="refresh()" />
        </div>
      </div>

      <div v-if="filters.actorId || filters.resourceId" class="mt-3 flex flex-wrap gap-2">
        <div v-if="filters.actorId" class="flex items-center gap-2">
          <UBadge color="primary" variant="subtle">仅看操作者 {{ filters.actorId.slice(0, 8) }}</UBadge>
          <UButton
            icon="i-lucide-x"
            size="xs"
            color="neutral"
            variant="ghost"
            aria-label="取消操作者筛选"
            @click="applyFilters({ actorId: undefined })"
          />
        </div>

        <div v-if="filters.resourceId" class="flex items-center gap-2">
          <UBadge color="primary" variant="subtle">
            仅看 {{ AUDIT_RESOURCE_LABELS[filters.resourceType ?? 'resume'] }} #{{ filters.resourceId }}
          </UBadge>
          <UButton
            icon="i-lucide-x"
            size="xs"
            color="neutral"
            variant="ghost"
            aria-label="取消资源筛选"
            @click="applyFilters({ resourceType: undefined, resourceId: undefined })"
          />
        </div>
      </div>
    </UCard>

    <!-- 5xx 留在页面内给重试：这是"服务坏了"，不是"你没权限"（403 已在 composable 里转错误页） -->
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="审计记录加载失败"
      description="请稍后重试；若持续失败，查看后端日志。"
    />

    <UCard v-else :ui="{ body: 'p-0 sm:p-0' }">
      <!--
        与简历列表共用 `MyDataTable`（`packages/ui`）：表格 + 服务端分页 + "共 N 条"。
        两页之前各写一套表格与页脚，分页行为已经开始分叉（一个在卡外、一个在卡内）。
      -->
      <MyDataTable
        :data="items"
        :columns="columns"
        :total="total"
        :page="page"
        :page-size="pageSize"
        :loading="pending"
        empty-text="没有符合条件的审计记录"
        @update:page="setPage"
      >
        <template #occurredAt-cell="{ row }">
          <span class="whitespace-nowrap text-sm">{{ formatTime(row.original.occurredAt) }}</span>
        </template>

        <template #actorId-cell="{ row }">
          <button
            type="button"
            class="flex flex-col items-start gap-1 rounded text-left hover:underline"
            :title="`只看 ${row.original.actorId} 的记录`"
            @click="drillActor(row.original)"
          >
            <span class="text-sm font-medium text-highlighted">{{ actorName(row.original) }}</span>
            <span class="font-mono text-xs text-dimmed">{{ row.original.actorRoleKeys.join(', ') || '—' }}</span>
          </button>
        </template>

        <template #action-cell="{ row }">
          <span class="text-sm">{{ AUDIT_ACTION_LABELS[row.original.action] }}</span>
          <span class="ml-2 font-mono text-xs text-dimmed">{{ row.original.action }}</span>
        </template>

        <template #resourceId-cell="{ row }">
          <button type="button" class="rounded text-left hover:underline" @click="drillResource(row.original)">
            <span class="text-sm">{{ AUDIT_RESOURCE_LABELS[row.original.resourceType] }}</span>
            <span class="ml-1 font-mono text-xs text-muted">#{{ row.original.resourceId }}</span>
          </button>
        </template>

        <template #metadata-cell="{ row }">
          <span class="text-sm text-muted">{{ summarizeAudit(row.original) }}</span>
        </template>

        <template #requestId-cell="{ row }">
          <button
            v-if="row.original.requestId"
            type="button"
            class="rounded font-mono text-xs text-muted hover:underline"
            title="复制请求 id"
            @click="copyRequestId(row.original.requestId)"
          >
            {{ row.original.requestId.slice(0, 8) }}
          </button>
          <span v-else class="text-xs text-dimmed">—</span>
        </template>
      </MyDataTable>
    </UCard>
  </div>
</template>
