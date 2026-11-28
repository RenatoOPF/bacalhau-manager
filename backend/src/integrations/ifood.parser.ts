import { OrderChannel } from '@prisma/client';
import {
  ParsedExternalOrder,
  ParsedExternalItem,
  brlToCents,
} from './parsed-order';

/** Reconhece uma comanda do iFood pelo cabeçalho. */
export function isIfood(lines: string[]): boolean {
  return lines
    .slice(0, 6)
    .some((l) => /\biFood\b/i.test(l) || /Gestor Web/i.test(l));
}

/**
 * Parser da comanda de "Expedição" do iFood (Gestor de Pedidos). Baseado em
 * amostras reais capturadas via impressora fake. Retorna null se não achar o
 * mínimo (id externo + itens) — nesse caso a captura é só arquivada.
 */
export function parseIfood(lines: string[]): ParsedExternalOrder | null {
  const firstMatch = (re: RegExp): string | undefined => {
    for (const l of lines) {
      const m = l.match(re);
      if (m) return m[1].trim();
    }
    return undefined;
  };

  const localizador = firstMatch(/Localizador:\s*(.+)/);
  const externalId = localizador
    ? localizador.replace(/\s+/g, '')
    : firstMatch(/ID:\s*(\d+)/);

  // Número curto exibido pelo iFood: "PEDIDO: #8156" (layout real). Fallback:
  // dígitos logo após "EXPEDICAO" (layout do pedido de teste).
  let shortNumber = firstMatch(/PEDIDO:?\s*#\s*(\d+)/);
  if (!shortNumber) {
    const expIdx = lines.findIndex((l) => /EXPEDICAO/i.test(l));
    if (expIdx >= 0) {
      for (const l of lines.slice(expIdx + 1, expIdx + 6)) {
        const m = l.match(/^\s*(\d+)\b/);
        if (m) {
          shortNumber = m[1];
          break;
        }
      }
    }
  }

  // Telefone + cliente: a linha do telefone contém "ID:" e dígitos de telefone.
  let customerPhone: string | undefined;
  let customerName: string | undefined;
  const phoneIdx = lines.findIndex(
    (l) => /ID:\s*\d+/.test(l) && /\d{3}/.test(l.split('ID:')[0]),
  );
  if (phoneIdx >= 0) {
    customerPhone = lines[phoneIdx].split('ID:')[0].trim() || undefined;
    for (let i = phoneIdx - 1; i >= 0; i--) {
      if (lines[i].trim()) {
        customerName = lines[i].trim();
        break;
      }
    }
  }

  // Itens: "Nx  NOME   R$ x,xx"; sub-linhas (Obs / complementos) vão nas notes.
  const items: ParsedExternalItem[] = [];
  let cur: (ParsedExternalItem & { _notes: string[] }) | null = null;
  const push = () => {
    if (cur) {
      const { _notes, ...rest } = cur;
      items.push({ ...rest, notes: _notes.join(' | ') || null });
      cur = null;
    }
  };
  for (const l of lines) {
    const m = l.match(/^(\d+)x\s+(.+?)\s+R\$\s*([\d.,]+)\s*$/);
    if (m) {
      push();
      const qty = Number(m[1]);
      // O valor impresso é o total da linha (qty × unitário), não o unitário.
      const unitCents = Math.round(brlToCents(m[3]) / qty);
      cur = {
        quantity: qty,
        name: m[2].trim(),
        priceCents: unitCents,
        _notes: [],
      };
      continue;
    }
    if (cur) {
      const s = l.trim();
      if (!s) continue;
      if (s.startsWith('Obs:')) cur._notes.push(s);
      else if (/^\d+\s+.+R\$/.test(s))
        cur._notes.push(s.trim()); // preserva o preço para extração em expandComplements
      else if (s.startsWith('---') || /Pagamento/i.test(s)) {
        push();
        break;
      } else if (cur._notes.length === 0) {
        // Continuação do nome do prato (quebra de linha pela impressora),
        // antes de qualquer opção/Obs — ex.: "Coca-Cola" + "350ml".
        cur.name += ' ' + s;
      } else {
        // Continuação da última nota (opção ou Obs quebrados em duas linhas).
        cur._notes[cur._notes.length - 1] += ' ' + s;
      }
    }
  }
  push();

  const totalStr = firstMatch(/Valor total do pedido:\s*R\$\s*([\d.,]+)/);
  const deliveryStr = firstMatch(/Taxa de entrega:\s*R\$\s*([\d.,]+)/);
  const itemsCents = totalStr ? brlToCents(totalStr) : 0;
  const deliveryFeeCents = deliveryStr ? brlToCents(deliveryStr) : 0;

  if (!externalId || items.length === 0) return null;

  // Campos de endereço podem quebrar em múltiplas linhas quando o texto
  // ultrapassa a largura da bobina (ex.: nomes de avenida longos em que o
  // número vai parar na linha seguinte). Lê a linha do rótulo e concatena
  // linhas subsequentes até encontrar outro rótulo conhecido ou separador.
  const NEXT_FIELD_RE =
    /^(?:Endere[cç]o|Comp|Bairro|Ref|Cidade|CEP|ITENS DO PEDIDO|---)/i;

  const multilineField = (labelRe: RegExp): string | undefined => {
    const idx = lines.findIndex((l) => labelRe.test(l));
    if (idx < 0) return undefined;
    const first = lines[idx].replace(labelRe, '').trim();
    const parts: string[] = first ? [first] : [];
    for (let i = idx + 1; i < lines.length; i++) {
      const s = lines[i].trim();
      if (!s) break;
      if (NEXT_FIELD_RE.test(s)) break;
      parts.push(s);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim() || undefined;
  };

  return {
    channel: OrderChannel.IFOOD,
    externalId,
    shortNumber,
    customerName,
    customerPhone,
    addressStreet: multilineField(/^\s*Endere[cç]o:\s*/i),
    addressComplement: multilineField(/^\s*Comp:\s*/i),
    addressNeighborhood: multilineField(/^\s*Bairro:\s*/i),
    // Só a referência de entrega; cidade/UF/CEP não vão para a comanda.
    addressReference: multilineField(/^\s*Ref:\s*/i),
    items,
    deliveryFeeCents,
    // Total = itens + taxa de entrega (a taxa de serviço é do iFood, fica fora).
    totalCents: itemsCents + deliveryFeeCents,
    paidOnline: lines.some((l) => /Pagamento realizado/i.test(l)),
  };
}
