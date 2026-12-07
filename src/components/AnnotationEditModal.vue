<script setup lang="ts">
import ColorSwatchPicker from './ColorSwatchPicker.vue'
import { useColorPalette } from '../prototype/useColorPalette'
import { coreText } from '../i18n/coreCopy'

const props = defineProps<{
  projectId: string
  mode: 'create' | 'edit' | 'view'
  title: string
  readonly: boolean
  model: { featureName: string; featureDescription: string; specialNote: string; color?: string }
  authorName: string
}>()

const emit = defineEmits<{
  close: []
  submit: []
  'update:authorName': [value: string]
}>()

const annotationPalette = useColorPalette(`prototype-annotation-colors:${props.projectId}`)

function selectColor(color: string) {
  props.model.color = color
}
</script>

<template>
  <div class="annotation-form-backdrop">
    <form class="annotation-form pc-dialog" @submit.prevent="emit('submit')">
      <h3>{{ title }}</h3>
      <label>
        <span>{{ coreText('annotationFeatureName') }}</span>
        <input
          v-model="model.featureName"
          type="text"
          :readonly="readonly"
          :placeholder="mode === 'create' ? coreText('annotationNamePlaceholder') : undefined"
        />
      </label>
      <label>
        <span>{{ coreText('annotationFeatureDescription') }}</span>
        <textarea
          v-model="model.featureDescription"
          :readonly="readonly"
          :placeholder="mode === 'create' ? coreText('annotationDescPlaceholder') : undefined"
        />
      </label>
      <label>
        <span>{{ coreText('annotationSpecialNote') }}</span>
        <textarea
          v-model="model.specialNote"
          :readonly="readonly"
          :placeholder="mode === 'create' ? coreText('annotationNotePlaceholder') : undefined"
        />
      </label>
      <ColorSwatchPicker
        v-if="!readonly"
        v-model:input="annotationPalette.input.value"
        label="注释点颜色"
        :active-color="model.color"
        :colors="[...annotationPalette.presetColors, ...annotationPalette.customColors.value]"
        :notice="annotationPalette.notice.value"
        root-class="annotation-color-field"
        swatches-class="annotation-color-swatches"
        custom-class="annotation-custom-color"
        @select="selectColor"
        @add="annotationPalette.addCustomColor(selectColor)"
      />
      <label v-if="!readonly">
        <span>{{ coreText('annotationAuthorName') }}</span>
        <input
          :value="authorName"
          type="text"
          :placeholder="coreText('annotationAuthorPlaceholder')"
          @input="emit('update:authorName', ($event.target as HTMLInputElement).value)"
        />
      </label>
      <div class="annotation-form-actions" :class="{ single: readonly }">
        <button type="button" @click="emit('close')">{{ readonly ? coreText('close') : coreText('annotationCancel') }}</button>
        <button
          v-if="!readonly"
          type="submit"
          :disabled="!model.featureName.trim() || !model.featureDescription.trim() || !model.specialNote.trim() || !authorName.trim()"
        >
          {{ coreText('annotationSave') }}
        </button>
      </div>
    </form>
  </div>
</template>
