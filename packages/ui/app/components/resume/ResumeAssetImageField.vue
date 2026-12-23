<script setup lang="ts">
import { normalizeApiError, resumeLinkSchema, UPLOAD_MAX_FILE_BYTES } from '@rs/common'
import type { VNode } from 'vue'

const props = defineProps<{
  label: string
  upload: (file: File) => Promise<string>
  disabled?: boolean
}>()
const value = defineModel<string>({ required: true })
const draft = ref(value.value)
const error = shallowRef('')
const uploading = shallowRef(false)
const broken = shallowRef(false)
const input = useTemplateRef<HTMLInputElement>('file')
let active = true
onBeforeUnmount(() => {
  active = false
})

watch(value, next => {
  draft.value = next
  broken.value = false
  error.value = ''
})

/** 未完成的地址留在输入框中，确认合法后再写入文档，避免自动保存收到中间态。 */
function applyUrl() {
  const next = draft.value.trim()
  if (
    next &&
    !resumeLinkSchema.safeParse(next).success &&
    !(next.length <= 2048 && /^\/(?!\/)[A-Za-z0-9/_?&=.%#-]*$/.test(next))
  ) {
    error.value = '地址尚未应用，请输入 HTTP(S) 图片地址或使用上传入口。'
    return
  }
  error.value = ''
  draft.value = next
  value.value = next
}

function clearImage() {
  draft.value = ''
  applyUrl()
}

function checkImage(node: VNode) {
  const image = node.el as HTMLImageElement
  if (image.complete && !image.naturalWidth) broken.value = true
}

async function onPick(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  element.value = ''
  if (!file || uploading.value || props.disabled) return
  error.value = ''
  if (!['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > UPLOAD_MAX_FILE_BYTES) {
    error.value = '请选择大小不超过 5 MB 的 PNG 或 JPEG 图片。'
    return
  }

  uploading.value = true
  const previous = value.value
  try {
    const url = await props.upload(file)
    if (active && previous === value.value) {
      draft.value = url
      applyUrl()
      broken.value = false
    }
  } catch (problem) {
    if (active) error.value = normalizeApiError(problem).message || '图片上传失败，请重试。'
  } finally {
    if (active) uploading.value = false
  }
}
</script>

<template>
  <UFormField :label="label" :error="error" help="PNG / JPEG，最大 5 MB">
    <div class="flex min-w-0 items-start gap-3">
      <span class="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-elevated">
        <img
          v-if="value && !broken"
          :src="value"
          :alt="label"
          class="size-full object-cover"
          @error="broken = true"
          @vue:mounted="checkImage"
        />
        <UIcon v-else name="i-lucide-image" class="size-5 text-muted" />
      </span>
      <div class="min-w-0 flex-1 space-y-2">
        <UInput
          v-model="draft"
          class="w-full"
          :aria-label="`${label}地址`"
          placeholder="填写图片地址或上传"
          maxlength="2048"
          :disabled="uploading || disabled"
          @blur="applyUrl"
          @keydown.enter.prevent="applyUrl"
        />
        <input
          ref="file"
          type="file"
          accept="image/png,image/jpeg"
          :aria-label="`选择${label}`"
          hidden
          @change="onPick"
        />
        <div class="flex flex-wrap gap-2">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-upload"
            :label="`上传${label}`"
            :disabled="disabled"
            :loading="uploading"
            @click="input?.click()"
          />
          <UButton
            v-if="value"
            size="xs"
            color="neutral"
            variant="ghost"
            label="清除图片"
            :disabled="uploading || disabled"
            @click="clearImage"
          />
        </div>
      </div>
    </div>
    <p v-if="broken" role="status" class="mt-2 text-xs text-muted">图片暂时无法加载，可更换地址或重新上传。</p>
  </UFormField>
</template>
