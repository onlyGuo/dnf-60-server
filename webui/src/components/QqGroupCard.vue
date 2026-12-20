<script setup vapor>
import { ref } from 'vue'
import { copyText } from '../utils/format.js'
import { toast } from '../stores/toast.js'
import { qqGroup, qqPhrase, cardTitle } from '../content/letter.js'
import UiIcon from './UiIcon.vue'

/** 加群卡片：群号一键复制 + 进群暗号（门户使用） */
const props = defineProps({
  /** 紧凑版（首页侧栏） */
  compact: Boolean,
})
const copied = ref('')
let t = 0
async function copy(kind, v) {
  if (!(await copyText(v))) { toast.error('复制失败，请手动输入'); return }
  copied.value = kind
  clearTimeout(t)
  t = setTimeout(() => (copied.value = ''), 1800)
  toast.success(kind === 'group' ? 'QQ 群号已复制：' + v : '暗号已复制')
}
</script>

<template>
  <div class="qq-card" :class="{ 'is-compact': compact }">
    <div class="qq-card__glow"></div>
    <div class="qq-card__head">
      <span class="qq-card__icon"><UiIcon name="users" :size="compact ? 18 : 22" /></span>
      <div>
        <div class="qq-card__title">{{ cardTitle }}</div>
        <div class="qq-card__sub">QQ 群 · 一起回到阿拉德</div>
      </div>
    </div>
    <button type="button" class="qq-card__num" :title="'点击复制群号 ' + qqGroup" @click="copy('group', qqGroup)">
      <span class="qq-card__digits">{{ qqGroup }}</span>
      <span class="qq-card__copy"><UiIcon :name="copied === 'group' ? 'check' : 'copy'" :size="14" />{{ copied === 'group' ? '已复制' : '复制群号' }}</span>
    </button>
    <div v-if="qqPhrase" class="qq-card__phrase">
      <span class="qq-card__label">进群暗号</span>
      <span class="qq-card__quote">「{{ qqPhrase }}」</span>
      <button type="button" class="qq-card__mini" :title="'复制暗号'" @click="copy('phrase', qqPhrase)"><UiIcon :name="copied === 'phrase' ? 'check' : 'copy'" :size="13" /></button>
    </div>
    <div class="qq-card__hint">打开 QQ → 加好友 / 群 → 搜索群号，申请时填写暗号</div>
  </div>
</template>
