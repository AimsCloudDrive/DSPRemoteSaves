<template>
  <div class="dsp-page">
    <div class="dsp-page-header">
      <div>
        <h2 class="dsp-page-title">{{ t('saves.myTitle') }}</h2>
        <div class="dsp-page-subtitle">
          {{ t('users.used') }} {{ formatBytes(data?.usedBytes) }} / {{ formatBytes(data?.quotaBytes) }}
          · {{ t('users.reserved') }} {{ formatBytes(data?.reservedBytes) }}
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 8px">
        <el-button :loading="loading" @click="load">{{ t('common.refresh') }}</el-button>
        <el-popover
          v-model:visible="queueVisible"
          placement="bottom-end"
          :width="340"
          trigger="click"
          popper-class="upload-queue-popper"
        >
          <template #reference>
            <button type="button" class="upload-queue-trigger" :title="t('saves.uploadQueue')">
              <el-icon :size="17"><UploadFilled /></el-icon>
              <span v-if="activeCount" class="upload-queue-badge">{{ activeCount }}</span>
            </button>
          </template>
          <div class="upload-queue">
            <div class="upload-queue-header">
              <strong>{{ t('saves.uploadQueue') }}</strong>
              <span class="dsp-muted">{{ t('saves.uploadQueueSummary', { active: activeCount, done: doneCount }) }}</span>
            </div>
            <div v-if="!tasks.length" class="upload-queue-empty">{{ t('saves.uploadQueueEmpty') }}</div>
            <div v-else class="upload-queue-list">
              <div v-for="task in tasks" :key="task.id" class="upload-queue-item">
                <div class="upload-queue-line">
                  <span class="upload-queue-name" :title="task.fileName">{{ task.fileName }}</span>
                  <span class="upload-queue-pct">{{ task.progress }}%</span>
                </div>
                <el-progress
                  :percentage="task.progress"
                  :stroke-width="5"
                  :show-text="false"
                  :status="progressStatus(task)"
                />
                <div class="upload-queue-meta">
                  {{ statusLabel(task) }} · {{ formatBytes(task.size) }}
                </div>
              </div>
            </div>
            <div v-if="doneCount" class="upload-queue-footer">
              <el-button text size="small" @click="uploads.clearFinished()">{{ t('saves.uploadQueueClear') }}</el-button>
            </div>
          </div>
        </el-popover>
        <el-button type="primary" @click="pickFile">{{ t('saves.upload') }}</el-button>
      </div>
    </div>

    <el-alert
      v-if="activeCount"
      type="info"
      :closable="false"
      show-icon
      :title="t('saves.uploadBatchProgress', { active: activeCount, done: doneCount, total: tasks.length })"
      style="margin-bottom: 14px"
    />
    <el-alert
      v-else
      type="info"
      :closable="false"
      :title="t('saves.uploadHint', { size: formatBytes(maxFileSize), ext: allowedExtensionsLabel })"
      style="margin-bottom: 14px"
    />

    <div class="dsp-card" style="padding: 16px">
      <el-table v-loading="loading" :data="data?.files || []" stripe :empty-text="t('saves.emptyMine')">
        <el-table-column prop="fileName" :label="t('saves.fileName')" min-width="240" />
        <el-table-column :label="t('saves.size')" width="120">
          <template #default="{ row }">{{ formatBytes(row.sizeBytes) }}</template>
        </el-table-column>
        <el-table-column :label="t('saves.current')" width="100">
          <template #default="{ row }">#{{ row.currentSeq }}</template>
        </el-table-column>
        <el-table-column :label="t('saves.mtime')" width="180">
          <template #default="{ row }">{{ formatTime(row.mtimeMs) }}</template>
        </el-table-column>
        <el-table-column :label="t('common.actions')" width="260" fixed="right">
          <template #default="{ row }">
            <el-button text type="primary" size="small" @click="downloadCurrent(row)">{{ t('saves.download') }}</el-button>
            <el-button text size="small" @click="openVersions(row)">{{ t('saves.versions') }}</el-button>
            <el-button text type="danger" size="small" @click="openDelete(row)">{{ t('common.delete') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <DspPagination
        v-model:page="query.page"
        v-model:page-size="query.pageSize"
        :total="data?.total ?? 0"
        @change="load"
      />
    </div>

    <el-drawer v-model="drawerVisible" :title="`${t('saves.versions')} · ${currentFile?.fileName || ''}`" size="520px">
      <div v-loading="versionsLoading">
        <div v-if="versions.length === 0" class="dsp-muted" style="padding: 24px 0">{{ t('saves.noVersions') }}</div>
        <div v-for="version in versions" :key="version.id" class="dsp-version-row">
          <div>
            <div style="font-weight: 600">
              #{{ version.seq }}
              <el-tag v-if="version.current" size="small" type="success" style="margin-left: 6px">
                {{ t('saves.current') }}
              </el-tag>
            </div>
            <div class="dsp-muted" style="font-size: 12px">
              {{ formatTime(version.createdAt) }} · {{ formatBytes(version.sizeBytes) }} ·
              {{ sourceLabel(version.source) }}
            </div>
            <div class="dsp-mono dsp-muted" style="font-size: 11px">{{ shortHash(version.sm3, 16) }}</div>
          </div>
          <div style="display: flex; gap: 6px">
            <el-button size="small" @click="downloadVersion(version)">{{ t('saves.download') }}</el-button>
            <el-button size="small" :disabled="version.current" @click="rollback(version)">
              {{ t('saves.rollback') }}
            </el-button>
          </div>
        </div>

        <DspPagination
          v-if="versionsTotal > 0"
          v-model:page="versionsQuery.page"
          v-model:page-size="versionsQuery.pageSize"
          :total="versionsTotal"
          @change="loadVersions"
        />
      </div>
    </el-drawer>

    <el-dialog v-model="deleteVisible" :title="t('saves.deleteTitle')" width="480px">
      <div style="margin-bottom: 12px"><strong>{{ deleting?.fileName }}</strong></div>
      <el-alert type="warning" show-icon :closable="false" :title="t('saves.deleteCurrentWarning')" />
      <el-checkbox v-model="deleteAll" style="margin-top: 14px">{{ t('saves.deleteAll') }}</el-checkbox>
      <el-alert v-if="deleteAll" type="error" show-icon :closable="false" :title="t('saves.deleteAllWarning')" style="margin-top: 10px" />
      <template #footer>
        <el-button @click="deleteVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="danger" :loading="saving" @click="submitDelete">{{ t('common.delete') }}</el-button>
      </template>
    </el-dialog>

    <input
      ref="fileInput"
      type="file"
      multiple
      :accept="acceptTypes"
      style="display: none"
      @change="onFilePicked"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { UploadFilled } from '@element-plus/icons-vue'
import { api, apiBase, showError, unwrap } from '../api/client'
import { useUploadStore, type UploadTask } from '../stores/uploads'
import { formatBytes, formatTime, shortHash } from '../utils/format'
import DspPagination from '../components/DspPagination.vue'

interface SaveRow {
  id: string
  fileName: string
  sizeBytes: number
  mtimeMs: number
  currentSeq: number
  currentVersionId?: string
  sm3?: string
}

interface SaveList {
  files: SaveRow[]
  total?: number
  totalBytes: number
  quotaBytes: number
  usedBytes: number
  reservedBytes: number
}

interface Version {
  id: string
  seq: number
  sizeBytes: number
  sm3?: string
  createdAt: number
  source: string
  current: boolean
}

const { t } = useI18n()
const uploads = useUploadStore()
const data = ref<SaveList | null>(null)
// 单文件上限由管理端配置，这里从服务端读取后在提示里展示（不再写死 2GB）
const maxFileSize = ref(2 * 1024 ** 3)
// 默认扩展名与后端 Settings 初始化一致；后端 /user/stats 返回配置后会被覆盖。
const DEFAULT_ALLOWED_EXTENSIONS = ['.dsv', '.moddsv', '.server']
const allowedExtensions = ref<string[]>([...DEFAULT_ALLOWED_EXTENSIONS])
const loading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

// 文件选择器的 accept 只差一个开头的点；统一补上并转小写，空列表表示不限制。
const normalizedExtensions = computed(() =>
  allowedExtensions.value
    .map((item) => {
      const ext = item.trim().toLowerCase()
      if (!ext) return ''
      return ext.startsWith('.') ? ext : `.${ext}`
    })
    .filter((ext) => ext.length > 0),
)
const acceptTypes = computed(() => normalizedExtensions.value.join(','))
const allowedExtensionsLabel = computed(() =>
  normalizedExtensions.value.length ? normalizedExtensions.value.join(' / ') : t('saves.anyFile'),
)

// 上传队列存在全局 store（仅内存）：切到其他菜单后上传继续，切回来仍能看到进度。
const tasks = computed(() => uploads.tasks)
const activeCount = computed(() => uploads.activeCount)
const doneCount = computed(() => uploads.doneCount)
const queueVisible = ref(false)

// 存档列表分页：系统默认每页 10 条
const query = reactive({ page: 1, pageSize: 10 })

const drawerVisible = ref(false)
const versionsLoading = ref(false)
const versions = ref<Version[]>([])
const currentFile = ref<SaveRow | null>(null)
// 版本抽屉（二级存档管理）分页：同样默认每页 10 条
const versionsQuery = reactive({ page: 1, pageSize: 10 })
const versionsTotal = ref(0)

const deleteVisible = ref(false)
const deleteAll = ref(false)
const deleting = ref<SaveRow | null>(null)
const saving = ref(false)

function sourceLabel(source: string) {
  if (source === 'mod') return t('saves.sourceMod')
  if (source === 'admin') return t('saves.sourceAdmin')
  return t('saves.sourceUser')
}

async function load() {
  loading.value = true
  try {
    const [saves, stats] = await Promise.all([
      unwrap<SaveList>(
        api.get('/user/saves', { params: { page: query.page, pageSize: query.pageSize } }),
      ),
      unwrap<{ maxFileSize?: number; allowedExtensions?: string[] }>(api.get('/user/stats')),
    ])
    // 删除后当前页可能已空：回退到最后一页重拉，避免出现空页
    if (!saves.files?.length && (saves.total ?? 0) > 0 && query.page > 1) {
      query.page = Math.ceil((saves.total ?? 0) / query.pageSize)
      return load()
    }
    data.value = saves
    if (stats?.maxFileSize && stats.maxFileSize > 0) maxFileSize.value = stats.maxFileSize
    if (stats?.allowedExtensions) allowedExtensions.value = stats.allowedExtensions
  } catch (error) {
    showError(error)
  } finally {
    loading.value = false
  }
}

function pickFile() {
  fileInput.value?.click()
}

// 用户可在系统文件框里切到“所有文件”，所以选中后仍按服务端配置再校验一次。
function isAllowedFile(file: File) {
  const extensions = normalizedExtensions.value
  if (!extensions.length) return true
  const lowerName = file.name.toLowerCase()
  return extensions.some((ext) => lowerName.endsWith(ext))
}

function onFilePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  const unsupported = files.filter((file) => !isAllowedFile(file))
  const supported = files.filter((file) => isAllowedFile(file))
  if (unsupported.length) {
    ElMessage.error(
      t('saves.unsupportedBatch', { n: unsupported.length, ext: allowedExtensionsLabel.value }),
    )
  }
  if (!supported.length) return
  const skipped = uploads.enqueue(supported, maxFileSize.value)
  if (skipped) {
    ElMessage.error(
      t('saves.tooLargeBatch', { n: skipped, size: formatBytes(maxFileSize.value) }),
    )
  }
}

function progressStatus(task: UploadTask): 'success' | 'exception' | undefined {
  if (task.status === 'success') return 'success'
  if (task.status === 'error') return 'exception'
  return undefined
}

function statusLabel(task: UploadTask) {
  if (task.status === 'pending') return t('saves.uploadQueuePending')
  if (task.status === 'uploading') return t('saves.uploadQueueUploading')
  if (task.status === 'success') return t('saves.uploadQueueSuccess')
  return t('saves.uploadQueueFailed')
}

// 页面停留期间，某批上传完成时刷新列表；页面切走时 watch 会停止，回来由 onMounted 拉取。
watch(
  () => uploads.reloadTick,
  () => void load(),
)

async function downloadBlob(url: string, filename: string) {
  const response = await api.get(url, { responseType: 'blob' })
  const blob = new Blob([response.data], { type: 'application/octet-stream' })
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  link.click()
  URL.revokeObjectURL(objectUrl)
}

async function downloadCurrent(row: SaveRow) {
  if (!row.currentVersionId) return
  try {
    await downloadBlob(
      `/user/saves/${encodeURIComponent(row.fileName)}/versions/${row.currentVersionId}/download`,
      row.fileName,
    )
  } catch (error) {
    showError(error)
  }
}

async function loadVersions() {
  if (!currentFile.value) return
  versionsLoading.value = true
  try {
    const result = await unwrap<{ versions: Version[]; total?: number }>(
      api.get(`/user/saves/${encodeURIComponent(currentFile.value.fileName)}/versions`, {
        params: { page: versionsQuery.page, pageSize: versionsQuery.pageSize },
      }),
    )
    // 数据变化后页码可能越界：回退到最后一页重拉
    if (!result.versions?.length && (result.total ?? 0) > 0 && versionsQuery.page > 1) {
      versionsQuery.page = Math.ceil((result.total ?? 0) / versionsQuery.pageSize)
      return loadVersions()
    }
    versions.value = result.versions
    versionsTotal.value = result.total ?? result.versions.length
  } catch (error) {
    showError(error)
  } finally {
    versionsLoading.value = false
  }
}

function openVersions(row: SaveRow) {
  currentFile.value = row
  versionsQuery.page = 1
  drawerVisible.value = true
  loadVersions()
}

async function downloadVersion(version: Version) {
  if (!currentFile.value) return
  try {
    await downloadBlob(
      `/user/saves/${encodeURIComponent(currentFile.value.fileName)}/versions/${version.id}/download`,
      `${version.seq}_${currentFile.value.fileName}`,
    )
  } catch (error) {
    showError(error)
  }
}

async function rollback(version: Version) {
  if (!currentFile.value) return
  try {
    await ElMessageBox.confirm(
      t('saves.rollbackConfirm', { name: currentFile.value.fileName, seq: version.seq }),
      t('saves.rollbackTitle'),
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    await unwrap(
      api.post(
        `/user/saves/${encodeURIComponent(currentFile.value.fileName)}/versions/${version.id}/rollback`,
      ),
    )
    ElMessage.success(t('saves.rolledBack', { seq: version.seq }))
    drawerVisible.value = false
    load()
  } catch (error) {
    showError(error)
  }
}

function openDelete(row: SaveRow) {
  deleting.value = row
  deleteAll.value = false
  deleteVisible.value = true
}

async function submitDelete() {
  if (!deleting.value) return
  saving.value = true
  try {
    const result = await unwrap<{ freedBytes: number }>(
      api.delete(`/user/saves/${encodeURIComponent(deleting.value.fileName)}`, {
        params: { deleteVersions: deleteAll.value },
      }),
    )
    ElMessage.success(t('saves.deleted', { size: formatBytes(result.freedBytes) }))
    deleteVisible.value = false
    load()
  } catch (error) {
    showError(error)
  } finally {
    saving.value = false
  }
}

onMounted(load)

// apiBase 仅用于类型完整，实际请求走 axios 实例
void apiBase
</script>

<style scoped>
.upload-queue-trigger {
  position: relative;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--dsp-surface);
  color: var(--el-color-primary);
  cursor: pointer;
}
.upload-queue-trigger:hover {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.upload-queue-badge {
  position: absolute;
  top: -7px;
  right: -8px;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 9px;
  background: var(--dsp-brand);
  color: var(--dsp-on-brand);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  font-weight: 600;
  box-shadow: 0 0 0 2px var(--dsp-surface);
}
.upload-queue-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  margin-bottom: 8px;
}
.upload-queue-header span {
  font-size: 12px;
}
.upload-queue-empty {
  padding: 20px 0;
  text-align: center;
  font-size: 12px;
  color: var(--dsp-muted);
}
.upload-queue-list {
  max-height: 320px;
  overflow-y: auto;
}
.upload-queue-item {
  padding: 8px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
.upload-queue-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
  font-size: 12px;
}
.upload-queue-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upload-queue-pct {
  color: var(--dsp-muted);
  font-variant-numeric: tabular-nums;
}
.upload-queue-meta {
  margin-top: 4px;
  font-size: 11px;
  color: var(--dsp-muted);
}
.upload-queue-footer {
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 4px;
}
</style>
