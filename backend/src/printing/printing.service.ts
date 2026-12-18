import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import * as net from 'net';
import {
  printer as ThermalPrinter,
  types as PrinterTypes,
  CharacterSet,
} from 'node-thermal-printer';
import { OrderChannel } from '@prisma/client';
import type { Order, OrderItem } from '@prisma/client';
import { toPrintOption, formatItemNote } from './printing-utils';

type OrderWithItems = Order & { items: OrderItem[] };

function formatBRL(cents: number): string {
  return (cents / 100)
    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    .replace(/ /g, ' ');
}

/** Extrai mensagem legível de qualquer tipo de erro lançado pelo node-thermal-printer. */
function errMsg(e: unknown): string {
  if (!e) return 'unknown';
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message || e.toString();
  return String(e);
}

/**
 * Quebra o texto em linhas de no máximo `width` colunas SEM cortar palavra no
 * meio: cada palavra fica inteira numa linha; se não couber no que resta, vai
 * para a linha de baixo. (O papel térmico, sem isso, corta a palavra no limite
 * da coluna.) Uma palavra maior que a largura fica sozinha na linha.
 */
function wrapWords(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) {
      line = word;
    } else if (line.length + 1 + word.length <= width) {
      line += ' ' + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

const NAME_PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'von', 'van']);

function firstTwoNames(name: string): string {
  const words = name.trim().split(/\s+/);
  const result: string[] = [];
  let count = 0;
  for (const word of words) {
    result.push(word);
    if (!NAME_PARTICLES.has(word.toLowerCase())) count++;
    if (count === 2) break;
  }
  return result.join(' ');
}

const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'Dinheiro',
  PIX: 'PIX',
  CARD: 'Cartão',
  ONLINE: 'Online',
};

/** Forma de pagamento legível, ex.: "Online (pago)". */
function prettyPayment(method: string, status: string): string {
  const m = PAYMENT_LABEL[method] ?? method;
  return `${m} (${status === 'PAID' ? 'pago' : 'pendente'})`;
}

/** Formata data ISO "YYYY-MM-DD" como "DD/MM/YYYY". */
function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

/** Data e hora do pedido, ex.: "14/07/2026 11:49" (hora local do caixa). */
function formatDateTime(date: Date): string {
  const d = new Date(date);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** Quebra uma string de interfaces separadas por vírgula em candidatos únicos. */
export function parseInterfaceCandidates(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      list.push(trimmed);
    }
  }
  return list;
}

/** Extrai host e porta de uma interface "tcp://host[:port]" (porta padrão 9100). */
export function parseTcpEndpoint(iface: string): { host: string; port: number } | null {
  const m = iface.match(/^tcp:\/\/([^:/]+)(?::(\d+))?$/i);
  if (!m) return null;
  return { host: m[1], port: m[2] ? Number(m[2]) : 9100 };
}

/** Testa rapidamente se uma porta TCP está acessível (sem enviar bytes para a impressora). */
function probeTcp(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * Impressão dos tickets via ESC/POS. As duas impressoras são acionadas
 * pelo PC do caixa (ponto central de impressão).
 *
 * Se a interface não estiver configurada no .env, a impressão é apenas
 * logada — permite desenvolver sem hardware. A confiabilidade de reenvio
 * fica a cargo da fila (BullMQ): lançar erro aqui dispara o retry.
 */
@Injectable()
export class PrintingService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PrintingService.name);
  private readonly width = Number(process.env.PRINTER_WIDTH ?? 32);
  private readonly keepaliveTimers: NodeJS.Timeout[] = [];
  // Lembra o último IP que respondeu por slot (ex.: "COZINHA") para evitar
  // sondar IPs inativos a cada pedido quando há lista de fallback no .env.
  private readonly lastActiveInterface = new Map<string, string>();

  // DLE EOT 1 — consulta de status em tempo real: não avança papel nem altera estado.
  private static readonly KEEPALIVE_CMD = Buffer.from([0x10, 0x04, 0x01]);
  private static readonly KEEPALIVE_INTERVAL_MS = 9 * 60 * 1000; // 9 min < 10 min de auto-off

  onApplicationBootstrap() {
    // Keep-alive para impressoras Bluetooth (auto-off em 10 min).
    // USB não precisa — só Bluetooth desliga sozinha por inatividade.
    const interfaces = [
      process.env.PRINTER_CASHIER_INTERFACE,
    ].filter(Boolean) as string[];

    if (interfaces.length === 0) return;

    for (const iface of interfaces) {
      // Aguarda 30s antes do primeiro pulso para a impressora estar pronta.
      const initial = setTimeout(() => this.sendKeepalive(iface), 30_000);
      const recurring = setInterval(() => this.sendKeepalive(iface), PrintingService.KEEPALIVE_INTERVAL_MS);
      this.keepaliveTimers.push(initial, recurring);
    }

    this.logger.log(
      `[KEEPALIVE] iniciado para impressora do caixa (Bluetooth, intervalo: 8 min)`,
    );
  }

  onApplicationShutdown() {
    for (const t of this.keepaliveTimers) clearTimeout(t);
  }

  private async sendKeepalive(iface: string): Promise<void> {
    try {
      const p = this.buildPrinter(iface);
      p.raw(PrintingService.KEEPALIVE_CMD);
      await p.execute();
      this.logger.debug(`[KEEPALIVE] pulso enviado para ${iface}`);
    } catch (e: any) {
      this.logger.warn(`[KEEPALIVE] falhou para ${iface}: ${e?.message ?? e}`);
    }
  }

  private buildPrinter(interfaceUrl: string): ThermalPrinter {
    return new ThermalPrinter({
      type: PrinterTypes.EPSON,
      interface: interfaceUrl,
      width: this.width,
      removeSpecialCharacters: false,
      characterSet: CharacterSet.PC860_PORTUGUESE,
    });
  }

  /** Ticket do caixa: itens + endereço + pagamento + total. */
  async printCashierTicket(order: OrderWithItems): Promise<void> {
    const iface = process.env.PRINTER_CASHIER_INTERFACE;
    if (!iface) {
      this.logger.warn(
        `[CAIXA] impressão simulada do pedido #${order.protocol} (sem PRINTER_CASHIER_INTERFACE)`,
      );
      return;
    }

    const p = this.buildPrinter(iface);
    p.alignCenter();
    p.bold(true);
    p.println('BACALHAU & CIA');
    p.bold(false);
    p.println(`Pedido #${order.dailyNumber}`);
    if (order.scheduledFor) {
      p.bold(true);
      p.println(`*** AGENDADO: ${formatIsoDate(order.scheduledFor)} ***`);
      p.bold(false);
    }
    // Pedido externo: referência do canal (ex.: "iFood #8156").
    if (order.channel !== OrderChannel.OWN && order.notes) {
      p.println(order.notes);
    }
    p.println(formatDateTime(order.createdAt));
    p.drawLine();
    p.alignLeft();
    for (const line of wrapWords(`Cliente: ${firstTwoNames(order.customerName)}`, this.width)) {
      p.println(line);
    }
    if (order.customerPhone) p.println(`Tel: ${order.customerPhone}`);
    const address = [
      `${order.addressStreet}${order.addressNumber ? ', ' + order.addressNumber : ''}`,
      order.addressComplement,
      order.addressNeighborhood,
      order.addressReference,
    ]
      .filter(Boolean)
      .join(' ');
    for (const line of wrapWords(`Endereço: ${address}`, this.width)) {
      p.println(line);
    }
    p.drawLine();
    for (const item of order.items) {
      // Nome (+ opção) em MAIÚSCULAS; opção no termo da cozinha (Individual/Inteira).
      // Pedidos iFood não têm optionNameSnapshot — a opção vem embutida no nome.
      const label = item.optionNameSnapshot
        ? `${item.nameSnapshot} (${toPrintOption(item.optionNameSnapshot)})`
        : toPrintOption(item.nameSnapshot);
      for (const line of wrapWords(`${item.quantity}x ${label.toUpperCase()}`, this.width)) {
        p.println(line);
      }
      if (item.notes) {
        for (const segment of formatItemNote(item.notes)) {
          for (const line of wrapWords(segment, this.width)) {
            p.println(line);
          }
        }
      }
      p.alignRight();
      p.println(formatBRL(item.priceCents * item.quantity));
      p.alignLeft();
    }
    p.drawLine();
    if (order.discountCents > 0) {
      const code = order.couponCode ? ` (${order.couponCode})` : '';
      p.println(`Desconto${code}: -${formatBRL(order.discountCents)}`);
    }
    if (order.deliveryFeeCents > 0) {
      p.println(`Taxa de entrega: ${formatBRL(order.deliveryFeeCents)}`);
    }
    p.bold(true);
    p.println(`TOTAL: ${formatBRL(order.totalCents)}`);
    p.bold(false);
    p.println(
      `Pagamento: ${prettyPayment(order.paymentMethod, order.paymentStatus)}`,
    );
    p.cut();

    await this.execute(p, 'CAIXA', order.protocol);
  }

  /**
   * Escolhe a interface ativa quando há múltiplos endereços de fallback
   * separados por vírgula (ex.: "tcp://192.168.1.104:9100,tcp://192.168.1.102:9100").
   * Testa primeiro o último endereço que funcionou; se não responder em ~1,5s,
   * sonda os demais em paralelo e memoriza o primeiro que aceitar conexão.
   */
  private async resolveInterface(slot: string, candidates: string[]): Promise<string> {
    if (candidates.length === 1) return candidates[0];

    const preferred = this.lastActiveInterface.get(slot);
    const ordered =
      preferred && candidates.includes(preferred)
        ? [preferred, ...candidates.filter((c) => c !== preferred)]
        : candidates;

    const first = ordered[0];
    const firstTcp = parseTcpEndpoint(first);
    if (!firstTcp || (await probeTcp(firstTcp.host, firstTcp.port))) {
      this.lastActiveInterface.set(slot, first);
      return first;
    }

    const rest = ordered.slice(1);
    try {
      const winner = await Promise.any(
        rest.map(async (iface) => {
          const tcp = parseTcpEndpoint(iface);
          if (!tcp) return iface;
          const ok = await probeTcp(tcp.host, tcp.port);
          if (!ok) throw new Error(`unreachable: ${iface}`);
          return iface;
        }),
      );
      if (this.lastActiveInterface.get(slot) !== winner) {
        this.logger.log(`[${slot}] endereço ativo atualizado para ${winner}`);
      }
      this.lastActiveInterface.set(slot, winner);
      return winner;
    } catch {
      throw new Error(
        `[${slot}] nenhum endereço respondeu (${candidates.join(', ')})`,
      );
    }
  }

  /** Ticket da cozinha: número + itens + observações. NUNCA inclui endereço. */
  async printKitchenTicket(order: OrderWithItems): Promise<void> {
    const slot1 = parseInterfaceCandidates(process.env.PRINTER_KITCHEN_INTERFACE);
    if (slot1.length === 0) {
      this.logger.warn(
        `[COZINHA] impressão simulada do pedido #${order.protocol} (sem PRINTER_KITCHEN_INTERFACE)`,
      );
      return;
    }

    const slot2 = parseInterfaceCandidates(process.env.PRINTER_KITCHEN_INTERFACE_2);
    const slots: { label: string; candidates: string[] }[] = [
      { label: 'COZINHA', candidates: slot1 },
      ...(slot2.length > 0 ? [{ label: 'COZINHA-2', candidates: slot2 }] : []),
    ];

    const results = await Promise.allSettled(
      slots.map(async ({ label, candidates }) => {
        const iface = await this.resolveInterface(label, candidates);
        const p = this.buildPrinter(iface);
        this.applyKitchenContent(p, order);
        return this.execute(p, label, order.protocol);
      }),
    );

    const failures = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    for (const f of failures) {
      this.logger.error(`[COZINHA] falha em uma impressora: ${errMsg(f.reason)}`);
    }
    // Se TODAS as impressoras falharam, propaga o erro para disparar o retry.
    if (failures.length === results.length) {
      throw failures[0].reason ?? new Error('[COZINHA] todas as impressoras falharam');
    }
  }

  private applyKitchenContent(p: ThermalPrinter, order: OrderWithItems): void {
    p.println('');
    p.println('');
    p.println('');
    p.alignCenter();
    p.setTextQuadArea();
    for (const line of wrapWords(firstTwoNames(order.customerName).toUpperCase(), Math.floor(this.width / 2))) {
      p.println(line);
    }
    p.setTextNormal();
    p.println(`PEDIDO #${order.dailyNumber}`);
    if (order.scheduledFor) {
      p.bold(true);
      p.println(`*** AGENDADO: ${formatIsoDate(order.scheduledFor)} ***`);
      p.bold(false);
    }
    // Pedido externo: referência do canal (ex.: "iFood #8156").
    if (order.channel !== OrderChannel.OWN && order.notes) {
      p.println(order.notes);
    }
    p.println(new Date(order.createdAt).toLocaleTimeString('pt-BR'));
    p.drawLine();
    p.alignLeft();
    p.setTextDoubleWidth();
    const wideWidth = 16;
    for (const item of order.items) {
      const label = item.optionNameSnapshot
        ? `${item.nameSnapshot} (${toPrintOption(item.optionNameSnapshot)})`.toUpperCase()
        : toPrintOption(item.nameSnapshot).toUpperCase();
      for (const line of wrapWords(`${item.quantity}x ${label}`, wideWidth)) {
        p.println(line);
      }
      if (item.notes) {
        for (const segment of formatItemNote(item.notes)) {
          const isOption = segment.startsWith('(');
          if (isOption) {
            for (const line of wrapWords(segment, wideWidth)) {
              p.println(line);
            }
          } else {
            p.setTextNormal();
            for (const line of wrapWords(segment, this.width)) {
              p.println(line);
            }
            p.setTextDoubleWidth();
          }
        }
      }
      p.println('');
    }
    p.setTextNormal();
    // Obs. geral só para pedidos próprios (nos externos a nota é a referência,
    // já mostrada no topo).
    if (order.channel === OrderChannel.OWN && order.notes) {
      p.drawLine();
      p.println(`Obs. geral: ${order.notes}`);
    }
    p.cut();
  }

  private async execute(
    p: ThermalPrinter,
    label: string,
    protocol: number,
  ): Promise<void> {
    // Sem pré-checagem via isPrinterConnected(): para interfaces UNC
    // (//localhost/Nome) ela usa fs.existsSync, que sempre retorna false
    // para compartilhamentos de impressora — falso negativo mesmo com a
    // impressora acessível. p.execute() já rejeita/lança se a escrita
    // falhar, o que a fila (BullMQ) usa pra disparar o retry.
    try {
      await p.execute();
    } catch (e: unknown) {
      // node-thermal-printer às vezes lança objetos sem .message; garantimos
      // uma mensagem legível para que o BullMQ preencha failedReason corretamente.
      throw new Error(`[${label}] falha na impressora (pedido #${protocol}): ${errMsg(e)}`);
    }
    this.logger.log(`[${label}] ticket impresso (pedido #${protocol})`);
  }
}
