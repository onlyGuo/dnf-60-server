<script setup vapor>
const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: String,
  rows: { type: Number, default: 4 },
  disabled: Boolean,
  readonly: Boolean,
  maxlength: [Number, String],
  mono: Boolean,
  invalid: Boolean,
  resize: { type: String, default: 'vertical' },
})
const emit = defineEmits(['update:modelValue', 'submit'])
function onKey(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) emit('submit', e)
}
</script>

<template>
  <div class="ui-textarea" :class="{ 'is-mono': mono, 'is-invalid': invalid, 'is-disabled': disabled }">
    <textarea :value="modelValue ?? ''" :placeholder="placeholder" :rows="rows" :disabled="disabled" :readonly="readonly"
      :maxlength="maxlength" :style="{ resize }" spellcheck="false"
      @input="emit('update:modelValue', $event.target.value)" @keydown="onKey"></textarea>
    <span v-if="maxlength" class="ui-textarea__count">{{ (modelValue || '').length }} / {{ maxlength }}</span>
  </div>
</template>
