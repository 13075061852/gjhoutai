export type SpectrumSearchMode = 'fuzzy' | 'exact';

export interface SpectrumSearchableItem {
  code?: string;
  title?: string;
  category?: string;
  tags?: string[];
}

const TOKEN_SEPARATOR_RE = /[\s_,，、;；/\\|()（）[\]【】·]+/;
const HAS_ASCII_ALNUM_RE = /[a-z0-9]/;
const MODEL_TOKEN_CHAR_RE = /[a-z0-9\-+.]/;

export function normalizeSpectrumSearchMode(value: unknown): SpectrumSearchMode {
  return value === 'exact' ? 'exact' : 'fuzzy';
}

function fieldMatchesExactTerm(field: string, term: string): boolean {
  if (!field || !term) return false;
  if (field === term) return true;

  const tokens = field.split(TOKEN_SEPARATOR_RE).filter(Boolean);
  if (tokens.includes(term)) return true;

  if (!HAS_ASCII_ALNUM_RE.test(term)) return false;

  let start = 0;
  while (start <= field.length - term.length) {
    const idx = field.indexOf(term, start);
    if (idx === -1) return false;
    const prev = idx > 0 ? field[idx - 1] : '';
    const next = idx + term.length < field.length ? field[idx + term.length] : '';
    if (!MODEL_TOKEN_CHAR_RE.test(prev) && !MODEL_TOKEN_CHAR_RE.test(next)) {
      return true;
    }
    start = idx + 1;
  }

  return false;
}

export function matchesSpectrumQuery(
  item: SpectrumSearchableItem,
  rawQuery: string,
  searchMode: SpectrumSearchMode = 'fuzzy',
): boolean {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return true;

  const tags = Array.isArray(item.tags) ? item.tags : [];
  if (searchMode !== 'exact') {
    const text = [item.code, item.title, item.category, tags.join(' ')]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return text.includes(query);
  }

  const fields = [item.code, item.title, item.category, ...tags]
    .map((value) => String(value || '').trim().toLowerCase())
    .filter(Boolean);

  if (!fields.length) return false;
  if (fields.some((field) => field === query)) return true;

  const terms = query.split(/\s+/).filter(Boolean);
  return terms.every((term) => fields.some((field) => fieldMatchesExactTerm(field, term)));
}
