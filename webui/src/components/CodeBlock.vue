<script setup vapor>
import { ref } from 'vue'
import { copyText } from '../utils/format.js'
import { toast } from '../stores/toast.js'
import UiIcon from './UiIcon.vue'

/** 带标题栏与复制按钮的代码块（纯文本，不做高亮） */
const props = defineProps({
  code: { type: String, default: '' },
  /** 标题栏左侧文字，例如 bash、~/.cursor/mcp.json */
  label: String,
  /** 复制时使用的文本（缺省为 code） */
  copy: String,
  wrap: Boolean,
})
const copied = ref(false)
let t = 0
async function doCopy() {
  if (await copyText(props.copy ?? props.code)) {
    copied.value = true
    clearTimeout(t)
    t = setTimeout(() => (copied.value = false), 1600)
  } else {
    toast.error('复制失败，请手动选择文本复制')
  }
}
</script>

<template>
  <div class="code-box" :class="{ 'is-wrap': wrap }">
    <div class="code-box__bar">
      <span class="code-box__label">{{ label || '' }}</span>
      <button type="button" class="code-box__copy" :class="{ 'is-done': copied }" @click="doCopy">
        <UiIcon :name="copied ? 'check' : 'copy'" :size="13" />{{ copied ? '已复制' : '复制' }}
      </button>
    </div>
    <pre class="code-box__pre"><code>{{ code }}</code></pre>
  </div>
</template>
