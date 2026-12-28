/** 分工，文案均以当前用户的视角描述，value 与后端的 role_mode 一致 */
export interface CookChoice {
  value: string
  /** 选项名称 */
  title: string
  /** 下单时，选了之后会怎样 */
  hint: string
  /** 中途换人时，对方同意之后会怎样 */
  switchHint: string
  /** 订单里显示的分工 */
  label: string
}

export const SOLO_MODE = 'self_order_self_cook'
const DEFAULT_MODE = 'self_order_partner_cook'

/** 这顿谁下厨 */
export const COOK_CHOICES: CookChoice[] = [
  {
    value: 'self_order_partner_cook',
    title: 'TA来做',
    hint: 'TA接单后去买菜做饭，你等着开饭',
    switchHint: 'TA同意后，由TA买菜做饭',
    label: 'TA下厨',
  },
  {
    value: 'partner_order_self_cook',
    title: '我来做',
    hint: '不用等TA接单，直接开始买菜',
    switchHint: 'TA同意后，由你买菜做饭',
    label: '我下厨',
  },
  {
    value: 'together',
    title: '一起做',
    hint: '买什么、做哪一步，可以各自认领',
    switchHint: 'TA同意后，两个人一起买菜做饭',
    label: '一起做',
  },
]

/** 很少用到，不和上面三个并列 */
export const SOLO_CHOICE: CookChoice = {
  value: SOLO_MODE,
  title: '只有我自己吃',
  hint: '自己买菜自己做，直接开始',
  switchHint: 'TA同意后，这顿就只有你自己吃',
  label: '我自己吃',
}

interface OrderRoles {
  roleMode: string
  dinerUserId: number | null
  cookUserId: number | null
}

export function cookChoice(mode: string): CookChoice | undefined {
  return [...COOK_CHOICES, SOLO_CHOICE].find((c) => c.value === mode)
}

/**
 * 订单的 roleMode 以创建者的视角存储，另一半看到时「我」和「TA」要对调，
 * 因此根据实际的点餐者 / 做饭者换算成当前用户视角的模式。
 */
export function roleModeForUser(order: OrderRoles, userId: number): string {
  if (order.dinerUserId === null || order.dinerUserId === order.cookUserId) return order.roleMode
  if (order.dinerUserId === userId) return 'self_order_partner_cook'
  if (order.cookUserId === userId) return 'partner_order_self_cook'
  return order.roleMode
}

/** 当前用户视角的分工，例如「TA下厨」 */
export function roleLabelForUser(order: OrderRoles, userId: number): string {
  if (order.roleMode === SOLO_MODE && order.dinerUserId !== userId) return 'TA自己吃'
  return cookChoice(roleModeForUser(order, userId))?.label ?? ''
}

/** 对方想换人做，说明同意之后我要做什么 */
export function describePartnerRequest(mode: string): string {
  if (mode === 'self_order_partner_cook') return 'TA想让你来做，同意后由你买菜做饭'
  if (mode === 'partner_order_self_cook') return 'TA想自己来做，同意后你等着开饭就好'
  if (mode === 'together') return 'TA想和你一起做，同意后可以各自认领'
  return 'TA想改成只有自己吃，同意后这顿你就不用管了'
}

const storageKey = (userId: number) => `cook_choice_${userId}`

/** 上次下单时选的分工，还没选过时默认交给另一半 */
export function lastCookChoice(userId: number): string {
  const saved = uni.getStorageSync(storageKey(userId))
  return COOK_CHOICES.some((c) => c.value === saved) ? saved : DEFAULT_MODE
}

/** 「只有我自己吃」是偶尔的情况，不记住 */
export function rememberCookChoice(userId: number, mode: string) {
  if (COOK_CHOICES.some((c) => c.value === mode)) uni.setStorageSync(storageKey(userId), mode)
}
