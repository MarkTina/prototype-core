<script setup lang="ts">
import { computed } from 'vue'
import type { PrototypeRuntimeConfig } from '../core/productAdapter'

const props = defineProps<{ runtimeConfig: PrototypeRuntimeConfig }>()
const emit = defineEmits<{ close: [] }>()

const hasValue = (val: unknown) => (typeof val === 'string' ? Boolean(val.trim()) : val === true)

const groups = computed(() => {
  const { collaboration = {}, oss = {}, auth = {}, environment, tools } = props.runtimeConfig
  const deployment = environment?.deployment ?? {}
  const check = (name: string, val: unknown) => ({ name, configured: hasValue(val) })
  return [
    {
      id: 'gitee', title: 'Gitee 协作',
      items: [
        check('VITE_COLLABORATION_PROVIDER', collaboration.provider),
        check('VITE_COLLABORATION_OWNER', collaboration.owner),
        check('VITE_COLLABORATION_REPO', collaboration.repo),
        check('VITE_COLLABORATION_REMOTE_BRANCH', collaboration.remoteBranch),
        check('VITE_COLLABORATION_PROJECT_ID', collaboration.projectId),
        check('VITE_COLLABORATION_CODE_BRANCH', collaboration.codeBranch),
        check('VITE_COLLABORATION_TOKEN', collaboration.token),
      ],
    },
    {
      id: 'oss', title: '对象存储 OSS',
      items: [
        check('VITE_OSS_BUCKET_IDENTIFIER', oss.bucket),
        check('VITE_OSS_BASE_URL', oss.baseUrl),
        check('VITE_OSS_ACCESS_KEY_ID', oss.accessKeyId),
        check('VITE_OSS_ACCESS_KEY_SECRET', oss.accessKeySecret),
      ],
    },
    {
      id: 'deployment', title: '部署配置',
      items: [
        ['DEPLOY_HOST', deployment.host], ['DEPLOY_PORT', deployment.port],
        ['DEPLOY_USERNAME', deployment.username], ['DEPLOY_PASSWORD', deployment.password],
        ['DEPLOY_PATH', deployment.path], ['DEPLOY_BACKUP_PATH', deployment.backupPath],
      ].map(([name, val]) => ({ name: name as string, configured: val === true })),
    },
    { id: 'auth', title: '原型访问', items: [check('VITE_PROTOTYPE_AUTH_USERNAME', auth.username), check('VITE_PROTOTYPE_AUTH_PASSWORD', auth.password)] },
    { id: 'tools', title: '工具安全', items: [check('VITE_BUG_DELETE_CODE', tools?.bugDeleteCode)] },
  ]
})

const totalCount = computed(() => groups.value.reduce((sum, g) => sum + g.items.length, 0))
const configuredCount = computed(() => groups.value.reduce((sum, g) => sum + g.items.filter((i) => i.configured).length, 0))
const missingCount = computed(() => totalCount.value - configuredCount.value)
</script>

<template>
  <div class="environment-check-backdrop pc-scrim" @click.self="emit('close')">
    <section class="environment-check-panel pc-dialog" role="dialog" aria-modal="true" aria-labelledby="environment-check-title">
      <header>
        <div>
          <h2 id="environment-check-title">环境变量检查</h2>
          <p :class="{ 'has-missing': missingCount > 0 }">
            {{ configuredCount }} / {{ totalCount }} 已配置<template v-if="missingCount"> · 缺失 {{ missingCount }} 项</template>
          </p>
        </div>
        <button type="button" aria-label="关闭环境变量检查" @click="emit('close')">×</button>
      </header>
      <div class="environment-check-groups">
        <section v-for="group in groups" :key="group.id">
          <h3>{{ group.title }}</h3>
          <div v-for="item in group.items" :key="item.name" class="environment-check-row" :class="{ missing: !item.configured }">
            <span aria-hidden="true">{{ item.configured ? '✓' : '✕' }}</span>
            <code>{{ item.name }}</code>
            <b>{{ item.configured ? '已配置' : '请配置' }}</b>
          </div>
        </section>
      </div>
      <footer>仅检查配置是否存在，不读取、展示或记录任何配置值。</footer>
    </section>
  </div>
</template>
