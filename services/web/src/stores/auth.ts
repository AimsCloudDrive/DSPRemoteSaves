import { defineStore } from 'pinia'
import axios from 'axios'
import { api, apiBase } from '../api/client'
import { envelopeHeaders, nonce, seal } from '../api/crypto'
import { applyFavicon, type FaviconColors } from '../utils/favicon'

export interface CurrentUser {
  id: string
  userName: string
  email?: string | null
  emailVerified: boolean
  role: 'admin' | 'user'
  status: string
  quotaBytes: number
  usedBytes: number
  reservedBytes: number
  mustChangePassword: boolean
  locale: string
  createdAt: number
  lastLoginAt?: number | null
  faviconColors?: FaviconColors | null
  /// 圆形头像的 PNG data URL；为空表示用户未设置头像。
  avatar?: string | null
}

const TOKEN_KEY = 'dsp.token'
const USER_KEY = 'dsp.user'
// 旧版本按 token 受众（user/admin）分了两套会话；统一门户后清理历史残留。
const LEGACY_AUD_KEY = 'dsp.audience'

function loadUser(): CurrentUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as CurrentUser) : null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: loadUser(),
  }),
  getters: {
    isLoggedIn: (state) => Boolean(state.token),
    /// 是否管理员：完全由后端返回的 role 决定，不再区分 token 受众。
    isAdmin: (state) => state.user?.role === 'admin',
  },
  actions: {
    persist() {
      localStorage.removeItem(LEGACY_AUD_KEY)
      if (this.token) {
        localStorage.setItem(TOKEN_KEY, this.token)
        localStorage.setItem(USER_KEY, JSON.stringify(this.user))
      } else {
        localStorage.removeItem(TOKEN_KEY)
        localStorage.removeItem(USER_KEY)
      }
    },
    applySession(payload: { token: string; user: CurrentUser }) {
      this.token = payload.token
      this.user = payload.user
      this.persist()
      // 登录 / 刷新后立即换成该用户的图标方案；未设置则用默认星云紫。
      applyFavicon(this.user?.faviconColors)
    },
    /// 统一登录入口：/admin/auth/login 不再从前端调用，是否管理员只看返回的 role。
    async login(userName: string, password: string) {
      const sealed = await seal([password])
      const response = await api.post(
        '/auth/login',
        {
          userName,
          password: sealed.values[0],
          timestamp: Date.now(),
          nonce: nonce(),
        },
        { headers: envelopeHeaders(sealed) },
      )
      if (response.data.code !== 0) {
        throw {
          code: response.data.code,
          messageKey: response.data.messageKey,
          message: response.data.message,
        }
      }
      this.applySession(response.data.payload)
      return response.data.payload.user as CurrentUser
    },
    async register(input: {
      userName: string
      email: string
      code: string
      password: string
    }) {
      const sealed = await seal([input.password])
      const response = await api.post(
        '/auth/register',
        {
          userName: input.userName,
          email: input.email,
          code: input.code,
          password: sealed.values[0],
          timestamp: Date.now(),
          nonce: nonce(),
        },
        { headers: envelopeHeaders(sealed) },
      )
      if (response.data.code !== 0) {
        throw {
          code: response.data.code,
          messageKey: response.data.messageKey,
          message: response.data.message,
        }
      }
      this.applySession(response.data.payload)
    },
    async refresh(): Promise<boolean> {
      try {
        const response = await axios.post(
          `${apiBase()}/auth/refresh`,
          {},
          { withCredentials: true, timeout: 15_000 },
        )
        if (response.data?.code === 0) {
          this.applySession(response.data.payload)
          return true
        }
        return false
      } catch {
        this.clear()
        return false
      }
    },
    async fetchMe() {
      if (!this.token) return null
      try {
        const response = await api.get('/auth/me')
        if (response.data.code === 0) {
          this.user = response.data.payload as CurrentUser
          this.persist()
          // 保存配色后调用 fetchMe 会同步刷新当前标签页的图标。
          applyFavicon(this.user.faviconColors)
          return this.user
        }
      } catch {
        /* 拦截器已处理 */
      }
      return this.user
    },
    async setLocale(locale: 'zh-CN' | 'en-US') {
      await api.patch('/auth/me', { locale })
      if (this.user) {
        this.user.locale = locale
        this.persist()
      }
    },
    /// 保存用户级 favicon 配置；成功后回写本地资料并立即替换当前标签页图标。
    async setFaviconColors(config: FaviconColors) {
      await api.patch('/auth/me', { faviconColors: config })
      if (this.user) {
        this.user.faviconColors = config
        this.persist()
      }
      applyFavicon(config)
    },
    /// 保存圆形头像 data URL；传 null 时通知后端清空头像。
    async setAvatar(avatar: string | null) {
      await api.patch('/auth/me', { avatar: avatar ?? '' })
      if (this.user) {
        this.user.avatar = avatar
        this.persist()
      }
    },
    /// 应用启动时按本地资料恢复图标（登录页/任意页面刷新均生效）。
    restoreFavicon() {
      applyFavicon(this.user?.faviconColors)
    },
    async logout() {
      try {
        await api.post('/auth/logout', {})
      } catch {
        /* 即使失败也要清本地状态 */
      }
      this.clear()
    },
    clear() {
      this.token = ''
      this.user = null
      this.persist()
      applyFavicon(null)
    },
  },
})
