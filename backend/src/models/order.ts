import type Database from 'better-sqlite3';
import { HttpError } from '../utils/http';

export interface OrderRow {
  order_id: number;
  couple_space_id: number;
  creator_user_id: number;
  diner_user_id: number | null;
  cook_user_id: number | null;
  role_mode: RoleMode;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export type OrderStatus =
  | 'pending_confirm'
  | 'waiting_shopping'
  | 'cooking'
  | 'completed'
  | 'cancelled';

const ROLE_MODES = [
  'self_order_partner_cook',
  'partner_order_self_cook',
  'together',
  'self_order_self_cook',
] as const;

export type RoleMode = (typeof ROLE_MODES)[number];

export interface RoleSwitchRow {
  request_id: number;
  order_id: number;
  from_user_id: number;
  to_user_id: number;
  current_role_mode: RoleMode;
  requested_role_mode: RoleMode;
  status: string;
  created_at: string;
}

interface OrderItemRow {
  item_id: number;
  order_id: number;
  dish_id: number;
  quantity: number;
  notes: string;
  added: number;
  dish_name: string;
  dish_description: string;
  dish_image_url: string;
  category: string;
  difficulty: string;
  cooking_time: number;
}

export function isRoleMode(value: unknown): value is RoleMode {
  return ROLE_MODES.includes(value as RoleMode);
}

/**
 * 由角色模式推导点餐者和做饭者。模式名中的「self」指 actorId（创建订单或发起切换的人）。
 * 「一起做」不区分角色，两者都为 null。
 */
export function resolveRoles(
  mode: RoleMode,
  actorId: number,
  partnerId: number | null,
): { dinerId: number | null; cookId: number | null } {
  if (mode === 'together') return { dinerId: null, cookId: null };
  if (mode === 'self_order_self_cook') return { dinerId: actorId, cookId: actorId };

  if (partnerId === null) {
    throw new HttpError(400, '另一半还没有加入，暂时只能选择「一起做」或「自己做自己吃」');
  }
  return mode === 'self_order_partner_cook'
    ? { dinerId: actorId, cookId: partnerId }
    : { dinerId: partnerId, cookId: actorId };
}

export function findOrder(db: Database.Database, orderId: number, coupleSpaceId: number): OrderRow {
  const order = db.prepare(
    'SELECT * FROM orders WHERE order_id = ? AND couple_space_id = ?'
  ).get(orderId, coupleSpaceId) as OrderRow | undefined;
  if (!order) throw new HttpError(404, '订单不存在');
  return order;
}

export function findPendingSwitch(db: Database.Database, orderId: number): RoleSwitchRow | undefined {
  return db.prepare(
    "SELECT * FROM role_switch_requests WHERE order_id = ? AND status = 'pending'"
  ).get(orderId) as RoleSwitchRow | undefined;
}

/** 一次查询取出多个订单的菜品，按订单 ID 分组 */
export function loadOrderItems(db: Database.Database, orderIds: number[]) {
  const rows = db.prepare(
    `SELECT oi.*, d.name AS dish_name, d.description AS dish_description,
            d.image_url AS dish_image_url, d.category, d.difficulty, d.cooking_time
     FROM order_items oi
     JOIN dishes d ON oi.dish_id = d.dish_id
     WHERE oi.order_id IN (SELECT value FROM json_each(?))
     ORDER BY oi.item_id`
  ).all(JSON.stringify(orderIds)) as OrderItemRow[];

  const byOrder = new Map<number, ReturnType<typeof toOrderItem>[]>();
  for (const id of orderIds) byOrder.set(id, []);
  for (const row of rows) byOrder.get(row.order_id)?.push(toOrderItem(row));
  return byOrder;
}

function toOrderItem(row: OrderItemRow) {
  return {
    itemId: row.item_id,
    dishId: row.dish_id,
    quantity: row.quantity,
    notes: row.notes,
    /** 接单之后才加的 */
    added: row.added === 1,
    dish: {
      name: row.dish_name,
      description: row.dish_description,
      imageUrl: row.dish_image_url,
      category: row.category,
      difficulty: row.difficulty,
      cookingTime: row.cooking_time,
    },
  };
}

/** 订单基础字段，历史列表与详情共用 */
export function toOrderSummary(order: OrderRow) {
  return {
    orderId: order.order_id,
    dinerUserId: order.diner_user_id,
    cookUserId: order.cook_user_id,
    roleMode: order.role_mode,
    status: order.status,
    createdAt: order.created_at,
    completedAt: order.completed_at,
  };
}

interface ReviewRow {
  order_id: number;
  user_id: number;
  rating: number;
  content: string;
  image_url: string;
  created_at: string;
}

function toReview(row: ReviewRow) {
  return {
    userId: row.user_id,
    rating: row.rating,
    content: row.content,
    imageUrl: row.image_url,
    createdAt: row.created_at,
  };
}

/** 一次查询取出多个订单的吃饭日记，按订单 ID 分组 */
export function loadReviews(db: Database.Database, orderIds: number[]) {
  const rows = db.prepare(
    `SELECT order_id, user_id, rating, content, image_url, created_at FROM order_reviews
     WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id`
  ).all(JSON.stringify(orderIds)) as ReviewRow[];

  const byOrder = new Map<number, ReturnType<typeof toReview>[]>();
  for (const id of orderIds) byOrder.set(id, []);
  for (const row of rows) byOrder.get(row.order_id)?.push(toReview(row));
  return byOrder;
}

/** 步骤（别名 cs）按点菜的先后排列，后加的菜排在后面 */
export const MENU_ORDER_SQL =
  '(SELECT MIN(oi.item_id) FROM order_items oi WHERE oi.order_id = cs.order_id AND oi.dish_id = cs.dish_id)';

/** 完整的订单详情响应 */
export function buildOrderResponse(db: Database.Database, order: OrderRow) {
  const orderId = order.order_id;

  const shoppingItems = db.prepare(
    'SELECT * FROM shopping_items WHERE order_id = ? ORDER BY item_id'
  ).all(orderId) as {
    item_id: number;
    name: string;
    checked: number;
    added: number;
    created_at: string;
    assignee_user_id: number | null;
  }[];

  const cookingSteps = db.prepare(
    `SELECT * FROM order_cooking_steps cs WHERE order_id = ? ORDER BY ${MENU_ORDER_SQL}, step_number`
  ).all(orderId) as {
    step_id: number;
    dish_id: number;
    step_number: number;
    description: string;
    checked: number;
    checked_at: string | null;
    assignee_user_id: number | null;
  }[];

  const events = db.prepare(
    'SELECT * FROM order_events WHERE order_id = ? ORDER BY event_id DESC'
  ).all(orderId) as {
    event_id: number;
    user_id: number;
    type: 'add' | 'remove' | 'decline';
    dish_name: string;
    quantity: number;
    created_at: string;
  }[];

  const pendingSwitch = findPendingSwitch(db, orderId);

  return {
    ...toOrderSummary(order),
    coupleSpaceId: order.couple_space_id,
    creatorUserId: order.creator_user_id,
    updatedAt: order.updated_at,
    pendingRoleSwitchRequest: pendingSwitch ? {
      requestId: pendingSwitch.request_id,
      fromUserId: pendingSwitch.from_user_id,
      toUserId: pendingSwitch.to_user_id,
      currentRoleMode: pendingSwitch.current_role_mode,
      requestedRoleMode: pendingSwitch.requested_role_mode,
      status: pendingSwitch.status,
      createdAt: pendingSwitch.created_at,
    } : null,
    items: loadOrderItems(db, [orderId]).get(orderId) ?? [],
    reviews: loadReviews(db, [orderId]).get(orderId) ?? [],
    /** 下单之后菜单的变化，最近的在前 */
    events: events.map((e) => ({
      eventId: e.event_id,
      userId: e.user_id,
      type: e.type,
      dishName: e.dish_name,
      quantity: e.quantity,
      createdAt: e.created_at,
    })),
    shoppingItems: shoppingItems.map((si) => ({
      itemId: si.item_id,
      name: si.name,
      checked: si.checked === 1,
      added: si.added === 1,
      createdAt: si.created_at,
      assigneeUserId: si.assignee_user_id,
    })),
    cookingSteps: cookingSteps.map((cs) => ({
      stepId: cs.step_id,
      dishId: cs.dish_id,
      stepNumber: cs.step_number,
      description: cs.description,
      checked: cs.checked === 1,
      checkedAt: cs.checked_at,
      assigneeUserId: cs.assignee_user_id,
    })),
  };
}
