// Group products into contiguous category sections while preserving the
// incoming product order (the API returns products sorted by category order).
export function groupProductsByCategory(products) {
  const groups = [];
  const byKey = new Map();

  for (const product of products) {
    const key =
      product.category?.id != null
        ? String(product.category.id)
        : "uncategorized";
    let group = byKey.get(key);
    if (!group) {
      group = {
        key,
        name: product.category?.name || "Other",
        products: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.products.push(product);
  }

  return groups;
}
