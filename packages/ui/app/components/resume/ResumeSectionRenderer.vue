<script setup lang="ts">
import type { CapabilityView, ResumeDocument } from '@rs/common'
import { resumeSectionComponents } from '../../config/resume-section-components'
import type { ResumeSectionProps } from '../../types/resume-view-props'
import CapabilitySection from './CapabilitySection.vue'

/**
 * 展示同一文档中的指定模块实例。
 *
 * 能力组、证据和自评配置从实例 ID 读取。其它模块沿用现有展示注册表。
 */
const props = defineProps<ResumeSectionProps & { document: ResumeDocument; compactSkills?: boolean }>()

const defaultView: CapabilityView = { view: 'text', dimensionIds: [], previewItemCount: 3 }
const capability = computed(() => {
  if (props.section.key !== 'skills') return undefined
  const instance = props.document.content.sections.find(section => section.id === props.section.id)
  return instance?.type === 'capabilities' ? instance : undefined
})
const capabilityView = computed(
  () => props.document.display.sections.overrides[props.section.id]?.capabilities ?? defaultView,
)
</script>

<template>
  <CapabilitySection
    v-if="capability"
    :section="capability"
    :view="capabilityView"
    :variant="variant"
    :compact="compactSkills && capabilityView.view === 'text'"
  />
  <component
    :is="resumeSectionComponents[section.key]"
    v-else-if="section.key !== 'skills'"
    :section="section"
    :content="content"
    :options="options"
    :theme="theme"
    :variant="variant"
  />
</template>
