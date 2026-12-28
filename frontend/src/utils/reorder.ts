import type { OrderHistoryItem } from '../api/order'
import { useCartStore } from '../stores/cart'

/** 再来一单：把历史订单的菜放进购物车，回到点菜页；已经删除的菜会在菜单刷新后去掉 */
export function reorder(order: OrderHistoryItem) {
  useCartStore().replace(order.items.map((item) => ({
    dish: { ...item.dish, dishId: item.dishId },
    quantity: item.quantity,
    notes: item.notes,
  })))
  uni.switchTab({ url: '/pages/index/index' })
}
