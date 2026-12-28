export interface Ingredient {
  name: string;
  amount: string;
}

/** 拆出用量开头的数字，例如「1.5斤」→ 1.5 + 斤；「适量」没有数字，返回 null */
function parseAmount(amount: string): { value: number; unit: string } | null {
  const match = /^(\d+(?:\.\d+)?)\s*([^\d\s/.~-][^\d]*)?$/.exec(amount.trim());
  return match ? { value: Number(match[1]), unit: (match[2] ?? '').trim() } : null;
}

/** 已经合并好的用量之间的分隔，例如「6片 + 20克」 */
const SEPARATOR = ' + ';

/**
 * 合并多道菜的食材，同名的合为一项：
 * 单位相同的用量按份数相加，无法相加的（单位不同、「适量」等）并列列出。
 */
export function mergeIngredients(dishes: { ingredients: Ingredient[]; quantity: number }[]): Ingredient[] {
  const merged = new Map<string, { sums: Map<string, number>; ranges: string[]; vague: Set<string> }>();

  for (const { ingredients, quantity } of dishes) {
    for (const { name, amount } of ingredients) {
      let entry = merged.get(name);
      if (!entry) {
        entry = { sums: new Map(), ranges: [], vague: new Set() };
        merged.set(name, entry);
      }
      const parsed = parseAmount(amount);
      if (parsed) {
        entry.sums.set(parsed.unit, (entry.sums.get(parsed.unit) ?? 0) + parsed.value * quantity);
      } else if (/\d/.test(amount)) {
        // 「1-2个」这类写法无法相乘，保留原文并标出份数
        entry.ranges.push(quantity > 1 ? `${amount}×${quantity}` : amount);
      } else if (amount) {
        entry.vague.add(amount);
      }
    }
  }

  return [...merged].map(([name, { sums, ranges, vague }]) => {
    const exact = [...sums].map(([unit, value]) => formatAmount(value, unit)).concat(ranges);
    // 已有具体用量时，不再附带「适量」
    return { name, amount: (exact.length > 0 ? exact : [...vague]).join(SEPARATOR) };
  });
}

/** 去掉浮点误差，例如 0.1 + 0.2 */
function formatAmount(value: number, unit: string): string {
  return `${Number(value.toFixed(2))}${unit}`;
}

/** 购物项的文字，例如「番茄 5个」 */
export function shoppingName({ name, amount }: Ingredient): string {
  return amount ? `${name} ${amount}` : name;
}

/** 购物项是这种食材时返回它的用量（没写用量时为空字符串），否则返回 null */
export function amountOf(itemName: string, ingredient: string): string | null {
  if (itemName === ingredient) return '';
  return itemName.startsWith(`${ingredient} `) ? itemName.slice(ingredient.length + 1).trim() : null;
}

export function hasExactAmount(amount: string): boolean {
  return /\d/.test(amount);
}

/** 两份用量相加 */
export function addAmounts(a: string, b: string): string {
  const parts = [...a.split(SEPARATOR), ...b.split(SEPARATOR)].map((amount) => ({ name: '', amount }));
  return mergeIngredients([{ ingredients: parts, quantity: 1 }])[0].amount;
}

/** 从一份用量里减去另一份，减完了返回空字符串 */
export function subtractAmounts(from: string, removed: string): string {
  const parts = from.split(SEPARATOR);
  for (const text of removed.split(SEPARATOR)) {
    const target = parseAmount(text);
    const index = parts.findIndex((p) => (target ? parseAmount(p)?.unit === target.unit : p === text));
    if (index === -1) continue;
    const left = target ? (parseAmount(parts[index])?.value ?? 0) - target.value : 0;
    // 浮点误差范围内视为减完
    if (target && left > 0.001) parts[index] = formatAmount(left, target.unit);
    else parts.splice(index, 1);
  }
  return parts.join(SEPARATOR);
}
