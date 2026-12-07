<script setup lang="ts">
import { computed } from 'vue'
import type { DisplayScreen } from '../../types/prototype'
import ScreenRenderer from '../../screens/ScreenRenderer.vue'

const props = defineProps<{
  screen: DisplayScreen
  zoom: number
}>()

const PC_THUMB_WIDTH = 640
const PC_THUMB_HEIGHT = 360
const PC_BASE_WIDTH = 1920
const MOBILE_WIDTH = 393
const MOBILE_HEIGHT = 852

const isPc = computed(() => props.screen.platform === 'pc')
const frameStyle = computed(() => {
  const w = isPc.value ? PC_THUMB_WIDTH : MOBILE_WIDTH
  const h = isPc.value ? PC_THUMB_HEIGHT : MOBILE_HEIGHT
  return { width: `${Math.ceil(w * props.zoom) + 2}px`, height: `${Math.ceil(h * props.zoom) + 2}px` }
})
const scale = computed(() => (isPc.value ? (props.zoom * PC_THUMB_WIDTH) / PC_BASE_WIDTH : props.zoom))
</script>

<template>
  <div class="thumb-frame" :class="{ 'pc-thumb-frame': isPc }" :style="frameStyle">
    <div class="thumb-scale" :style="{ transform: `scale(${scale})` }">
      <div v-if="isPc" class="desktop-frame-thumb">
        <div class="desktop-screen-content-thumb">
          <ScreenRenderer v-if="screen.id" :screen="screen" />
        </div>
      </div>
      <div v-else class="phone-screen" style="width: 393px; height: 852px;">
        <div class="status-bar"><span>9:41</span><span>86%</span></div>
        <div class="screen-content" style="height: 100%; overflow: hidden; padding-bottom: 20px;">
          <ScreenRenderer v-if="screen.id" :screen="screen" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.thumb-frame { overflow: hidden; border-radius: 10px; background: #fff; border: 1px solid #e0e0e0; align-self: center; }
.thumb-frame.pc-thumb-frame { border: 2px solid rgb(var(--color-ink)); border-radius: 0; }
.thumb-scale { transform-origin: top left; display: inline-block; }
.thumb-frame .phone-screen { position: relative; overflow: hidden; border-radius: 42px; border: 10px solid rgb(var(--color-device)); background: rgb(var(--color-canvas)); box-shadow: 0 24px 60px rgb(0 0 0 / 0.18); }
.thumb-frame .status-bar { position: absolute; left: 0; top: 0; z-index: 20; display: flex; height: 44px; width: 100%; align-items: center; justify-content: space-between; padding: 8px 28px 0; font-size: 12px; font-weight: 600; color: rgb(var(--color-ink)); }
.thumb-frame .screen-content { position: relative; display: flex; height: 100%; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 56px 20px 20px; }
.thumb-frame .screen-content::-webkit-scrollbar { display: none; }
.thumb-frame .desktop-frame-thumb { position: relative; overflow: hidden; border: 3px solid rgb(var(--color-ink)); background: #fff; width: 1920px; height: 1080px; }
.thumb-frame .desktop-screen-content-thumb { position: absolute; inset: 0; overflow: auto; }
.thumb-frame .desktop-frame-thumb .screen-content { padding: 0; }
</style>
