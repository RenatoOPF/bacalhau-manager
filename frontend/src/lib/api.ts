const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const TOKEN_KEY = 'bacalhau_token';

// Pula a página de aviso do ngrok (plano free) quando o backend é exposto por
// um túnel *.ngrok-free.app. Inofensivo com qualquer outro host.
const baseHeaders: Record<string, string> = {
  'ngrok-skip-browser-warning': 'true',
};

export const auth = {
  getToken: (): string | null =>
    typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

/** Lançado quando a API responde — carrega o status HTTP para tratamento. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function authHeaders(): Record<string, string> {
  const token = auth.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseApiError(res: Response): Promise<ApiError> {
  const body = await res.text();
  let message = `Erro ${res.status}`;
  try {
    const json = JSON.parse(body);
    const raw = json.message;
    message = Array.isArray(raw) ? raw[0] : (raw ?? message);
  } catch {}
  return new ApiError(res.status, message);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...baseHeaders,
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw await parseApiError(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

// ---- Tipos compartilhados (espelham o backend) ----

/** Vínculo prato/opção → insumo. qtyMilli = consumo por venda em milésimos
 *  da unidade do insumo (1000 = 1 porção/kg/un). Em itens com opções de
 *  tamanho refere-se à Porção Inteira (a Meia desconta metade). */
export interface StockLink {
  id: string;
  stockItemId: string;
  menuItemId?: string | null;
  optionId?: string | null;
  qtyMilli: number;
}

export interface MenuItemOption {
  id: string;
  name: string;
  priceCents: number;
  available: boolean;
  sortOrder?: number;
  // Insumos da opção (proteína por opção, ex.: Tilápia/Salmão).
  stockLinks?: StockLink[];
}

export interface MenuItem {
  id: string;
  name: string;
  description?: string | null;
  priceCents: number;
  // Custo adicional por porção inteira (ingredientes fora do estoque). Soma ao CMV.
  extraCostCents?: number;
  available: boolean;
  imageUrl?: string | null;
  // Presente quando o item tem variações (ex.: Individual/Inteira). Quando há
  // opções, o preço vem da opção escolhida.
  options?: MenuItemOption[];
  // Insumos consumidos pelo prato (um prato pode descontar de vários).
  stockLinks?: StockLink[];
}

export interface MenuCategory {
  id: string;
  name: string;
  // Presentes no endpoint admin (/menu/admin).
  sortOrder?: number;
  active?: boolean;
  items: MenuItem[];
}

export interface CreateItemPayload {
  categoryId: string;
  name: string;
  description?: string;
  priceCents: number;
}

export interface UpdateItemPayload {
  name?: string;
  description?: string;
  priceCents?: number;
  extraCostCents?: number;
  available?: boolean;
  imageUrl?: string | null;
}

/** Constrói URL para mídia via proxy Next.js (evita interstitial do ngrok free). */
export function mediaUrl(relativePath: string): string {
  return `/api/media${relativePath}`;
}

export type OrderStatus =
  | 'RECEIVED'
  | 'IN_PREPARATION'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELED';

export interface OrderItem {
  id: string;
  nameSnapshot: string;
  optionNameSnapshot?: string | null;
  quantity: number;
  priceCents: number;
  notes?: string | null;
}

export type OrderChannel = 'OWN' | 'IFOOD' | 'NOVENTA_NOVE' | 'GAMI';

export interface Order {
  id: string;
  protocol: number;
  dailyNumber: number;
  status: OrderStatus;
  channel: OrderChannel;
  customerName: string;
  customerPhone?: string | null;
  addressStreet: string;
  addressNumber?: string | null;
  addressComplement?: string | null;
  addressNeighborhood?: string | null;
  addressReference?: string | null;
  totalCents: number;
  deliveryFeeCents?: number;
  discountCents?: number;
  couponCode?: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: 'PENDING' | 'PAID';
  paidAt?: string | null;
  createdAt: string;
  items: OrderItem[];
  notes?: string | null;
  // Entrega (preenchidos quando o pedido é designado a um entregador).
  courierId?: string | null;
  courier?: { id: string; name: string } | null;
  courierFeeCents?: number;
  neighborhoodId?: string | null;
  // Confirmação de impressão (preenchido pelo worker após imprimir com sucesso).
  cashierPrintedAt?: string | null;
  kitchenPrintedAt?: string | null;
  // Data de agendamento ("YYYY-MM-DD"), quando agendado para outro dia.
  scheduledFor?: string | null;
}

export interface CourierOrder {
  id: string;
  protocol: number;
  dailyNumber: number;
  status: OrderStatus;
  channel: OrderChannel;
  customerName: string;
  customerPhone?: string | null;
  addressStreet: string;
  addressNumber?: string | null;
  addressComplement?: string | null;
  addressNeighborhood?: string | null;
  addressReference?: string | null;
  courierFeeCents: number;
  notes?: string | null;
  createdAt: string;
  externalId?: string | null;
  neighborhood?: { name: string } | null;
  items: { id: string; nameSnapshot: string; optionNameSnapshot?: string | null; quantity: number; notes?: string | null }[];
}

export type PaymentMethod = 'CASH' | 'PIX' | 'CARD' | 'ONLINE';

/** Rótulos de canal e forma de pagamento para exibição. */
export const CHANNEL_LABEL: Record<OrderChannel, string> = {
  OWN: 'Cardápio',
  IFOOD: 'iFood',
  NOVENTA_NOVE: '99',
  GAMI: 'Gami',
};

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Dinheiro',
  PIX: 'PIX',
  CARD: 'Cartão',
  ONLINE: 'Online (app)',
};

export interface Transaction {
  id: string;
  protocol: number;
  dailyNumber: number;
  customerName: string;
  paymentMethod: PaymentMethod;
  totalCents: number;
  paidAt: string;
}

export interface RevenueReport {
  from?: string;
  to?: string;
  count: number;
  totalCents: number;
  byDay: { date: string; count: number; totalCents: number }[];
}

export interface ChannelReportItem {
  channel: OrderChannel;
  count: number;
  totalCents: number;
}

export interface TopItem {
  name: string;
  quantity: number;
  totalCents: number;
}

export interface SalesSummary {
  from?: string;
  to?: string;
  totalCents: number;
  count: number;
  avgTicketCents: number;
  prev: { totalCents: number; count: number } | null;
  deltaPct: number | null;
}

export interface PeakHour {
  weekday: number; // 0 = domingo
  hour: number;
  count: number;
  totalCents: number;
}

export interface CancellationReport {
  total: number;
  canceled: number;
  ratePct: number;
  lostCents: number;
}

export interface ProductRow {
  name: string;
  quantity: number;
  totalCents: number;
  cumulativePct: number;
  class: 'A' | 'B' | 'C';
}

export interface BasketPair {
  a: string;
  b: string;
  count: number;
}

export interface RecipeIngredient {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  notes?: string | null;
  sortOrder: number;
}

export interface RecipeSheet {
  id: string;
  menuItemId: string;
  yield: number;
  prepTimeMin: number;
  method?: string | null;
  notes?: string | null;
  ingredients: RecipeIngredient[];
  menuItem: {
    id: string;
    name: string;
    priceCents: number;
    category: { name: string };
    options: { id: string; name: string; priceCents: number }[];
  };
}

export interface UpsertRecipeSheetPayload {
  yield?: number;
  prepTimeMin?: number;
  method?: string;
  notes?: string;
  ingredients: { name: string; quantity: number; unit: string; notes?: string; sortOrder?: number }[];
}

export interface MarginRow {
  name: string;
  optionName: string | null;
  unitPriceCents: number;
  unitCostCents: number;
  marginCents: number;
  marginPct: number;
  quantity: number;
  contributionCents: number;
  hasCost: boolean;
}

export interface DreReport {
  from?: string;
  to?: string;
  grossCents: number;
  discountCents: number;
  grossByChannel: {
    channel: OrderChannel;
    grossCents: number;
    commissionBps: number;
    commissionCents: number;
  }[];
  commissionCents: number;
  cmvCents: number;
  courierCents: number;
  expensesByCategory: {
    categoryId: string | null;
    name: string;
    amountCents: number;
  }[];
  expensesCents: number;
  netCents: number;
}

export interface UpcomingExpense {
  id: string;
  description: string;
  amountCents: number;
  dueDate: string;
  recurring: boolean;
  category?: { id: string; name: string } | null;
  account?: { id: string; name: string } | null;
}

export interface CashflowRow {
  date: string;
  inCents: number;
  outCents: number;
  netCents: number;
  balanceCents: number;
}

export interface ChannelConfigRow {
  channel: OrderChannel;
  commissionBps: number;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export type AccountType = 'CASH' | 'BANK';

export interface PaymentAccount {
  id: string;
  name: string;
  type: AccountType;
  active: boolean;
  sortOrder: number;
}

export interface Expense {
  id: string;
  description: string;
  categoryId: string | null;
  category?: { id: string; name: string } | null;
  amountCents: number;
  dueDate: string;
  paidAt: string | null;
  accountId: string | null;
  account?: { id: string; name: string; type: AccountType } | null;
  recurring: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExpensePayload {
  description: string;
  categoryId?: string | null;
  amountCents: number;
  dueDate: string;
  paidAt?: string;
  accountId?: string | null;
  recurring?: boolean;
  notes?: string;
}

export interface ExpenseByAccount {
  accountId: string | null;
  accountName: string;
  accountType: AccountType | null;
  totalCents: number;
  paidCents: number;
}

export interface DailySummary {
  date: string;
  count: number;
  totalCents: number;
  byMethod: Record<string, { count: number; totalCents: number }>;
}

// Payload reduzido do acompanhamento público (sem endereço/dados do cliente).
export interface TrackedOrder {
  protocol: number;
  dailyNumber: number;
  status: OrderStatus;
  createdAt: string;
  items: {
    nameSnapshot: string;
    optionNameSnapshot?: string | null;
    quantity: number;
  }[];
}

export interface CustomerAddress {
  id: string;
  label?: string | null;
  street: string;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  neighborhoodId?: string | null;
  reference?: string | null;
  lat?: number | null;
  lng?: number | null;
  isDefault: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string | null;
  notes?: string | null;
  createdAt: string;
  addresses: CustomerAddress[];
}

export interface CustomerOrderItem {
  id: string;
  nameSnapshot: string;
  optionNameSnapshot: string | null;
  quantity: number;
  priceCents: number;
}

export interface CustomerDetail extends Customer {
  orderCount: number;
  totalSpentCents: number;
  orders: {
    id: string;
    protocol: number;
    dailyNumber: number;
    channel: OrderChannel;
    status: OrderStatus;
    totalCents: number;
    createdAt: string;
    items: CustomerOrderItem[];
  }[];
}

export interface CreateCustomerPayload {
  name: string;
  phone?: string;
  notes?: string;
}

export interface CreateAddressPayload {
  label?: string;
  street: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  neighborhoodId?: string;
  reference?: string;
  lat?: number;
  lng?: number;
  isDefault?: boolean;
}

export interface CreateOrderPayload {
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  addressStreet?: string;
  addressNumber?: string;
  addressComplement?: string;
  addressNeighborhood?: string;
  addressLat?: number;
  addressLng?: number;
  neighborhoodId?: string;
  // 'CARD' temporariamente desabilitado
  paymentMethod: 'CASH' | 'PIX';
  notes?: string;
  discountCents?: number;
  couponCode?: string;
  scheduledFor?: string;
  items: {
    menuItemId: string;
    optionId?: string;
    quantity: number;
    notes?: string;
  }[];
}

// ---- Cupons ----

export type CouponType = 'PERCENT' | 'FIXED';

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  type: CouponType;
  value: number;
  minOrderCents: number;
  maxUses: number | null;
  usedCount: number;
  active: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface CouponValidation {
  valid: true;
  discountCents: number;
  description: string | null;
  type: CouponType;
  value: number;
}

export interface CreateCouponPayload {
  code: string;
  description?: string;
  type: CouponType;
  value: number;
  minOrderCents?: number;
  maxUses?: number;
  expiresAt?: string;
}

export interface Neighborhood {
  id: string;
  name: string;
  customerFeeCents: number;
  courierFeeCents: number;
  active: boolean;
  sortOrder: number;
}

export interface Courier {
  id: string;
  name: string;
}

export interface CourierReportRow {
  courierId: string;
  courierName: string;
  deliveries: number;
  totalCents: number;
}

export interface AssignDeliveryPayload {
  courierId?: string | null;
  neighborhoodId?: string | null;
  courierFeeCents?: number;
  deliveryFeeCents?: number;
}

export interface CreateOptionPayload {
  name: string;
  priceCents: number;
  sortOrder?: number;
}

export interface UpdateOptionPayload {
  name?: string;
  priceCents?: number;
  sortOrder?: number;
  available?: boolean;
}

// ---- Estoque ----

export type StockUnit = 'porção' | 'kg' | 'un';

export interface StockItem {
  id: string;
  name: string;
  unit: StockUnit;
  qty: number;
  alertQty: number;
  // Custo por unidade em centavos (base do CMV/margem).
  costCents: number;
  active: boolean;
  linkedCount: number;
  source?: { id: string; name: string; unit: StockUnit } | null;
  // Substituto quando zerado (ex.: Porção 200g ↔ 400g).
  substituteId?: string | null;
  substituteFactor?: number;
  substitute?: { id: string; name: string } | null;
}

export interface StockMovementRow {
  id: string;
  deltaQty: number;
  reason: string;
  orderId?: string | null;
  createdAt: string;
}

export interface UpdateStockPayload {
  name?: string;
  unit?: StockUnit;
  active?: boolean;
  alertQty?: number;
  setQty?: number;
  deltaQty?: number;
  substituteId?: string | null;
  substituteFactor?: number;
  // Custo por unidade em reais (o backend converte para centavos).
  cost?: number;
}

export type Role = 'ADMIN' | 'MANAGER' | 'KITCHEN' | 'DELIVERY';

export interface Employee {
  id: string;
  name: string;
  username: string;
  role: Role;
  active: boolean;
  createdAt?: string;
}

export interface Session {
  token: string;
  employee: Pick<Employee, 'id' | 'name' | 'username' | 'role'>;
}

export interface CreateEmployeePayload {
  name: string;
  username: string;
  password: string;
  role: Role;
}

export interface UpdateEmployeePayload {
  name?: string;
  username?: string;
  role?: Role;
  active?: boolean;
  password?: string;
}

// ---- Endpoints ----

export const api = {
  getMenu: () => request<MenuCategory[]>('/menu'),

  // ---- Autenticação ----
  login: (username: string, password: string) =>
    request<Session>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<Employee>('/auth/me'),

  // ---- Funcionários (ADMIN) ----
  listEmployees: () => request<Employee[]>('/employees'),
  createEmployee: (payload: CreateEmployeePayload) =>
    request<Employee>('/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEmployee: (id: string, payload: UpdateEmployeePayload) =>
    request<Employee>(`/employees/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteEmployee: (id: string) =>
    request<{ id: string }>(`/employees/${id}`, {
      method: 'DELETE',
    }),

  // ---- Gestão do cardápio (admin) ----
  getFullMenu: () => request<MenuCategory[]>('/menu/admin'),
  createCategory: (name: string, sortOrder?: number) =>
    request<MenuCategory>('/menu/categories', {
      method: 'POST',
      body: JSON.stringify({ name, sortOrder }),
    }),
  createItem: (payload: CreateItemPayload) =>
    request<MenuItem>('/menu/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateItem: (id: string, payload: UpdateItemPayload) =>
    request<MenuItem>(`/menu/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteItem: (id: string) =>
    request<{ id: string }>(`/menu/items/${id}`, { method: 'DELETE' }),
  uploadItemImage: (id: string, file: File): Promise<MenuItem> => {
    const form = new FormData();
    form.append('image', file);
    return fetch(`${API_URL}/menu/items/${id}/image`, {
      method: 'POST',
      headers: { ...baseHeaders, ...authHeaders() },
      body: form,
    }).then(async (res) => {
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<MenuItem>;
    });
  },
  deleteItemImage: (id: string) =>
    request<MenuItem>(`/menu/items/${id}/image`, { method: 'DELETE' }),
  deleteCategory: (id: string) =>
    request<{ id: string }>(`/menu/categories/${id}`, { method: 'DELETE' }),
  updateCategory: (
    id: string,
    payload: { name?: string; sortOrder?: number; active?: boolean },
  ) =>
    request<MenuCategory>(`/menu/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  moveCategory: (id: string, direction: 'up' | 'down') =>
    request<{ moved: boolean }>(`/menu/categories/${id}/move`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }),
  moveItem: (id: string, direction: 'up' | 'down') =>
    request<{ moved: boolean }>(`/menu/items/${id}/move`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }),

  // ---- Opções (variações) do item ----
  createOption: (itemId: string, payload: CreateOptionPayload) =>
    request<MenuItemOption>(`/menu/items/${itemId}/options`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOption: (id: string, payload: UpdateOptionPayload) =>
    request<MenuItemOption>(`/menu/options/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteOption: (id: string) =>
    request<{ id: string }>(`/menu/options/${id}`, { method: 'DELETE' }),
  reorderOptions: (itemId: string, orderedIds: string[]) =>
    request<{ reordered: boolean }>(`/menu/items/${itemId}/options/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds }),
    }),

  // ---- Estoque ----
  listStock: () => request<StockItem[]>('/stock'),
  createStock: (payload: {
    name: string;
    unit?: StockUnit;
    qty?: number;
    alertQty?: number;
  }) =>
    request<StockItem>('/stock', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStock: (id: string, payload: UpdateStockPayload) =>
    request<StockItem>(`/stock/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteStock: (id: string) =>
    request<{ id: string }>(`/stock/${id}`, { method: 'DELETE' }),
  moveStock: (id: string, direction: 'up' | 'down') =>
    request<{ moved: boolean }>(`/stock/${id}/move`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }),
  reorderStock: (ids: string[]) =>
    request<{ reordered: boolean }>('/stock/reorder', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  stockMovements: (id: string) =>
    request<StockMovementRow[]>(`/stock/${id}/movements`),
  // Produção manual (bacalhau): baixa a matéria-prima do insumo (kg) e
  // credita as porções preparadas. fromQty = kg usados, toQty = porções feitas.
  produceStock: (payload: {
    toId: string;
    fromQty: number;
    toQty: number;
  }) =>
    request<{ produced: boolean }>('/stock/produce', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  // Vínculos prato/opção → insumo.
  createStockLink: (payload: {
    stockItemId: string;
    menuItemId?: string;
    optionId?: string;
    qty?: number;
  }) =>
    request<StockLink>('/stock/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStockLink: (id: string, qty: number) =>
    request<StockLink>(`/stock/links/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ qty }),
    }),
  deleteStockLink: (id: string) =>
    request<{ id: string }>(`/stock/links/${id}`, { method: 'DELETE' }),

  createOrder: (payload: CreateOrderPayload) =>
    request<Order>('/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listOrders: (status?: OrderStatus) =>
    request<Order[]>(`/orders${status ? `?status=${status}` : ''}`),
  listScheduledOrders: () => request<Order[]>('/orders/scheduled'),
  trackOrder: (protocol: number) =>
    request<TrackedOrder>(`/orders/track/${protocol}`),
  updateStatus: (id: string, status: OrderStatus) =>
    request<Order>(`/orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  assignDelivery: (id: string, payload: AssignDeliveryPayload) =>
    request<Order>(`/orders/${id}/delivery`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  reprint: (id: string, target?: 'cashier' | 'kitchen') =>
    request<{ enqueued: boolean }>(
      `/orders/${id}/reprint${target ? `?target=${target}` : ''}`,
      { method: 'POST' },
    ),
  deleteOrder: (id: string) =>
    request<{ deleted: boolean }>(`/orders/${id}`, { method: 'DELETE' }),

  // ---- Entrega (bairros / entregadores) ----
  listNeighborhoods: () => request<Neighborhood[]>('/neighborhoods'),
  listNeighborhoodsAll: () => request<Neighborhood[]>('/neighborhoods/all'),
  createNeighborhood: (payload: {
    name: string;
    customerFeeCents?: number;
    courierFeeCents?: number;
  }) =>
    request<Neighborhood>('/neighborhoods', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateNeighborhood: (
    id: string,
    payload: {
      name?: string;
      customerFeeCents?: number;
      courierFeeCents?: number;
      active?: boolean;
    },
  ) =>
    request<Neighborhood>(`/neighborhoods/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteNeighborhood: (id: string) =>
    request<{ id: string }>(`/neighborhoods/${id}`, { method: 'DELETE' }),
  listCouriers: () => request<Courier[]>('/couriers'),
  couriersReport: (from?: string, to?: string) =>
    request<CourierReportRow[]>(`/reports/couriers${periodQuery(from, to)}`),
  courierOrdersAdmin: (id: string, from?: string, to?: string) =>
    request<CourierOrder[]>(`/reports/couriers/${id}/orders${periodQuery(from, to)}`),

  // ---- Caixa / fechamento ----
  payOrder: (id: string, paymentMethod?: PaymentMethod) =>
    request<Order>(`/cash/orders/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(paymentMethod ? { paymentMethod } : {}),
    }),
  closeCash: () =>
    request<{ closed: boolean }>('/cash/close', { method: 'POST' }),
  pendingPayments: () => request<Order[]>('/cash/pending'),
  transactions: (from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const q = qs.toString();
    return request<Transaction[]>(`/cash/transactions${q ? `?${q}` : ''}`);
  },
  dailySummary: (date?: string) =>
    request<DailySummary>(`/cash/summary${date ? `?date=${date}` : ''}`),

  // ---- Relatórios ----
  revenue: (from?: string, to?: string) =>
    request<RevenueReport>(`/reports/revenue${periodQuery(from, to)}`),
  byChannel: (from?: string, to?: string) =>
    request<ChannelReportItem[]>(`/reports/by-channel${periodQuery(from, to)}`),
  topItems: (from?: string, to?: string, limit?: number) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (limit) qs.set('limit', String(limit));
    const q = qs.toString();
    return request<TopItem[]>(`/reports/top-items${q ? `?${q}` : ''}`);
  },
  salesSummary: (from?: string, to?: string) =>
    request<SalesSummary>(`/reports/summary${periodQuery(from, to)}`),
  peakHours: (from?: string, to?: string) =>
    request<PeakHour[]>(`/reports/peak-hours${periodQuery(from, to)}`),
  cancellations: (from?: string, to?: string) =>
    request<CancellationReport>(`/reports/cancellations${periodQuery(from, to)}`),
  products: (from?: string, to?: string) =>
    request<ProductRow[]>(`/reports/products${periodQuery(from, to)}`),
  basket: (from?: string, to?: string, limit?: number) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (limit) qs.set('limit', String(limit));
    const q = qs.toString();
    return request<BasketPair[]>(`/reports/basket${q ? `?${q}` : ''}`);
  },
  margins: (from?: string, to?: string) =>
    request<MarginRow[]>(`/reports/margins${periodQuery(from, to)}`),
  dre: (from?: string, to?: string) =>
    request<DreReport>(`/reports/dre${periodQuery(from, to)}`),
  upcomingExpenses: (days = 30) =>
    request<UpcomingExpense[]>(`/reports/upcoming?days=${days}`),
  cashflow: (from?: string, to?: string) =>
    request<CashflowRow[]>(`/reports/cashflow${periodQuery(from, to)}`),
  channelConfig: () =>
    request<ChannelConfigRow[]>('/reports/channel-config'),
  setChannelCommission: (channel: OrderChannel, commissionBps: number) =>
    request<ChannelConfigRow>(`/reports/channel-config/${channel}`, {
      method: 'PATCH',
      body: JSON.stringify({ commissionBps }),
    }),

  // ---- Despesas ----
  listExpenses: (params?: {
    from?: string;
    to?: string;
    categoryId?: string;
    status?: 'paid' | 'unpaid';
  }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.categoryId) qs.set('categoryId', params.categoryId);
    if (params?.status) qs.set('status', params.status);
    const q = qs.toString();
    return request<Expense[]>(`/expenses${q ? `?${q}` : ''}`);
  },
  createExpense: (payload: CreateExpensePayload) =>
    request<Expense>('/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateExpense: (
    id: string,
    payload: Partial<CreateExpensePayload> & {
      paidAt?: string | null;
      categoryId?: string | null;
    },
  ) =>
    request<Expense>(`/expenses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  // ---- Categorias (tipos de despesa) ----
  listExpenseCategories: () =>
    request<ExpenseCategory[]>('/expenses/categories'),
  createExpenseCategory: (name: string) =>
    request<ExpenseCategory>('/expenses/categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updateExpenseCategory: (
    id: string,
    payload: { name?: string; active?: boolean; sortOrder?: number },
  ) =>
    request<ExpenseCategory>(`/expenses/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteExpenseCategory: (id: string) =>
    request<{ id: string }>(`/expenses/categories/${id}`, { method: 'DELETE' }),
  payExpense: (id: string) =>
    request<Expense>(`/expenses/${id}/pay`, { method: 'PATCH' }),
  deleteExpense: (id: string) =>
    request<{ id: string }>(`/expenses/${id}`, { method: 'DELETE' }),
  expensesByAccount: (from?: string, to?: string) =>
    request<ExpenseByAccount[]>(`/expenses/by-account${periodQuery(from, to)}`),

  // ---- Contas de pagamento ----
  listAccounts: () => request<PaymentAccount[]>('/accounts'),
  createAccount: (payload: { name: string; type: AccountType }) =>
    request<PaymentAccount>('/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAccount: (
    id: string,
    payload: { name?: string; type?: AccountType; active?: boolean },
  ) =>
    request<PaymentAccount>(`/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAccount: (id: string) =>
    request<{ id: string }>(`/accounts/${id}`, { method: 'DELETE' }),

  // Fichas Técnicas
  listRecipeSheets: () => request<RecipeSheet[]>('/recipe-sheets'),
  getRecipeSheet: (menuItemId: string) =>
    request<RecipeSheet | null>(`/recipe-sheets/${menuItemId}`),
  upsertRecipeSheet: (menuItemId: string, payload: UpsertRecipeSheetPayload) =>
    request<RecipeSheet>(`/recipe-sheets/${menuItemId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteRecipeSheet: (menuItemId: string) =>
    request<void>(`/recipe-sheets/${menuItemId}`, { method: 'DELETE' }),

  // Baixa o CSV autenticado e dispara o download no navegador.
  downloadTransactionsCsv: async (from?: string, to?: string) => {
    const res = await fetch(
      `${API_URL}/reports/export${periodQuery(from, to)}`,
      { headers: { ...baseHeaders, ...authHeaders() } },
    );
    if (!res.ok) throw new ApiError(res.status, `API ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transacoes_${from ?? 'inicio'}_${to ?? 'fim'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },

  // ---- Clientes ----
  listCustomers: (search?: string, limit = 10) =>
    request<Customer[]>(`/customers${search ? `?search=${encodeURIComponent(search)}&limit=${limit}` : ''}`),
  getCustomer: (id: string) => request<CustomerDetail>(`/customers/${id}`),
  createCustomer: (payload: CreateCustomerPayload) =>
    request<Customer>('/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCustomer: (id: string, payload: Partial<CreateCustomerPayload>) =>
    request<Customer>(`/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCustomer: (id: string) =>
    request<{ deleted: boolean }>(`/customers/${id}`, { method: 'DELETE' }),
  addCustomerAddress: (customerId: string, payload: CreateAddressPayload) =>
    request<CustomerAddress>(`/customers/${customerId}/addresses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCustomerAddress: (
    customerId: string,
    addressId: string,
    payload: Partial<CreateAddressPayload>,
  ) =>
    request<CustomerAddress>(`/customers/${customerId}/addresses/${addressId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCustomerAddress: (customerId: string, addressId: string) =>
    request<{ deleted: boolean }>(
      `/customers/${customerId}/addresses/${addressId}`,
      { method: 'DELETE' },
    ),
  getPrintConfig: () => request<{ enabled: boolean }>('/config/printing'),
  setPrintConfig: (enabled: boolean) =>
    request<{ enabled: boolean }>('/config/printing', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  getCourierOrders: (from?: string, to?: string) =>
    request<CourierOrder[]>(`/orders/courier/mine${periodQuery(from, to)}`),
  updateCourierStatus: (
    id: string,
    status: 'OUT_FOR_DELIVERY' | 'DELIVERED',
  ) =>
    request<{ id: string }>(`/orders/courier/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  confirmPlatform: (id: string, customerCode: string) =>
    request<{ id: string }>(`/orders/courier/${id}/confirm-platform`, {
      method: 'POST',
      body: JSON.stringify({ customerCode }),
    }),

  // ---- Cupons ----
  listCoupons: () => request<Coupon[]>('/coupons'),
  createCoupon: (payload: CreateCouponPayload) =>
    request<Coupon>('/coupons', { method: 'POST', body: JSON.stringify(payload) }),
  toggleCoupon: (id: string) =>
    request<Coupon>(`/coupons/${id}/toggle`, { method: 'PATCH' }),
  deleteCoupon: (id: string) =>
    request<{ id: string }>(`/coupons/${id}`, { method: 'DELETE' }),
  validateCoupon: (code: string, totalCents: number) =>
    request<CouponValidation>(`/coupons/validate/${encodeURIComponent(code)}?total=${totalCents}`),
};

function periodQuery(from?: string, to?: string): string {
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  const q = qs.toString();
  return q ? `?${q}` : '';
}

export function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

/**
 * Termo da opção usado na cozinha/impressão: "Meia Porção" → "Individual",
 * "Porção Inteira" → "Inteira". O cardápio do cliente mantém o nome original.
 */
export function toPrintOption(name: string): string {
  return name
    .replace(/Meia Porção/gi, 'Individual')
    .replace(/Porção Inteira/gi, 'Inteira');
}

/** Rótulo do item como sai na impressão: MAIÚSCULAS + opção no termo da cozinha. */
export function printLabel(name: string, optionName?: string | null): string {
  const full = optionName ? `${name} (${toPrintOption(optionName)})` : name;
  return full.toUpperCase();
}
