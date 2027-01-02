/** Open Food Facts text search: the newer search service first (UK products, most scanned first), the classic one as a fallback. */

export interface OffProduct { code?: string; product_name?: string; product_name_en?: string; brands?: string | string[]; nutriments?: Record<string, number | string>; serving_quantity?: number | string; serving_size?: string }

const UA = 'MiniAnnapolis/0.1 (personal food diary)';
const FIELDS = 'code,product_name,product_name_en,brands,nutriments,serving_quantity,serving_size';

/** Brands come back as "xx:Yeo Valley" from the new service and "Yeo Valley, Arla" from the old one. */
export const brandOf = (b: OffProduct['brands']) => (Array.isArray(b) ? b[0] ?? '' : (b ?? '').split(',')[0]).replace(/^[a-z]{2}:/, '').trim();

async function newSearch(q: string, uk: boolean, size: number): Promise<OffProduct[]> {
  const u = new URL('https://search.openfoodfacts.org/search');
  const safe = q.replace(/["\\:]/g, ' ').trim();
  u.search = new URLSearchParams({ q: uk ? `${safe} countries:"en:united-kingdom"` : safe, page_size: String(size), sort_by: '-unique_scans_n', fields: FIELDS }).toString();
  const res = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
  return ((await res.json()) as { hits?: OffProduct[] }).hits ?? [];
}

async function oldSearch(q: string, uk: boolean, size: number): Promise<OffProduct[]> {
  const u = new URL('https://world.openfoodfacts.org/cgi/search.pl');
  u.search = new URLSearchParams({
    search_terms: q, search_simple: '1', action: 'process', json: '1', page_size: String(size), fields: FIELDS,
    ...(uk ? { tagtype_0: 'countries', tag_contains_0: 'contains', tag_0: 'united-kingdom' } : {}),
  }).toString();
  const res = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(res.status === 429 ? 'Open Food Facts is busy: wait a minute and try again' : `Open Food Facts said ${res.status}`);
  return ((await res.json()) as { products?: OffProduct[] }).products ?? [];
}

export async function offSearch(q: string, uk = true, size = 20): Promise<OffProduct[]> {
  try {
    return await newSearch(q, uk, size);
  } catch {
    return oldSearch(q, uk, size).catch((e) => { throw new Error(e instanceof Error && e.message.startsWith('Open') ? e.message : 'Couldn’t reach Open Food Facts. Check the internet'); });
  }
}
