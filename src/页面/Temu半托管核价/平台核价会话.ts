import { computed, ref, shallowRef } from 'vue'
import {
  回查平台核价, 平台核价单键, 平台核价请求错误, 显示平台核价单, 查询平台核价单, 核价提交待核查, 提交平台核价, 读取核价服务模式,
  type 核价提交回执, type 平台核价提交,
} from './平台核价服务'
import type { 核价单 } from './沙盒核价数据'

type 核价模式 = 'loading' | 'live' | 'demo' | 'unavailable'

export function 使用平台核价会话() {
  const mode = ref<核价模式>('loading')
  const orders = shallowRef<核价单[]>([])
  const attempts = shallowRef<核价提交回执[]>([])
  const warning = ref('')
  const refreshing = ref(false)
  const loaded = ref(false)
  const submitting = ref(false)
  const checking = shallowRef(new Set<string>())
  const unacknowledged = shallowRef(new Set<string>())
  const latest = computed(() => {
    const result = new Map<string, 核价提交回执>()
    for (const attempt of attempts.value) {
      const key = 平台核价单键(attempt.shopId, attempt.orderId)
      if (!result.has(key)) result.set(key, attempt)
    }
    return result
  })

  function merge(receipts: 核价提交回执[], applySnapshots = true) {
    const history = new Map(attempts.value.map(attempt => [attempt.id, attempt]))
    const snapshots = new Map<string, 核价单>()
    const waiting = new Set(unacknowledged.value)
    for (const receipt of receipts) {
      const key = 平台核价单键(receipt.shopId, receipt.orderId)
      if (receipt.status !== 'not_sent') {
        history.set(receipt.id, receipt)
        waiting.delete(key)
      }
      if (applySnapshots && receipt.order) snapshots.set(key, 显示平台核价单(receipt.order))
    }
    attempts.value = [...history.values()].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    if (snapshots.size) {
      orders.value = orders.value.map(order => {
        const snapshot = snapshots.get(平台核价单键(order.shopId, order.orderId))
        return snapshot ? { ...order, ...snapshot, allowConfirm: order.allowConfirm, allowRequote: order.allowRequote } : order
      })
    }
    unacknowledged.value = waiting
  }

  async function refresh() {
    if (refreshing.value || submitting.value || checking.value.size) return
    refreshing.value = true
    warning.value = ''
    try {
      if (mode.value !== 'live') mode.value = await 读取核价服务模式()
      if (mode.value !== 'live') return
      const result = await 查询平台核价单()
      const snapshots = new Map(result.orders.map(order => [平台核价单键(order.shopId, order.orderId), 显示平台核价单(order)]))
      for (const attempt of result.attempts) {
        const key = 平台核价单键(attempt.shopId, attempt.orderId)
        if (attempt.order && 核价提交待核查(attempt) && !snapshots.has(key)) {
          snapshots.set(key, { ...显示平台核价单(attempt.order), allowConfirm: false, allowRequote: false })
        }
      }
      orders.value = [...snapshots.values()]
      attempts.value = []
      merge(result.attempts, false)
      warning.value = result.warnings.join(' ')
      loaded.value = true
    } catch (error) {
      if (mode.value !== 'live') mode.value = 'unavailable'
      loaded.value = false
      warning.value = error instanceof 平台核价请求错误 ? error.message : '无法连接 Temu 核价服务。'
    } finally {
      refreshing.value = false
    }
  }

  async function submit(items: 平台核价提交[]) {
    submitting.value = true
    try {
      const result = await 提交平台核价(items)
      merge(result.attempts)
      return result.attempts
    } catch (error) {
      if (!(error instanceof 平台核价请求错误) || ![400, 403, 413, 415].includes(error.status)) {
        unacknowledged.value = new Set([...unacknowledged.value, ...items.map(item => 平台核价单键(item.shopId, item.orderId))])
      }
      throw error
    } finally {
      submitting.value = false
    }
  }

  async function recheck(shopId: string, orderId: string) {
    const key = 平台核价单键(shopId, orderId)
    if (checking.value.has(key)) return undefined
    checking.value = new Set([...checking.value, key])
    try {
      const result = await 回查平台核价(shopId, orderId)
      merge(result.attempts)
      if (!result.attempts.length) {
        unacknowledged.value = new Set([...unacknowledged.value].filter(item => item !== key))
      }
      return result.attempts
    } finally {
      checking.value = new Set([...checking.value].filter(item => item !== key))
    }
  }

  function locked(order: 核价单) {
    const key = 平台核价单键(order.shopId, order.orderId)
    return unacknowledged.value.has(key) || 核价提交待核查(latest.value.get(key))
  }

  return { mode, orders, attempts, latest, warning, refreshing, loaded, submitting, checking, unacknowledged, refresh, submit, recheck, locked }
}
