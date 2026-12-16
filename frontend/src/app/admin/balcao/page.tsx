'use client';

import { useRef, useState, useMemo, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  formatBRL,
  type MenuItem,
  type MenuCategory,
  type Customer,
  type Neighborhood,
} from '@/lib/api';
import { maskPhone, formatPhone } from '@/lib/phone';
import { formatIsoDateBR, isoToday, isoTomorrow } from '@/lib/date';

interface CartLine {
  menuItemId: string;
  optionId?: string;
  label: string;
  priceCents: number;
  quantity: number;
  notes?: string;
}

// ---- Modal de adição de item ----

function AddItemModal({
  item,
  onConfirm,
  onClose,
}: {
  item: MenuItem;
  onConfirm: (optionId: string | undefined, qty: number, notes: string) => void;
  onClose: () => void;
}) {
  const hasOptions = (item.options ?? []).length > 0;
  const availableOptions = (item.options ?? []).filter((o) => o.available);
  const [selectedOptionId, setSelectedOptionId] = useState<string | undefined>(
    availableOptions.length === 1 ? availableOptions[0].id : undefined,
  );
  const [qty, setQty] = useState(1);
  const [itemNotes, setItemNotes] = useState('');

  const selectedOption = availableOptions.find((o) => o.id === selectedOptionId);
  const price = selectedOption ? selectedOption.priceCents : item.priceCents;
  const canConfirm = !hasOptions || !!selectedOptionId;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-sm rounded-t-2xl bg-white p-6 shadow-xl sm:rounded-2xl">
        <h3 className="text-lg font-bold text-brand-ink">{item.name}</h3>

        {hasOptions && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium text-brand-ink/60">Tamanho</p>
            <div className="grid gap-2">
              {availableOptions.map((o) => (
                <button
                  key={o.id}
                  onClick={() => setSelectedOptionId(o.id)}
                  className={`flex items-center justify-between rounded-xl border-2 px-4 py-3 text-sm font-medium transition-colors ${
                    selectedOptionId === o.id
                      ? 'border-brand-red bg-brand-red/5 text-brand-ink'
                      : 'border-brand-cream-dark text-brand-ink/70 hover:border-brand-red/40'
                  }`}
                >
                  <span>{o.name}</span>
                  <span className={selectedOptionId === o.id ? 'font-bold text-brand-red' : ''}>
                    {formatBRL(o.priceCents)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {!hasOptions && (
          <p className="mt-2 text-xl font-bold text-brand-red">{formatBRL(item.priceCents)}</p>
        )}

        <div className="mt-5 flex items-center justify-between">
          <span className="text-sm font-medium text-brand-ink/60">Quantidade</span>
          <div className="flex items-center gap-3">
            <button
              className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-cream-dark text-lg font-bold"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
            >
              −
            </button>
            <span className="w-6 text-center font-bold text-brand-ink">{qty}</span>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-cream-dark text-lg font-bold"
              onClick={() => setQty((q) => q + 1)}
            >
              +
            </button>
          </div>
        </div>

        <div className="mt-4">
          <textarea
            className="input w-full p-2 text-sm"
            placeholder="Observação do item (sem cebola, bem passado…)"
            rows={2}
            value={itemNotes}
            onChange={(e) => setItemNotes(e.target.value)}
          />
        </div>

        {canConfirm && (
          <p className="mt-2 text-right text-sm text-brand-ink/50">
            Subtotal:{' '}
            <strong className="text-brand-ink">{formatBRL(price * qty)}</strong>
          </p>
        )}

        <div className="mt-4 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-brand-cream-dark py-2.5 text-sm font-medium text-brand-ink/60 hover:bg-brand-cream"
          >
            Cancelar
          </button>
          <button
            disabled={!canConfirm}
            onClick={() => { onConfirm(selectedOptionId, qty, itemNotes.trim()); onClose(); }}
            className="flex-1 rounded-xl bg-brand-red py-2.5 text-sm font-semibold text-white disabled:opacity-40 hover:bg-brand-red/90"
          >
            Adicionar ao pedido
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- Busca de cliente com autocomplete ----

function CustomerSearch({ onSelect }: { onSelect: (customer: Customer | null) => void }) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const { data: results = [] } = useQuery<Customer[]>({
    queryKey: ['customers-search', debouncedQuery],
    queryFn: () => api.listCustomers(debouncedQuery),
    enabled: debouncedQuery.length >= 1,
  });

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  function pick(c: Customer) {
    setSelected(c);
    setQuery(c.name);
    setOpen(false);
    onSelect(c);
  }

  function clear() {
    setSelected(null);
    setQuery('');
    setOpen(false);
    onSelect(null);
  }

  return (
    <div ref={ref} className="relative">
      <div className="flex gap-2">
        <input
          className="input flex-1 p-2 text-sm"
          placeholder="Buscar cliente (nome ou telefone)…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelected(null); onSelect(null); setOpen(true); }}
          onFocus={() => { if (query.trim()) setOpen(true); }}
        />
        {selected && (
          <button
            type="button"
            className="shrink-0 rounded-lg border border-brand-cream-dark px-2 text-xs text-brand-ink/50 hover:text-brand-red"
            onClick={clear}
          >
            ✕
          </button>
        )}
      </div>
      {open && results.length > 0 && !selected && (
        <ul className="absolute z-10 mt-1 w-full rounded-lg border border-brand-cream-dark bg-white shadow-md">
          {results.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-brand-cream"
                onMouseDown={() => pick(c)}
              >
                <span className="font-semibold">{c.name}</span>
                {c.phone && <span className="ml-2 text-brand-ink/50">{formatPhone(c.phone)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- Seleção de endereço do cliente ----

function AddressSelect({
  customer,
  selectedAddressId,
  onChange,
}: {
  customer: Customer;
  selectedAddressId: string | null;
  onChange: (id: string) => void;
}) {
  if (customer.addresses.length === 0) return null;
  return (
    <select
      className="input w-full p-2 text-sm"
      value={selectedAddressId ?? ''}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">— Sem endereço —</option>
      {customer.addresses.map((a) => (
        <option key={a.id} value={a.id}>
          {a.label ? `${a.label}: ` : ''}
          {[a.street, a.number, a.neighborhood].filter(Boolean).join(', ')}
          {a.isDefault ? ' (padrão)' : ''}
        </option>
      ))}
    </select>
  );
}

// ---- Página ----

interface PendingAddressSave {
  customerId: string;
  customerName: string;
  street: string;
  number: string;
  neighborhoodId: string | null;
  neighborhoodName: string | null;
}

export default function BalcaoPage() {
  const qc = useQueryClient();
  const { data: menu, isLoading } = useQuery({
    queryKey: ['menu'],
    queryFn: api.getMenu,
  });
  const { data: neighborhoods = [] } = useQuery<Neighborhood[]>({
    queryKey: ['neighborhoods'],
    queryFn: () => api.listNeighborhoods(),
  });

  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [deliveryMode, setDeliveryMode] = useState<'delivery' | 'coleta'>('delivery');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [selectedNeighborhoodId, setSelectedNeighborhoodId] = useState<string | null>(null);
  const [street, setStreet] = useState('');
  const [addressNum, setAddressNum] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  // 'CARD' temporariamente desabilitado
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'PIX'>('CASH');
  const [trocoInput, setTrocoInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState(() => isoTomorrow());
  const [success, setSuccess] = useState<{
    dailyNumber: number;
    protocol: number;
    scheduledFor?: string | null;
  } | null>(null);
  const [pendingAddressSave, setPendingAddressSave] = useState<PendingAddressSave | null>(null);
  const [addressSaved, setAddressSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [modalItem, setModalItem] = useState<MenuItem | null>(null);

  const discountCents = useMemo(() => {
    const v = parseFloat(discountInput.replace(',', '.'));
    return isNaN(v) || v < 0 ? 0 : Math.round(v * 100);
  }, [discountInput]);

  const trocoCents = useMemo(() => {
    const v = parseFloat(trocoInput.replace(',', '.'));
    return isNaN(v) || v < 0 ? 0 : Math.round(v * 100);
  }, [trocoInput]);

  const itemsTotalCents = useMemo(
    () => Object.values(cart).reduce((s, l) => s + l.priceCents * l.quantity, 0),
    [cart],
  );
  const deliveryFeeCents = useMemo(() => {
    if (deliveryMode !== 'delivery') return 0;
    return neighborhoods.find((n) => n.id === selectedNeighborhoodId)?.customerFeeCents ?? 0;
  }, [deliveryMode, selectedNeighborhoodId, neighborhoods]);
  const totalCents = Math.max(0, itemsTotalCents + deliveryFeeCents - discountCents);
  const changeCents = trocoCents > 0 ? trocoCents - totalCents : 0;

  function normalizeStr(s: string) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  }

  function matchNeighborhood(neighborhoodName?: string | null): string | null {
    if (!neighborhoodName) return null;
    const n = normalizeStr(neighborhoodName);
    const exact = neighborhoods.find((nb) => normalizeStr(nb.name) === n);
    if (exact) return exact.id;
    const partial = neighborhoods.find((nb) => {
      const a = normalizeStr(nb.name);
      return a.includes(n) || n.includes(a);
    });
    return partial?.id ?? null;
  }

  function applyAddress(addr: { street: string; number?: string | null; neighborhood?: string | null; neighborhoodId?: string | null } | undefined) {
    setStreet(addr?.street ?? '');
    setAddressNum(addr?.number ?? '');
    setSelectedNeighborhoodId(addr?.neighborhoodId ?? matchNeighborhood(addr?.neighborhood));
  }

  function handleCustomerSelect(c: Customer | null) {
    setSelectedCustomer(c);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(formatPhone(c.phone));
      const def = c.addresses.find((a) => a.isDefault) ?? c.addresses[0];
      setSelectedAddressId(def?.id ?? null);
      applyAddress(def);
    } else {
      setSelectedAddressId(null);
      setStreet('');
      setAddressNum('');
      setSelectedNeighborhoodId(null);
    }
  }

  function handleAddressChange(addressId: string) {
    setSelectedAddressId(addressId);
    const addr = selectedCustomer?.addresses.find((a) => a.id === addressId);
    applyAddress(addr);
  }

  const addToCart = (item: MenuItem, optionId: string | undefined, qty: number, itemNotes: string) => {
    const option = (item.options ?? []).find((o) => o.id === optionId);
    const key = optionId ?? item.id;
    const label = option ? `${item.name} — ${option.name}` : item.name;
    const priceCents = option ? option.priceCents : item.priceCents;
    setCart((prev) => ({
      ...prev,
      [key]: {
        menuItemId: item.id,
        optionId,
        label,
        priceCents,
        quantity: (prev[key]?.quantity ?? 0) + qty,
        notes: itemNotes || prev[key]?.notes,
      },
    }));
  };

  const setQty = (key: string, qty: number) =>
    setCart((prev) => {
      const copy = { ...prev };
      if (qty <= 0) delete copy[key];
      else copy[key] = { ...copy[key], quantity: qty };
      return copy;
    });

  const updateItemNotes = (key: string, notes: string) =>
    setCart((prev) => ({ ...prev, [key]: { ...prev[key], notes } }));

  const canSubmit =
    Object.keys(cart).length > 0 &&
    (deliveryMode === 'coleta' || street.trim().length > 0) &&
    (paymentMethod !== 'CASH' || trocoCents === 0 || trocoCents >= totalCents) &&
    (!isScheduled || scheduledFor > isoToday());

  function resetForm() {
    setCart({});
    setDeliveryMode('delivery');
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setSearch('');
    setStreet('');
    setAddressNum('');
    setSelectedCustomer(null);
    setSelectedAddressId(null);
    setSelectedNeighborhoodId(null);
    setDiscountInput('');
    setTrocoInput('');
    setIsScheduled(false);
    setScheduledFor(isoTomorrow());
    setPendingAddressSave(null);
    setAddressSaved(false);
  }

  const createOrder = useMutation({
    mutationFn: () => {
      const items = Object.values(cart).map((l) => ({
        menuItemId: l.menuItemId,
        optionId: l.optionId,
        quantity: l.quantity,
        notes: l.notes || undefined,
      }));
      const selectedAddress = selectedCustomer?.addresses.find((a) => a.id === selectedAddressId);

      const base = {
        customerId: selectedCustomer?.id,
        customerName: customerName.trim() || 'Balcão',
        customerPhone: customerPhone.trim() || undefined,
        notes: notes.trim() || undefined,
        paymentMethod,
        discountCents: discountCents || undefined,
        scheduledFor: isScheduled ? scheduledFor : undefined,
        items,
      };

      if (deliveryMode === 'coleta') {
        return api.createOrder(base);
      }

      return api.createOrder({
        ...base,
        addressStreet: street.trim() || undefined,
        addressNumber: addressNum.trim() || undefined,
        addressNeighborhood: selectedAddress?.neighborhood ?? undefined,
        addressLat: selectedAddress?.lat ?? undefined,
        addressLng: selectedAddress?.lng ?? undefined,
        neighborhoodId: selectedNeighborhoodId ?? undefined,
      });
    },
    onSuccess: (order) => {
      // Captura dados para oferecer salvar o endereço se necessário
      const isNewAddress =
        selectedCustomer &&
        deliveryMode === 'delivery' &&
        street.trim() &&
        !selectedAddressId;

      if (isNewAddress) {
        const nbName = neighborhoods.find((n) => n.id === selectedNeighborhoodId)?.name ?? null;
        setPendingAddressSave({
          customerId: selectedCustomer!.id,
          customerName: selectedCustomer!.name,
          street: street.trim(),
          number: addressNum.trim(),
          neighborhoodId: selectedNeighborhoodId,
          neighborhoodName: nbName,
        });
      }

      setSuccess({
        dailyNumber: order.dailyNumber,
        protocol: order.protocol,
        scheduledFor: order.scheduledFor,
      });
      setCart({});
      setDeliveryMode('delivery');
      setCustomerName('');
      setCustomerPhone('');
      setNotes('');
      setSearch('');
      setStreet('');
      setAddressNum('');
      setSelectedCustomer(null);
      setSelectedAddressId(null);
      setSelectedNeighborhoodId(null);
      setDiscountInput('');
      setTrocoInput('');
      setIsScheduled(false);
      setScheduledFor(isoTomorrow());
      setAddressSaved(false);
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['orders-scheduled'] });
    },
  });

  const saveAddress = useMutation({
    mutationFn: () =>
      api.addCustomerAddress(pendingAddressSave!.customerId, {
        street: pendingAddressSave!.street,
        number: pendingAddressSave!.number || undefined,
        neighborhood: pendingAddressSave!.neighborhoodName ?? undefined,
        neighborhoodId: pendingAddressSave!.neighborhoodId ?? undefined,
      }),
    onSuccess: () => {
      setAddressSaved(true);
      qc.invalidateQueries({ queryKey: ['customers-search'] });
    },
  });

  const saveCustomer = useMutation({
    mutationFn: () =>
      api.createCustomer({
        name: customerName.trim(),
        phone: customerPhone.trim() || undefined,
      }),
    onSuccess: (c) => {
      const cust = c as unknown as Customer;
      setSelectedCustomer({ ...cust, addresses: cust.addresses ?? [] });
      qc.invalidateQueries({ queryKey: ['customers-search'] });
    },
  });

  const filteredMenu = useMemo(() => {
    if (!menu) return [];
    const q = normalizeStr(search);
    if (!q) return menu as MenuCategory[];
    return (menu as MenuCategory[])
      .map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (item) => item.available && normalizeStr(item.name).includes(q),
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [menu, search]);

  if (isLoading) {
    return <div className="p-8 text-center text-brand-ink/40">Carregando cardápio…</div>;
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="page-title">Pedido no balcão</h1>

      {modalItem && (
        <AddItemModal
          item={modalItem}
          onConfirm={(optionId, qty, itemNotes) => addToCart(modalItem, optionId, qty, itemNotes)}
          onClose={() => setModalItem(null)}
        />
      )}

      {success && (
        <div className="mt-4 rounded-lg border-2 border-brand-gold bg-brand-gold/10 p-4">
          <p className="font-bold text-brand-ink">
            {success.scheduledFor
              ? `Pedido #${success.dailyNumber} agendado para ${formatIsoDateBR(success.scheduledFor)}!`
              : `Pedido #${success.dailyNumber} criado com sucesso!`}
          </p>
          {success.scheduledFor && (
            <p className="mt-1 text-xs text-brand-ink/70">
              Enviado para impressão no caixa e na cozinha. Entrará na fila e no caixa automaticamente em{' '}
              <strong>{formatIsoDateBR(success.scheduledFor)}</strong>.
            </p>
          )}

          {pendingAddressSave && !addressSaved && (
            <div className="mt-3 flex items-center gap-3 rounded-lg bg-white/60 px-3 py-2 text-sm">
              <span className="flex-1 text-brand-ink/70">
                Salvar endereço em{' '}
                <strong>{pendingAddressSave.customerName}</strong>?{' '}
                <span className="text-brand-ink/50">
                  {[pendingAddressSave.street, pendingAddressSave.number].filter(Boolean).join(', ')}
                </span>
              </span>
              <button
                onClick={() => saveAddress.mutate()}
                disabled={saveAddress.isPending}
                className="shrink-0 rounded-lg bg-brand-gold px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-gold/90 disabled:opacity-50"
              >
                {saveAddress.isPending ? 'Salvando…' : 'Salvar'}
              </button>
              <button
                onClick={() => setPendingAddressSave(null)}
                className="shrink-0 text-xs text-brand-ink/40 hover:text-brand-red"
              >
                Não
              </button>
            </div>
          )}
          {addressSaved && (
            <p className="mt-2 text-sm text-brand-ink/60">Endereço salvo no cadastro do cliente.</p>
          )}

          <div className="mt-3 flex gap-3">
            <button
              className="btn-primary px-4 py-1.5 text-sm"
              onClick={() => { setSuccess(null); resetForm(); }}
            >
              Novo pedido
            </button>
            <a
              href={`/pedido/${success.protocol}`}
              target="_blank"
              className="btn-outline px-4 py-1.5 text-sm"
            >
              Ver acompanhamento
            </a>
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_340px]">
        {/* Cardápio */}
        <div>
          <input
            className="input w-full p-2 text-sm"
            placeholder="Buscar item do cardápio…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="mt-4 space-y-6">
            {filteredMenu.length === 0 && (
              <p className="text-sm text-brand-ink/40">Nenhum item encontrado.</p>
            )}
            {filteredMenu.map((cat) => (
              <section key={cat.id}>
                <h2 className="section-title border-b border-brand-cream-dark pb-1">
                  {cat.name}
                </h2>
                <ul className="mt-2 divide-y divide-brand-cream-dark">
                  {cat.items
                    .filter((item) => item.available)
                    .map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        cartQty={
                          Object.values(cart)
                            .filter((l) => l.menuItemId === item.id)
                            .reduce((s, l) => s + l.quantity, 0)
                        }
                        onClick={() => setModalItem(item)}
                      />
                    ))}
                </ul>
              </section>
            ))}
          </div>
        </div>

        {/* Carrinho + dados */}
        <div className="space-y-4">
          {/* Carrinho */}
          <div className="card p-4">
            <h2 className="section-title">Carrinho</h2>
            {Object.keys(cart).length === 0 ? (
              <p className="mt-2 text-sm text-brand-ink/40">Nenhum item adicionado.</p>
            ) : (
              <ul className="mt-2 divide-y divide-brand-cream-dark">
                {Object.entries(cart).map(([key, line]) => (
                  <li key={key} className="py-2">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="flex-1 leading-tight">{line.label}</span>
                      <span className="font-semibold text-brand-red">
                        {formatBRL(line.priceCents * line.quantity)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          className="flex h-6 w-6 items-center justify-center rounded bg-brand-cream-dark text-xs font-bold"
                          onClick={() => setQty(key, line.quantity - 1)}
                        >
                          −
                        </button>
                        <span className="w-5 text-center text-xs">{line.quantity}</span>
                        <button
                          className="flex h-6 w-6 items-center justify-center rounded bg-brand-cream-dark text-xs font-bold"
                          onClick={() => setQty(key, line.quantity + 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <input
                      className="mt-1 w-full rounded border border-brand-cream-dark bg-brand-cream/40 px-2 py-1 text-xs text-brand-ink/60 placeholder:text-brand-ink/30 focus:outline-none focus:ring-1 focus:ring-brand-red/30"
                      placeholder="Obs. do item…"
                      value={line.notes ?? ''}
                      onChange={(e) => updateItemNotes(key, e.target.value)}
                    />
                  </li>
                ))}
              </ul>
            )}

            {itemsTotalCents > 0 && (
              <div className="mt-3 space-y-1 border-t border-brand-cream-dark pt-2 text-sm">
                <div className="flex justify-between text-brand-ink/60">
                  <span>Subtotal</span>
                  <span>{formatBRL(itemsTotalCents)}</span>
                </div>
                {deliveryFeeCents > 0 && (
                  <div className="flex justify-between text-brand-ink/60">
                    <span>Entrega</span>
                    <span>{formatBRL(deliveryFeeCents)}</span>
                  </div>
                )}
                {discountCents > 0 && (
                  <div className="flex justify-between text-green-700">
                    <span>Desconto</span>
                    <span>− {formatBRL(discountCents)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold">
                  <span>Total</span>
                  <span className="text-brand-red">{formatBRL(totalCents)}</span>
                </div>
                {paymentMethod === 'CASH' && trocoCents > 0 && (
                  <div className={`flex justify-between text-xs ${changeCents >= 0 ? 'text-green-700' : 'text-brand-red'}`}>
                    <span>Troco</span>
                    <span>{changeCents >= 0 ? formatBRL(changeCents) : 'Valor insuficiente'}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dados do pedido */}
          <div className="card space-y-3 p-4">
            <h2 className="section-title">Dados do pedido</h2>

            {/* Toggle Entrega / Coleta */}
            <div className="flex rounded-lg border border-brand-cream-dark p-0.5">
              {(['delivery', 'coleta'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setDeliveryMode(m)}
                  className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                    deliveryMode === m
                      ? 'bg-brand-red text-white'
                      : 'text-brand-ink/60 hover:text-brand-ink'
                  }`}
                >
                  {m === 'delivery' ? 'Entrega' : 'Coleta'}
                </button>
              ))}
            </div>

            <CustomerSearch onSelect={handleCustomerSelect} />

            {/* Endereço — somente no modo entrega */}
            {deliveryMode === 'delivery' && (
              <>
                {selectedCustomer && selectedCustomer.addresses.length > 0 && (
                  <AddressSelect
                    customer={selectedCustomer}
                    selectedAddressId={selectedAddressId}
                    onChange={handleAddressChange}
                  />
                )}

                <div className="flex gap-2">
                  <input
                    className="input flex-1 p-2 text-sm"
                    placeholder="Rua / Av. *"
                    value={street}
                    onChange={(e) => { setStreet(e.target.value); setSelectedAddressId(null); }}
                  />
                  <input
                    className="input w-24 p-2 text-sm"
                    placeholder="Nº"
                    value={addressNum}
                    onChange={(e) => setAddressNum(e.target.value)}
                  />
                </div>

                <select
                  className="input w-full p-2 text-sm"
                  value={selectedNeighborhoodId ?? ''}
                  onChange={(e) => setSelectedNeighborhoodId(e.target.value || null)}
                >
                  <option value="">Bairro…</option>
                  {neighborhoods.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} — taxa {formatBRL(n.customerFeeCents)}
                    </option>
                  ))}
                </select>

                {!street.trim() && (
                  <p className="text-xs text-brand-red">Endereço obrigatório para entrega.</p>
                )}
              </>
            )}

            {deliveryMode === 'coleta' && (
              <p className="rounded-lg bg-brand-cream px-3 py-2 text-sm text-brand-ink/60">
                Sem entrega — cliente retira no local.
              </p>
            )}

            <input
              className="input w-full p-2 text-sm"
              placeholder="Nome do cliente (opcional)"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <input
              className="input w-full p-2 text-sm"
              placeholder="Telefone (opcional)"
              inputMode="numeric"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(maskPhone(e.target.value))}
            />

            {/* Botão cadastro rápido */}
            {!selectedCustomer && customerName.trim().length >= 2 && (
              <button
                type="button"
                onClick={() => saveCustomer.mutate()}
                disabled={saveCustomer.isPending}
                className="w-full rounded-lg border border-dashed border-brand-gold py-2 text-xs font-medium text-brand-gold hover:bg-brand-gold/5 disabled:opacity-50"
              >
                {saveCustomer.isPending
                  ? 'Salvando…'
                  : saveCustomer.isSuccess
                  ? `Cliente "${customerName.trim()}" salvo`
                  : `Salvar "${customerName.trim()}" como novo cliente`}
              </button>
            )}

            <textarea
              className="input w-full p-2 text-sm"
              placeholder="Observações gerais (opcional)"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            {/* Método de pagamento ('CARD' temporariamente desabilitado) */}
            <div className="grid grid-cols-2 gap-2">
              {(['CASH', 'PIX'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => { setPaymentMethod(m); setTrocoInput(''); }}
                  className={`rounded-lg border-2 py-2 text-sm font-semibold transition-colors ${
                    paymentMethod === m
                      ? 'border-brand-gold bg-brand-gold/10 text-brand-ink'
                      : 'border-brand-cream-dark text-brand-ink/50'
                  }`}
                >
                  {m === 'CASH' ? 'Dinheiro' : 'PIX'}
                </button>
              ))}
            </div>

            {/* Troco — só para dinheiro */}
            {paymentMethod === 'CASH' && (
              <div className="flex items-center gap-2">
                <label className="shrink-0 text-xs text-brand-ink/60">Troco para R$</label>
                <input
                  className="input flex-1 p-2 text-sm"
                  placeholder="0,00"
                  value={trocoInput}
                  onChange={(e) => setTrocoInput(e.target.value)}
                  inputMode="decimal"
                />
              </div>
            )}

            {/* Desconto */}
            <div className="flex items-center gap-2">
              <label className="shrink-0 text-xs text-brand-ink/60">Desconto R$</label>
              <input
                className="input flex-1 p-2 text-sm"
                placeholder="0,00"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                inputMode="decimal"
              />
            </div>

            {/* Agendamento */}
            <div className="rounded-lg border border-brand-cream-dark bg-brand-cream/40 p-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-brand-ink">
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsScheduled(checked);
                    if (checked && scheduledFor <= isoToday()) {
                      setScheduledFor(isoTomorrow());
                    }
                  }}
                  className="h-4 w-4 accent-brand-red"
                />
                <span>Agendar para outro dia</span>
              </label>
              {isScheduled && (
                <div className="mt-2 space-y-1.5">
                  <input
                    type="date"
                    min={isoTomorrow()}
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="input w-full p-2 text-sm"
                  />
                  {scheduledFor <= isoToday() ? (
                    <p className="text-xs text-brand-red">
                      Escolha uma data a partir de amanhã.
                    </p>
                  ) : (
                    <p className="text-xs text-brand-ink/60">
                      Imprime agora no caixa e na cozinha; entra na fila e no caixa em{' '}
                      <strong>{formatIsoDateBR(scheduledFor)}</strong>.
                    </p>
                  )}
                </div>
              )}
            </div>

            {createOrder.isError && (
              <p className="text-sm text-brand-red">Erro ao criar pedido. Tente novamente.</p>
            )}
            {paymentMethod === 'CASH' && trocoCents > 0 && changeCents < 0 && (
              <p className="text-xs text-brand-red">Valor do troco é menor que o total do pedido.</p>
            )}

            <button
              className="btn-primary w-full py-2.5"
              disabled={!canSubmit || createOrder.isPending}
              onClick={() => createOrder.mutate()}
            >
              {createOrder.isPending
                ? isScheduled
                  ? 'Agendando…'
                  : 'Criando…'
                : isScheduled
                ? 'Agendar pedido'
                : 'Criar pedido'}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

// ---- Item do cardápio ----

function ItemRow({
  item,
  cartQty,
  onClick,
}: {
  item: MenuItem;
  cartQty: number;
  onClick: () => void;
}) {
  const hasOptions = (item.options ?? []).length > 0;
  const priceRange = hasOptions
    ? (() => {
        const avail = (item.options ?? []).filter((o) => o.available);
        const source = avail.length > 0 ? avail : (item.options ?? []);
        const prices = source.map((o) => o.priceCents);
        if (prices.length === 0) return formatBRL(item.priceCents);
        const min = Math.min(...prices);
        const max = Math.max(...prices);
        return min === max ? formatBRL(min) : `${formatBRL(min)} – ${formatBRL(max)}`;
      })()
    : null;

  return (
    <li>
      <button
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-left transition-colors hover:bg-brand-cream/60"
      >
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight text-brand-ink">{item.name}</p>
          <p className="text-sm text-brand-ink/60">
            {hasOptions ? priceRange : formatBRL(item.priceCents)}
            {hasOptions && (
              <span className="ml-2 text-xs text-brand-ink/40">
                {(item.options ?? []).filter((o) => o.available).map((o) => o.name).join(' · ')}
              </span>
            )}
          </p>
        </div>
        {cartQty > 0 && (
          <span className="shrink-0 rounded-full bg-brand-red px-2 py-0.5 text-xs font-bold text-white">
            {cartQty}
          </span>
        )}
        <span className="shrink-0 text-lg text-brand-ink/30">›</span>
      </button>
    </li>
  );
}
