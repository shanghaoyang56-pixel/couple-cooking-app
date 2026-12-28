import type { MenuChange, OrderDetail } from '../api/order'
import { useUserStore } from '../stores/user'

const ACTIONS: Record<MenuChange['type'], (dish: string) => string> = {
  add: (dish) => `加了${dish}`,
  remove: (dish) => `去掉了${dish}`,
  decline: (dish) => `说${dish}这次做不了`,
}

function dishText({ dishName, quantity }: MenuChange): string {
  return quantity > 1 ? `${dishName} ×${quantity}` : dishName
}

/** 例如「小明加了蛋炒饭 ×2」 */
export function describeMenuChange(change: MenuChange): string {
  const userStore = useUserStore()
  const who = change.userId === userStore.profile?.userId ? '我' : userStore.partnerName
  return who + ACTIONS[change.type](dishText(change))
}

/** 另一半改了菜单时提示一次；看过的记在本机，重新打开也不会重复提示 */
export function announceMenuChanges(order: OrderDetail | null) {
  const userStore = useUserStore()
  const userId = userStore.profile?.userId
  if (!order?.events.length || !userId) return

  const key = `menu_change_seen_${userId}`
  const seen = Number(uni.getStorageSync(key)) || 0
  const fresh = order.events.filter((e) => e.eventId > seen)
  if (!fresh.length) return
  uni.setStorageSync(key, order.events[0].eventId)

  // 最近的在前；一次加了好几道时合成一句
  const [latest, ...others] = fresh.filter((e) => e.userId !== userId)
  if (!latest) return
  const same = [latest, ...others.filter((e) => e.type === latest.type)].reverse()
  uni.showToast({
    title: userStore.partnerName + ACTIONS[latest.type](same.map(dishText).join('、')),
    icon: 'none',
    duration: 3000,
  })
}
