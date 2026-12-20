<script setup vapor>
import { ref, reactive, watch } from 'vue'
import { characterApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiInput from '../../../components/UiInput.vue'
import UiTextarea from '../../../components/UiTextarea.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import ItemPickerDialog from '../../../components/ItemPickerDialog.vue'
import ItemIcon from '../../../components/ItemIcon.vue'

const props = defineProps({ open: Boolean, characterId: { type: [Number, String], required: true }, characterName: String })
const emit = defineEmits(['update:open', 'done'])
const form = reactive({ title: '', body: '', gold: 0, count: 1, upgrade: 0 })
const item = ref(null)
const errors = reactive({ title: '', gold: '', count: '', upgrade: '' })
const picking = ref(false)
const saving = ref(false)

watch(() => props.open, (v) => {
  if (v) {
    Object.assign(form, { title: 'GM 邮件', body: '', gold: 0, count: 1, upgrade: 0 })
    item.value = null
    Object.keys(errors).forEach((k) => (errors[k] = ''))
  }
})
async function submit() {
  errors.title = !form.title.trim() ? '请输入标题' : form.title.length > 64 ? '最多 64 字' : ''
  errors.gold = !Number.isInteger(form.gold) || form.gold < 0 ? '请输入非负整数' : ''
  errors.count = item.value && (!Number.isInteger(form.count) || form.count < 1) ? '数量至少为 1' : ''
  errors.upgrade = item.value && (!Number.isInteger(form.upgrade) || form.upgrade < 0 || form.upgrade > 31) ? '范围 0~31' : ''
  if (Object.values(errors).some(Boolean)) return
  if (!form.gold && !item.value && !form.body.trim()) return toast.warning('邮件内容、金币、物品至少填写一项')
  saving.value = true
  try {
    await characterApi.mail(props.characterId, {
      title: form.title.trim(), body: form.body, gold: form.gold || 0,
      itemId: item.value ? item.value.id : 0, count: item.value ? form.count : 0, upgrade: item.value ? form.upgrade : 0,
    })
    toast.success('邮件已发送')
    emit('done')
    emit('update:open', false)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiDialog :open="open" :title="'发送邮件' + (characterName ? ' → ' + characterName : '')" width="520px" @update:open="emit('update:open', $event)">
    <UiFormItem label="标题" required :error="errors.title">
      <UiInput v-model="form.title" maxlength="64" :invalid="!!errors.title" />
    </UiFormItem>
    <UiFormItem label="正文">
      <UiTextarea v-model="form.body" :rows="3" maxlength="512" placeholder="可选" />
    </UiFormItem>
    <UiFormItem label="附带金币" :error="errors.gold">
      <UiInput v-model="form.gold" number type="number" min="0" :invalid="!!errors.gold" />
    </UiFormItem>
    <UiFormItem label="附带物品">
      <div class="flex gap-8">
        <template v-if="item">
          <ItemIcon :item="item" :size="32" />
          <span class="flex-1 cell-stack"><b :class="'rarity-' + item.rarity">{{ item.name }}</b><span class="cell-sub mono">#{{ item.id }}</span></span>
          <UiButton size="sm" @click="picking = true">更换</UiButton>
          <UiButton size="sm" type="ghost" @click="item = null">移除</UiButton>
        </template>
        <UiButton v-else icon="plus" @click="picking = true">选择物品</UiButton>
      </div>
    </UiFormItem>
    <div v-if="item" class="form-grid form-grid--2">
      <UiFormItem label="物品数量" :error="errors.count"><UiInput v-model="form.count" number type="number" min="1" :invalid="!!errors.count" /></UiFormItem>
      <UiFormItem label="强化等级" :error="errors.upgrade"><UiInput v-model="form.upgrade" number type="number" min="0" max="31" :invalid="!!errors.upgrade" /></UiFormItem>
    </div>
    <template #footer>
      <UiButton @click="emit('update:open', false)">取消</UiButton>
      <UiButton type="primary" icon="send" :loading="saving" @click="submit">发送</UiButton>
    </template>
  </UiDialog>
  <ItemPickerDialog v-model:open="picking" title="选择邮件附带的物品" @pick="(it) => (item = it)" />
</template>
