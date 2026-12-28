import type Database from 'better-sqlite3';
import { HttpError } from '../utils/http';
import {
  addAmounts,
  amountOf,
  hasExactAmount,
  mergeIngredients,
  shoppingName,
  subtractAmounts,
} from '../utils/ingredients';
import type { Ingredient } from '../utils/ingredients';

export interface ItemInput {
  dish_id: number;
  quantity: number;
  notes: string;
}

export const MAX_QUANTITY = 99;
export const MAX_NOTES_LENGTH = 200;

interface OrderItemRow {
  item_id: number;
  dish_id: number;
  quantity: number;
  notes: string;
  dish_name: string;
}

interface ShoppingRow {
  item_id: number;
  name: string;
  checked: number;
}

/** 一道菜的食材；没有登记时用一条占位提醒 */
function loadIngredients(db: Database.Database, dishId: number, dishName: string): Ingredient[] {
  const rows = db.prepare(
    'SELECT name, amount FROM dish_ingredients WHERE dish_id = ? ORDER BY ingredient_id'
  ).all(dishId) as Ingredient[];
  return rows.length > 0 ? rows : [{ name: `${dishName}食材`, amount: '' }];
}

function loadItems(db: Database.Database, orderId: number): OrderItemRow[] {
  return db.prepare(
    `SELECT oi.*, d.name AS dish_name FROM order_items oi JOIN dishes d ON oi.dish_id = d.dish_id
     WHERE oi.order_id = ?`
  ).all(orderId) as OrderItemRow[];
}

/** 买菜清单里由菜品生成的项，不包括手动添加的 */
function loadShopping(db: Database.Database, orderId: number): ShoppingRow[] {
  return db.prepare(
    'SELECT item_id, name, checked FROM shopping_items WHERE order_id = ? AND is_manual = 0 ORDER BY item_id'
  ).all(orderId) as ShoppingRow[];
}

/**
 * 把菜加进订单，同时补上买菜清单和做饭步骤，返回加了哪些菜。须在事务中调用。
 * 已经买好的食材和做完的步骤都不会变。added 表示是接单之后加的，要特别标出来。
 */
export function addDishes(
  db: Database.Database,
  { orderId, coupleSpaceId, added }: { orderId: number; coupleSpaceId: number; added: boolean },
  items: ItemInput[],
): { name: string; quantity: number }[] {
  const flag = added ? 1 : 0;
  const findDish = db.prepare(
    'SELECT name FROM dishes WHERE dish_id = ? AND couple_space_id = ? AND archived = 0'
  );
  const existing = new Map(loadItems(db, orderId).map((i) => [i.dish_id, i]));

  const dishes = items.map((item) => {
    const dish = findDish.get(item.dish_id, coupleSpaceId) as { name: string } | undefined;
    if (!dish) throw new HttpError(400, '部分菜品不存在或不属于当前情侣空间');

    const current = existing.get(item.dish_id);
    if (current) increaseItem(db, orderId, current, item, flag);
    else insertItem(db, orderId, item, dish.name, flag);
    return { name: dish.name, quantity: item.quantity, ingredients: loadIngredients(db, item.dish_id, dish.name) };
  });

  addToShopping(db, orderId, mergeIngredients(dishes), flag);
  return dishes.map(({ name, quantity }) => ({ name, quantity }));
}

function insertItem(db: Database.Database, orderId: number, item: ItemInput, dishName: string, flag: number): void {
  db.prepare('INSERT INTO order_items (order_id, dish_id, quantity, notes, added) VALUES (?, ?, ?, ?, ?)')
    .run(orderId, item.dish_id, item.quantity, item.notes, flag);
  const copied = db.prepare(
    `INSERT INTO order_cooking_steps (order_id, dish_id, step_number, description)
     SELECT ?, dish_id, step_number, description FROM dish_steps WHERE dish_id = ? ORDER BY step_number`
  ).run(orderId, item.dish_id);
  // 没有写步骤的菜也要能勾选「做好了」
  if (copied.changes === 0) {
    db.prepare('INSERT INTO order_cooking_steps (order_id, dish_id, step_number, description) VALUES (?, ?, 1, ?)')
      .run(orderId, item.dish_id, `做好${dishName}`);
  }
}

/** 同一道菜再加几份 */
function increaseItem(
  db: Database.Database,
  orderId: number,
  current: OrderItemRow,
  item: ItemInput,
  flag: number,
): void {
  const quantity = current.quantity + item.quantity;
  if (quantity > MAX_QUANTITY) throw new HttpError(400, `单道菜的数量不能超过 ${MAX_QUANTITY}`);
  const notes = [...new Set([current.notes, item.notes].filter(Boolean))].join('；');
  if (notes.length > MAX_NOTES_LENGTH) throw new HttpError(400, `备注必须是不超过 ${MAX_NOTES_LENGTH} 字的文本`);
  db.prepare('UPDATE order_items SET quantity = ?, notes = ?, added = MAX(added, ?) WHERE item_id = ?')
    .run(quantity, notes, flag, current.item_id);

  // 这道菜已经做好了，新加的要重新做一遍
  const unfinished = db.prepare(
    'SELECT 1 FROM order_cooking_steps WHERE order_id = ? AND dish_id = ? AND checked = 0'
  ).get(orderId, item.dish_id);
  if (!unfinished) {
    db.prepare(
      'UPDATE order_cooking_steps SET checked = 0, checked_at = NULL WHERE order_id = ? AND dish_id = ?'
    ).run(orderId, item.dish_id);
  }
}

/** 还没买的同一种食材直接加量；已经买过的另起一项，但「适量」的调料不用再买 */
function addToShopping(db: Database.Database, orderId: number, ingredients: Ingredient[], flag: number): void {
  const rows = loadShopping(db, orderId);
  for (const { name, amount } of ingredients) {
    const same = rows.filter((r) => amountOf(r.name, name) !== null);
    const open = same.find((r) => !r.checked);
    if (open) {
      const next = shoppingName({ name, amount: addAmounts(amountOf(open.name, name) ?? '', amount) });
      if (next === open.name) continue;
      db.prepare('UPDATE shopping_items SET name = ?, added = MAX(added, ?) WHERE item_id = ?')
        .run(next, flag, open.item_id);
    } else if (same.length === 0 || hasExactAmount(amount)) {
      db.prepare('INSERT INTO shopping_items (order_id, name, added) VALUES (?, ?, ?)')
        .run(orderId, shoppingName({ name, amount }), flag);
    }
  }
}

/** 从订单里去掉一道菜，连同它的步骤和还没买的食材。须在事务中调用。 */
export function removeDish(db: Database.Database, orderId: number, itemId: number): { name: string; quantity: number } {
  const items = loadItems(db, orderId);
  const removed = items.find((i) => i.item_id === itemId);
  if (!removed) throw new HttpError(404, '这道菜已经不在这顿里了');
  if (items.length === 1) throw new HttpError(400, '只剩这一道菜了，不想做的话可以取消这一单');

  db.prepare('DELETE FROM order_items WHERE item_id = ?').run(itemId);
  db.prepare('DELETE FROM order_cooking_steps WHERE order_id = ? AND dish_id = ?').run(orderId, removed.dish_id);

  const needs = (item: OrderItemRow) => ({
    ingredients: loadIngredients(db, item.dish_id, item.dish_name),
    quantity: item.quantity,
  });
  const remaining = new Map(
    mergeIngredients(items.filter((i) => i !== removed).map(needs)).map((i) => [i.name, i.amount])
  );
  removeFromShopping(db, orderId, mergeIngredients([needs(removed)]), remaining);
  return { name: removed.dish_name, quantity: removed.quantity };
}

/** 减掉还没买的食材，已经买了的保留 */
function removeFromShopping(
  db: Database.Database,
  orderId: number,
  ingredients: Ingredient[],
  remaining: Map<string, string>,
): void {
  const rows = loadShopping(db, orderId);
  for (const { name, amount } of ingredients) {
    const same = rows.filter((r) => amountOf(r.name, name) !== null);
    const open = same.find((r) => !r.checked);
    if (!open) continue;

    const stillNeeded = remaining.get(name);
    let left = subtractAmounts(amountOf(open.name, name) ?? '', amount);
    // 减完了但其他菜还要用，而且没有买过：按剩下的菜重新写用量
    if (!left && !same.some((r) => r.checked)) left = stillNeeded ?? '';
    const covered = !left && same.some((r) => r.checked);
    if (stillNeeded === undefined || covered) {
      db.prepare('DELETE FROM shopping_items WHERE item_id = ?').run(open.item_id);
    } else {
      db.prepare('UPDATE shopping_items SET name = ? WHERE item_id = ?')
        .run(shoppingName({ name, amount: left }), open.item_id);
    }
  }
}
