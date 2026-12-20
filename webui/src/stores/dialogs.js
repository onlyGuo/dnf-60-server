import { reactive } from 'vue'

/**
 * 命令式确认框 / 输入框（由 App 中的 DialogHost 渲染）。
 *
 *   if (await confirm({ title: '删除账号', message: '确定删除？', danger: true })) ...
 *   const note = await prompt({ title: '保存备注', placeholder: '可选' })   // 取消返回 null
 *   await confirm({ ..., typeToConfirm: 'admin' })   // 需要输入指定文字才能确认
 */
export const dialogState = reactive({ list: [] })
let seq = 0

function open(opts) {
  return new Promise((resolve) => {
    dialogState.list.push({
      id: ++seq,
      title: opts.title || '确认操作',
      message: opts.message || '',
      detail: opts.detail || '',
      danger: !!opts.danger,
      confirmText: opts.confirmText || (opts.danger ? '确认删除' : '确定'),
      cancelText: opts.cancelText || '取消',
      input: opts.input || null, // { placeholder, value, multiline, required, label, validate }
      typeToConfirm: opts.typeToConfirm || '',
      value: opts.input?.value ?? '',
      typed: '',
      error: '',
      resolve,
    })
  })
}

export function confirm(opts) {
  return open(typeof opts === 'string' ? { message: opts } : opts)
}

export async function prompt(opts) {
  const r = await open({ ...opts, input: { ...(opts.input || {}), placeholder: opts.placeholder, value: opts.value ?? '', multiline: opts.multiline, required: opts.required, label: opts.label, validate: opts.validate } })
  return r === false ? null : r
}

export function closeDialog(d, result) {
  const i = dialogState.list.indexOf(d)
  if (i >= 0) dialogState.list.splice(i, 1)
  d.resolve(result)
}
