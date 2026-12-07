<script setup lang="ts">
defineProps<{
  label: string
  activeColor?: string
  colors: string[]
  input: string
  notice: string
  rootClass: string
  swatchesClass: string
  customClass: string
}>()

const emit = defineEmits<{
  select: [color: string]
  'update:input': [value: string]
  add: []
}>()
</script>

<template>
  <section :class="rootClass">
    <span>{{ label }}</span>
    <div :class="swatchesClass">
      <button
        v-for="color in colors"
        :key="color"
        type="button"
        :class="{ active: activeColor === color }"
        :style="{ backgroundColor: color }"
        :aria-label="`选择颜色 ${color}`"
        :title="color"
        @click="emit('select', color)"
      />
    </div>
    <div :class="customClass">
      <input
        :value="input"
        type="text"
        maxlength="7"
        placeholder="#12b981"
        @input="emit('update:input', ($event.target as HTMLInputElement).value)"
        @keydown.enter.prevent="emit('add')"
      />
      <button type="button" @click="emit('add')">新增</button>
    </div>
    <small v-if="notice">{{ notice }}</small>
  </section>
</template>
