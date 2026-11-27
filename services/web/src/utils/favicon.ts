//! 用户级 Favicon：默认「戴森云 · 星云紫」方案，登录后按用户保存的 SVG + 配色替换标签图标。
//! 与 docs/favicon-demo 的配色器共用同一套占位符语法 `$[名称:#RRGGBB]`。
//! 注意：不用 ${}，避免与 vue-i18n 消息格式冲突；[] 无特殊含义，文案中可直接展示。

export interface FaviconColors {
  svg: string
  colors: Record<string, string>
}

/** 登录前 / 未设置用户使用的默认方案：戴森云 · 星云紫。 */
export const DEFAULT_FAVICON: FaviconColors = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(-25 32 32)" fill="none" stroke="#ffffff" stroke-width="7"/>' +
    '<ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(-25 32 32)" fill="none" stroke="$[轨道:#7C3AED]" stroke-width="3.5"/>' +
    '<circle cx="32" cy="32" r="12" fill="$[星球:#C084FC]" stroke="#ffffff" stroke-width="2.5"/>' +
    '<circle cx="52" cy="22" r="4" fill="#ffffff" stroke="$[轨道:#7C3AED]" stroke-width="2"/>' +
    '</svg>',
  colors: { 星球: '#C084FC', 轨道: '#7C3AED' },
}

const PLACEHOLDER = /\$\[([^:\[\]]+):([^\]]+)\]/g

/** 按首次出现顺序解析占位符；同名占位符共用一个色盘。 */
export function parseColorSlots(svg: string): { name: string; defaultColor: string }[] {
  const slots: { name: string; defaultColor: string }[] = []
  const seen = new Set<string>()
  let match: RegExpExecArray | null
  PLACEHOLDER.lastIndex = 0
  while ((match = PLACEHOLDER.exec(svg)) !== null) {
    const name = match[1].trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    slots.push({ name, defaultColor: normalizeHex(match[2]) || '#888888' })
  }
  return slots
}

export function normalizeHex(value: string): string | null {
  const v = String(value || '').trim().toUpperCase()
  if (/^#[0-9A-F]{3}$/.test(v)) {
    return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]
  }
  return /^#[0-9A-F]{6}$/.test(v) ? v : null
}

/** 轻量过滤用户代码中的脚本与事件属性（图标只作 img/favicon，脚本不会执行）。 */
export function sanitizeSvg(svg: string): string {
  return String(svg || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(["']).*?\1/gi, '')
    .replace(/javascript:/gi, '')
}

/** 把占位符替换为当前色值，生成最终 SVG。 */
export function renderFaviconSvg(config: FaviconColors): string {
  return sanitizeSvg(config.svg).replace(PLACEHOLDER, (_full, name: string, fallback: string) => {
    const key = String(name).trim()
    return config.colors[key] || normalizeHex(fallback) || '#888888'
  })
}

function dataUri(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

/** 动态改写页面 <link rel="icon">；未传配置时恢复默认星云紫。 */
export function applyFavicon(config?: FaviconColors | null): void {
  const svg = renderFaviconSvg(config && config.svg ? config : DEFAULT_FAVICON)
  const uri = dataUri(svg)
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  if (link.href !== uri) link.href = uri
}

/** 供预览组件使用：生成可直接放进 <img src> 的 data URI。 */
export function faviconDataUri(config: FaviconColors): string {
  return dataUri(renderFaviconSvg(config))
}
