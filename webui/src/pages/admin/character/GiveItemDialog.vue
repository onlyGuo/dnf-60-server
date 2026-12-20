<script setup vapor>
import { ref, reactive, computed, watch } from 'vue'
import { characterApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { GRADES, rarityName } from '../../../utils/constants.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiInput from '../../../components/UiInput.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiEmpty from '../../../components/UiEmpty.vue'
import ItemPicker from '../../../components/ItemPicker.vue'
import ItemIcon from '../../../components/ItemIcon.vue'
import UiIcon from '../../../components/UiIcon.vue'

const props = defineProps({
  open: Boolean,
  characterId: { type: [Number, String], required: true },
  characterName: String,
  online: Boolean,
})
const emit = defineEmits(['update:open', 'done'])

const item = ref(null)
const form = reactive({ count: 1, upgrade: 0, grade: 4 })
const errors = reactive({ count: '', upgrade: '' })
const saving = ref(false)
const gradeOptions = GRADES.map((n, i) => ({ label: n, value: i }))

/** 是否装备：目录给出了装备类型 / 穿戴部位 / 耐久时按装备处理 */
const isEquip = computed(() => {
  const it = item.value
  if (!it) return false
  if (it.manual) return true
  if (it.kind) return it.kind === 'equipment'
  // 后端 wearSlot 为数字，-1 表示不可穿戴；category 为英文 key（weapon / armor / accessory …）
  const slot = typeof it.wearSlot === 'number' ? it.wearSlot >= 0 : !!it.wearSlot
  return !!(slot || it.durability > 0 || /^(weapon|armor|accessory|title|avatar|creature|artifact|equipOther)$|equip|装备|武器|防具|首饰/i.test(String(it.category || '')))
})
const maxCount = computed(() => (item.value?.stackLimit > 1 ? item.value.stackLimit : isEquip.value ? 1 : 9999))

watch(() => props.open, (v) => {
  if (v) {
    item.value = null
    Object.assign(form, { count: 1, upgrade: 0, grade: 4 })
  }
})
function pick(it) {
  item.value = it
  form.count = 1
}
async function submit() {
  if (!item.value) return toast.warning('请先选择物品')
  errors.count = !Number.isInteger(form.count) || form.count < 1 ? '数量至少为 1' : form.count > maxCount.value && !item.value.manual ? '最多 ' + maxCount.value : ''
  errors.upgrade = !Number.isInteger(form.upgrade) || form.upgrade < 0 || form.upgrade > 31 ? '范围 0~31' : ''
  if (errors.count || errors.upgrade) return
  saving.value = true
  try {
    const body = { itemId: item.value.id, count: form.count, upgrade: isEquip.value ? form.upgrade : 0, grade: isEquip.value ? form.grade : 0 }
    const r = await characterApi.giveItem(props.characterId, body)
    toast.success(`已发放「${item.value.name}」×${form.count}` + (r?.result ? '：' + r.result : props.online ? '' : '（离线角色由脚本决定投递方式，默认邮件）'))
    emit('done')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiDialog :open="open" :title="'发放物品' + (characterName ? ' → ' + characterName : '')" width="1000px" @update:open="emit('update:open', $event)">
    <div class="give-item">
      <div class="give-item__picker">
        <ItemPicker v-if="open" :selected-id="item?.id ?? null" @pick="pick" />
      </div>
      <div class="give-item__form">
        <UiEmpty v-if="!item" icon="gift" text="从左侧选择要发放的物品" compact />
        <template v-else>
          <div class="give-item__sel">
            <ItemIcon :item="item" :size="48" />
            <div class="flex-1 cell-stack">
              <b :class="'rarity-' + item.rarity">{{ item.name }}</b>
              <span class="cell-sub mono">#{{ item.id }}</span>
              <span class="cell-sub">
                <template v-if="item.rarity !== undefined && item.rarity !== null">{{ rarityName(item.rarity) }}</template>
                <template v-if="item.minLevel"> · Lv{{ item.minLevel }}</template>
                <template v-if="String(item.equipType || '').replace(/^\[|\]$/g, '')"> · {{ String(item.equipType).replace(/^\[|\]$/g, '') }}</template>
              </span>
            </div>
          </div>
          <UiFormItem label="数量" :error="errors.count" :hint="item.stackLimit > 1 ? '最大堆叠 ' + item.stackLimit : ''">
            <UiInput v-model="form.count" number type="number" min="1" :max="maxCount" :invalid="!!errors.count" />
          </UiFormItem>
          <template v-if="isEquip">
            <UiFormItem label="品级" hint="装备默认最上级">
              <UiSelect v-model="form.grade" :options="gradeOptions" />
            </UiFormItem>
            <UiFormItem label="强化等级" :error="errors.upgrade">
              <UiInput v-model="form.upgrade" number type="number" min="0" max="31" :invalid="!!errors.upgrade">
                <template #prefix><span class="muted">+</span></template>
              </UiInput>
            </UiFormItem>
          </template>
          <div class="notice" :class="online ? 'notice--success' : 'notice--info'">
            <UiIcon :name="online ? 'zap' : 'mail'" :size="14" />
            <span>{{ online ? '角色在线：物品直接放入背包并即时推送。' : '角色离线：交给 gm.giveItem 处理（默认写入邮件，上线后领取）。' }}</span>
          </div>
        </template>
      </div>
    </div>
    <template #footer>
      <UiButton @click="emit('update:open', false)">关闭</UiButton>
      <UiButton type="primary" icon="gift" :loading="saving" :disabled="!item" @click="submit">发放</UiButton>
    </template>
  </UiDialog>
</template>
