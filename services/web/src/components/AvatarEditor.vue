<template>
  <el-dialog
    v-model="visible"
    :title="t('profile.avatarDialogTitle')"
    width="480px"
    align-center
    @closed="reset"
  >
    <div class="avatar-editor">
      <div class="avatar-editor-stage" :class="{ 'is-dragging': dragging }">
        <canvas
          ref="canvasRef"
          width="240"
          height="240"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
        />
        <div v-if="!source" class="avatar-editor-placeholder">
          {{ t('profile.avatarSelectHint') }}
        </div>
      </div>
      <div class="avatar-editor-controls">
        <span class="dsp-muted">{{ t('profile.avatarDragHint') }}</span>
        <div class="avatar-editor-zoom">
          <span>{{ t('profile.avatarZoom') }}</span>
          <el-slider
            :model-value="zoom"
            :min="1"
            :max="3"
            :step="0.05"
            :disabled="!source"
            @input="onZoom"
          />
        </div>
      </div>
    </div>
    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button @click="pickFile">{{ t('profile.avatarReselect') }}</el-button>
      <el-button type="primary" :loading="saving" :disabled="!source" @click="save">
        {{ t('common.save') }}
      </el-button>
    </template>
  </el-dialog>
  <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" style="display: none" @change="onFilePicked" />
</template>

<script setup lang="ts">
import { computed, ref, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '../stores/auth'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved'): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const { t } = useI18n()
const auth = useAuthStore()

const SIZE = 240
const OUTPUT_SIZE = 256
const fileInput = ref<HTMLInputElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const source = ref<HTMLImageElement | null>(null)
const zoom = ref(1)
const offset = reactive({ x: 0, y: 0 })
const dragging = ref(false)
const saving = ref(false)
let lastPointer = { x: 0, y: 0 }

/// 让图片始终铺满裁剪框：按“覆盖”方式计算初始缩放，再乘以用户缩放系数。
function baseScale() {
  const img = source.value
  return img ? Math.max(SIZE / img.width, SIZE / img.height) : 1
}

function currentScale() {
  return baseScale() * zoom.value
}

function clampOffset() {
  const img = source.value
  if (!img) return
  const scale = currentScale()
  const minX = SIZE - img.width * scale
  const minY = SIZE - img.height * scale
  offset.x = Math.min(0, Math.max(minX, offset.x))
  offset.y = Math.min(0, Math.max(minY, offset.y))
}

function center() {
  const img = source.value
  if (!img) return
  const scale = currentScale()
  offset.x = (SIZE - img.width * scale) / 2
  offset.y = (SIZE - img.height * scale) / 2
  clampOffset()
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, SIZE, SIZE)
  const img = source.value
  if (!img) return
  const scale = currentScale()
  ctx.drawImage(img, offset.x, offset.y, img.width * scale, img.height * scale)
}

function pickFile() {
  fileInput.value?.click()
}

function onFilePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    ElMessage.warning(t('profile.avatarInvalid'))
    return
  }
  if (file.size > 10 * 1024 * 1024) {
    ElMessage.warning(t('profile.avatarTooLarge'))
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const img = new Image()
    img.onload = () => {
      source.value = img
      zoom.value = 1
      center()
      draw()
    }
    img.onerror = () => ElMessage.warning(t('profile.avatarInvalid'))
    img.src = String(reader.result)
  }
  reader.onerror = () => ElMessage.warning(t('profile.avatarInvalid'))
  reader.readAsDataURL(file)
}

function onZoom(value: number | string) {
  const next = Number(value)
  const img = source.value
  if (!img) return
  const oldScale = currentScale()
  // 缩放时保持裁剪框中心对应的图片位置不变
  const centerX = (SIZE / 2 - offset.x) / oldScale
  const centerY = (SIZE / 2 - offset.y) / oldScale
  zoom.value = next
  const scale = currentScale()
  offset.x = SIZE / 2 - centerX * scale
  offset.y = SIZE / 2 - centerY * scale
  clampOffset()
  draw()
}

function onPointerDown(event: PointerEvent) {
  if (!source.value) return
  dragging.value = true
  lastPointer = { x: event.clientX, y: event.clientY }
  ;(event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return
  offset.x += event.clientX - lastPointer.x
  offset.y += event.clientY - lastPointer.y
  lastPointer = { x: event.clientX, y: event.clientY }
  clampOffset()
  draw()
}

function onPointerUp(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  const target = event.currentTarget as HTMLCanvasElement
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
}

async function save() {
  const img = source.value
  if (!img || saving.value) return
  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_SIZE
  canvas.height = OUTPUT_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = OUTPUT_SIZE / SIZE
  // 直接把结果裁成圆形（圆外透明），展示端无需再做裁切
  ctx.beginPath()
  ctx.arc(OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, 0, Math.PI * 2)
  ctx.clip()
  const scale = currentScale()
  ctx.drawImage(
    img,
    offset.x * ratio,
    offset.y * ratio,
    img.width * scale * ratio,
    img.height * scale * ratio,
  )
  const dataUrl = canvas.toDataURL('image/png')
  if (dataUrl.length > 700_000) {
    ElMessage.error(t('profile.avatarTooLarge'))
    return
  }
  saving.value = true
  try {
    await auth.setAvatar(dataUrl)
    ElMessage.success(t('profile.avatarSaved'))
    visible.value = false
    emit('saved')
  } catch {
    // 拦截器已展示错误
  } finally {
    saving.value = false
  }
}

function reset() {
  source.value = null
  zoom.value = 1
  offset.x = 0
  offset.y = 0
  dragging.value = false
}
</script>

<style scoped>
.avatar-editor {
  display: grid;
  gap: 14px;
  justify-items: center;
}
.avatar-editor-stage {
  position: relative;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--dsp-bg);
  box-shadow: 0 0 0 1px var(--el-border-color);
}
.avatar-editor-stage canvas {
  display: block;
  width: 240px;
  height: 240px;
  cursor: grab;
  touch-action: none;
}
.avatar-editor-stage.is-dragging canvas {
  cursor: grabbing;
}
.avatar-editor-placeholder {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  text-align: center;
  padding: 24px;
  font-size: 13px;
  color: var(--dsp-muted);
  pointer-events: none;
}
.avatar-editor-controls {
  width: 100%;
  display: grid;
  gap: 6px;
  font-size: 12px;
}
.avatar-editor-zoom {
  display: flex;
  align-items: center;
  gap: 12px;
}
.avatar-editor-zoom > span {
  white-space: nowrap;
}
.avatar-editor-zoom :deep(.el-slider) {
  flex: 1;
}
</style>
