import type { CSSProperties } from 'vue'
import type {
  DesignColorKey,
  PrototypeThemeConfig,
  StoredTheme,
  ThemeColorKey,
  ThemeId,
  ThemePreset,
  ThemeRadiusKey,
  ThemeShadowKey,
  ThemeSpacingKey,
  ThemeTypographyKey,
} from '../types/prototype'

export const defaultThemeColors: Record<ThemeColorKey, string> = {
  ocean: '#1d1d1f', ink: '#1d1d1f', muted: '#747579', line: '#e2e2e7',
  canvas: '#f5f5f7', soft: '#f1f2f4', panel: '#ffffff', success: '#22c55e',
  warning: '#f59e0b', danger: '#c93c37', dark: '#232326', device: '#1d1d1f', head: '#f5f5f7',
}

export const defaultDesignColors: Record<DesignColorKey, string> = {
  primary: '#0066cc', primaryFocus: '#0071e3', primaryOnDark: '#2997ff',
  canvas: '#ffffff', canvasParchment: '#f5f5f7', surfacePearl: '#fafafc',
  surfaceTile1: '#272729', surfaceTile2: '#2a2a2c', surfaceTile3: '#252527',
  surfaceBlack: '#000000', surfaceChipTranslucent: '#d2d2d7',
  ink: '#1d1d1f', body: '#1d1d1f', bodyOnDark: '#ffffff', bodyMuted: '#cccccc',
  inkMuted80: '#333333', inkMuted48: '#7a7a7a', dividerSoft: '#f0f0f0', hairline: '#e0e0e0',
  success: '#22c55e', warning: '#f59e0b', danger: '#c93c37',
}

const defaultTypography: Record<ThemeTypographyKey, string> = {
  displayFamily: '"SF Pro Display", system-ui, -apple-system, sans-serif',
  bodyFamily: '"SF Pro Text", system-ui, -apple-system, sans-serif',
  heroSize: '56px', displayLgSize: '40px', displayMdSize: '34px', leadSize: '28px',
  bodySize: '17px', captionSize: '14px', finePrintSize: '12px',
  displayWeight: '600', bodyWeight: '400', lightWeight: '300', bodyLineHeight: '1.47',
}

const defaultRadius: Record<ThemeRadiusKey, string> = {
  none: '0px', xs: '5px', sm: '8px', md: '11px', lg: '18px', pill: '9999px',
}

const defaultSpacing: Record<ThemeSpacingKey, string> = {
  xs: '8px', sm: '12px', md: '17px', lg: '24px', xl: '32px', section: '80px',
}

const defaultShadow: Record<ThemeShadowKey, string> = {
  product: 'rgba(0, 0, 0, 0.22) 3px 5px 30px 0',
  soft: '0 16px 40px rgba(17, 24, 39, 0.08)',
}

type ThemeConfigInput = {
  colors?: Partial<Record<ThemeColorKey, string>>
  designColors?: Partial<Record<DesignColorKey, string>>
  typography?: Partial<Record<ThemeTypographyKey, string>>
  radius?: Partial<Record<ThemeRadiusKey, string>>
  spacing?: Partial<Record<ThemeSpacingKey, string>>
  shadow?: Partial<Record<ThemeShadowKey, string>>
}

export function createThemeConfig(partial: ThemeConfigInput = {}): PrototypeThemeConfig {
  return {
    colors: { ...defaultThemeColors, ...partial.colors },
    designColors: { ...defaultDesignColors, ...partial.designColors },
    typography: { ...defaultTypography, ...partial.typography },
    radius: { ...defaultRadius, ...partial.radius },
    spacing: { ...defaultSpacing, ...partial.spacing },
    shadow: { ...defaultShadow, ...partial.shadow },
  }
}

function createPalettePreset(
  id: ThemeId,
  nameKey: string,
  descriptionKey: string,
  colors: Partial<Record<ThemeColorKey, string>>,
  extraDesignColors: Partial<Record<DesignColorKey, string>> = {},
): ThemePreset {
  const mappedDesign: Partial<Record<DesignColorKey, string>> = {
    ...(colors.ocean ? { primary: colors.ocean } : {}),
    ...(colors.ink ? { ink: colors.ink, body: colors.ink } : {}),
    ...(colors.muted ? { inkMuted48: colors.muted } : {}),
    ...(colors.line ? { hairline: colors.line } : {}),
    ...(colors.canvas ? { canvasParchment: colors.canvas } : {}),
    ...(colors.soft ? { surfacePearl: colors.soft } : {}),
    ...(colors.panel ? { canvas: colors.panel } : {}),
    ...(colors.success ? { success: colors.success } : {}),
    ...(colors.danger ? { danger: colors.danger } : {}),
    ...(colors.dark ? { surfaceTile3: colors.dark } : {}),
    ...extraDesignColors,
  }
  return { id, nameKey, descriptionKey, ...createThemeConfig({ colors, designColors: mappedDesign }) }
}

export const themePresets: ThemePreset[] = [
  { id: 'default', nameKey: 'themeDefault', descriptionKey: 'themeDefaultDesc', ...createThemeConfig({ designColors: { primary: defaultThemeColors.ocean } }) },
  {
    id: 'apple',
    nameKey: 'themeApple',
    descriptionKey: 'themeAppleDesc',
    ...createThemeConfig({
      colors: {
        ocean: defaultDesignColors.primary, ink: defaultDesignColors.ink, muted: defaultDesignColors.inkMuted48,
        line: defaultDesignColors.hairline, canvas: defaultDesignColors.canvasParchment, soft: defaultDesignColors.surfacePearl,
        panel: defaultDesignColors.canvas, success: defaultDesignColors.success, warning: defaultDesignColors.warning,
        danger: defaultDesignColors.danger, dark: defaultDesignColors.surfaceTile3, device: defaultDesignColors.ink, head: defaultDesignColors.canvasParchment,
      },
    }),
  },
  createPalettePreset('warm', 'themeWarm', 'themeWarmDesc', { ocean: '#2c251d', ink: '#2c251d', muted: '#7b7169', line: '#e5ded5', canvas: '#faf7f1', soft: '#f1ebe2', device: '#2c251d', head: '#f6efe7' }),
  createPalettePreset('calm', 'themeCalm', 'themeCalmDesc', { ocean: '#24445c', ink: '#17242e', muted: '#647682', line: '#d6e0e6', canvas: '#f2f7f9', soft: '#e8f0f4', device: '#24445c', head: '#eef4f7' }),
  createPalettePreset('spotify', 'themeSpotify', 'themeSpotifyDesc', { ocean: '#1ed760', ink: '#ffffff', muted: '#b5b5b5', line: '#424242', canvas: '#121212', soft: '#181818', panel: '#202020', device: '#181818', head: '#252525', success: '#1ed760' }),
  createPalettePreset('meta', 'themeMeta', 'themeMetaDesc', { ocean: '#0064e0', ink: '#1c1e21', muted: '#5d6c7b', line: '#ced0d4', canvas: '#ffffff', soft: '#f1f4f7', success: '#31a24c', danger: '#e41e3f' }, { primaryFocus: '#0064e0' }),
  createPalettePreset('uber', 'themeUber', 'themeUberDesc', { ocean: '#000000', ink: '#000000', muted: '#8c8c8c', line: '#e2e2e2', canvas: '#ffffff', soft: '#efefef', device: '#000000', dark: '#282828' }, { primaryFocus: '#000000' }),
]

export const themeColorFields: Array<{ key: ThemeColorKey; designKey: DesignColorKey; label: string; description: string }> = [
  { key: 'ocean', designKey: 'primary', label: '主操作色', description: '按钮、链接、焦点强调' },
  { key: 'ink', designKey: 'ink', label: '主要文字', description: '标题、正文和深色控件' },
  { key: 'muted', designKey: 'inkMuted48', label: '次级文字', description: '说明、禁用和弱提示' },
  { key: 'line', designKey: 'hairline', label: '发丝线', description: '卡片、输入框和分隔线' },
  { key: 'canvas', designKey: 'canvasParchment', label: '页面背景', description: '浅灰画布和分区背景' },
  { key: 'soft', designKey: 'surfacePearl', label: '浅色控件底', description: '次级按钮、轻量容器' },
  { key: 'panel', designKey: 'canvas', label: '面板底色', description: '弹层、卡片和主内容面板' },
  { key: 'success', designKey: 'success', label: '成功状态', description: '成功反馈和通过状态' },
  { key: 'warning', designKey: 'warning', label: '警告状态', description: '版本提醒、同步警告' },
  { key: 'danger', designKey: 'danger', label: '危险状态', description: '错误、删除和冲突' },
  { key: 'dark', designKey: 'surfaceTile3', label: '深色块', description: '深色区域和暗色强调' },
  { key: 'device', designKey: 'ink', label: '设备边框', description: '手机和桌面设备外框' },
  { key: 'head', designKey: 'canvasParchment', label: '顶部浅底', description: '导航和头部浅背景' },
]

export const themeDesignColorFields: Array<{ key: DesignColorKey; label: string; description: string }> = [
  { key: 'primary', label: 'Primary', description: '设计系统主操作色' },
  { key: 'primaryFocus', label: 'Focus', description: '焦点和选中边框' },
  { key: 'primaryOnDark', label: 'On Dark', description: '深色背景链接色' },
  { key: 'canvas', label: 'Canvas', description: '主画布白色' },
  { key: 'canvasParchment', label: 'Parchment', description: '浅灰分区背景' },
  { key: 'ink', label: 'Ink', description: '浅色背景主要文字' },
  { key: 'hairline', label: 'Hairline', description: '1px 边框' },
  { key: 'surfacePearl', label: 'Pearl', description: '浅色控件填充' },
]

export const themeTypographyFields: Array<{ key: ThemeTypographyKey; label: string; description: string }> = [
  { key: 'bodyFamily', label: '正文字体', description: '正文、按钮和表单字体栈' },
  { key: 'displayFamily', label: '标题字体', description: '标题和展示文字字体栈' },
  { key: 'bodySize', label: '正文字号', description: '默认正文和按钮字号' },
]

export const themeRadiusFields: Array<{ key: ThemeRadiusKey; label: string; description: string }> = [
  { key: 'sm', label: '紧凑圆角', description: '紧凑按钮、内嵌图片' },
  { key: 'lg', label: '卡片圆角', description: '卡片和网格容器' },
  { key: 'pill', label: '胶囊圆角', description: '主按钮、搜索框和芯片' },
]

export const themeCopy: Record<string, { name: string; description: string }> = {
  themeDefault: { name: '默认', description: '沿用当前内核配色' },
  themeApple: { name: 'Apple DS', description: '按 DESIGN.md 映射的设计系统' },
  themeWarm: { name: '暖色', description: '柔和米色原型评审风格' },
  themeCalm: { name: '冷静', description: '低饱和蓝灰风格' },
  themeSpotify: { name: 'Spotify', description: '深色高对比预设' },
  themeMeta: { name: 'Meta', description: '蓝色产品工具风格' },
  themeUber: { name: 'Uber', description: '黑白高对比预设' },
  themeCustom: { name: '自定义', description: '来自面板编辑或 JSON 导入' },
}

export function isHexColor(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value)
}

function hexToRgbTriplet(hex: string) {
  const numeric = Number.parseInt(hex.replace('#', ''), 16)
  if (Number.isNaN(numeric)) return '0 0 0'
  return `${(numeric >> 16) & 255} ${(numeric >> 8) & 255} ${numeric & 255}`
}

function camelToKebab(value: string) {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

function applyStringOverrides<K extends string>(base: Record<K, string>, raw: Partial<Record<string, unknown>> | undefined, valid: (key: string, val: string) => boolean) {
  const next = { ...base }
  Object.entries(raw ?? {}).forEach(([key, value]) => {
    if (key in next && typeof value === 'string' && valid(key, value)) next[key as K] = value.trim()
  })
  return next
}

export function mergeThemeFromStored(storedTheme: StoredTheme): PrototypeThemeConfig {
  const colors = applyStringOverrides(defaultThemeColors, storedTheme.colors, (_k, v) => isHexColor(v))
  const designColors = applyStringOverrides(defaultDesignColors, storedTheme.designColors, (_k, v) => isHexColor(v))
  themeColorFields.forEach((field) => {
    if (!storedTheme.designColors?.[field.designKey]) designColors[field.designKey] = colors[field.key]
  })
  const nonEmpty = (_k: string, v: string) => Boolean(v.trim())
  return {
    colors,
    designColors,
    typography: applyStringOverrides(defaultTypography, storedTheme.typography, nonEmpty),
    radius: applyStringOverrides(defaultRadius, storedTheme.radius, nonEmpty),
    spacing: applyStringOverrides(defaultSpacing, storedTheme.spacing, nonEmpty),
    shadow: applyStringOverrides(defaultShadow, storedTheme.shadow, nonEmpty),
  }
}

export function buildThemeStyle(theme: PrototypeThemeConfig): CSSProperties {
  const entries: Array<[string, string]> = []
  Object.entries(theme.colors).forEach(([k, v]) => entries.push([`--color-${k}`, hexToRgbTriplet(v)]))
  Object.entries(theme.designColors).forEach(([k, v]) => entries.push([`--ds-color-${camelToKebab(k)}`, hexToRgbTriplet(v)]))
  Object.entries(theme.typography).forEach(([k, v]) => entries.push([`--ds-font-${camelToKebab(k)}`, v]))
  Object.entries(theme.radius).forEach(([k, v]) => entries.push([`--ds-rounded-${camelToKebab(k)}`, v]))
  Object.entries(theme.spacing).forEach(([k, v]) => entries.push([`--ds-spacing-${camelToKebab(k)}`, v]))
  Object.entries(theme.shadow).forEach(([k, v]) => entries.push([`--ds-shadow-${camelToKebab(k)}`, v]))
  return Object.fromEntries(entries)
}
