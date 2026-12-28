import type { Request, Response } from 'express';
import { getDb } from '../db';
import {
  buildOrderResponse,
  findOrder,
  findPendingSwitch,
  isRoleMode,
  loadOrderItems,
  loadReviews,
  resolveRoles,
  toOrderSummary,
} from '../models/order';
import type { OrderRow, OrderStatus, RoleMode } from '../models/order';
import { MAX_NOTES_LENGTH, MAX_QUANTITY, addDishes, removeDish } from '../models/orderItems';
import type { ItemInput } from '../models/orderItems';
import { parseImageUrl } from '../utils/images';
import { HttpError, parseIdParam, requireCoupleSpace, requireUserId, sendData } from '../utils/http';

const ACTIVE_STATUS_SQL = "status IN ('pending_confirm', 'waiting_shopping', 'cooking')";
const ACTIVE_STATUSES: OrderStatus[] = ['pending_confirm', 'waiting_shopping', 'cooking'];
/** 开始做饭之后不再允许切换角色 */
const SWITCHABLE_STATUSES: OrderStatus[] = ['pending_confirm', 'waiting_shopping'];

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_confirm: '待接单',
  waiting_shopping: '备菜中',
  cooking: '制作中',
  completed: '已完成',
  cancelled: '已取消',
};

/** 校验菜品列表，同一道菜出现多次时合并数量 */
function parseItems(value: unknown): ItemInput[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(400, 'items 不能为空数组');
  }

  const merged = new Map<number, ItemInput>();
  for (const raw of value as (Partial<Record<keyof ItemInput, unknown>> | null)[]) {
    const { dish_id: dishId, quantity, notes = '' } = raw ?? {};
    if (!Number.isSafeInteger(dishId) || (dishId as number) < 1) {
      throw new HttpError(400, '每个 item 必须有有效的 dish_id');
    }
    if (!Number.isSafeInteger(quantity) || (quantity as number) < 1) {
      throw new HttpError(400, '每个 item 必须有有效的 quantity (≥1)');
    }
    if (typeof notes !== 'string' || notes.length > MAX_NOTES_LENGTH) {
      throw new HttpError(400, `备注必须是不超过 ${MAX_NOTES_LENGTH} 字的文本`);
    }

    const item = merged.get(dishId as number);
    const total = (item?.quantity ?? 0) + (quantity as number);
    if (total > MAX_QUANTITY) {
      throw new HttpError(400, `单道菜的数量不能超过 ${MAX_QUANTITY}`);
    }
    merged.set(dishId as number, {
      dish_id: dishId as number,
      quantity: total,
      notes: item?.notes || notes,
    });
  }
  return [...merged.values()];
}

/**
 * POST /api/orders
 * 下单。交给另一半做时等TA接单；下单的人自己做或一起做，不用自己给自己接单，直接开始备菜。
 * Body: { role_mode, items: [{ dish_id, quantity, notes? }] }
 * 点餐者 / 做饭者由服务端根据 role_mode 推导，不信任客户端传入的用户 ID。
 */
export function createOrder(req: Request, res: Response): void {
  const { coupleSpaceId, partnerId } = requireCoupleSpace(req);
  const userId = requireUserId(req);

  const { role_mode: roleMode, items: rawItems } = req.body as { role_mode?: unknown; items?: unknown };
  if (!isRoleMode(roleMode)) throw new HttpError(400, '无效的角色模式');
  const items = parseItems(rawItems);

  const db = getDb();

  const existing = db.prepare(
    `SELECT order_id FROM orders WHERE couple_space_id = ? AND ${ACTIVE_STATUS_SQL}`
  ).get(coupleSpaceId) as { order_id: number } | undefined;
  if (existing) {
    throw new HttpError(400, '这顿已经点过了，想吃别的可以加菜', {
      orderId: existing.order_id,
    });
  }

  const { dinerId, cookId } = resolveRoles(roleMode, userId, partnerId);
  const status: OrderStatus = cookId !== null && cookId !== userId ? 'pending_confirm' : 'waiting_shopping';

  // 订单和菜品一起写入，任何一步失败都不会留下空订单
  const orderId = db.transaction(() => {
    const result = db.prepare(
      'INSERT INTO orders (couple_space_id, creator_user_id, diner_user_id, cook_user_id, role_mode, status) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(coupleSpaceId, userId, dinerId, cookId, roleMode, status);
    const id = Number(result.lastInsertRowid);
    addDishes(db, { orderId: id, coupleSpaceId, added: false }, items);
    return id;
  })();

  sendData(res, buildOrderResponse(db, findOrder(db, orderId, coupleSpaceId)), 201);
}

/**
 * GET /api/orders/current
 * Get the current incomplete order for the couple space, with full details.
 */
export function getCurrentOrder(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const db = getDb();

  const order = db.prepare(
    `SELECT * FROM orders WHERE couple_space_id = ? AND ${ACTIVE_STATUS_SQL} ORDER BY order_id DESC LIMIT 1`
  ).get(coupleSpaceId) as OrderRow | undefined;

  sendData(res, order ? buildOrderResponse(db, order) : null);
}

/** 取进行中的订单，已经结束的不能再改菜单 */
function findActiveOrder(req: Request): OrderRow {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const order = findOrder(getDb(), parseIdParam(req, '订单'), coupleSpaceId);
  if (!ACTIVE_STATUSES.includes(order.status)) throw new HttpError(400, '这顿已经结束了，重新下一单吧');
  return order;
}

/** 记下菜单的变化。须在事务中调用 */
function logMenuChange(
  order: OrderRow,
  userId: number,
  type: 'add' | 'remove' | 'decline',
  dishes: { name: string; quantity: number }[],
): void {
  const db = getDb();
  const insert = db.prepare(
    'INSERT INTO order_events (order_id, user_id, type, dish_name, quantity) VALUES (?, ?, ?, ?, ?)'
  );
  for (const dish of dishes) insert.run(order.order_id, userId, type, dish.name, dish.quantity);
  db.prepare("UPDATE orders SET updated_at = datetime('now') WHERE order_id = ?").run(order.order_id);
}

/**
 * POST /api/orders/:id/items
 * 加菜：开饭之前两个人随时都可以加，缺的食材会补进买菜清单。
 * Body: { items: [{ dish_id, quantity, notes? }] }
 */
export function addOrderItems(req: Request, res: Response): void {
  const userId = requireUserId(req);
  const items = parseItems((req.body as { items?: unknown }).items);
  const order = findActiveOrder(req);

  const db = getDb();
  db.transaction(() => {
    const dishes = addDishes(db, {
      orderId: order.order_id,
      coupleSpaceId: order.couple_space_id,
      // 还没接单时，做饭的人接单看到的就是完整的菜单，不用特别标出
      added: order.status !== 'pending_confirm',
    }, items);
    logMenuChange(order, userId, 'add', dishes);
  })();

  sendData(res, buildOrderResponse(db, findOrder(db, order.order_id, order.couple_space_id)));
}

/**
 * DELETE /api/orders/:id/items/:itemId
 * 去掉一道菜。接单之前两个人都可以，接单之后只有做饭的人可以。
 */
export function removeOrderItem(req: Request, res: Response): void {
  const userId = requireUserId(req);
  const order = findActiveOrder(req);
  const isCook = order.cook_user_id === null || order.cook_user_id === userId;
  if (order.status !== 'pending_confirm' && !isCook) {
    throw new HttpError(403, '已经接单了，想去掉的话跟做饭的人说一声');
  }

  const db = getDb();
  db.transaction(() => {
    const dish = removeDish(db, order.order_id, Number(req.params.itemId));
    const declined = order.cook_user_id === userId && order.diner_user_id !== userId;
    logMenuChange(order, userId, declined ? 'decline' : 'remove', [dish]);
  })();

  sendData(res, buildOrderResponse(db, findOrder(db, order.order_id, order.couple_space_id)));
}

/**
 * GET /api/orders/history
 * Get completed orders for the couple space.
 */
export function getOrderHistory(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const db = getDb();

  const orders = db.prepare(
    "SELECT * FROM orders WHERE couple_space_id = ? AND status = 'completed' ORDER BY completed_at DESC, order_id DESC"
  ).all(coupleSpaceId) as OrderRow[];
  const orderIds = orders.map((o) => o.order_id);
  const itemsByOrder = loadOrderItems(db, orderIds);
  const reviewsByOrder = loadReviews(db, orderIds);

  sendData(res, orders.map((order) => ({
    ...toOrderSummary(order),
    items: itemsByOrder.get(order.order_id) ?? [],
    reviews: reviewsByOrder.get(order.order_id) ?? [],
  })));
}

/**
 * GET /api/orders/:id
 * Get full order details by ID.
 */
export function getOrderById(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const db = getDb();
  sendData(res, buildOrderResponse(db, findOrder(db, parseIdParam(req, '订单'), coupleSpaceId)));
}

interface Transition {
  from: OrderStatus[];
  to: OrderStatus;
  /** 额外校验，不通过时抛出 HttpError */
  guard?: (order: OrderRow, userId: number) => void;
}

/** 只有做饭的人可以操作；「一起做」时 cook_user_id 为 null，双方都可以 */
function requireCook(order: OrderRow, userId: number): void {
  if (order.cook_user_id !== null && order.cook_user_id !== userId) {
    throw new HttpError(403, '只有本餐做饭的人可以执行此操作');
  }
}

/** 生成一个订单状态流转的处理函数 */
function transition({ from, to, guard }: Transition) {
  return (req: Request, res: Response): void => {
    const { coupleSpaceId } = requireCoupleSpace(req);
    const userId = requireUserId(req);
    const orderId = parseIdParam(req, '订单');

    const db = getDb();
    const order = findOrder(db, orderId, coupleSpaceId);
    if (!from.includes(order.status)) {
      throw new HttpError(400, `订单当前为「${STATUS_LABELS[order.status]}」，无法执行此操作`);
    }
    guard?.(order, userId);

    db.transaction(() => {
      db.prepare(
        `UPDATE orders SET status = ?, updated_at = datetime('now')
         ${to === 'completed' ? ", completed_at = datetime('now')" : ''}
         WHERE order_id = ?`
      ).run(to, orderId);

      // 吃到了，这些菜就不再是「想吃」
      if (to === 'completed') {
        db.prepare(
          'DELETE FROM dish_wishes WHERE dish_id IN (SELECT dish_id FROM order_items WHERE order_id = ?)'
        ).run(orderId);
      }

      // 进入不可切换角色的状态后，未处理的切换请求随之失效
      if (!SWITCHABLE_STATUSES.includes(to)) {
        db.prepare(
          "UPDATE role_switch_requests SET status = 'rejected' WHERE order_id = ? AND status = 'pending'"
        ).run(orderId);
      }
    })();

    sendData(res, buildOrderResponse(db, findOrder(db, orderId, coupleSpaceId)));
  };
}

/** POST /api/orders/:id/confirm — pending_confirm → waiting_shopping（做饭者） */
export const confirmOrder = transition({ from: ['pending_confirm'], to: 'waiting_shopping', guard: requireCook });

/** POST /api/orders/:id/start-cooking — waiting_shopping → cooking（做饭者） */
export const startCooking = transition({ from: ['waiting_shopping'], to: 'cooking', guard: requireCook });

/** POST /api/orders/:id/complete — cooking → completed, records completed_at */
export const completeOrder = transition({ from: ['cooking'], to: 'completed' });

const MAX_REVIEW_LENGTH = 200;

/**
 * PUT /api/orders/:id/review
 * 写下或修改自己对这一餐的感受，两个人各写各的。
 * Body: { rating: 1 | 2 | 3, content?, imageUrl? }
 */
export function reviewOrder(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const orderId = parseIdParam(req, '订单');
  const { rating, content = '', imageUrl } = req.body as { rating?: unknown; content?: unknown; imageUrl?: unknown };
  if (rating !== 1 && rating !== 2 && rating !== 3) throw new HttpError(400, '请选择这顿饭怎么样');
  if (typeof content !== 'string' || content.trim().length > MAX_REVIEW_LENGTH) {
    throw new HttpError(400, `感受不能超过 ${MAX_REVIEW_LENGTH} 字`);
  }
  const image = parseImageUrl(imageUrl, '照片');

  const db = getDb();
  const order = findOrder(db, orderId, coupleSpaceId);
  if (order.status !== 'completed') throw new HttpError(400, '吃完这一餐才能写日记');

  db.prepare(
    `INSERT INTO order_reviews (order_id, user_id, rating, content, image_url) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (order_id, user_id) DO UPDATE SET
       rating = excluded.rating, content = excluded.content, image_url = excluded.image_url,
       updated_at = datetime('now')`
  ).run(orderId, userId, rating, content.trim(), image);

  sendData(res, buildOrderResponse(db, order));
}

/** POST /api/orders/:id/cancel — 任意进行中的状态 → cancelled */
export const cancelOrder = transition({ from: ACTIVE_STATUSES, to: 'cancelled' });

/**
 * POST /api/orders/:id/role-switch/request
 * Ask the partner to approve a role mode switch.
 * Body: { requested_role_mode } — 以发起人的视角描述
 */
export function requestRoleSwitch(req: Request, res: Response): void {
  const { coupleSpaceId, partnerId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const orderId = parseIdParam(req, '订单');

  const { requested_role_mode: requestedMode } = req.body as { requested_role_mode?: unknown };
  if (!isRoleMode(requestedMode)) throw new HttpError(400, '无效的角色模式');

  const db = getDb();
  const order = findOrder(db, orderId, coupleSpaceId);

  if (!SWITCHABLE_STATUSES.includes(order.status)) {
    throw new HttpError(400, '开始做饭后不能再换人了');
  }
  // 切换需要另一半同意，确认人固定为另一半，不接受客户端指定（否则可以自己批准自己）
  if (partnerId === null) throw new HttpError(400, '另一半还没有加入，不能换人做');

  // 比较实际分工而不是模式名：同一个模式名对两个人的含义正好相反
  const target = resolveRoles(requestedMode, userId, partnerId);
  if (
    target.dinerId === order.diner_user_id &&
    target.cookId === order.cook_user_id &&
    toCreatorView(requestedMode, userId, order) === order.role_mode
  ) {
    throw new HttpError(400, '现在就是这样分工的');
  }

  if (findPendingSwitch(db, orderId)) {
    throw new HttpError(400, '已经有一个换人做的请求在等回复');
  }

  const result = db.prepare(
    'INSERT INTO role_switch_requests (order_id, from_user_id, to_user_id, current_role_mode, requested_role_mode) VALUES (?, ?, ?, ?, ?)'
  ).run(orderId, userId, partnerId, order.role_mode, requestedMode);

  sendData(res, {
    requestId: Number(result.lastInsertRowid),
    orderId,
    fromUserId: userId,
    toUserId: partnerId,
    currentRoleMode: order.role_mode,
    requestedRoleMode: requestedMode,
    status: 'pending',
  }, 201);
}

/** orders.role_mode 始终以订单创建者的视角存储；另一方描述的模式需要对调 */
function toCreatorView(mode: RoleMode, actorId: number, order: OrderRow): RoleMode {
  if (actorId === order.creator_user_id) return mode;
  if (mode === 'self_order_partner_cook') return 'partner_order_self_cook';
  if (mode === 'partner_order_self_cook') return 'self_order_partner_cook';
  return mode;
}

/** POST /api/orders/:id/role-switch/confirm — 同意切换并更新订单角色 */
export function confirmRoleSwitch(req: Request, res: Response): void {
  resolveRoleSwitch(req, res, 'approved');
}

/** POST /api/orders/:id/role-switch/reject — 拒绝切换 */
export function rejectRoleSwitch(req: Request, res: Response): void {
  resolveRoleSwitch(req, res, 'rejected');
}

function resolveRoleSwitch(req: Request, res: Response, decision: 'approved' | 'rejected'): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const orderId = parseIdParam(req, '订单');

  const db = getDb();
  const order = findOrder(db, orderId, coupleSpaceId);

  const pending = findPendingSwitch(db, orderId);
  if (!pending) throw new HttpError(404, '这个请求已经处理过了');
  if (userId !== pending.to_user_id) {
    throw new HttpError(403, '只有被请求的用户才能确认或拒绝');
  }
  if (decision === 'approved' && !SWITCHABLE_STATUSES.includes(order.status)) {
    throw new HttpError(400, '开始做饭后不能再换人了');
  }

  db.transaction(() => {
    db.prepare('UPDATE role_switch_requests SET status = ? WHERE request_id = ?')
      .run(decision, pending.request_id);

    if (decision === 'approved') {
      const { dinerId, cookId } = resolveRoles(
        pending.requested_role_mode, pending.from_user_id, pending.to_user_id,
      );
      db.prepare(
        "UPDATE orders SET role_mode = ?, diner_user_id = ?, cook_user_id = ?, status = ?, updated_at = datetime('now') WHERE order_id = ?"
      ).run(
        toCreatorView(pending.requested_role_mode, pending.from_user_id, order),
        dinerId,
        cookId,
        // 两个人都同意了新的分工，不用再接一次单
        order.status === 'pending_confirm' ? 'waiting_shopping' : order.status,
        orderId,
      );
    }
  })();

  sendData(res, {
    requestId: pending.request_id,
    status: decision,
    order: buildOrderResponse(db, findOrder(db, orderId, coupleSpaceId)),
  });
}
