<script setup lang="ts">
import type { ResumeSectionProps } from '../../types/resume-view-props'
import ResumeSectionCard from './ResumeSectionCard.vue'

/** 项目经历：概览 / 核心功能 / 亮点难点 / 技术栈 */
defineProps<ResumeSectionProps>()
</script>

<template>
  <ResumeSectionCard :section="section" :variant="variant">
    <article v-for="item in content.projects" :key="item.name" class="min-w-0 space-y-2 wrap-anywhere">
      <header class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 sm:gap-2">
        <p class="resume-text font-medium">
          {{ item.name }}
          <span class="resume-muted text-xs font-normal">· {{ item.role }}</span>
        </p>
        <p class="resume-muted text-xs">{{ item.period }}</p>
      </header>

      <p v-if="item.overview" class="resume-muted">{{ item.overview }}</p>

      <div v-if="item.features?.length" class="flex flex-wrap gap-1.5">
        <span
          v-for="feature in item.features"
          :key="feature"
          class="max-w-full rounded px-2 py-1 text-xs leading-relaxed sm:py-0.5 sm:leading-4"
          :style="{ background: 'var(--resume-chip-bg)', color: 'var(--resume-chip-text)' }"
        >
          {{ feature }}
        </span>
      </div>

      <ul v-if="options.showAchievements && item.highlights?.length" class="list-inside list-disc space-y-1">
        <li v-for="line in item.highlights" :key="line" class="resume-muted">{{ line }}</li>
      </ul>

      <div v-if="options.showTechStack && item.tech?.length" class="flex flex-wrap gap-1.5">
        <span class="resume-muted text-xs">技术栈：</span>
        <span
          v-for="tech in item.tech"
          :key="tech"
          class="max-w-full rounded px-2 py-0.5 text-xs"
          :style="{ background: 'var(--resume-chip-bg)', color: 'var(--resume-chip-text)' }"
        >
          {{ tech }}
        </span>
      </div>
    </article>
  </ResumeSectionCard>
</template>
