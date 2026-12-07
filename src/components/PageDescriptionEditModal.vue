<script setup lang="ts">
import type { Component } from 'vue'
import ColorSwatchPicker from './ColorSwatchPicker.vue'
import { useColorPalette } from '../prototype/useColorPalette'
import { coreText } from '../i18n/coreCopy'
import { PAGE_DESC_FIELDS, type PageDescriptionEditorValue } from '../prototype/pageDescriptionSchema'
import type { DataSource } from '../types/prototype'

const props = defineProps<{
  projectId: string
  screenCode: string
  screenTitle: string
  stateLabel: string
  hasCurrent: boolean
  updatedLabel: string
  selectedSource: DataSource
  remoteSource?: DataSource
  remoteLabel?: string
  sourceOptions: Array<{ source: DataSource; label: string; icon: Component }>
  sourceStatus: string
  sourceAvailable: boolean
  syncing: boolean
  remoteWritable: boolean
  editor: PageDescriptionEditorValue
  actionNotice: string
}>()

const emit = defineEmits<{
  close: []
  save: []
  saveCache: []
  pushSource: []
  selectSource: [source: DataSource]
}>()

const highlightPalette = useColorPalette(`prototype-highlight-colors:${props.projectId}`)

function selectHighlightColor(color: string) {
  props.editor.highlightColor = color
}
</script>

<template>
  <div class="page-description-dialog-backdrop pc-scrim" @click.self="emit('close')">
    <section class="page-description-dialog pc-dialog">
      <div class="page-description-dialog-head">
        <div>
          <p>{{ hasCurrent ? '编辑页面描述' : '新增页面描述' }}</p>
          <span>{{ screenCode }} · {{ screenTitle }}<template v-if="stateLabel"> · {{ stateLabel }}</template></span>
        </div>
        <button type="button" aria-label="关闭页面描述编辑" @click="emit('close')">×</button>
      </div>
      <form class="page-description-form" @submit.prevent="emit('save')">
        <p v-if="!hasCurrent" class="annotation-empty">{{ coreText('pageDescriptionEmpty') }}</p>
        <small v-else-if="updatedLabel" class="page-description-meta">{{ updatedLabel }}</small>
        <div class="page-description-editor-source-row">
          <div class="page-description-source-switcher" aria-label="切换编辑数据源">
            <button
              v-for="option in sourceOptions"
              :key="option.source"
              type="button"
              :class="{ active: selectedSource === option.source }"
              :aria-pressed="selectedSource === option.source"
              @click="emit('selectSource', option.source)"
            >
              <component :is="option.icon" aria-hidden="true" />
              <span>{{ option.label }}</span>
            </button>
          </div>
          <small>{{ sourceStatus }}</small>
        </div>
        <fieldset class="page-description-editor-fields" :disabled="selectedSource === 'local-seed'">
          <label class="page-description-highlight-field">
            <input v-model="editor.highlighted" type="checkbox" />
            <span>重点标注当前状态页</span>
          </label>
          <ColorSwatchPicker
            v-if="editor.highlighted"
            v-model:input="highlightPalette.input.value"
            label="标记颜色"
            :active-color="editor.highlightColor"
            :colors="[...highlightPalette.presetColors, ...highlightPalette.customColors.value]"
            :notice="highlightPalette.notice.value"
            root-class="page-description-highlight-colors"
            swatches-class="page-description-highlight-swatches"
            custom-class="page-description-custom-color"
            @select="selectHighlightColor"
            @add="highlightPalette.addCustomColor(selectHighlightColor)"
          />
          <label v-for="field in PAGE_DESC_FIELDS" :key="field.key">
            <span>{{ field.label }}</span>
            <textarea v-model="editor[field.key]" :placeholder="field.placeholder" />
          </label>
        </fieldset>
        <small v-if="actionNotice" class="page-description-action-notice">{{ actionNotice }}</small>
        <div class="page-description-form-actions" :class="{ 'has-three-actions': selectedSource === 'local-cache' }">
          <button type="button" @click="emit('close')">{{ coreText('annotationCancel') }}</button>
          <button v-if="selectedSource === (remoteSource ?? 'gitee')" type="submit" :disabled="syncing || !remoteWritable">保存到{{ remoteLabel ?? 'Gitee' }}</button>
          <button v-if="selectedSource === 'local-cache'" type="button" @click="emit('saveCache')">保存缓存</button>
          <button
            v-if="selectedSource !== (remoteSource ?? 'gitee')"
            type="button"
            :disabled="syncing || !sourceAvailable || !remoteWritable"
            @click="emit('pushSource')"
          >
            推送到{{ remoteLabel ?? 'Gitee' }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
