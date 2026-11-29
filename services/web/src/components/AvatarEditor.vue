<template>
  <el-dialog
    v-model="visible"
    :title="t('profile.avatarDialogTitle')"
    width="520px"
    align-center
    @closed="reset"
  >
    <div class="avatar-editor">
      <div
        class="avatar-editor-stage"
        :class="{
          'has-image': !!source,
          'is-dragging': dragging,
          'is-drop-target': dropActive,
        }"
        @click="onStageClick"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @wheel.prevent="onWheel"
        @dragenter.prevent="onDragEnter"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <canvas
          ref="canvasRef"
          :width="STAGE"
          :height="STAGE"
          class="avatar-editor-canvas"
        />
        <div class="avatar-editor-mask" aria-hidden="true"></div>
        <div v-if="!source" class="avatar-editor-placeholder">
          <el-icon :size="30"><UploadFilled /></el-icon>
          <span>{{ t('profile.avatarSelectHint') }}</span>
        </div>
      </div>
      <p class="avatar-editor-hint">{{ t('profile.avatarDragHint') }}</p>
    </div>
    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" :disabled="!source" @click="save">
        {{ t('common.save') }}
      </el-button>
    </template>
  </el-dialog>
  <input
    ref="fileInput"
    type="file"
    accept="image/*"
    style="display: none"
    @change="onFilePicked"
  />
</template>

<script setup lang="ts">
import { computed, ref, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { UploadFilled } from '@element-plus/icons-vue'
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

/// 展示区是正方形；裁剪圆内接于其中，四周留暗色遮罩。
const STAGE = 280
const CROP = 240
const CROP_OFFSET = (STAGE - CROP) / 2
const OUTPUT_SIZE = 256
const MAX_ZOOM = 5

const fileInput = ref<HTMLInputElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const source = ref<HTMLImageElement | null>(null)
const zoom = ref(1)
const offset = reactive({ x: 0, y: 0 })
const dragging = ref(false)
const dropActive = ref(false)
const saving = ref(false)
let lastPointer = { x: 0, y: 0 }
let dragDepth = 0
let loadToken = 0

/// 以裁剪圆的短边为基准等比缩放，保证裁剪区内始终有图，再按用户缩放系数放大。
function baseScale() {
  const img = source.value
  return img ? Math.max(CROP / img.width, CROP / img.height) : 1
}

function currentScale() {
  return baseScale() * zoom.value
}

/// 平移范围以裁剪圆为准：圆的边界不能越过图片边界。
function clampOffset() {
  const img = source.value
  if (!img) return
  const scale = currentScale()
  const minX = CROP_OFFSET + CROP - img.width * scale
  const minY = CROP_OFFSET + CROP - img.height * scale
  const maxX = CROP_OFFSET
  const maxY = CROP_OFFSET
  offset.x = Math.min(maxX, Math.max(minX, offset.x))
  offset.y = Math.min(maxY, Math.max(minY, offset.y))
}

function center() {
  const img = source.value
  if (!img) return
  const scale = currentScale()
  offset.x = CROP_OFFSET + (CROP - img.width * scale) / 2
  offset.y = CROP_OFFSET + (CROP - img.height * scale) / 2
  clampOffset()
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, STAGE, STAGE)
  const img = source.value
  if (!img) return
  const scale = currentScale()
  ctx.drawImage(img, offset.x, offset.y, img.width * scale, img.height * scale)
}

function pickFile() {
  fileInput.value?.click()
}

function isImageFile(file: File) {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)
}

function loadFile(file: File) {
  if (!isImageFile(file)) {
    ElMessage.warning(t('profile.avatarInvalid'))
    return
  }
  if (file.size > 10 * 1024 * 1024) {
    ElMessage.warning(t('profile.avatarTooLarge'))
    return
  }
  const token = ++loadToken
  const reader = new FileReader()
  reader.onload = () => {
    if (token !== loadToken) return
    const img = new Image()
    img.onload = () => {
      if (token !== loadToken) return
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

function onFilePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) loadFile(file)
}

/// 展示区只在首次上传时是上传区；本次已载入图片后不再接受点击或拖拽替换。
function onStageClick() {
  if (source.value) return
  pickFile()
}

function onDragEnter() {
  if (source.value) return
  dragDepth += 1
  dropActive.value = true
}

function onDragOver() {
  if (source.value) return
  dropActive.value = true
}

function onDragLeave(event: DragEvent) {
  if (source.value) return
  if (!event.relatedTarget) {
    dragDepth = 0
    dropActive.value = false
    return
  }
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dropActive.value = false
}

function onDrop(event: DragEvent) {
  if (source.value) return
  dragDepth = 0
  dropActive.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) loadFile(file)
}

/// 缩放以裁剪圆中心为锚点，避免图片跳动。
function applyZoom(next: number) {
  const img = source.value
  if (!img) return
  const value = Math.min(MAX_ZOOM, Math.max(1, next))
  if (value === zoom.value) return
  const oldScale = currentScale()
  const centerX = CROP_OFFSET + CROP / 2
  const centerY = CROP_OFFSET + CROP / 2
  const imageX = (centerX - offset.x) / oldScale
  const imageY = (centerY - offset.y) / oldScale
  zoom.value = value
  const scale = currentScale()
  offset.x = centerX - imageX * scale
  offset.y = centerY - imageY * scale
  clampOffset()
  draw()
}

function onWheel(event: WheelEvent) {
  if (!source.value) return
  applyZoom(zoom.value * Math.exp(-event.deltaY * 0.0015))
}

function onPointerDown(event: PointerEvent) {
  lastPointer = { x: event.clientX, y: event.clientY }
  if (!source.value) return
  dragging.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return
  const dx = event.clientX - lastPointer.x
  const dy = event.clientY - lastPointer.y
  offset.x += dx
  offset.y += dy
  lastPointer = { x: event.clientX, y: event.clientY }
  clampOffset()
  draw()
}

function onPointerUp(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  const target = event.currentTarget as HTMLElement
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
  const ratio = OUTPUT_SIZE / CROP
  // 按裁剪圆在展示区中的位置取样，并直接裁成圆形（圆外透明）
  const x = (offset.x - CROP_OFFSET) * ratio
  const y = (offset.y - CROP_OFFSET) * ratio
  const scale = currentScale() * ratio
  ctx.beginPath()
  ctx.arc(OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(img, x, y, img.width * scale, img.height * scale)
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
  loadToken += 1
  source.value = null
  zoom.value = 1
  offset.x = 0
  offset.y = 0
  dragging.value = false
  dropActive.value = false
  dragDepth = 0
  // source 清空后画布不会自动重绘，必须显式擦除，否则再次打开会看到残留图片
  canvasRef.value?.getContext('2d')?.clearRect(0, 0, STAGE, STAGE)
}
</script>

<style scoped>
.avatar-editor {
  display: grid;
  justify-items: center;
  gap: 10px;
}
.avatar-editor-stage {
  position: relative;
  width: 280px;
  height: 280px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  background: var(--dsp-bg);
  cursor: pointer;
}
.avatar-editor-stage.has-image {
  cursor: grab;
}
.avatar-editor-stage.is-dragging {
  cursor: grabbing;
}
.avatar-editor-canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 280px;
  height: 280px;
  cursor: inherit;
  touch-action: none;
}
.avatar-editor-mask {
  position: absolute;
  left: 20px;
  top: 20px;
  width: 240px;
  height: 240px;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.45);
  border-radius: 50%;
  box-shadow: 0 0 0 999px rgba(4, 12, 24, 0.68);
  pointer-events: none;
}
.avatar-editor-placeholder {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  padding: 24px 44px;
  text-align: center;
  font-size: 13px;
  line-height: 1.6;
  color: var(--dsp-muted);
  pointer-events: none;
}
.avatar-editor-stage.is-drop-target::after {
  content: '';
  position: absolute;
  inset: 6px;
  z-index: 3;
  border: 2px dashed var(--el-color-primary);
  border-radius: 8px;
  background: rgba(64, 158, 255, 0.08);
  pointer-events: none;
}
.avatar-editor-hint {
  margin: 0;
  font-size: 12px;
  color: var(--dsp-muted);
  text-align: center;
}
</style>
