const BRAZIL_UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
  'UF', // usado em amostras/testes anonimizados
]);

const CITY_UF_ANCHOR_RE =
  /,\s*([\p{L}][\p{L}\s.'’]{1,40}?)\s*-\s*([A-Z]\s*[A-Z])(?=[\s,]|$)/gu;

/** Remove acentos, converte para minúsculas e colapsa espaços. */
export function normalizeNeighborhoodText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function compactText(s: string): string {
  return normalizeNeighborhoodText(s).replace(/[^a-z0-9]/g, '');
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function endsWithWordBoundary(haystack: string, needle: string): boolean {
  if (!needle || !haystack.endsWith(needle)) return false;
  if (haystack.length === needle.length) return true;
  const prevChar = haystack[haystack.length - needle.length - 1];
  return /[\s,./\-()]/.test(prevChar);
}

function includesWordBoundary(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const re = new RegExp(`(?:^|[\\s,./\\-()])${escapeRegex(needle)}(?:$|[\\s,./\\-()])`);
  return re.test(haystack);
}

/**
 * Retorna a parte do endereço anterior a ", <Cidade> - <UF>" (ex.: ", Maceió - AL").
 * Tolera quebras de linha da térmica dentro da cidade ("Macei ó") ou da UF ("A L").
 * Retorna null se não encontrar uma âncora cidade-UF válida.
 */
export function extractAddressBeforeCity(fullAddr: string): string | null {
  CITY_UF_ANCHOR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITY_UF_ANCHOR_RE.exec(fullAddr)) !== null) {
    const uf = match[2].replace(/\s+/g, '');
    if (BRAZIL_UFS.has(uf)) {
      return fullAddr.slice(0, match.index).trim();
    }
  }
  return null;
}

export interface NeighborhoodCandidate {
  id: string;
  name: string;
}

/**
 * Vincula um pedido externo a um bairro cadastrado de forma segura:
 * 1. Match exato em `parsedNeighborhood` (normalizado ou sem espaços).
 * 2. Match de sufixo em `parsedNeighborhood` (ex.: "apartamento. 405 Ponta Verde" → "Ponta Verde").
 * 3. Match de sufixo no trecho de `addressStreet` anterior a ", <Cidade> - <UF>"
 *    (ignora complementos/referências após a cidade, como "Edf ponta verde" ou "Conjunto Pajucara").
 * 4. Fallback por palavra inteira em `parsedNeighborhood` (mínimo 4 chars).
 */
export function matchRegisteredNeighborhood<T extends NeighborhoodCandidate>(
  neighborhoods: T[],
  parsedNeighborhood?: string | null,
  addressStreet?: string | null,
): T | undefined {
  if (neighborhoods.length === 0) return undefined;

  // Ordena do nome mais longo para o mais curto para evitar que prefixos/sufixos
  // curtos vençam nomes compostos (ex.: "Ponta da Terra" antes de um nome menor).
  const sorted = [...neighborhoods]
    .map((n) => ({
      item: n,
      norm: normalizeNeighborhoodText(n.name),
      comp: compactText(n.name),
    }))
    .filter((n) => n.norm.length > 0)
    .sort((a, b) => b.norm.length - a.norm.length);

  if (parsedNeighborhood) {
    const normTarget = normalizeNeighborhoodText(parsedNeighborhood);
    const compTarget = compactText(parsedNeighborhood);

    if (normTarget) {
      // 1. Match exato
      const exact =
        sorted.find((n) => n.norm === normTarget) ??
        (compTarget.length >= 3
          ? sorted.find((n) => n.comp === compTarget)
          : undefined);
      if (exact) return exact.item;

      // 2. Sufixo em parsedNeighborhood (ex.: "5 05 Pajuçara", "apartamento. 405 Ponta Verde")
      const suffix =
        sorted.find((n) => endsWithWordBoundary(normTarget, n.norm)) ??
        sorted.find((n) => n.comp.length >= 4 && compTarget.endsWith(n.comp));
      if (suffix) return suffix.item;
    }
  }

  // 3. Sufixo no trecho do endereço imediatamente anterior a ", <Cidade> - <UF>"
  if (addressStreet) {
    const beforeCity = extractAddressBeforeCity(addressStreet);
    if (beforeCity) {
      const normBefore = normalizeNeighborhoodText(beforeCity);
      const compBefore = compactText(beforeCity);

      const byAnchor =
        sorted.find((n) => endsWithWordBoundary(normBefore, n.norm)) ??
        sorted.find((n) => n.comp.length >= 4 && compBefore.endsWith(n.comp));
      if (byAnchor) return byAnchor.item;
    }
  }

  // 4. Fallback por palavra inteira no parsedNeighborhood (evita falsos positivos como "al" em "Cruz das Almas")
  if (parsedNeighborhood) {
    const normTarget = normalizeNeighborhoodText(parsedNeighborhood);
    if (normTarget.length >= 4) {
      const partial =
        sorted.find((n) => n.norm.length >= 4 && includesWordBoundary(normTarget, n.norm)) ??
        sorted.find((n) => includesWordBoundary(n.norm, normTarget));
      if (partial) return partial.item;
    }
  }

  return undefined;
}
