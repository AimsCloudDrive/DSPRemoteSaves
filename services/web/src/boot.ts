//! 系统启动前置数据加载。
//!
//! 进入系统前必须成功加载的数据集中在这里：任一失败则整站进入 error 页面，
//! 并明确列出失败的数据项。新增前置数据时只需往 PRELOAD_TASKS 里追加一项。

import { getPublicKey } from './api/crypto'

export interface BootTask {
  /** i18n key（boot.*），用于 loading / error 页面展示名称 */
  labelKey: string
  /** 加载逻辑，失败直接抛异常 */
  load: () => Promise<void>
}

export interface BootFailure {
  labelKey: string
  messageKey: string
  message: string
}

const PRELOAD_TASKS: BootTask[] = [
  {
    labelKey: 'boot.publicKey',
    load: async () => {
      await getPublicKey(true)
    },
  },
]

/** 启动期依次加载全部前置数据，返回失败项（全部成功时返回空数组）。 */
export async function runBootTasks(): Promise<BootFailure[]> {
  const failures: BootFailure[] = []
  for (const task of PRELOAD_TASKS) {
    try {
      await task.load()
    } catch (err) {
      const e = err as { code?: number; messageKey?: string; message?: string }
      failures.push({
        labelKey: task.labelKey,
        messageKey: e?.messageKey || 'network',
        message: e?.message || '',
      })
    }
  }
  return failures
}

export function bootTaskLabels(): string[] {
  return PRELOAD_TASKS.map((task) => task.labelKey)
}
