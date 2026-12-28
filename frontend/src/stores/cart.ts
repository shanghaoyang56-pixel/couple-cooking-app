import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { DishItem } from '../api/dish'
import type { OrderItemInput } from '../api/order'

export type CartDish = Pick<DishItem, 'dishId' | 'name' | 'imageUrl' | 'category' | 'difficulty' | 'cookingTime'>

export interface CartItem {
  dish: CartDish
  quantity: number
  /** 口味备注 */
  notes: string
}

/** 与后端 MAX_QUANTITY 一致 */
const MAX_QUANTITY = 99

/** 还没下单的已选菜品，只存在本机，下单后才会同步给另一半 */
export const useCartStore = defineStore('cart', () => {
  const items = ref<CartItem[]>([])
  const count = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0))

  function quantityOf(dishId: number): number {
    return items.value.find((i) => i.dish.dishId === dishId)?.quantity ?? 0
  }

  function add(dish: CartDish) {
    const item = items.value.find((i) => i.dish.dishId === dish.dishId)
    if (!item) items.value.push({ dish, quantity: 1, notes: '' })
    else if (item.quantity < MAX_QUANTITY) item.quantity += 1
  }

  function remove(dishId: number) {
    const item = items.value.find((i) => i.dish.dishId === dishId)
    if (!item) return
    item.quantity -= 1
    if (item.quantity === 0) items.value = items.value.filter((i) => i !== item)
  }

  /** 菜单刷新后同步：去掉已经删除的菜，更新改过的菜名和图片 */
  function sync(dishes: CartDish[]) {
    const latest = new Map(dishes.map((d) => [d.dishId, d]))
    items.value = items.value.flatMap((item) => {
      const dish = latest.get(item.dish.dishId)
      return dish ? [{ ...item, dish }] : []
    })
  }

  function replace(newItems: CartItem[]) {
    items.value = newItems
  }

  /** 下单和加菜接口需要的格式 */
  function toOrderItems(): OrderItemInput[] {
    return items.value.map(({ dish, quantity, notes }) => ({ dish_id: dish.dishId, quantity, notes: notes.trim() }))
  }

  function clear() {
    items.value = []
  }

  return { items, count, quantityOf, add, remove, sync, replace, toOrderItems, clear }
})
