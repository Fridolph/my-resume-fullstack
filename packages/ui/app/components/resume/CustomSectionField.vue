<script setup lang="ts">
import { ref, toRaw, watch } from 'vue'
import { fromCustomSectionDraft, toCustomSectionDraft, type ResumeCustomSectionNode } from '@rs/common'
import CustomSectionEditor from './CustomSectionEditor.vue'

/**
 * 将本地编辑态转为契约模块。输入中的空行和未填标题的时间轴条目留在本地。
 * 父级回传同一模块或服务端返回等效内容时，继续使用当前编辑态。
 */
const model = defineModel<ResumeCustomSectionNode>({ required: true })

const draft = ref(toCustomSectionDraft(model.value))
let lastWritten: ResumeCustomSectionNode | undefined

watch(
  () => model.value,
  (next, previous) => {
    if (toRaw(next) === lastWritten) return
    const incoming = toCustomSectionDraft(next)
    if (next.id === previous.id && JSON.stringify(incoming) === JSON.stringify(toCustomSectionDraft(previous))) return
    draft.value = incoming
  },
)

watch(
  draft,
  value => {
    const next = fromCustomSectionDraft(value, model.value)
    if (JSON.stringify(toCustomSectionDraft(next)) === JSON.stringify(toCustomSectionDraft(model.value))) return
    lastWritten = next
    model.value = next
  },
  { deep: true },
)
</script>

<template>
  <CustomSectionEditor v-model="draft" />
</template>
