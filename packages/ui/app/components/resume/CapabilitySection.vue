<script setup lang="ts">
import type { CapabilitySection, CapabilityView, ResumeStyleId } from '@rs/common'
import ResumeSectionCard from './ResumeSectionCard.vue'
import CapabilityChart from './CapabilityChart.vue'
import ResumeSkillChip from './skills/ResumeSkillChip.vue'

defineProps<{ section: CapabilitySection; view: CapabilityView; variant: ResumeStyleId }>()
</script>

<template>
  <ResumeSectionCard
    :section="{
      key: section.id,
      label: section.title,
      icon: section.icon || 'i-lucide-wrench',
    }"
    :variant="variant"
  >
    <p v-if="section.description" class="resume-muted">{{ section.description }}</p>
    <CapabilityChart :data="section.data" :view="view" />
    <div class="grid gap-4">
      <article v-for="group in section.data.groups" :key="group.id" class="min-w-0 space-y-2">
        <header v-if="variant === 'pro'" class="flex items-center gap-2">
          <h3 class="resume-eyebrow wrap-anywhere">{{ group.title }}</h3>
          <span class="h-px flex-1 bg-linear-to-r from-[var(--resume-border)] to-transparent" aria-hidden="true" />
          <span class="resume-muted shrink-0 text-xs">{{ group.items.length }}</span>
        </header>
        <h3 v-else class="resume-label">{{ group.title }}</h3>
        <p v-if="group.summary" class="resume-muted text-xs">{{ group.summary }}</p>

        <div class="flex flex-wrap items-center gap-1.5">
          <template v-for="(item, index) in group.items" :key="item.id">
            <span v-if="variant === 'minimal' && index > 0" class="resume-muted" aria-hidden="true">·</span>
            <ResumeSkillChip :name="item.name" :description="item.description" :variant="variant" />
          </template>
        </div>

        <ul v-if="group.items.some(item => item.evidenceLinks.length)" class="space-y-1 text-xs">
          <template v-for="item in group.items" :key="item.id">
            <li v-if="item.evidenceLinks.length" class="flex flex-wrap items-baseline gap-x-2 wrap-anywhere">
              <span class="resume-muted">{{ item.name }}的佐证</span>
              <a
                v-for="link in item.evidenceLinks"
                :key="link.id"
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
                class="resume-accent max-w-full underline"
              >
                {{ link.label }}
              </a>
            </li>
          </template>
        </ul>
      </article>
    </div>
    <p v-if="!section.data.groups.length" class="resume-muted">尚未添加能力分组。</p>
  </ResumeSectionCard>
</template>
