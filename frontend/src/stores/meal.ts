import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getCurrentOrder } from '../api/order'
import type { OrderDetail } from '../api/order'
import { announceMenuChanges } from '../utils/menuChanges'

/** 正在进行的这一餐，点菜相关的页面共用。有这一餐时再选的菜都算加菜 */
export const useMealStore = defineStore('meal', () => {
  const currentOrder = ref<OrderDetail | null>(null)
  const loaded = ref(false)

  function set(order: OrderDetail | null) {
    currentOrder.value = order
    loaded.value = true
  }

  async function refresh() {
    const res = await getCurrentOrder()
    if (!res.success) return
    set(res.data ?? null)
    announceMenuChanges(currentOrder.value)
  }

  /** 这顿已经点了几份 */
  function orderedCount(dishId: number): number {
    return currentOrder.value?.items.find((i) => i.dishId === dishId)?.quantity ?? 0
  }

  function clear() {
    currentOrder.value = null
    loaded.value = false
  }

  return { currentOrder, loaded, set, refresh, orderedCount, clear }
})
