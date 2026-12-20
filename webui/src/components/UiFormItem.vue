<script setup vapor>
const props = defineProps({
  label: String,
  required: Boolean,
  /** 校验错误文字 */
  error: { type: [String, Boolean], default: '' },
  hint: String,
  /** 横向布局时的标签宽度 */
  labelWidth: String,
  inline: Boolean,
})
</script>

<template>
  <div class="ui-form-item" :class="{ 'is-error': !!error, 'is-inline': inline }">
    <label v-if="label" class="ui-form-item__label" :style="labelWidth ? { width: labelWidth, flex: '0 0 ' + labelWidth } : null">
      <span v-if="required" class="ui-form-item__req">*</span>{{ label }}
    </label>
    <div class="ui-form-item__control">
      <slot />
      <div v-if="error && typeof error === 'string'" class="ui-form-item__error">{{ error }}</div>
      <div v-else-if="hint" class="ui-form-item__hint">{{ hint }}</div>
    </div>
  </div>
</template>
