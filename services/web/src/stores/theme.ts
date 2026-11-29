import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export type ThemeMode = 'light' | 'dark' | 'system'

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

function prefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY).matches
    : false
}

export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(storedMode())
  const systemDark = ref(prefersDark())
  const isDark = computed(
    () => mode.value === 'dark' || (mode.value === 'system' && systemDark.value),
  )

  let media: MediaQueryList | null = null
  let storageBound = false

  /// 把当前结果同步到 html 节点：Element Plus 暗色变量依赖 html.dark。
  function apply() {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.classList.toggle('dark', isDark.value)
    root.style.colorScheme = isDark.value ? 'dark' : 'light'
  }

  function watchSystem() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || media) return
    media = window.matchMedia(DARK_QUERY)
    const handler = (event: MediaQueryListEvent) => {
      systemDark.value = event.matches
      apply()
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
    apply()
  }

  function init() {
    watchSystem()
    apply()
    if (storageBound || typeof window === 'undefined') return
    storageBound = true
    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return
      const next = storedMode()
      if (next === mode.value) return
      mode.value = next
      apply()
    })
  }

  return { mode, systemDark, isDark, setMode, init }
})
