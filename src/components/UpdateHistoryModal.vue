<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PrototypeUpdateHistoryItem } from '../core/productAdapter'

const props = defineProps<{
  history: PrototypeUpdateHistoryItem[]
  configured: boolean
}>()

const emit = defineEmits<{ close: [] }>()

const expandedHash = ref(props.history[0]?.hash ?? '')
const latestUpdateTime = computed(() => props.history[0]?.date ?? '暂无记录')

function toggleDetail(hash: string) {
  expandedHash.value = expandedHash.value === hash ? '' : hash
}

function detailLines(item: PrototypeUpdateHistoryItem) {
  return item.details.split('\n').map((line) => line.trim()).filter(Boolean)
}
</script>

<template>
  <div class="pc-scrim fixed inset-0 z-[130] flex items-center justify-center px-4" @click.self="emit('close')">
    <section class="pc-dialog w-full max-w-xl border p-5 text-left" role="dialog" aria-label="更新历史">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="text-lg font-semibold text-ink">更新历史</h2>
          <p class="mt-1 text-xs text-muted">最近一次更新时间：{{ latestUpdateTime }}</p>
        </div>
        <button class="pc-tool-button" type="button" aria-label="关闭更新历史" @click="emit('close')">×</button>
      </div>
      <div class="mt-4 max-h-[60vh] space-y-3 overflow-y-auto pr-1">
        <section v-for="item in history" :key="item.hash" class="overflow-hidden rounded-[16px] bg-soft transition">
          <button type="button" class="w-full p-3 text-left" @click="toggleDetail(item.hash)">
            <div class="flex items-center justify-between gap-3">
              <p class="text-sm font-semibold text-ink">{{ item.date }}</p>
              <div class="flex shrink-0 items-center gap-2">
                <code class="rounded-full bg-panel px-2 py-1 text-xs text-muted">{{ item.hash }}</code>
                <span class="text-sm text-muted transition-transform duration-200" :class="{ 'rotate-180': expandedHash === item.hash }">⌄</span>
              </div>
            </div>
            <p class="mt-2 text-sm leading-5 text-muted">{{ item.message }}</p>
          </button>
          <div v-if="expandedHash === item.hash" class="border-t border-line bg-panel/60 px-3 py-3">
            <div v-if="detailLines(item).length" class="space-y-2">
              <p
                v-for="line in detailLines(item)"
                :key="`${item.hash}-${line}`"
                class="rounded-[12px] bg-panel px-3 py-2 text-xs leading-5 text-muted"
              >
                {{ line }}
              </p>
            </div>
            <p v-else class="rounded-[12px] bg-panel px-3 py-2 text-xs leading-5 text-muted">暂无更多修改细节</p>
          </div>
        </section>
        <p v-if="!history.length" class="rounded-[16px] bg-soft p-3 text-sm text-muted">
          {{ configured ? '暂无提交记录' : '业务侧尚未接入更新历史，请在 PrototypeProductDefinition.updateHistory 中配置' }}
        </p>
      </div>
    </section>
  </div>
</template>
