<script setup lang="ts">
import type { ResumeDisplayOptions } from '@rs/common'

const options = defineModel<ResumeDisplayOptions | null>({ required: true })
const props = defineProps<{
  editable: boolean
  loading: boolean
  saving: boolean
  dirty: boolean
  error: string
  conflict: boolean
  saved: boolean
  disabled?: boolean
  canReload: boolean
}>()
const emit = defineEmits<{ save: []; reload: [] }>()

const fields: { key: keyof ResumeDisplayOptions; label: string }[] = [
  { key: 'showPhone', label: '手机号' },
  { key: 'showEmail', label: '邮箱' },
  { key: 'showLocation', label: '所在地' },
  { key: 'showYears', label: '工作年限' },
  { key: 'showTechStack', label: '技术栈' },
  { key: 'showAchievements', label: '成果亮点' },
]

function change(key: keyof ResumeDisplayOptions, value: boolean) {
  if (!options.value || !props.editable || props.loading || props.saving || props.disabled) return
  options.value = { ...options.value, [key]: value }
}

function reload() {
  if (props.dirty && !window.confirm('重新读取将替换当前未保存的字段选择，是否继续？')) return
  emit('reload')
}
</script>

<template>
  <section aria-label="字段显示" class="space-y-3 rounded-lg border border-default p-4">
    <h3 class="text-sm font-semibold">字段显示</h3>
    <p class="text-xs text-muted">
      控制网页和 PDF 中对应信息的显示，不删除原内容。隐藏不等于保密，公开接口仍含原数据。
    </p>
    <fieldset :disabled="!editable || loading || saving || disabled" class="grid gap-3 sm:grid-cols-2">
      <USwitch
        v-for="field in fields"
        :key="field.key"
        :label="field.label"
        :model-value="options?.[field.key] ?? false"
        @update:model-value="change(field.key, $event)"
      />
    </fieldset>
    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <UButton
        v-if="editable"
        :label="error && !conflict ? '重试保存字段显示' : '保存字段显示'"
        :loading="saving"
        :disabled="!dirty || loading || saving || conflict || disabled"
        @click="emit('save')"
      />
      <UButton
        v-if="canReload"
        label="重新读取字段显示"
        color="neutral"
        variant="outline"
        :loading="loading"
        :disabled="loading || saving || disabled"
        @click="reload"
      />
      <p role="status" class="text-xs text-muted">
        {{
          loading
            ? '正在读取字段规则…'
            : saving
              ? '正在保存到服务端…'
              : !editable
                ? '按作者设定展示；仅本人且有展示编辑权限可修改。'
                : dirty
                  ? '字段选择尚未保存'
                  : saved
                    ? '字段显示已保存到服务端'
                    : '字段显示与服务端一致'
        }}
      </p>
    </div>
  </section>
</template>
