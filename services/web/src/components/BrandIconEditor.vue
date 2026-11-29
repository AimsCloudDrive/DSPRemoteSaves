<template>
  <div class="brand-editor">
    <div class="brand-layout">
      <!-- 左：效果预览（与 docs/favicon-demo 一致） -->
      <div class="brand-card brand-card-preview">
        <h2>{{ t('profile.faviconLivePreview') }}</h2>

        <div class="brand-block">
          <div class="brand-section-title">{{ t('profile.faviconHero') }}</div>
          <div class="brand-stage">
            <img :src="previewUri" alt="favicon" style="width: 128px; height: 128px" />
          </div>
        </div>

        <div class="brand-block">
          <div class="brand-section-title">{{ t('profile.faviconSizes') }}</div>
          <div class="brand-stage">
            <div class="brand-sizes">
              <div v-for="size in [16, 32, 48, 64]" :key="size" class="brand-size-item">
                <img :src="previewUri" :width="size" :height="size" :alt="size + 'px'" />
                <span>{{ size }} px</span>
              </div>
            </div>
          </div>
        </div>

        <div class="brand-block">
          <div class="brand-section-title">{{ t('profile.faviconBrowserLight') }}</div>
          <div class="brand-browser">
            <div class="brand-browser-bar">
              <div class="brand-tab"><img class="brand-tab-icon" :src="previewUri" alt="" />DSPRemoteSaves</div>
              <div class="brand-tab other">{{ t('profile.faviconTabAbout') }}</div>
              <div class="brand-tab other">{{ t('profile.faviconTabDocs') }}</div>
            </div>
            <div class="brand-browser-page">dsp.saves.nevermonarch.cn</div>
          </div>
        </div>

        <div class="brand-block">
          <div class="brand-section-title">{{ t('profile.faviconBrowserDark') }}</div>
          <div class="brand-browser dark">
            <div class="brand-browser-bar">
              <div class="brand-tab"><img class="brand-tab-icon" :src="previewUri" alt="" />DSPRemoteSaves</div>
              <div class="brand-tab other">{{ t('profile.faviconTabAbout') }}</div>
              <div class="brand-tab other">{{ t('profile.faviconTabDocs') }}</div>
            </div>
            <div class="brand-browser-page">dsp.saves.nevermonarch.cn</div>
          </div>
        </div>

        <div class="brand-block">
          <div class="brand-section-title">{{ t('profile.faviconFinalSvg') }}</div>
          <div class="brand-codebox"><code>{{ renderedSvg }}</code></div>
        </div>
      </div>

      <!-- 右：配色控制（与 docs/favicon-demo 一致） -->
      <div class="brand-card brand-card-config">
        <h2>{{ t('profile.faviconConfigTitle') }}</h2>

        <div class="brand-section-title">{{ t('profile.faviconCode') }}</div>
        <div class="brand-help">{{ t('profile.faviconHelp') }}</div>
        <textarea
          v-model="svgCode"
          class="brand-code"
          spellcheck="false"
          :aria-label="t('profile.faviconCode')"
          @input="onCodeInput"
        ></textarea>
        <div class="brand-status" :class="{ warn: unapplied, error: codeError }">{{ statusText }}</div>
        <div class="brand-btn-row">
          <button class="brand-btn ghost" type="button" @click="applyCode">{{ t('profile.faviconApply') }}</button>
          <button class="brand-btn ghost" type="button" @click="undoCode">{{ t('profile.faviconUndoCode') }}</button>
        </div>
        <button class="brand-btn ghost" type="button" @click="restoreCode">
          {{ t('profile.faviconRestoreCode') }}
        </button>

        <div class="brand-section-title">{{ t('profile.faviconSlots') }}</div>
        <div v-if="!slots.length" class="brand-empty">{{ t('profile.faviconNoSlots') }}</div>
        <div v-for="slot in slots" :key="slot.name" class="brand-slot-row">
          <input
            type="color"
            :value="colors[slot.name]"
            :aria-label="slot.name"
            @input="onSlotInput(slot, $event)"
          />
          <div class="brand-slot-meta">
            <div class="brand-slot-name">{{ slot.name }}</div>
            <div class="brand-slot-hex">{{ colors[slot.name] }}</div>
            <div class="brand-slot-default">{{ t('profile.faviconDefault') }} {{ slot.defaultColor }}</div>
          </div>
        </div>
        <button class="brand-btn ghost" type="button" @click="restoreColors">
          {{ t('profile.faviconRestoreColors') }}
        </button>

        <template v-if="usingDefault">
          <div class="brand-section-title">{{ t('profile.faviconPresets') }}</div>
          <div class="brand-presets">
            <button
              v-for="preset in presets"
              :key="preset.name"
              class="brand-preset"
              type="button"
              @click="applyPreset(preset)"
            >
              <span class="brand-swatch">
                <i
                  v-for="slot in slots"
                  :key="slot.name"
                  :style="{ background: preset.colors[slot.name] || slot.defaultColor }"
                />
              </span>
              {{ preset.name }}
            </button>
          </div>
        </template>

        <button class="brand-btn" type="button" :disabled="saving" @click="save">
          {{ t('profile.faviconSave') }}
        </button>
        <div class="brand-btn-row">
          <button class="brand-btn ghost" type="button" @click="copySvg">{{ t('profile.faviconCopy') }}</button>
          <button class="brand-btn ghost" type="button" @click="downloadSvg">{{ t('profile.faviconDownload') }}</button>
        </div>
        <div class="brand-hint">{{ t('profile.faviconSaveHint') }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '../stores/auth'
import {
  DEFAULT_FAVICON,
  faviconDataUri,
  normalizeHex,
  parseColorSlots,
  renderFaviconSvg,
  sanitizeSvg,
  type FaviconColors,
} from '../utils/favicon'

const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const auth = useAuthStore()

const svgCode = ref(DEFAULT_FAVICON.svg)
const template = ref(DEFAULT_FAVICON.svg)
const baseline = ref(DEFAULT_FAVICON.svg)
const slots = ref<{ name: string; defaultColor: string }[]>([])
const colors = reactive<Record<string, string>>({})
const codeError = ref('')
const usingDefault = ref(true)
const saving = ref(false)

const presets = [
  { name: 'A · 经典青', colors: { 星球: '#22D3EE', 轨道: '#0891B2' } },
  { name: 'B · 深空蓝', colors: { 星球: '#60A5FA', 轨道: '#2563EB' } },
  { name: 'C · 星云紫', colors: { 星球: '#C084FC', 轨道: '#7C3AED' } },
  { name: 'D · 熔金橙', colors: { 星球: '#FBBF24', 轨道: '#D97706' } },
  { name: 'E · 极光绿', colors: { 星球: '#4ADE80', 轨道: '#16A34A' } },
]

function normalize(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

/// 预览使用已应用的 template（与 demo 一致：防抖解析后更新，而非逐键实时）。
const config = computed<FaviconColors>(() => ({
  svg: template.value,
  colors: { ...colors },
}))

const previewUri = computed(() => faviconDataUri(config.value))
const renderedSvg = computed(() => renderFaviconSvg(config.value))

const unapplied = computed(() => normalize(svgCode.value) !== normalize(template.value))
const codeChanged = computed(() => normalize(template.value) !== normalize(baseline.value))
const colorsChanged = computed(() =>
  slots.value.some((slot) => colors[slot.name] !== slot.defaultColor),
)

const statusText = computed(() => {
  if (codeError.value) return codeError.value
  const parts = [usingDefault.value ? t('profile.faviconBuiltin') : t('profile.faviconCustom')]
  if (unapplied.value) parts.push(t('profile.faviconCodeUnapplied'))
  if (codeChanged.value) parts.push(t('profile.faviconCodeModified'))
  else if (colorsChanged.value) parts.push(t('profile.faviconColorsModified'))
  else parts.push(t('profile.faviconRestored'))
  parts.push(t('profile.faviconSlotCount', { n: slots.value.length }))
  return parts.join(' · ')
})

let debounceTimer: ReturnType<typeof setTimeout> | undefined

function parse(text: string): boolean {
  if (text.indexOf('<svg') === -1) {
    codeError.value = t('profile.faviconInvalidSvg')
    return false
  }
  codeError.value = ''
  const parsed = parseColorSlots(text)
  const next: Record<string, string> = {}
  parsed.forEach((slot) => {
    next[slot.name] = colors[slot.name] || slot.defaultColor
  })
  Object.keys(colors).forEach((key) => delete colors[key])
  Object.assign(colors, next)
  slots.value = parsed
  template.value = text
  usingDefault.value = normalize(text) === normalize(DEFAULT_FAVICON.svg)
  return true
}

function onCodeInput() {
  codeError.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => parse(svgCode.value), 300)
}

function onSlotInput(slot: { name: string; defaultColor: string }, event: Event) {
  const value = (event.target as HTMLInputElement).value
  colors[slot.name] = value.toUpperCase()
}

function applyCode() {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (parse(svgCode.value)) {
    baseline.value = svgCode.value
    svgCode.value = baseline.value
  }
}

function undoCode() {
  if (debounceTimer) clearTimeout(debounceTimer)
  svgCode.value = baseline.value
  parse(svgCode.value)
}

function restoreCode() {
  if (debounceTimer) clearTimeout(debounceTimer)
  const source = DEFAULT_FAVICON
  Object.keys(colors).forEach((key) => delete colors[key])
  Object.assign(colors, source.colors)
  svgCode.value = source.svg
  baseline.value = source.svg
  parse(source.svg)
}

function applyPreset(preset: { name: string; colors: Record<string, string> }) {
  slots.value.forEach((slot) => {
    if (preset.colors[slot.name]) colors[slot.name] = preset.colors[slot.name]
  })
}

function restoreColors() {
  slots.value.forEach((slot) => {
    colors[slot.name] = slot.defaultColor
  })
}

async function save() {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (!parse(svgCode.value)) return
  const payload: FaviconColors = {
    svg: sanitizeSvg(svgCode.value),
    colors: { ...colors },
  }
  saving.value = true
  try {
    await auth.setFaviconColors(payload)
    baseline.value = svgCode.value
    ElMessage.success(t('profile.faviconSaved'))
    // 通知父组件重新拉取当前用户资料；其他标签页仍需刷新。
    emit('saved')
  } catch (error) {
    // 拦截器已展示错误
  } finally {
    saving.value = false
  }
}

async function copySvg() {
  const svg = renderFaviconSvg(config.value)
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(svg)
    } else {
      const ta = document.createElement('textarea')
      ta.value = svg
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    ElMessage.success(t('profile.faviconCopied'))
  } catch {
    // 剪贴板不可用时静默失败
  }
}

function downloadSvg() {
  const svg = renderFaviconSvg(config.value)
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'favicon.svg'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  ElMessage.success(t('profile.faviconDownloaded'))
}

function loadFromUser() {
  const source = auth.user?.faviconColors || DEFAULT_FAVICON
  const svg = source.svg || DEFAULT_FAVICON.svg
  Object.keys(colors).forEach((key) => delete colors[key])
  const parsed = parseColorSlots(svg)
  parsed.forEach((slot) => {
    const value = source.colors?.[slot.name]
    colors[slot.name] = normalizeHex(value) || slot.defaultColor
  })
  slots.value = parsed
  svgCode.value = svg
  template.value = svg
  baseline.value = svg
  usingDefault.value = normalize(svg) === normalize(DEFAULT_FAVICON.svg)
  codeError.value = ''
}

loadFromUser()
watch(() => auth.user?.faviconColors, loadFromUser)
</script>

<style scoped>
/* 布局：预览左（自适应），配置右（380px），与 demo 一致 */
.brand-layout {
  display: grid;
  grid-template-columns: 1fr 380px;
  gap: 24px;
  align-items: start;
}
.brand-card-preview { grid-column: 1; grid-row: 1; }
.brand-card-config { grid-column: 2; grid-row: 1; }
@media (max-width: 900px) {
  .brand-layout { grid-template-columns: 1fr; }
  .brand-card-preview { grid-column: 1; grid-row: 1; }
  .brand-card-config { grid-column: 1; grid-row: 2; }
}

/* 卡片 */
.brand-card {
  background: var(--dsp-surface);
  border: 1px solid var(--dsp-border);
  border-radius: 16px;
  padding: 24px;
}
.brand-card h2 {
  font-size: 16px;
  margin: 0 0 20px;
  font-weight: 700;
  color: var(--dsp-text);
}
.brand-block { margin-bottom: 20px; }
.brand-block:last-child { margin-bottom: 0; }
.brand-section-title {
  font-size: 12px;
  color: var(--dsp-muted);
  font-weight: 600;
  margin: 24px 0 10px;
}

/* 帮助与代码 */
.brand-help {
  font-size: 12px;
  color: var(--dsp-muted);
  background: var(--dsp-surface-soft);
  padding: 10px 12px;
  border-radius: 8px;
  margin-bottom: 10px;
}
textarea.brand-code {
  width: 100%;
  min-height: 150px;
  padding: 12px;
  resize: vertical;
  box-sizing: border-box;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsp-text);
  background: var(--dsp-surface-soft);
  border: 1px solid var(--dsp-border);
  border-radius: 10px;
  outline: none;
}
textarea.brand-code:focus { border-color: var(--dsp-brand); }
.brand-codebox {
  background: var(--dsp-surface-soft);
  border: 1px solid var(--dsp-border);
  border-radius: 10px;
  padding: 14px;
  color: var(--dsp-muted);
}
.brand-codebox code {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}

/* 状态条 */
.brand-status {
  font-size: 12px;
  color: var(--dsp-muted);
  background: var(--dsp-surface-soft);
  padding: 8px 12px;
  border-radius: 8px;
  margin-top: 10px;
}
.brand-status.warn { color: var(--dsp-warning); background: var(--dsp-warning-soft); }
.brand-status.error { color: var(--dsp-danger); background: var(--dsp-danger-soft); }

/* 按钮（demo 同款） */
.brand-btn {
  width: 100%;
  margin-top: 10px;
  padding: 11px 14px;
  border: none;
  border-radius: 10px;
  background: var(--dsp-brand);
  color: var(--dsp-on-brand);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.brand-btn:hover { opacity: 0.9; }
.brand-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.brand-btn.ghost {
  background: var(--dsp-surface);
  color: var(--dsp-text);
  border: 1px solid var(--dsp-border);
}
.brand-btn-row { display: flex; gap: 10px; }
.brand-btn-row .brand-btn { flex: 1; margin-top: 10px; }
.brand-hint {
  font-size: 12px;
  color: var(--dsp-subtle);
  margin-top: 8px;
  text-align: center;
}

/* 颜色占位符 */
.brand-slot-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.brand-slot-row input[type='color'] {
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  padding: 0;
  border: 1px solid var(--dsp-border);
  border-radius: 10px;
  background: none;
  cursor: pointer;
}
.brand-slot-meta { flex: 1; min-width: 0; }
.brand-slot-name { font-size: 13px; font-weight: 600; color: var(--dsp-text); }
.brand-slot-hex {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  color: var(--dsp-muted);
}
.brand-slot-default { font-size: 11px; color: var(--dsp-subtle); }
.brand-empty { font-size: 12px; color: var(--dsp-muted); }

/* 预设配色 */
.brand-presets {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
.brand-preset {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--dsp-border);
  border-radius: 10px;
  background: var(--dsp-surface);
  cursor: pointer;
  font-size: 13px;
  color: var(--dsp-text);
  text-align: left;
}
.brand-preset:hover { border-color: var(--dsp-brand); }
.brand-swatch { display: flex; flex: 0 0 auto; }
.brand-swatch i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  display: block;
  border: 1.5px solid var(--dsp-surface);
}
.brand-swatch i + i { margin-left: -5px; }

/* 预览 */
.brand-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  min-height: 180px;
  background: var(--dsp-surface-soft);
  border-radius: 12px;
  padding: 24px;
}
.brand-sizes {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 32px;
}
.brand-size-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.brand-size-item span { font-size: 12px; color: var(--dsp-muted); }
.brand-stage img { display: block; }

/* 浏览器标签栏模拟 */
.brand-browser {
  border: 1px solid var(--dsp-border);
  border-radius: 12px;
  overflow: hidden;
}
.brand-browser-bar {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 10px 12px 0;
  background: var(--dsp-surface-soft);
}
.brand-browser.dark .brand-browser-bar { background: #20293a; }
.brand-tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  font-size: 12px;
  border-radius: 8px 8px 0 0;
  background: var(--dsp-surface);
  color: var(--dsp-text);
  white-space: nowrap;
}
.brand-browser.dark .brand-tab { background: #2e3a4d; color: #f3f6fa; }
.brand-tab.other { background: transparent; color: var(--dsp-muted); }
.brand-browser.dark .brand-tab.other { color: #aab4c4; }
.brand-tab img {
  width: 16px;
  height: 16px;
  display: block;
}
.brand-browser-page {
  background: var(--dsp-surface);
  border-top: 1px solid var(--dsp-border);
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--dsp-muted);
  font-size: 12px;
}
.brand-browser.dark .brand-browser-page {
  background: #252f40;
  color: #aab4c4;
  border-color: #36425a;
}
</style>
