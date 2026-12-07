<script setup lang="ts">
defineProps<{
  total: number
  pageStart: number
  pageEnd: number
  currentPage: number
  totalPages: number
  top?: boolean
}>()

const emit = defineEmits<{ 'update:currentPage': [page: number] }>()
</script>

<template>
  <div class="bug-pagination" :class="{ 'bug-pagination-top': top }">
    <span>第 {{ pageStart }}-{{ pageEnd }} 条，共 {{ total }} 条</span>
    <div>
      <button type="button" :disabled="currentPage <= 1" @click="emit('update:currentPage', currentPage - 1)">上一页</button>
      <strong>{{ currentPage }} / {{ totalPages }}</strong>
      <button type="button" :disabled="currentPage >= totalPages" @click="emit('update:currentPage', currentPage + 1)">下一页</button>
    </div>
  </div>
</template>
