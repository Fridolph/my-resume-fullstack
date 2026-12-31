<script setup lang="ts">
import { useQueryCache } from '@pinia/colada'
import { normalizeApiError, resolveApiErrorMessage, type ResumeSummary } from '@rs/common'
import { queryKeys } from '~/lib/query-keys'
import { createResumeApi } from '../apis/resume'

const props = defineProps<{
  item: Pick<ResumeSummary, 'id' | 'name' | 'publishedAt' | 'isDefault'>
  allowed: boolean
  compact?: boolean
  owner?: string
}>()
const toast = useToast()
const api = createResumeApi()
const cache = useQueryCache()
const pending = ref<'publish' | 'default' | null>(null)
const intent = ref<'publish' | 'withdraw' | null>(null)
const published = computed(() => Boolean(props.item.publishedAt))
function onOpenChange(open: boolean) {
  if (!open && !pending.value) intent.value = null
}

const publishLabel = computed(() => (published.value ? '下架' : '发布'))
const defaultLabel = computed(() => (props.item.isDefault ? '已设默认' : '设为默认'))
const canSetDefault = computed(() => props.allowed && published.value && !props.item.isDefault)
const defaultHint = computed(() => {
  if (!props.allowed) return '仅作者或超管可管理'
  if (!published.value) return '请先发布，再设为默认'
  return props.item.isDefault ? '已是所属账号的默认简历' : '设为所属账号的默认简历'
})

/** 弹窗记录明确意图。等待确认时即使列表刷新也不会把发布变成下架。 */
async function commit(action: 'publish' | 'default') {
  if (!props.allowed || pending.value) return
  if (action === 'default' && !canSetDefault.value) return
  const publish = intent.value === 'publish'
  if (action === 'publish' && (!intent.value || publish === published.value)) {
    intent.value = null
    return
  }
  pending.value = action
  try {
    if (action === 'default') await api.setDefault(props.item.id)
    else await api.setPublished(props.item.id, publish)
    intent.value = null
    toast.add({
      title: action === 'default' ? '已设为所属账号的默认简历' : publish ? '简历已发布' : '简历已下架',
      description: props.item.name,
      color: 'success',
    })
    // 发布、下架和默认互斥都可能改变其他页或另一种筛选条件下的结果。
    await cache.invalidateQueries({ key: queryKeys.resume.list() })
  } catch (problem) {
    const error = normalizeApiError(problem)
    toast.add({ title: '操作失败', description: resolveApiErrorMessage(error), color: 'error' })
    if (error.errorCode === 'Resume.Publish:required') await cache.invalidateQueries({ key: queryKeys.resume.list() })
  } finally {
    pending.value = null
  }
}
</script>

<template>
  <UTooltip :text="allowed ? publishLabel + '简历' : '仅作者或超管可管理'">
    <span class="inline-flex justify-center">
      <UButton
        :icon="published ? 'i-lucide-globe-lock' : 'i-lucide-globe'"
        size="xs"
        :class="compact ? 'disabled:opacity-50' : 'min-h-8 justify-center disabled:opacity-50'"
        :color="published ? 'neutral' : 'primary'"
        :variant="published ? 'ghost' : 'soft'"
        :label="compact ? undefined : publishLabel"
        :aria-label="publishLabel + '「' + item.name + '」'"
        :loading="pending === 'publish'"
        :disabled="!allowed || Boolean(pending)"
        @click.stop="intent = published ? 'withdraw' : 'publish'"
      />
    </span>
  </UTooltip>
  <UTooltip :text="defaultHint">
    <span
      class="inline-flex justify-center"
      :tabindex="!canSetDefault ? 0 : undefined"
      :aria-label="!canSetDefault ? defaultHint : undefined"
    >
      <UButton
        icon="i-lucide-star"
        size="xs"
        :class="compact ? 'disabled:opacity-50' : 'min-h-8 justify-center disabled:opacity-50'"
        :color="item.isDefault ? 'primary' : 'neutral'"
        :variant="item.isDefault ? 'soft' : 'ghost'"
        :label="compact ? undefined : defaultLabel"
        :aria-label="defaultLabel + '「' + item.name + '」'"
        :disabled="!canSetDefault || Boolean(pending)"
        :loading="pending === 'default'"
        @click.stop="commit('default')"
      />
    </span>
  </UTooltip>

  <UModal
    v-if="intent"
    :open="true"
    :dismissible="!pending"
    :title="intent === 'publish' ? '发布这份简历？' : '下架这份简历？'"
    @update:open="onOpenChange"
  >
    <template #body>
      <p class="wrap-anywhere text-sm font-medium text-highlighted">{{ owner ? owner + ' · ' : '' }}{{ item.name }}</p>
      <p class="mt-2 text-sm leading-6 text-muted">
        {{
          intent === 'publish'
            ? '发布后，任何人都可通过公开地址查看最新保存的内容。请先检查个人信息。发布后可单独设为默认。'
            : '下架后，公开地址将无法访问，默认展示会取消。已有分享链接将永久失效，重新发布也不会恢复。'
        }}
      </p>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="取消" color="neutral" variant="ghost" :disabled="Boolean(pending)" @click="intent = null" />
        <UButton
          :label="intent === 'publish' ? '确认发布' : '确认下架'"
          :color="intent === 'publish' ? 'primary' : 'error'"
          :loading="Boolean(pending)"
          @click="commit('publish')"
        />
      </div>
    </template>
  </UModal>
</template>
