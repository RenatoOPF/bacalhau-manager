import { BadRequestException } from '@nestjs/common';

/** Intervalo [start, end) de um dia local a partir de "YYYY-MM-DD". */
export function dayRange(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00`);
  if (Number.isNaN(start.getTime())) {
    throw new BadRequestException('Data inválida (use YYYY-MM-DD)');
  }
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

/**
 * Filtro de período para `paidAt`/`createdAt` a partir de datas "YYYY-MM-DD"
 * (inclusivo nas duas pontas). Retorna undefined se nenhuma data for passada.
 */
export function periodFilter(
  from?: string,
  to?: string,
): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  const filter: { gte?: Date; lt?: Date } = {};
  if (from) filter.gte = dayRange(from).start;
  if (to) filter.lt = dayRange(to).end;
  return filter;
}

/** Formata uma data como "YYYY-MM-DD" no fuso local. */
export function localDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Período imediatamente anterior de mesma duração. Ex.: [08-08, 08-14] (7 dias)
 * → [08-01, 08-07]. Usado nos relatórios para comparar com o período anterior.
 */
export function previousPeriod(
  from: string,
  to: string,
): { prevFrom: string; prevTo: string } {
  const start = dayRange(from).start;
  const end = dayRange(to).start;
  const dayMs = 24 * 60 * 60 * 1000;
  const days = Math.round((end.getTime() - start.getTime()) / dayMs) + 1;
  const prevEnd = new Date(start.getTime() - dayMs);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * dayMs);
  return { prevFrom: localDay(prevStart), prevTo: localDay(prevEnd) };
}

/**
 * Filtro operacional de um único dia ("YYYY-MM-DD") para pedidos:
 * - Imediatos (`scheduledFor = null`): filtrados por `createdAt`.
 * - Agendados (`scheduledFor != null`): aparecem apenas na data agendada.
 */
export function orderOperationalDayWhere(date: string) {
  const { start, end } = dayRange(date);
  return {
    OR: [
      { scheduledFor: null, createdAt: { gte: start, lt: end } },
      { scheduledFor: date },
    ],
  };
}

/**
 * Filtro operacional de período ("YYYY-MM-DD") para pedidos:
 * - Imediatos (`scheduledFor = null`): filtrados por `createdAt`.
 * - Agendados (`scheduledFor != null`): filtrados por `scheduledFor`.
 */
export function orderOperationalPeriodWhere(from?: string, to?: string) {
  const createdAt = periodFilter(from, to);
  if (!createdAt) return undefined;
  const scheduledFor: { gte?: string; lte?: string } = {};
  if (from) scheduledFor.gte = from;
  if (to) scheduledFor.lte = to;
  return {
    OR: [
      { scheduledFor: null, createdAt },
      { scheduledFor },
    ],
  };
}
