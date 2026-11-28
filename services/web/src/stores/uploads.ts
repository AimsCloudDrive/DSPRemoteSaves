import { reactive } from 'vue'
import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import { api, showError } from '../api/client'
import i18n from '../i18n'
import { useAuthStore } from './auth'

/// 同时最多上传 3 个存档，其余任务在队列里等待。
const MAX_CONCURRENT_UPLOADS = 3

export type UploadStatus = 'pending' | 'uploading' | 'success' | 'error'
export interface UploadTask {
  id: number
  fileName: string
  size: number
  progress: number
  status: UploadStatus
}
interface QueuedUpload {
  task: UploadTask
  file: File
}

// 待上传队列放模块作用域：不进 Pinia state，避免把 File 对象塞进响应式状态；
// 组件切走/销毁也不影响任务继续跑，回到页面时 task 状态仍在 store 里。
const queue: QueuedUpload[] = []
let taskSeq = 0
let reloadRequested = false

export const useUploadStore = defineStore('uploads', {
  state: () => ({
    /// 上传记录（排队中 / 上传中 / 已完成 / 失败），仅保存在内存中
    tasks: [] as UploadTask[],
    activeCount: 0,
    /// 某批上传结束且有成功项时自增，供当前页面刷新存档列表
    reloadTick: 0,
  }),
  getters: {
    doneCount: (state) =>
      state.tasks.filter((task) => task.status === 'success' || task.status === 'error').length,
  },
  actions: {
    /// 入队并返回因超过单文件上限被跳过的数量。
    enqueue(files: File[], maxBytes: number): number {
      let skipped = 0
      for (const file of files) {
        if (maxBytes > 0 && file.size > maxBytes) {
          skipped++
          continue
        }
        const task = reactive<UploadTask>({
          id: ++taskSeq,
          fileName: file.name,
          size: file.size,
          progress: 0,
          status: 'pending',
        })
        this.tasks.push(task)
        queue.push({ task, file })
      }
      this.pump()
      return skipped
    },
    pump() {
      while (this.activeCount < MAX_CONCURRENT_UPLOADS && queue.length) {
        const item = queue.shift()!
        this.activeCount++
        void this.run(item)
      }
    },
    async run(item: QueuedUpload) {
      const task = item.task
      task.status = 'uploading'
      task.progress = 0
      try {
        await api.put(`/user/saves/${encodeURIComponent(item.file.name)}`, item.file, {
          headers: {
            'Content-Type': 'application/octet-stream',
            Authorization: `Bearer ${useAuthStore().token}`,
          },
          timeout: 0,
          onUploadProgress: (event) => {
            if (event.total) {
              task.progress = Math.min(99, Math.round((event.loaded / event.total) * 100))
            }
          },
        })
        task.progress = 100
        task.status = 'success'
        reloadRequested = true
        // 全局 i18n 取文案：组件卸载后也不依赖 useI18n() 的注入上下文
        ElMessage.success(i18n.global.t('saves.uploadSuccess', { name: task.fileName }))
      } catch (error) {
        task.status = 'error'
        showError(error)
      } finally {
        this.activeCount--
        this.pump()
        // 整批结束后只通知页面刷新一次，避免并发上传时反复请求
        if (reloadRequested && this.activeCount === 0 && queue.length === 0) {
          reloadRequested = false
          this.reloadTick++
        }
      }
    },
    clearFinished() {
      this.tasks = this.tasks.filter(
        (task) => task.status === 'pending' || task.status === 'uploading',
      )
    },
  },
})
