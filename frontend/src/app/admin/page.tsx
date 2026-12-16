'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { formatPhone } from '@/lib/phone';
import { formatIsoDateBR } from '@/lib/date';
import {
  api,
  auth,
  formatBRL,
  printLabel,
  CHANNEL_LABEL,
  PAYMENT_LABEL,
  type Courier,
  type Neighborhood,
  type Order,
  type OrderStatus,
} from '@/lib/api';

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:3001';

const STATUS_LABEL: Record<OrderStatus, string> = {
  RECEIVED: 'Recebido',
  IN_PREPARATION: 'Em preparo',
  READY: 'Pronto',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Entregue',
  CANCELED: 'Cancelado',
};

const STATUS_SUMMARY_ITEMS: {
  status: OrderStatus;
  singular: string;
  plural: string;
  activeClass: string;
  dotClass: string;
  hideWhenZero?: boolean;
}[] = [
  {
    status: 'RECEIVED',
    singular: 'pedido recebido',
    plural: 'pedidos recebidos',
    activeClass: 'border-gray-300 bg-gray-100 text-gray-800',
    dotClass: 'bg-gray-500',
  },
  {
    status: 'IN_PREPARATION',
    singular: 'pedido em preparo',
    plural: 'pedidos em preparo',
    activeClass: 'border-yellow-300 bg-yellow-100 text-yellow-900',
    dotClass: 'bg-yellow-500',
  },
  {
    status: 'READY',
    singular: 'pedido pronto',
    plural: 'pedidos prontos',
    activeClass: 'border-brand-gold/60 bg-brand-gold/25 text-brand-ink',
    dotClass: 'bg-brand-gold-dark',
  },
  {
    status: 'OUT_FOR_DELIVERY',
    singular: 'pedido saiu para entrega',
    plural: 'pedidos saíram para entrega',
    activeClass: 'border-blue-300 bg-blue-100 text-blue-900',
    dotClass: 'bg-blue-500',
  },
  {
    status: 'DELIVERED',
    singular: 'pedido entregue',
    plural: 'pedidos entregues',
    activeClass: 'border-green-300 bg-green-100 text-green-900',
    dotClass: 'bg-brand-green',
  },
  {
    status: 'CANCELED',
    singular: 'pedido cancelado',
    plural: 'pedidos cancelados',
    activeClass: 'border-red-300 bg-red-100 text-red-800',
    dotClass: 'bg-brand-red',
    hideWhenZero: true,
  },
];

// Próximo status do fluxo (avanço feito pelo caixa/gerente).
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  RECEIVED: 'IN_PREPARATION',
  IN_PREPARATION: 'READY',
  READY: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
};

/** minúsculas, sem acento, espaços únicos — para casar bairro por texto. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const DONE_STATUSES = new Set<OrderStatus>(['DELIVERED', 'CANCELED']);

const SIZE_KEYWORDS = ['meia', 'inteira', 'porcao', 'porcão', 'porção', 'individual', 'unico', 'único'];

function extractSizeTag(notes: string | null): { tag: string | null; rest: string | null } {
  if (!notes) return { tag: null, rest: null };
  const segments = notes.split(' | ');
  const first = segments[0].trim();
  const stripped = first.replace(/^\d+\s+/, '');
  const lc = stripped.toLowerCase();
  if (SIZE_KEYWORDS.some((kw) => lc.includes(kw))) {
    return { tag: stripped.toUpperCase(), rest: segments.slice(1).join(' | ') || null };
  }
  return { tag: null, rest: notes };
}

export default function CaixaPage() {
  const qc = useQueryClient();
  const [showDone, setShowDone] = useState(false);
  const [showScheduled, setShowScheduled] = useState(false);

  const { data: orders } = useQuery({
    queryKey: ['orders'],
    queryFn: () => api.listOrders(),
    refetchInterval: 180_000,
  });
  const { data: scheduledOrders } = useQuery({
    queryKey: ['orders-scheduled'],
    queryFn: () => api.listScheduledOrders(),
    refetchInterval: 180_000,
  });
  const { data: couriers } = useQuery({
    queryKey: ['couriers'],
    queryFn: () => api.listCouriers(),
  });
  const { data: neighborhoods } = useQuery({
    queryKey: ['neighborhoods'],
    queryFn: () => api.listNeighborhoods(),
  });
  const { data: printConfig } = useQuery({
    queryKey: ['print-config'],
    queryFn: () => api.getPrintConfig(),
  });
  const togglePrint = useMutation({
    mutationFn: (enabled: boolean) => api.setPrintConfig(enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['print-config'] }),
  });

  // Tempo real: novos pedidos, mudanças de status e confirmações de impressão.
  useEffect(() => {
    const socket = io(WS_URL, {
      transports: ['websocket'],
      auth: { token: auth.getToken() },
    });
    const refresh = () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['orders-scheduled'] });
    };
    socket.on('connect', refresh);
    socket.on('order:created', refresh);
    socket.on('order:status', refresh);
    socket.on('order:print-confirmed', ({ orderId, target }: { orderId: string; target: 'cashier' | 'kitchen' }) => {
      const applyPrint = (prev?: Order[]) =>
        prev?.map((o) =>
          o.id === orderId
            ? { ...o, ...(target === 'cashier' ? { cashierPrintedAt: new Date().toISOString() } : { kitchenPrintedAt: new Date().toISOString() }) }
            : o,
        );
      qc.setQueryData<Order[]>(['orders'], applyPrint);
      qc.setQueryData<Order[]>(['orders-scheduled'], applyPrint);
    });
    return () => {
      socket.disconnect();
    };
  }, [qc]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['orders'] });
    qc.invalidateQueries({ queryKey: ['orders-scheduled'] });
  };

  const all = orders ?? [];
  const scheduled = scheduledOrders ?? [];
  const active = all.filter((o: Order) => !DONE_STATUSES.has(o.status));
  const done = all.filter((o: Order) => DONE_STATUSES.has(o.status));
  const statusCounts = all.reduce<Record<OrderStatus, number>>(
    (acc, order) => {
      acc[order.status] = (acc[order.status] ?? 0) + 1;
      return acc;
    },
    {
      RECEIVED: 0,
      IN_PREPARATION: 0,
      READY: 0,
      OUT_FOR_DELIVERY: 0,
      DELIVERED: 0,
      CANCELED: 0,
    },
  );

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between">
        <h1 className="page-title">Fila de pedidos</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={() => togglePrint.mutate(!(printConfig?.enabled ?? true))}
            disabled={togglePrint.isPending}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              (printConfig?.enabled ?? true)
                ? 'bg-brand-ink text-white hover:bg-brand-ink/80'
                : 'bg-gray-200 text-gray-500 hover:bg-gray-300'
            }`}
          >
            {(printConfig?.enabled ?? true) ? 'Impressao: ON' : 'Impressao: OFF'}
          </button>
          <Link href="/admin/balcao" className="btn-primary px-4 py-2 text-sm">
            + Novo pedido
          </Link>
        </div>
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-2"
        aria-label="Resumo de pedidos por status"
      >
        {STATUS_SUMMARY_ITEMS.map(
          ({ status, singular, plural, activeClass, dotClass, hideWhenZero }) => {
            const count = statusCounts[status];
            if (hideWhenZero && count === 0) return null;
            return (
              <span
                key={status}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  count > 0
                    ? activeClass
                    : 'border-brand-cream-dark bg-white/60 text-brand-ink/45'
                }`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    count > 0 ? dotClass : 'bg-brand-ink/20'
                  }`}
                />
                <span>
                  <strong className="font-mono font-bold">{count}</strong>{' '}
                  {count === 1 ? singular : plural}
                </span>
              </span>
            );
          },
        )}
      </div>

      {active.length === 0 && (
        <p className="mt-10 text-center text-sm text-brand-ink/50">
          Nenhum pedido em andamento.
        </p>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {active.map((order: Order) => (
          <OrderCard
            key={order.id}
            order={order}
            couriers={couriers ?? []}
            neighborhoods={neighborhoods ?? []}
            onChange={refresh}
          />
        ))}
      </div>

      {done.length > 0 && (
        <div className="mt-8">
          <button
            className="flex items-center gap-2 text-sm font-medium text-brand-ink/60 hover:text-brand-ink"
            onClick={() => setShowDone((v) => !v)}
          >
            <span>{showDone ? '▾' : '▸'}</span>
            Finalizados hoje ({done.length})
          </button>

          {showDone && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {done.map((order: Order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  couriers={couriers ?? []}
                  neighborhoods={neighborhoods ?? []}
                  onChange={refresh}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {scheduled.length > 0 && (
        <div className="mt-8">
          <button
            className="flex items-center gap-2 text-sm font-medium text-brand-ink/60 hover:text-brand-ink"
            onClick={() => setShowScheduled((v) => !v)}
          >
            <span>{showScheduled ? '▾' : '▸'}</span>
            Agendados futuros ({scheduled.length})
          </button>

          {showScheduled && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {scheduled.map((order: Order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  couriers={couriers ?? []}
                  neighborhoods={neighborhoods ?? []}
                  onChange={refresh}
                  isFutureScheduled
                />
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function OrderCard({
  order,
  couriers,
  neighborhoods,
  onChange,
  isFutureScheduled = false,
}: {
  order: Order;
  couriers: Courier[];
  neighborhoods: Neighborhood[];
  onChange: () => void;
  isFutureScheduled?: boolean;
}) {
  const next = NEXT_STATUS[order.status];
  const goingToDelivery = next === 'OUT_FOR_DELIVERY';

  // Sugere o bairro pelo texto do endereço: match exato, depois parcial seguro.
  const suggested = order.addressNeighborhood
    ? (neighborhoods.find(
        (n) => normalize(n.name) === normalize(order.addressNeighborhood ?? ''),
      ) ??
      neighborhoods.find((n) => {
        const a = normalize(n.name);
        const b = normalize(order.addressNeighborhood ?? '');
        return b.length >= 4 && (a.includes(b) || b.includes(a));
      }))
    : undefined;

  const [picking, setPicking] = useState(false);
  const [dispatchMode, setDispatchMode] = useState<'delivery' | 'coleta'>('delivery');
  const [courierId, setCourierId] = useState('');
  const [neighborhoodId, setNeighborhoodId] = useState(
    order.neighborhoodId ?? suggested?.id ?? '',
  );

  // Quando os bairros carregam depois do primeiro render, sincroniza o select
  // (o useState inicial roda com neighborhoods=[] se o fetch ainda não terminou).
  useEffect(() => {
    if (!neighborhoodId) {
      const id = order.neighborhoodId ?? suggested?.id ?? '';
      if (id) setNeighborhoodId(id);
    }
  }, [suggested?.id, order.neighborhoodId]);

  const advance = useMutation({
    mutationFn: (status: OrderStatus) => api.updateStatus(order.id, status),
    onSuccess: onChange,
  });
  const reopen = useMutation({
    mutationFn: () => api.updateStatus(order.id, 'READY'),
    onSuccess: onChange,
  });
  const reprintCashier = useMutation({ mutationFn: () => api.reprint(order.id, 'cashier') });
  const reprintKitchen = useMutation({ mutationFn: () => api.reprint(order.id, 'kitchen') });
  const remove = useMutation({
    mutationFn: () => api.deleteOrder(order.id),
    onSuccess: onChange,
  });
  const dispatch = useMutation({
    mutationFn: async () => {
      await api.assignDelivery(order.id, {
        courierId: courierId || null,
        neighborhoodId: neighborhoodId || null,
      });
      await api.updateStatus(order.id, 'OUT_FOR_DELIVERY');
    },
    onSuccess: () => {
      setPicking(false);
      onChange();
    },
  });
  const collectDispatch = useMutation({
    mutationFn: async () => {
      await api.assignDelivery(order.id, { courierId: null, neighborhoodId: null });
      await api.updateStatus(order.id, 'DELIVERED');
    },
    onSuccess: () => {
      setPicking(false);
      onChange();
    },
  });

  const onNext = () => {
    if (!next) return;
    if (goingToDelivery) setPicking(true);
    else advance.mutate(next);
  };

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-lg font-bold">
            #{order.dailyNumber}
          </span>
          {order.channel !== 'OWN' && (
            <span className="rounded bg-brand-red/10 px-2 py-0.5 text-xs font-semibold text-brand-red">
              {CHANNEL_LABEL[order.channel]}
            </span>
          )}
          {order.channel !== 'OWN' && order.notes && (
            <span className="text-xs font-mono text-brand-ink/60">
              {order.notes.match(/#\S+/)?.[0] ?? order.notes}
            </span>
          )}
          {order.scheduledFor && (
            <span className="rounded bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800">
              {isFutureScheduled
                ? `Agendado: ${formatIsoDateBR(order.scheduledFor)}`
                : 'Agendado'}
            </span>
          )}
        </span>
        <span className="rounded-full bg-brand-gold/25 px-2.5 py-1 text-xs font-semibold text-brand-ink">
          {isFutureScheduled ? 'Agendado' : STATUS_LABEL[order.status]}
        </span>
      </div>

      <p className="mt-2 text-sm font-medium">
        {order.customerName}
        {order.customerPhone && (
          <span className="ml-2 text-xs font-normal text-brand-ink/60">
            {formatPhone(order.customerPhone)}
          </span>
        )}
      </p>
      <p className="text-sm text-brand-ink/60">
        {order.addressStreet}
        {order.addressNumber ? `, ${order.addressNumber}` : ''}
        {order.addressComplement ? ` (${order.addressComplement})` : ''}
        {order.addressNeighborhood ? ` — ${order.addressNeighborhood}` : ''}
      </p>
      {order.addressReference && (
        <p className="text-xs text-brand-ink/50">Ref: {order.addressReference}</p>
      )}

      <ul className="mt-2 text-sm">
        {order.items.map((it) => (
          <li key={it.id}>
            {it.quantity}x {printLabel(it.nameSnapshot, it.optionNameSnapshot)}
            {(() => {
              const { tag, rest } = extractSizeTag(it.notes ?? null);
              return (
                <>
                  {tag && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">
                      {tag}
                    </span>
                  )}
                  {rest && <span className="text-brand-ink/60"> — {rest}</span>}
                </>
              );
            })()}
          </li>
        ))}
      </ul>

      <p className="mt-2 text-sm font-semibold">
        {formatBRL(order.totalCents)} · {PAYMENT_LABEL[order.paymentMethod]}
        {(order.discountCents ?? 0) > 0 && (
          <span className="ml-1.5 text-xs font-normal text-green-700">
            (desc. -{formatBRL(order.discountCents!)})
          </span>
        )}
      </p>
      {order.courier && (
        <p className="text-sm text-brand-ink/60">
          Entregador: <strong>{order.courier.name}</strong>
          {order.courierFeeCents ? ` · repasse ${formatBRL(order.courierFeeCents)}` : ''}
        </p>
      )}

      {/* Confirmação de impressão */}
      <div className="mt-2 flex gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${order.cashierPrintedAt ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
          {order.cashierPrintedAt ? '✓' : '○'} Caixa
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${order.kitchenPrintedAt ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
          {order.kitchenPrintedAt ? '✓' : '○'} Cozinha
        </span>
      </div>

      {picking ? (
        <div className="mt-3 space-y-2 border-t border-brand-cream-dark pt-3">
          {/* Toggle Entregador / Coleta */}
          <div className="flex rounded-lg border border-brand-cream-dark p-0.5">
            {(['delivery', 'coleta'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setDispatchMode(m)}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                  dispatchMode === m
                    ? 'bg-brand-red text-white'
                    : 'text-brand-ink/60 hover:text-brand-ink'
                }`}
              >
                {m === 'delivery' ? 'Entregador' : 'Coleta'}
              </button>
            ))}
          </div>

          {dispatchMode === 'delivery' ? (
            <>
              <select
                className="input w-full p-2 text-sm"
                value={courierId}
                onChange={(e) => setCourierId(e.target.value)}
              >
                <option value="">Escolha o entregador…</option>
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="input w-full p-2 text-sm"
                value={neighborhoodId}
                onChange={(e) => setNeighborhoodId(e.target.value)}
              >
                <option value="">Bairro (define a taxa)…</option>
                {neighborhoods.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
              {(() => {
                const nb = neighborhoods.find((n) => n.id === neighborhoodId);
                if (!nb) return null;
                return (
                  <div className="rounded-lg bg-brand-cream px-3 py-2 text-sm">
                    <span>Taxa cliente: <strong className="text-brand-red">{formatBRL(nb.customerFeeCents)}</strong></span>
                    <span className="mx-2 text-brand-ink/30">·</span>
                    <span>Repasse: <strong>{formatBRL(nb.courierFeeCents)}</strong></span>
                  </div>
                );
              })()}
              {couriers.length === 0 && (
                <p className="text-xs text-brand-red">
                  Cadastre entregadores (funcionários com perfil Entregador).
                </p>
              )}
              <div className="flex gap-2">
                <button
                  className="btn-primary flex-1 px-3 py-2 text-sm"
                  disabled={!courierId || dispatch.isPending}
                  onClick={() => dispatch.mutate()}
                >
                  Confirmar saída
                </button>
                <button
                  className="btn-outline px-3 py-2 text-sm"
                  onClick={() => setPicking(false)}
                >
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-brand-ink/60">
                O cliente veio buscar o pedido. Nenhum entregador será atribuído.
              </p>
              <div className="flex gap-2">
                <button
                  className="btn-primary flex-1 px-3 py-2 text-sm"
                  disabled={collectDispatch.isPending}
                  onClick={() => collectDispatch.mutate()}
                >
                  Confirmar coleta
                </button>
                <button
                  className="btn-outline px-3 py-2 text-sm"
                  onClick={() => setPicking(false)}
                >
                  Cancelar
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!isFutureScheduled && next && (
            <button
              className="btn-primary flex-1 px-3 py-2 text-sm"
              onClick={onNext}
            >
              → {STATUS_LABEL[next]}
            </button>
          )}
          {!isFutureScheduled &&
            (order.status === 'OUT_FOR_DELIVERY' || order.status === 'DELIVERED') && (
              <button
                className="btn-outline px-3 py-2 text-sm"
                disabled={reopen.isPending}
                onClick={() => reopen.mutate()}
              >
                {reopen.isPending ? '…' : '↩ Reabrir'}
              </button>
            )}
          <button
            className="btn-outline px-2.5 py-2 text-sm"
            disabled={reprintCashier.isPending}
            onClick={() => { if (confirm('Reimprimir no caixa?')) reprintCashier.mutate(); }}
            title="Reimprimir no caixa"
          >
            {reprintCashier.isPending ? '…' : '🖨 Caixa'}
          </button>
          <button
            className="btn-outline px-2.5 py-2 text-sm"
            disabled={reprintKitchen.isPending}
            onClick={() => { if (confirm('Reimprimir na cozinha?')) reprintKitchen.mutate(); }}
            title="Reimprimir na cozinha"
          >
            {reprintKitchen.isPending ? '…' : '🖨 Cozinha'}
          </button>
          <button
            className="btn-danger px-3 py-2 text-sm"
            disabled={remove.isPending}
            onClick={() => {
              if (confirm(`Excluir o pedido #${order.dailyNumber}?`))
                remove.mutate();
            }}
          >
            Excluir
          </button>
        </div>
      )}
    </div>
  );
}
