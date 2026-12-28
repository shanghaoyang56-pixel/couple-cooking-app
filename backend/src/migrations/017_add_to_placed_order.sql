-- 接单之后又加的菜，以及因此新增或加量的食材
ALTER TABLE order_items ADD COLUMN added INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shopping_items ADD COLUMN added INTEGER NOT NULL DEFAULT 0;
-- 手动添加的购物项，加菜和去掉菜时不会改动
ALTER TABLE shopping_items ADD COLUMN is_manual INTEGER NOT NULL DEFAULT 0;

-- 下单之后加菜、去掉菜的记录，让两个人都知道菜单变了
CREATE TABLE order_events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(order_id),
  user_id INTEGER NOT NULL REFERENCES users(user_id),
  -- add 加菜，remove 去掉，decline 做饭的人做不了
  type TEXT NOT NULL CHECK (type IN ('add', 'remove', 'decline')),
  dish_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_order_events_order ON order_events(order_id);

-- 不再有「选了但没提交」的订单：空的取消，有菜的视为已下单
UPDATE orders SET status = 'cancelled'
WHERE status = 'draft' AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.order_id);
UPDATE orders SET status = CASE
  WHEN cook_user_id IS NOT NULL AND cook_user_id <> creator_user_id THEN 'pending_confirm'
  ELSE 'waiting_shopping'
END
WHERE status = 'draft';
