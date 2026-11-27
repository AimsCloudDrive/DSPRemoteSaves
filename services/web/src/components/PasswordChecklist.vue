<template>
  <!-- 密码规则校验状态：贴在表单标签后面，鼠标悬浮展示每条规则的达成情况 -->
  <el-popover placement="top-start" :width="264" trigger="hover">
    <template #reference>
      <span class="dsp-pwd-chip" :class="state">
        <el-icon><component :is="stateIcon" /></el-icon>
        <span>{{ statusText }}</span>
      </span>
    </template>
    <div class="dsp-pwd-popover-title">{{ t('pwd.title') }}</div>
    <ul class="dsp-checklist">
      <li v-for="item in items" :key="item.key" :class="item.ok ? 'ok' : 'bad'">
        <el-icon v-if="item.ok"><CircleCheck /></el-icon>
        <el-icon v-else><CircleClose /></el-icon>
        <span>{{ t(`pwd.${item.key}`) }}</span>
      </li>
    </ul>
  </el-popover>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CircleCheck, CircleClose, InfoFilled } from '@element-plus/icons-vue'

const props = defineProps<{
  password: string
  userName?: string
  email?: string
}>()

const { t } = useI18n()

const COMMON = new Set([
  'password123',
  'password1234',
  '1234567890',
  'qwerty123',
  'abcd1234',
  'admin123',
  '1qaz2wsx3edc',
])

const items = computed(() => {
  const pw = props.password || ''
  const length = pw.length >= 10 && pw.length <= 64
  const letter = /[A-Za-z]/.test(pw)
  const digit = /\d/.test(pw)
  const special = /[!-/:-@[-`{-~]/.test(pw)
  const lower = pw.toLowerCase()
  const user = (props.userName || '').toLowerCase()
  const local = (props.email || '').split('@')[0].toLowerCase()
  const personal =
    pw.length > 0 &&
    !(user && lower.includes(user)) &&
    !(local && lower.includes(local))
  const common = pw.length > 0 && !COMMON.has(lower)

  return [
    { key: 'length', ok: length },
    { key: 'letter', ok: letter },
    { key: 'digit', ok: digit },
    { key: 'special', ok: special },
    { key: 'personal', ok: personal },
    { key: 'common', ok: common },
  ]
})

/// 徽标状态：未输入为中性灰，全部达标为绿，否则为红并显示未满足条数
const state = computed<'idle' | 'ok' | 'bad'>(() => {
  if (!props.password) return 'idle'
  return items.value.every((item) => item.ok) ? 'ok' : 'bad'
})

const stateIcon = computed(() => {
  if (state.value === 'idle') return InfoFilled
  return state.value === 'ok' ? CircleCheck : CircleClose
})

const statusText = computed(() => {
  if (state.value === 'idle') return t('pwd.unchecked')
  if (state.value === 'ok') return t('pwd.statusOk')
  const bad = items.value.filter((item) => !item.ok).length
  return t('pwd.statusBad', { n: bad })
})

defineExpose({ allOk: computed(() => items.value.every((item) => item.ok)) })
</script>
