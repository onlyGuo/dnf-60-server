<script setup vapor>
import { ref, onMounted, useSlots } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  type: { type: String, default: 'text' },
  placeholder: String,
  size: { type: String, default: 'md' },
  clearable: Boolean,
  disabled: Boolean,
  readonly: Boolean,
  icon: String,
  /** 输出数字（空字符串输出 null） */
  number: Boolean,
  min: [Number, String],
  max: [Number, String],
  step: [Number, String],
  maxlength: [Number, String],
  invalid: Boolean,
  autofocus: Boolean,
  autocomplete: { type: String, default: 'off' },
  mono: Boolean,
  name: String,
})
const emit = defineEmits(['update:modelValue', 'enter', 'blur', 'focus', 'clear', 'escape'])
const slots = useSlots()
const el = ref(null)
const showPwd = ref(false)

function onInput(e) {
  const v = e.target.value
  if (props.number) emit('update:modelValue', v === '' ? null : Number(v))
  else emit('update:modelValue', v)
}
function clear() {
  emit('update:modelValue', props.number ? null : '')
  emit('clear')
  el.value?.focus()
}
function onKey(e) {
  if (e.key === 'Enter' && !e.isComposing) emit('enter', e)
  else if (e.key === 'Escape') emit('escape', e)
}
onMounted(() => { if (props.autofocus) setTimeout(() => el.value?.focus(), 30) })
defineExpose({ focus: () => el.value?.focus(), select: () => el.value?.select(), el })
</script>

<template>
  <div class="ui-input" :class="['ui-input--' + size, { 'is-disabled': disabled, 'is-invalid': invalid, 'is-mono': mono }]">
    <UiIcon v-if="icon" class="ui-input__icon" :name="icon" :size="14" />
    <slot name="prefix" />
    <input ref="el" class="ui-input__inner" :type="type === 'password' && showPwd ? 'text' : type" :value="modelValue ?? ''"
      :placeholder="placeholder" :disabled="disabled" :readonly="readonly" :min="min" :max="max" :step="step"
      :maxlength="maxlength" :autocomplete="autocomplete" :name="name" spellcheck="false"
      @input="onInput" @keydown="onKey" @blur="emit('blur', $event)" @focus="emit('focus', $event)" />
    <button v-if="clearable && modelValue !== '' && modelValue != null && !disabled" type="button" class="ui-input__clear"
      tabindex="-1" title="清空" @click="clear"><UiIcon name="x" :size="12" /></button>
    <button v-if="type === 'password'" type="button" class="ui-input__clear" tabindex="-1"
      :title="showPwd ? '隐藏密码' : '显示密码'" @click="showPwd = !showPwd"><UiIcon :name="showPwd ? 'eye' : 'lock'" :size="13" /></button>
    <span v-if="slots.suffix" class="ui-input__suffix"><slot name="suffix" /></span>
  </div>
</template>
