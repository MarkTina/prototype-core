import { ref } from 'vue'
import { readJsonStorage, writeJsonStorage } from '../utils/dom.mjs'

export const PRESET_PALETTE_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6']

export function useColorPalette(storageKey: string) {
  const stored = readJsonStorage<unknown>(storageKey, [])
  const customColors = ref<string[]>(
    Array.isArray(stored) ? stored.filter((color): color is string => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) : [],
  )
  const input = ref('')
  const notice = ref('')

  function addCustomColor(onSelect: (color: string) => void) {
    const color = input.value.trim().toLowerCase()
    if (!/^#[0-9a-f]{6}$/.test(color)) {
      notice.value = '请输入 #RRGGBB 格式的颜色值'
      return
    }
    customColors.value = [color, ...customColors.value.filter((item) => item !== color)]
    if (!writeJsonStorage(storageKey, customColors.value)) {
      notice.value = '颜色已添加，但本地缓存失败'
      return
    }
    onSelect(color)
    input.value = ''
    notice.value = '已添加并保存到本地'
  }

  return { presetColors: PRESET_PALETTE_COLORS, customColors, input, notice, addCustomColor }
}
