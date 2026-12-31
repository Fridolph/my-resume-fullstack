<script setup lang="ts">
import ResumeCatalog from '../../components/ResumeCatalog.vue'
import ResumeShareLinks from '../../components/ResumeShareLinks.vue'

definePageMeta({
  title: '发布管理',
  layout: 'has-sidebar',
  middleware: ['auth', 'permission'],
  roles: ['admin', 'super_admin'],
  permissions: ['Admin.Console:view', 'Resume.Profile:view'],
})

const { access } = useAuthState()
const tab = ref('published')
const items = computed(() => [
  { label: '已发布简历', value: 'published', icon: 'i-lucide-globe' },
  { label: '分享链接', value: 'links', icon: 'i-lucide-link', disabled: !access.value.edit },
])
</script>

<template>
  <div class="min-w-0 space-y-5 px-4 py-5 sm:px-6 sm:py-6">
    <UTabs v-model="tab" :items="items" :content="false" variant="link" class="w-fit" aria-label="发布管理" />
    <!-- 只有明确进入链接管理才加载分享凭证。公开清单不附带链接或账户资料。 -->
    <ResumeShareLinks v-if="tab === 'links' && access.edit" />
    <ResumeCatalog v-else mode="published" />
  </div>
</template>
