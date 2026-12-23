<script setup lang="ts">
import { resumeLinkSchema, type ResumeSection } from '@rs/common'
import ResumeAssetImageField from './ResumeAssetImageField.vue'

type Profile = Extract<ResumeSection, { type: 'profile' }>['data']
const profile = defineModel<Profile>({ required: true })
const props = defineProps<{
  uploadImage: (file: File) => Promise<string>
  disabled?: boolean
}>()
const uploading = shallowRef(false)
const busy = computed(() => props.disabled || uploading.value)
const linkDraft = ref(profile.value.hero.linkUrl)
const linkError = shallowRef('')
watch(
  () => profile.value.hero.linkUrl,
  next => {
    linkDraft.value = next
    linkError.value = ''
  },
)

/** 同一基本信息模块一次上传一张图片，文档保存由调用方负责。 */
async function upload(file: File) {
  uploading.value = true
  try {
    return await props.uploadImage(file)
  } finally {
    uploading.value = false
  }
}

function updateHero(key: 'frontImageUrl' | 'backImageUrl' | 'linkUrl', value: string) {
  profile.value = { ...profile.value, hero: { ...profile.value.hero, [key]: value } }
}

function applyLink() {
  const next = linkDraft.value.trim()
  if (next && !resumeLinkSchema.safeParse(next).success) {
    if (next === profile.value.hero.linkUrl && next.startsWith('/')) return
    linkError.value = '外链须为完整 HTTP(S) 地址，当前输入尚未应用。'
    return
  }
  linkError.value = ''
  linkDraft.value = next
  updateHero('linkUrl', next)
}

function addPhoto() {
  if (busy.value || profile.value.gallery.length >= 30) return
  profile.value = {
    ...profile.value,
    gallery: [...profile.value.gallery, { id: globalThis.crypto.randomUUID(), url: '', alt: '' }],
  }
}

function updatePhoto(id: string, field: 'url' | 'alt', value: string) {
  profile.value = {
    ...profile.value,
    gallery: profile.value.gallery.map(photo => (photo.id === id ? { ...photo, [field]: value } : photo)),
  }
}

function removePhoto(id: string) {
  if (!window.confirm('移除这张照片？')) return
  profile.value = { ...profile.value, gallery: profile.value.gallery.filter(photo => photo.id !== id) }
}

function movePhoto(index: number, delta: number) {
  const gallery = [...profile.value.gallery]
  const target = index + delta
  if (target < 0 || target >= gallery.length) return
  const photo = gallery[index]!
  gallery.splice(index, 1)
  gallery.splice(target, 0, photo)
  profile.value = { ...profile.value, gallery }
}
</script>

<template>
  <section class="space-y-4">
    <p class="border-b border-default pb-2 text-sm font-semibold">主视觉素材</p>
    <p class="text-sm text-muted">标准与精致风格支持正反图。上传的图片可公开访问。</p>
    <div class="grid gap-4">
      <ResumeAssetImageField
        :model-value="profile.hero.frontImageUrl"
        label="头像正面图"
        :upload="upload"
        :disabled="busy"
        @update:model-value="updateHero('frontImageUrl', $event)"
      />
      <ResumeAssetImageField
        :model-value="profile.hero.backImageUrl"
        label="头像背面图"
        :upload="upload"
        :disabled="busy"
        @update:model-value="updateHero('backImageUrl', $event)"
      />
    </div>
    <UFormField label="主视觉外链" :error="linkError" help="公开页可在新标签页打开。留空则隐藏入口。">
      <UInput
        v-model="linkDraft"
        class="w-full"
        aria-label="主视觉外链"
        :disabled="busy"
        maxlength="1024"
        placeholder="https://example.com"
        @blur="applyLink"
        @keydown.enter.prevent="applyLink"
      />
      <p v-if="profile.hero.linkUrl.startsWith('/')" class="mt-1 text-xs text-muted">
        原有站内地址将保留，但不提供跳转。
      </p>
    </UFormField>
  </section>

  <section class="mt-8 space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-2">
      <p class="text-sm font-semibold">形象画廊（精致风格）</p>
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-plus"
        label="添加照片"
        :disabled="busy || profile.gallery.length >= 30"
        @click="addPhoto"
      />
    </div>
    <p v-if="!profile.gallery.length" class="text-sm text-muted">暂无照片</p>
    <UCard v-for="(photo, index) in profile.gallery" :key="photo.id" :ui="{ body: 'space-y-3' }">
      <div class="flex items-center justify-between gap-2">
        <span class="text-sm font-medium">照片 {{ index + 1 }}</span>
        <div class="flex gap-1">
          <UButton
            icon="i-lucide-arrow-up"
            aria-label="上移照片"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="busy || index === 0"
            @click="movePhoto(index, -1)"
          />
          <UButton
            icon="i-lucide-arrow-down"
            aria-label="下移照片"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="busy || index === profile.gallery.length - 1"
            @click="movePhoto(index, 1)"
          />
          <UButton
            icon="i-lucide-trash-2"
            aria-label="移除照片"
            size="xs"
            color="error"
            variant="ghost"
            :disabled="busy"
            @click="removePhoto(photo.id)"
          />
        </div>
      </div>
      <ResumeAssetImageField
        :model-value="photo.url"
        :label="`照片 ${index + 1}`"
        :disabled="busy"
        :upload="upload"
        @update:model-value="updatePhoto(photo.id, 'url', $event)"
      />
      <UFormField label="替代文字">
        <UInput
          :model-value="photo.alt ?? ''"
          maxlength="500"
          :disabled="busy"
          class="w-full"
          @update:model-value="updatePhoto(photo.id, 'alt', String($event))"
        />
      </UFormField>
    </UCard>
  </section>
</template>
