<script setup vapor>
import { dialogState, closeDialog } from '../stores/dialogs.js'
import UiDialog from './UiDialog.vue'
import UiButton from './UiButton.vue'
import UiInput from './UiInput.vue'
import UiTextarea from './UiTextarea.vue'
import UiIcon from './UiIcon.vue'

function ok(d) {
  if (d.typeToConfirm && d.typed !== d.typeToConfirm) {
    d.error = '请输入「' + d.typeToConfirm + '」以确认'
    return
  }
  if (d.input) {
    const v = d.value
    if (d.input.required && !String(v).trim()) { d.error = '不能为空'; return }
    if (d.input.validate) {
      const err = d.input.validate(v)
      if (err) { d.error = err; return }
    }
    closeDialog(d, v)
    return
  }
  closeDialog(d, true)
}
</script>

<template>
  <template v-for="d in dialogState.list" :key="d.id">
    <UiDialog :open="true" :title="d.title" width="440px" @close="closeDialog(d, false)">
      <div class="ui-confirm">
        <div v-if="!d.input" class="ui-confirm__icon" :class="{ 'is-danger': d.danger }">
          <UiIcon :name="d.danger ? 'alert' : 'help'" :size="22" />
        </div>
        <div class="ui-confirm__main">
          <div v-if="d.message" class="ui-confirm__msg">{{ d.message }}</div>
          <div v-if="d.detail" class="ui-confirm__detail">{{ d.detail }}</div>
          <div v-if="d.input" class="mt-8">
            <div v-if="d.input.label" class="ui-confirm__label">{{ d.input.label }}</div>
            <UiTextarea v-if="d.input.multiline" v-model="d.value" :rows="4" :placeholder="d.input.placeholder" @submit="ok(d)" />
            <UiInput v-else v-model="d.value" autofocus :placeholder="d.input.placeholder" @enter="ok(d)" />
          </div>
          <div v-if="d.typeToConfirm" class="mt-8">
            <div class="ui-confirm__label">请输入 <code>{{ d.typeToConfirm }}</code> 确认</div>
            <UiInput v-model="d.typed" autofocus @enter="ok(d)" />
          </div>
          <div v-if="d.error" class="ui-form-item__error">{{ d.error }}</div>
        </div>
      </div>
      <template #footer>
        <UiButton @click="closeDialog(d, false)">{{ d.cancelText }}</UiButton>
        <UiButton :type="d.danger ? 'danger' : 'primary'" @click="ok(d)">{{ d.confirmText }}</UiButton>
      </template>
    </UiDialog>
  </template>
</template>
