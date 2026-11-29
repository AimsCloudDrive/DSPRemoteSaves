import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'dsp.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function storedMode(): ThemeMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') return value
  } catch {
    /* 隐私模式下 localStorage 不可用时按跟随系统处理 */
  }
  return 'system'
}

/// 始终现读系统偏好，不缓存布尔值，避免事件丢失或跨标签页切换后读到旧值。
/// 注意：浏览器暴露的是自身/系统外观设置；若浏览器被手动设为亮色，Windows 暗色不会透传到这里。
function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

/// 参考实现：手动选择优先；system 时每次都重新解析系统偏好。
function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? systemTheme() : mode
}

export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(storedMode())
  const theme = ref<ResolvedTheme>(resolveTheme(mode.value))
  const isDark = computed(() => theme.value === 'dark')

  let media: MediaQueryList | null = null
  let storageBound = false

  /// data-theme 是业务主题的唯一状态；dark class 供 Element Plus 暗色变量使用。
  function applyTheme(resolved: ResolvedTheme) {
    theme.value = resolved
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme', resolved)
    root.classList.toggle('dark', resolved === 'dark')
    root.style.colorScheme = resolved
  }

  function applyCurrent() {
    applyTheme(resolveTheme(mode.value))
  }

  function watchSystem() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || media) return
    media = window.matchMedia(DARK_QUERY)
    const handler = () => {
      // 仅在「跟随系统」时响应，避免覆盖用户手动选择的亮色/暗色
      if (mode.value !== 'system') return
      applyCurrent()
    }
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handler)
    } else {
      // 兼容旧版 Safari
      media.addListener(handler)
    }
  }

  function setMode(next: ThemeMode) {
    mode.value = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* 存储不可用时仍保留本次会话内的选择 */
    }
    watchSystem()
    applyCurrent()
  }

  function init() {
    watchSystem()
    applyCurrent()
    if (storageBound || typeof window === 'undefined') return
    storageBound = true
    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return
      const next = storedMode()
      if (next === mode.value) return
      mode.value = next
      // 切到 system 时重新读系统偏好，而不是沿用之前的缓存值
      applyCurrent()
    })
  }

  return { mode, theme, isDark, setMode, init }
})
