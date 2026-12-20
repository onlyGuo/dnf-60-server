<script setup vapor>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { catalogApi } from '../api/index.js'
import { catalogState, markItemsUnavailable } from '../stores/catalog.js'
import { RARITIES, RARITY_COLORS, rarityName } from '../utils/constants.js'
import { debounce } from '../utils/format.js'
import UiInput from './UiInput.vue'
import UiSelect from './UiSelect.vue'
import UiButton from './UiButton.vue'
import UiPagination from './UiPagination.vue'
import UiEmpty from './UiEmpty.vue'
import UiSpinner from './UiSpinner.vue'
import UiIcon from './UiIcon.vue'
import ItemIcon from './ItemIcon.vue'

/**
 * 物品选择器（PVF 物品目录）：搜索、分类、等级/稀有度筛选、分页、图标。
 * 目录接口未就绪时降级为手动输入物品 ID。
 */
const props = defineProps({
  selectedId: { type: [Number, null], default: null },
  /** list | grid */
  view: { type: String, default: 'list' },
  pageSize: { type: Number, default: 30 },
  compact: Boolean,
})
const emit = defineEmits(['pick'])

const f = reactive({ q: '', category: null, minLevel: null, maxLevel: null, rarity: null })
const page = ref(1)
const total = ref(0)
const items = ref([])
const loading = ref(false)
const error = ref('')
const categories = ref([])
const showAllCats = ref(false)
const viewMode = ref(props.view)
const manualId = ref(null)

const rarityOptions = RARITIES.map((n, i) => ({ label: n, value: i, color: RARITY_COLORS[i] }))
const visibleCats = computed(() => (showAllCats.value ? categories.value : categories.value.slice(0, 10)))
const catNames = computed(() => new Map(categories.value.map((c) => [c.key, c.name || c.key])))
/** 后端 category 是英文 key（consumable / weapon …），用分类接口的中文名显示 */
const catName = (k) => catNames.value.get(k) || k
/** PVF 枚举值带方括号（[weapon]），显示时去掉 */
const bare = (v) => (typeof v === 'string' ? v.replace(/^\[|\]$/g, '').trim() : '')

let reqSeq = 0
async function load() {
  const id = ++reqSeq
  loading.value = true
  error.value = ''
  try {
    const r = await catalogApi.items({
      q: f.q.trim() || undefined, category: f.category ?? undefined, minLevel: f.minLevel ?? undefined,
      maxLevel: f.maxLevel ?? undefined, rarity: f.rarity ?? undefined, page: page.value, size: props.pageSize,
    })
    if (id !== reqSeq) return
    items.value = Array.isArray(r) ? r : r?.items || []
    total.value = Array.isArray(r) ? r.length : Number(r?.total ?? items.value.length)
    catalogState.items = true
  } catch (e) {
    if (id !== reqSeq) return
    items.value = []
    total.value = 0
    if (e.status === 404 || e.status === 405 || e.status === 0) {
      markItemsUnavailable(e)
      error.value = e.status === 0 ? e.message : '物品目录接口未就绪'
    } else error.value = e.message
  } finally {
    if (id === reqSeq) loading.value = false
  }
}
async function loadCats() {
  try {
    const r = await catalogApi.categories()
    categories.value = Array.isArray(r) ? r : []
  } catch {
    categories.value = []
  }
}
const searchLater = debounce(() => { page.value = 1; load() }, 300)
watch(() => f.q, searchLater)
watch(() => [f.category, f.rarity], () => { page.value = 1; load() })
function applyLevel() { page.value = 1; load() }
function pickCat(k) { f.category = f.category === k ? null : k }
function reset() {
  Object.assign(f, { q: '', category: null, minLevel: null, maxLevel: null, rarity: null })
}
function pickManual() {
  const id = Number(manualId.value)
  if (!id || id < 0) return
  emit('pick', { id, name: '物品 #' + id, manual: true })
}
onMounted(() => { load(); loadCats() })
</script>

<template>
  <div class="item-picker" :class="{ 'is-compact': compact }">
    <div class="item-picker__bar">
      <UiInput v-model="f.q" class="flex-1" icon="search" clearable placeholder="搜索物品名称或 ID" @enter="searchLater.cancel(); page = 1; load()" />
      <UiSelect v-model="f.rarity" :options="rarityOptions" placeholder="稀有度" clearable style="width: 110px" />
      <div class="item-picker__level">
        <UiInput v-model="f.minLevel" number type="number" placeholder="最低级" min="0" @enter="applyLevel" @blur="applyLevel" />
        <span class="muted">~</span>
        <UiInput v-model="f.maxLevel" number type="number" placeholder="最高级" min="0" @enter="applyLevel" @blur="applyLevel" />
      </div>
      <UiButton square :icon="viewMode === 'grid' ? 'list' : 'grid'" :title="viewMode === 'grid' ? '列表视图' : '图标视图'" @click="viewMode = viewMode === 'grid' ? 'list' : 'grid'" />
      <UiButton square icon="refresh" title="重置筛选" @click="reset" />
    </div>

    <div v-if="categories.length" class="item-picker__cats">
      <button type="button" class="chip" :class="{ 'is-active': f.category === null }" @click="f.category = null">全部</button>
      <button v-for="c in visibleCats" :key="c.key" type="button" class="chip" :class="{ 'is-active': f.category === c.key, 'is-empty': c.count === 0 }" :disabled="c.count === 0 && f.category !== c.key" @click="pickCat(c.key)">
        {{ c.name || c.key }}<span class="chip__count">{{ c.count }}</span>
      </button>
      <button v-if="categories.length > 10" type="button" class="chip is-ghost" @click="showAllCats = !showAllCats">
        {{ showAllCats ? '收起' : '展开全部 ' + categories.length + ' 类' }}
        <UiIcon :name="showAllCats ? 'chevronUp' : 'chevronDown'" :size="12" />
      </button>
    </div>

    <div class="item-picker__body">
      <div v-if="error" class="item-picker__error">
        <UiEmpty icon="package" :text="error" desc="可直接输入物品 ID 继续操作（物品名称与图标需要 PVF 物品目录接口）。">
          <div class="flex gap-8" style="justify-content: center">
            <UiInput v-model="manualId" number type="number" placeholder="物品 ID" style="width: 160px" @enter="pickManual" />
            <UiButton type="primary" @click="pickManual">使用此 ID</UiButton>
            <UiButton icon="refresh" @click="load">重试</UiButton>
          </div>
        </UiEmpty>
      </div>
      <template v-else>
        <div v-if="loading && !items.length" class="item-picker__tip"><UiSpinner text="正在检索…" /></div>
        <UiEmpty v-else-if="!items.length" compact text="没有符合条件的物品" />
        <div v-else-if="viewMode === 'grid'" class="item-grid" :class="{ 'is-loading': loading }">
          <button v-for="it in items" :key="it.id" type="button" class="item-grid__cell" :class="{ 'is-selected': it.id === selectedId }"
            :title="it.name + ' (#' + it.id + ')' + (it.minLevel ? ' Lv' + it.minLevel : '')" @click="emit('pick', it)">
            <ItemIcon :item="it" :size="36" />
            <span class="item-grid__name ellipsis" :class="'rarity-' + it.rarity">{{ it.name }}</span>
          </button>
        </div>
        <div v-else class="item-list" :class="{ 'is-loading': loading }">
          <div v-for="it in items" :key="it.id" class="item-list__row" :class="{ 'is-selected': it.id === selectedId }" @click="emit('pick', it)">
            <ItemIcon :item="it" :size="32" />
            <div class="item-list__main">
              <div class="item-list__name ellipsis" :class="'rarity-' + it.rarity">{{ it.name || '(未命名)' }}</div>
              <div class="item-list__meta">
                <span class="mono">#{{ it.id }}</span>
                <span v-if="it.categoryName || it.category">{{ it.categoryName || catName(it.category) }}</span>
                <span v-if="bare(it.equipType) && bare(it.equipType) !== it.category">{{ bare(it.equipType) }}</span>
                <span v-if="typeof it.wearSlot === 'string' && it.wearSlot">{{ it.wearSlot }}</span>
                <span v-if="it.stackLimit > 1">堆叠 {{ it.stackLimit }}</span>
              </div>
            </div>
            <div class="item-list__side">
              <span v-if="it.minLevel" class="item-list__lv">Lv {{ it.minLevel }}</span>
              <span class="small" :class="'rarity-' + it.rarity">{{ rarityName(it.rarity) }}</span>
            </div>
          </div>
        </div>
      </template>
    </div>

    <div class="item-picker__foot">
      <div class="flex gap-8">
        <span class="muted small">按 ID：</span>
        <UiInput v-model="manualId" size="sm" number type="number" placeholder="物品 ID" style="width: 120px" @enter="pickManual" />
        <UiButton size="sm" @click="pickManual">选择</UiButton>
      </div>
      <UiPagination v-if="!error" v-model:page="page" :total="total" :size="pageSize" small @change="load" />
    </div>
  </div>
</template>
