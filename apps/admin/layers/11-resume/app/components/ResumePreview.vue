<script setup lang="ts">
import {
  getSectionDefinition,
  toResumeContent,
  toResumeContentBySection,
  toResumeDisplayConfig,
  type ResumeDocument,
  type ResumeSectionKey,
} from '@rs/common'
import ResumeSectionRenderer from '#layers/ui/app/components/resume/ResumeSectionRenderer.vue'
import { useResumeLayout } from '#layers/ui/app/composables/useResumeLayout'

/**
 * 简历**只读预览**（admin 详情页用）。
 *
 * 它把"文档"喂给共享的展示组件：`toResumeContent` 转内容、`toResumeDisplayConfig` 转展示配置、
 * `useResumeLayout` 算三栏排布、`ResumeSectionRenderer` 按实例渲染 —— 这些都在
 * `@rs/common` 与 `packages/ui`，与公开站是**同一套**（这正是展示层上提的目的）。
 *
 * 与公开站的区别只有两点：不拖拽（排布传 `false`）、不注入文档主题的 CSS 变量（见文件尾的限制说明）。
 *
 * 主题变量目前仍使用 `resume.css` 默认值，见 `dao/tasks/DAO-034` 的未验证边界。
 */
const props = defineProps<{ document: ResumeDocument }>()

const content = computed(() => toResumeContent(props.document))
const contentBySection = computed(() => toResumeContentBySection(props.document))
const config = computed(() => toResumeDisplayConfig(props.document))

/** 只读：`editable=false`，空栏不渲染（与公开站一致） */
const { columns, showsSlot, gridClass, columnClass, summaryOf } = useResumeLayout(
  config,
  () => content.value.sections,
  false,
)

const SLOT_ORDER = ['side', 'main', 'rail'] as const

/** 栏位里的每一项现在是 **section id**，用清单查回 `section`（自定义模块多实例靠它区分） */
function summaryOfId(id: string) {
  return summaryOf(id)
}
</script>

<template>
  <div
    class="relative overflow-hidden rounded-xl border border-default"
    :data-resume-style="config.style.id"
    :style="{ background: 'var(--resume-page)' }"
  >
    <ResumeBackgroundLayer :background="config.background" :dark="config.theme.mode === 'dark'" />

    <div class="content-max relative grid grid-cols-1 gap-4 py-3 sm:gap-6 sm:px-6 sm:py-8" :class="gridClass">
      <template v-for="slot in SLOT_ORDER" :key="slot">
        <div v-if="showsSlot(slot)" class="min-w-0 space-y-4 sm:space-y-6" :class="columnClass(slot)">
          <ResumeSectionRenderer
            v-for="id in columns[slot]"
            :key="id"
            :document="document"
            :section="summaryOfId(id)!"
            :content="contentBySection.get(id) ?? content"
            :options="config.options"
            :theme="config.theme"
            :variant="config.style.id"
          />
        </div>
      </template>
    </div>
  </div>
</template>
