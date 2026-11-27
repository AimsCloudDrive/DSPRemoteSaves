<template>
  <el-config-provider :locale="epLocale">
    <!-- 启动前置数据加载中：全屏 loading，不渲染业务路由 -->
    <div v-if="phase === 'loading'" class="dsp-boot">
      <div class="dsp-boot-card">
        <div class="dsp-logo" style="margin-bottom: 20px">
          <div class="dsp-logo-mark">D</div>
          <span>{{ t('common.appName') }}</span>
        </div>
        <el-icon class="dsp-boot-spinner" :size="34"><Loading /></el-icon>
        <h1 class="dsp-boot-title">{{ t('boot.loadingTitle') }}</h1>
        <div class="dsp-boot-hint">{{ t('boot.loadingHint') }}</div>
        <ul class="dsp-boot-tasks">
          <li v-for="label in labels" :key="label">
            <el-icon><Loading /></el-icon>
            <span>{{ t(label) }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- 有前置数据加载失败：全屏 error，列出具体失败项 -->
    <div v-else-if="phase === 'error'" class="dsp-boot">
      <div class="dsp-boot-card">
        <div class="dsp-logo" style="margin-bottom: 20px">
          <div class="dsp-logo-mark">D</div>
          <span>{{ t('common.appName') }}</span>
        </div>
        <el-icon class="dsp-boot-error-icon" :size="36"><CircleCloseFilled /></el-icon>
        <h1 class="dsp-boot-title">{{ t('boot.errorTitle') }}</h1>
        <div class="dsp-boot-hint">{{ t('boot.errorHint') }}</div>
        <ul class="dsp-boot-failures">
          <li v-for="(item, index) in failures" :key="index">
            <div class="dsp-boot-failure-name">{{ t(item.labelKey) }}</div>
            <div class="dsp-boot-failure-msg">{{ item.message || t(`errors.${item.messageKey}`) }}</div>
          </li>
        </ul>
        <el-button type="primary" size="large" style="width: 100%; margin-top: 20px" :loading="retrying" @click="boot">
          {{ t('boot.retry') }}
        </el-button>
      </div>
    </div>

    <!-- 前置数据全部就绪 -->
    <router-view v-else />
  </el-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loading, CircleCloseFilled } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import { bootTaskLabels, runBootTasks, type BootFailure } from './boot'

const { t, locale } = useI18n()
const epLocale = computed(() => (locale.value === 'en-US' ? en : zhCn))

const phase = ref<'loading' | 'ready' | 'error'>('loading')
const failures = ref<BootFailure[]>([])
const retrying = ref(false)
const labels = bootTaskLabels()

async function boot() {
  retrying.value = true
  failures.value = await runBootTasks()
  phase.value = failures.value.length ? 'error' : 'ready'
  retrying.value = false
}

onMounted(boot)
</script>
