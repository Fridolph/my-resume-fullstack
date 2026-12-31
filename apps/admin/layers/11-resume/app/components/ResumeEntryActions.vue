<script setup lang="ts">
import { useQueryCache } from '@pinia/colada'
import { normalizeApiError, resolveApiErrorMessage, type ManagedResume, type ResumeSummary } from '@rs/common'
import { queryKeys } from '~/lib/query-keys'
import { createResumeApi } from '../apis/resume'
import ResumePublicationActions from './ResumePublicationActions.vue'
import ResumeIndexingSettings from './ResumeIndexingSettings.vue'

const props = defineProps<{ item: ResumeSummary | ManagedResume; compact?: boolean }>()
const { access, signOut } = useAuthState()
const api = createResumeApi()
const toast = useToast()
const cache = useQueryCache()
const owner = computed(() => ('ownerName' in props.item ? props.item.ownerName : undefined))
const canEdit = computed(() => (owner.value !== undefined ? access.value.manageAll : access.value.edit))
const suffix = computed(() => (owner.value !== undefined ? '?from=managed' : ''))
const deleteOpen = ref(false)

function invalidateLists() {
  return cache.invalidateQueries({ key: queryKeys.resume.list() })
}

/** 删除是永久操作。弹窗始终指向对应行，跨账号时明确显示目标账号，不接受输入指定归属。 */
async function confirmDelete() {
  if (!canEdit.value || !deleteOpen.value) return
  const { id, name } = props.item
  try {
    await api.remove(id)
    await invalidateLists()
    toast.add({ title: '已删除', description: '「' + name + '」及其内容已删除。', color: 'success' })
  } catch (problem) {
    const error = normalizeApiError(problem)
    if (error.code === 401) {
      signOut()
      await navigateTo('/login')
      return
    }
    toast.add({ title: '删除失败', description: resolveApiErrorMessage(error), color: 'error' })
  }
}
</script>

<template>
  <div
    :class="
      compact
        ? 'flex items-center justify-end gap-1'
        : [
            'grid grid-cols-3 items-center justify-items-center gap-1.5',
            owner !== undefined && 'w-full border-t border-default pt-2 sm:w-auto sm:border-0 sm:pt-0 md:flex',
          ]
    "
    @click.stop
  >
    <ResumeIndexingSettings
      :compact="compact"
      :resume-id="item.id"
      :indexable="item.indexable"
      @saved="invalidateLists"
    />
    <ResumePublicationActions :item="item" :allowed="canEdit" :owner="owner" :compact="compact" />
    <UTooltip text="查看只读预览">
      <UButton
        :to="'/resume/' + item.id + suffix"
        icon="i-lucide-eye"
        size="xs"
        :class="compact ? undefined : 'min-h-8 w-full justify-center'"
        color="neutral"
        variant="ghost"
        :label="compact ? undefined : '查看'"
        :aria-label="'查看「' + item.name + '」'"
      />
    </UTooltip>
    <UTooltip text="编辑">
      <UButton
        :to="canEdit ? '/resume/' + item.id + '/edit' + suffix : undefined"
        :disabled="!canEdit"
        icon="i-lucide-pencil"
        size="xs"
        :class="compact ? undefined : 'min-h-8 w-full justify-center'"
        color="neutral"
        variant="ghost"
        :label="compact ? undefined : '编辑'"
        :aria-label="'编辑「' + item.name + '」'"
      />
    </UTooltip>
    <UTooltip text="永久删除">
      <UButton
        icon="i-lucide-trash-2"
        size="xs"
        :class="compact ? undefined : 'min-h-8 w-full justify-center'"
        color="error"
        variant="ghost"
        :disabled="!canEdit"
        :label="compact ? undefined : '删除'"
        :aria-label="'删除「' + item.name + '」'"
        @click="deleteOpen = true"
      />
    </UTooltip>
    <ModalDeleteConfirm
      v-if="deleteOpen"
      v-model:open="deleteOpen"
      title="删除这份简历？"
      confirm-text="删除"
      cancel-text="取消"
      :cooldown="3"
      :confirm="confirmDelete"
    >
      <p class="wrap-anywhere text-sm leading-6">
        {{ owner ? '账号「' + owner + '」的' : '' }}简历「{{ item.name }}」及其全部内容将永久删除，无法恢复。
      </p>
    </ModalDeleteConfirm>
  </div>
</template>
