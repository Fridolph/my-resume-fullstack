<script setup lang="ts">
import type { ResumeStyleId } from '@rs/common'

const props = defineProps<{ name: string; description?: string; variant: ResumeStyleId }>()

const description = computed(() => props.description?.trim())
const descriptionId = useId()
const chipClass = computed(
  () =>
    ({
      minimal: 'text-sm text-[var(--resume-text)]',
      standard:
        'inline-flex items-center rounded-md bg-[var(--resume-chip-bg)] px-2 py-1 text-xs text-[var(--resume-chip-text)]',
      pro: 'inline-flex items-center rounded-full border border-[var(--resume-border)] px-2.5 py-1 text-xs font-semibold text-[var(--resume-text)]',
    })[props.variant],
)
</script>

<template>
  <UPopover
    v-if="description"
    mode="hover"
    enable-touch
    :open-delay="120"
    :close-delay="150"
    :content="{ side: 'top' }"
    :ui="{ content: 'z-50 w-max max-w-[min(20rem,calc(100vw-1rem))] p-3 print:hidden' }"
  >
    <template #default="{ open }">
      <button
        type="button"
        class="max-w-full cursor-help text-start wrap-anywhere focus-visible:outline-2 focus-visible:outline-primary"
        :class="chipClass"
        :aria-describedby="open ? descriptionId : undefined"
      >
        {{ name }}
      </button>
    </template>

    <template #content>
      <p :id="descriptionId" role="tooltip" class="text-sm leading-5 wrap-anywhere text-default">
        {{ description }}
      </p>
    </template>
  </UPopover>
  <span v-else class="max-w-full wrap-anywhere" :class="chipClass">{{ name }}</span>
</template>
