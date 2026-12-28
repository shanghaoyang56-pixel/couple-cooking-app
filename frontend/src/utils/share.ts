import type { OrderDetail } from '../api/order'
import { canUserCook, dishSummary } from './order'

/** 微信转发卡片的内容，字段名与 onShareAppMessage 的返回值一致 */
export interface ShareCard {
  title: string
  path: string
  imageUrl?: string
}

/** 邀请另一半加入；App.vue 和情侣空间页会读取链接里的 invite */
export function inviteCard(inviteCode: string): ShareCard {
  return {
    title: '以后吃什么，我们一起点',
    path: `/pages/couple/index?invite=${inviteCode}`,
    imageUrl: '/static/login.jpg',
  }
}

/** 这一步要叫另一半来做的事，不需要叫时 label 为空，标题用于右上角菜单的转发 */
export function orderCall(order: OrderDetail, userId: number): { label: string; title: string } {
  const dishes = dishSummary(order.items)
  const { status } = order
  if (order.cookUserId === null && ['pending_confirm', 'waiting_shopping', 'cooking'].includes(status)) {
    return { label: '叫TA一起做', title: `一起做饭吧：${dishes}` }
  }
  const canCook = canUserCook(order, userId)
  if (status === 'pending_confirm' && !canCook) {
    return { label: '叫TA接单', title: `菜点好啦，等你接单：${dishes}` }
  }
  if (status === 'cooking' && canCook) {
    return { label: '叫TA吃饭', title: `饭快好啦，准备开吃：${dishes}` }
  }
  return { label: '', title: `我们的这一餐：${dishes}` }
}
