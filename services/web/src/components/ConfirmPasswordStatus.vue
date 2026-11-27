<template>
  <!-- 确认密码校验状态：只校验两次输入是否一致 -->
  <span class="dsp-pwd-chip" :class="state">
    <el-icon><component :is="stateIcon" /></el-icon>
    <span>{{ statusText }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CircleCheck, CircleClose, InfoFilled } from '@element-plus/icons-vue'

const props = defineProps<{
  password: string
  confirmPassword: string
}>()

const { t } = useI18n()

const state = computed<'idle' | 'ok' | 'bad'>(() => {
  if (!props.confirmPassword) return 'idle'
  return props.confirmPassword === props.password ? 'ok' : 'bad'
})

const stateIcon = computed(() => {
  if (state.value === 'idle') return InfoFilled
  return state.value === 'ok' ? CircleCheck : CircleClose
})

const statusText = computed(() => {
  if (state.value === 'idle') return t('pwd.unchecked')
  return state.value === 'ok' ? t('pwd.matchOk') : t('pwd.matchBad')
})
</script>
