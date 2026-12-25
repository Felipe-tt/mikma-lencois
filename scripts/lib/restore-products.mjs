/**
 * Escolhe o que restaurar de produtos apagados (scripts/restaurar-produtos.mjs).
 * Puro (sem Firestore), para testar.
 */

/** Id do produto de um caminho "products/{id}" ou "products/{id}/sub/...". */
function productIdOf(path) {
  const parts = path.split('/');
  return parts[0] === 'products' && parts.length >= 2 ? parts[1] : null;
}

/**
 * Produtos que estão em algum backup e não existem mais no banco.
 * `backups`: [{ name, docs: [{ p, d }] }], do mais novo para o mais antigo.
 * Cada produto sai do backup mais novo que o tem (o estado mais recente),
 * junto com as subcoleções dele e o estoque (inventory com productId igual).
 * `only`: se vier, restringe a esses ids.
 */
export function pickMissing(backups, currentIds, only) {
  const picked = new Map();
  for (const backup of backups) {
    const ids = new Set();
    for (const x of backup.docs) {
      const id = productIdOf(x.p);
      if (id && x.p.split('/').length === 2 && !currentIds.has(id) && !picked.has(id) && (!only || only.has(id))) {
        ids.add(id);
      }
    }
    for (const id of ids) {
      const docs = backup.docs.filter(
        x => productIdOf(x.p) === id || (x.p.startsWith('inventory/') && x.d?.productId === id),
      );
      const main = docs.find(x => x.p === `products/${id}`);
      picked.set(id, { id, backup: backup.name, data: main.d, docs });
    }
  }
  return [...picked.values()];
}

/** Caminhos no Storage citados por URLs do Firebase dentro de um valor. */
export function storagePaths(value) {
  const out = new Set();
  const walk = v => {
    if (typeof v === 'string') {
      const m = v.match(/\/o\/([^?#]+)/);
      if (m && v.includes('firebasestorage')) {
        try {
          out.add(decodeURIComponent(m[1]));
        } catch {
          /* URL quebrada: ignora */
        }
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(value);
  return [...out];
}

/** Assinatura de um produto: categoria e as variantes (tamanho, cor, tecido). */
export function productKey(p) {
  const vs = (p?.variants ?? [])
    .map(v =>
      [
        v.size,
        String(v.colorName || v.color || '')
          .trim()
          .toLowerCase(),
        String(v.fabric ?? '')
          .trim()
          .toLowerCase(),
      ].join('/'),
    )
    .sort();
  return `${String(p?.category ?? '').toLowerCase()}|${vs.join(',')}`;
}

/**
 * Apagados que foram recriados: há no banco um produto igual (mesma
 * categoria, tamanho, cor e tecido) que ainda não existia no backup de onde
 * o apagado vem, ou seja, cadastrado depois. Cada atual cobre um apagado só.
 * Devolve Map(id apagado, id do atual).
 */
export function recreatedBy(missing, currentProducts, backups) {
  const inBackup = new Map(
    backups.map(b => [
      b.name,
      new Set(b.docs.filter(x => x.p.split('/').length === 2 && x.p.startsWith('products/')).map(x => x.p.slice(9))),
    ]),
  );
  const used = new Set();
  const out = new Map();
  for (const m of missing) {
    const before = inBackup.get(m.backup) ?? new Set();
    const key = productKey(m.data);
    const twin = currentProducts.find(c => !used.has(c.id) && !before.has(c.id) && productKey(c.data) === key);
    if (twin) {
      used.add(twin.id);
      out.set(m.id, twin.id);
    }
  }
  return out;
}
