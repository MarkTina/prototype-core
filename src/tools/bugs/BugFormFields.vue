<script setup lang="ts">
import type { BugOwnerRole, BugSeverity, BugSourceSide, BugType } from './types'

export interface BugCoreFormState {
  title: string
  type: BugType
  severity: BugSeverity
  sourceSide: BugSourceSide
  sourceSideVersion: string
  ownerRoles: BugOwnerRole[]
  description: string
}

const props = defineProps<{
  form: BugCoreFormState
  bugTypes: BugType[]
  bugSeverities: BugSeverity[]
  bugSourceSides: BugSourceSide[]
  bugOwnerRoles: BugOwnerRole[]
  disabled?: boolean
  titlePlaceholder?: string
  descriptionPlaceholder?: string
}>()

function toggleOwnerRole(role: BugOwnerRole, checked: boolean) {
  if (checked) {
    if (!props.form.ownerRoles.includes(role)) props.form.ownerRoles = [...props.form.ownerRoles, role]
  } else if (props.form.ownerRoles.length > 1) {
    props.form.ownerRoles = props.form.ownerRoles.filter((item) => item !== role)
  }
}
</script>

<template>
  <label>
    <span>标题</span>
    <input v-model="form.title" type="text" :placeholder="titlePlaceholder" :disabled="disabled" />
  </label>
  <div class="bug-form-row">
    <label>
      <span>类型</span>
      <select v-model="form.type" :disabled="disabled">
        <option v-for="type in bugTypes" :key="type" :value="type">{{ type }}</option>
      </select>
    </label>
    <label>
      <span>等级</span>
      <select v-model="form.severity" :disabled="disabled">
        <option v-for="severity in bugSeverities" :key="severity" :value="severity">{{ severity }}</option>
      </select>
    </label>
    <label>
      <span>发生侧</span>
      <select v-model="form.sourceSide" :disabled="disabled">
        <option v-for="side in bugSourceSides" :key="side" :value="side">{{ side }}</option>
      </select>
    </label>
    <label>
      <span>发生侧版本</span>
      <input v-model="form.sourceSideVersion" type="text" list="bug-source-side-version-options" placeholder="如 iOS 1.2.3 / 后端 2026.06" :disabled="disabled" />
    </label>
    <div class="bug-field">
      <span class="bug-field-label">归属</span>
      <details class="bug-owner-picker" :class="{ 'is-disabled': disabled }">
        <summary @click="disabled && $event.preventDefault()">{{ form.ownerRoles.join('、') }}</summary>
        <div class="bug-owner-options">
          <label v-for="role in bugOwnerRoles" :key="role">
            <input
              type="checkbox"
              :value="role"
              :checked="form.ownerRoles.includes(role)"
              :disabled="disabled || (form.ownerRoles.length === 1 && form.ownerRoles[0] === role)"
              @change="toggleOwnerRole(role, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ role }}</span>
          </label>
        </div>
      </details>
    </div>
  </div>
  <label>
    <span>问题描述</span>
    <textarea v-model="form.description" :placeholder="descriptionPlaceholder" :disabled="disabled" />
  </label>
</template>
