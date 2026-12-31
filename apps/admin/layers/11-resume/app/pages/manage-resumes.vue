<script setup lang="ts">
import ResumeCatalog from '../components/ResumeCatalog.vue'

definePageMeta({
  layout: 'has-sidebar',
  title: '全站简历管理',
  middleware: ['auth', 'permission'],
  roles: ['super_admin'],
  permissions: ['Admin.Console:view', 'Resume.Sections:edit'],
})
</script>

<template>
  <div class="min-w-0 px-4 py-5 sm:px-6 sm:py-6">
    <ResumeCatalog mode="managed" />
  </div>
</template>
