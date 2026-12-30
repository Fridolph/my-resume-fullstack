<script setup lang="ts">
import type { CapabilitySection, CapabilityView } from '@rs/common'
import type { ResumeStyleId } from '@rs/common'
import ResumeSectionCard from './ResumeSectionCard.vue'
import CapabilityChart from './CapabilityChart.vue'
import ResumeSkillChip from './skills/ResumeSkillChip.vue'

defineProps<{ section: CapabilitySection; view: CapabilityView; variant: ResumeStyleId; compact?: boolean }>()
</script>

<template>
  <ResumeSectionCard
    :section="{
      key: section.id,
      label: section.title,
      icon: section.icon || (compact ? 'i-lucide-wrench' : 'i-lucide-chart-no-axes-combined'),
    }"
    :variant="variant"
  >
    <p v-if="section.description" class="resume-muted">{{ section.description }}</p>
    <CapabilityChart :data="section.data" :view="view" />
    <div class="grid gap-4" :class="{ 'sm:grid-cols-2': !compact && variant === 'pro' }">
      <article
        v-for="group in section.data.groups"
        :key="group.id"
        class="min-w-0 space-y-2"
        :class="{ 'rounded-xl border border-[var(--resume-border)] p-4': !compact }"
      >
        <header v-if="compact && variant === 'pro'" class="flex items-center gap-2">
          <h3 class="resume-eyebrow wrap-anywhere">{{ group.title }}</h3>
          <span class="h-px flex-1 bg-linear-to-r from-[var(--resume-border)] to-transparent" aria-hidden="true" />
          <span class="resume-muted shrink-0 text-xs">{{ group.items.length }}</span>
        </header>
        <h3 v-else :class="compact ? 'resume-label' : 'font-semibold'">{{ group.title }}</h3>
        <p v-if="group.summary" class="resume-muted text-xs">{{ group.summary }}</p>
        <div v-if="compact" class="flex flex-wrap items-center gap-1.5">
          <template v-for="(item, index) in group.items" :key="item.id">
            <span v-if="variant === 'minimal' && index > 0" class="resume-muted" aria-hidden="true">·</span>
            <ResumeSkillChip :name="item.name" :description="item.description" :variant="variant" />
          </template>
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <span v-for="item in group.items.slice(0, view.previewItemCount)" :key="item.id" class="resume-chip">{{
            item.name
          }}</span>
        </div>
        <details v-if="compact ? group.items.some(item => item.evidenceLinks.length) : group.items.length">
          <summary class="resume-accent cursor-pointer text-xs">展开 {{ group.items.length }} 项能力与实践说明</summary>
          <ul class="mt-3 space-y-3">
            <li v-for="item in group.items" :key="item.id" class="break-words">
              <strong>{{ item.name }}</strong>
              <p v-if="item.description" class="resume-muted">{{ item.description }}</p>
              <a
                v-for="link in item.evidenceLinks"
                :key="link.id"
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
                class="resume-accent mr-3 underline"
                >{{ link.label }}</a
              >
            </li>
          </ul>
        </details>
      </article>
    </div>
    <p v-if="!section.data.groups.length" class="resume-muted">尚未添加能力分组。</p>
  </ResumeSectionCard>
</template>
