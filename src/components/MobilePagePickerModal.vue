<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PrototypeStateOption, ScreenMeta } from '../types/prototype'

const props = defineProps<{
  screens: ScreenMeta[]
  currentScreen: string
  activeStateId?: string
  getStateOptions: (screenId: string) => PrototypeStateOption[]
}>()

const emit = defineEmits<{
  close: []
  openTestCases: []
  selectScreen: [screenId: string]
  selectState: [screenId: string, stateId: string]
}>()

const query = ref('')
const expandedIds = ref<Set<string>>(new Set([props.currentScreen]))

const items = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return props.screens
    .map((screen) => {
      const states = props.getStateOptions(screen.id)
      const stateMatches = states.filter((state) => `${state.label} ${state.id}`.toLowerCase().includes(keyword))
      const screenMatches = !keyword || `${screen.code} ${screen.title} ${screen.subtitle} ${screen.id}`.toLowerCase().includes(keyword)
      return {
        screen,
        states: screenMatches ? states : stateMatches,
        visible: screenMatches || stateMatches.length > 0,
        forceExpanded: Boolean(keyword && stateMatches.length),
      }
    })
    .filter((item) => item.visible)
})

function toggleScreen(screenId: string) {
  const next = new Set(expandedIds.value)
  if (next.has(screenId)) next.delete(screenId)
  else next.add(screenId)
  expandedIds.value = next
}
</script>

<template>
  <div class="mobile-page-picker-backdrop" @click.self="emit('close')">
    <section class="mobile-page-picker">
      <div class="mobile-page-picker-handle" />
      <header class="mobile-page-picker-head">
        <div>
          <h2>快速切换页面</h2>
          <p>选择页面或页面状态，直接进入目标画面</p>
        </div>
        <div class="mobile-page-picker-head-actions">
          <button type="button" @click="emit('openTestCases')">测试用例</button>
          <button type="button" @click="emit('close')">关闭</button>
        </div>
      </header>
      <input v-model="query" class="mobile-page-picker-search" type="search" placeholder="搜索 P 编号、页面或状态" />
      <div class="mobile-page-picker-list">
        <section v-for="item in items" :key="item.screen.id" class="mobile-page-picker-item">
          <button
            type="button"
            class="mobile-page-picker-screen"
            :class="{ active: currentScreen === item.screen.id }"
            @click="item.states.length ? toggleScreen(item.screen.id) : emit('selectScreen', item.screen.id)"
          >
            <span class="mobile-page-picker-code">{{ item.screen.code }}</span>
            <span class="mobile-page-picker-copy">
              <b>{{ item.screen.title }}</b>
              <small>{{ item.screen.subtitle }}</small>
            </span>
            <span v-if="item.states.length" class="mobile-page-picker-count">{{ item.states.length }}</span>
          </button>
          <div v-if="item.states.length && (item.forceExpanded || expandedIds.has(item.screen.id))" class="mobile-page-picker-states">
            <button
              v-for="state in item.states"
              :key="state.id"
              type="button"
              :class="{ active: currentScreen === item.screen.id && activeStateId === state.id }"
              @click="emit('selectState', item.screen.id, state.id)"
            >
              <span />
              {{ state.label }}
            </button>
          </div>
        </section>
      </div>
    </section>
  </div>
</template>
