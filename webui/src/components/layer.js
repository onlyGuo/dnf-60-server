// 模态层栈：Esc 只关闭最上层；有模态层时锁定 body 滚动。
const stack = []

function onKey(e) {
  if (e.key !== 'Escape' || !stack.length) return
  const top = stack[stack.length - 1]
  if (top.escClosable()) {
    e.preventDefault()
    top.close()
  }
}

export function pushLayer(layer) {
  if (!stack.length) {
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
  }
  stack.push(layer)
}

export function popLayer(layer) {
  const i = stack.indexOf(layer)
  if (i >= 0) stack.splice(i, 1)
  if (!stack.length) {
    document.removeEventListener('keydown', onKey)
    document.body.style.overflow = ''
  }
}

export function hasLayer() {
  return stack.length > 0
}
