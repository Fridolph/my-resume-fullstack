<script setup lang="ts">
import { normalizeApiError } from '@rs/common'
import { createResumeDraftApi } from '../../apis/resume-draft'

const props = defineProps<{ resumeId: number; indexable: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const api = createResumeDraftApi()
const { isAuthed, isAdmin } = useAuthState()
const { canEditSections } = usePermission()
const canEdit = computed(() => isAuthed.value && isAdmin.value && canEditSections.value)
const committed = shallowRef(props.indexable === true)
watch(
  () => props.indexable,
  value => {
    committed.value = value === true
  },
)
const open = shallowRef(false)
const selected = shallowRef(false)
const saving = shallowRef(false)
const error = shallowRef('')
const saved = shallowRef(false)

// 每次打开从服务端列表值开始；保存失败保留用户选择，显式点击重试。
watch(open, value => {
  if (value) {
    selected.value = committed.value
    error.value = ''
    saved.value = false
  }
})

async function save() {
  if (saving.value || !canEdit.value) return
  saving.value = true
  error.value = ''
  saved.value = false
  try {
    const result = await api.setIndexing(props.resumeId, selected.value)
    committed.value = result.indexable
    selected.value = result.indexable
    saved.value = true
    emit('saved')
  } catch (problem) {
    error.value = normalizeApiError(problem).message || '保存失败，请重试'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UPopover v-model:open="open" :dismissible="!saving">
    <UTooltip text="搜索引擎收录设置">
      <UButton
        icon="i-lucide-search"
        size="xs"
        color="neutral"
        :variant="committed ? 'soft' : 'outline'"
        aria-label="搜索引擎收录设置"
        :disabled="saving"
        @click.stop
      />
    </UTooltip>
    <template #content>
      <div class="w-72 max-w-[85vw] space-y-3 p-4" @click.stop>
        <h3 class="text-sm font-semibold">搜索引擎收录</h3>
        <USwitch
          v-model="selected"
          label="允许搜索引擎收录"
          :disabled="saving || !canEdit"
          @update:model-value="saved = false"
        />
        <p class="text-xs text-muted">
          仅对这份简历生效。公开页按此设置输出收录指令，分享页始终禁止收录。
          取消再发布会保留设置；允许不保证收录，关闭后搜索结果可能延迟更新。
        </p>
        <p v-if="!canEdit" class="text-xs text-muted">当前账号仅可查看此设置。</p>
        <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
        <p v-if="saved" role="status" class="text-sm text-success">已保存</p>
        <UButton v-if="canEdit" :loading="saving" :disabled="saving" @click="save">
          {{ error ? '重试保存' : '保存设置' }}
        </UButton>
      </div>
    </template>
  </UPopover>
</template>
