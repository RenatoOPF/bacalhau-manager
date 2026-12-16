import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  dayRange,
  localDay,
  orderOperationalDayWhere,
  periodFilter,
} from '../common/date-range';
import { resetOrderNumber } from '../common/daily-number';

@Injectable()
export class CashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** Registra o pagamento recebido de um pedido. */
  async payOrder(id: string, paymentMethod?: PaymentMethod) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Pedido não encontrado');
    if (order.paymentStatus === PaymentStatus.PAID) {
      throw new BadRequestException('Pedido já está pago');
    }

    const updated = await this.prisma.order.update({
      where: { id },
      data: {
        paymentStatus: PaymentStatus.PAID,
        paidAt: new Date(),
        ...(paymentMethod ? { paymentMethod } : {}),
      },
      include: { items: true },
    });

    this.realtime.emitOrderStatusChanged(updated);
    return updated;
  }

  /**
   * Fecha o caixa manualmente: zera a numeração do dia (o próximo volta a #1).
   * Na virada do dia isso já acontece sozinho — este endpoint é para fechar
   * antes do fim do dia.
   */
  async close() {
    await resetOrderNumber(this.prisma);
    return { closed: true };
  }

  /** Pedidos do dia pendentes de cobrança presencial (exclui pagamentos online e agendados futuros). */
  pendingPayments() {
    const today = localDay(new Date());
    return this.prisma.order.findMany({
      where: {
        ...orderOperationalDayWhere(today),
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: { not: PaymentMethod.ONLINE },
        status: { not: 'CANCELED' },
      },
      orderBy: { createdAt: 'asc' },
      include: { items: true },
    });
  }

  /**
   * Histórico de transações (pagamentos recebidos) em um período. Inclui os
   * pagos online (iFood/99), que entram no fechamento como as demais formas.
   */
  transactions(from?: string, to?: string) {
    const where: Prisma.OrderWhereInput = {
      paymentStatus: PaymentStatus.PAID,
      status: { not: 'CANCELED' },
    };
    const paidAt = periodFilter(from, to);
    if (paidAt) where.paidAt = paidAt;
    return this.prisma.order.findMany({
      where,
      orderBy: { paidAt: 'desc' },
      select: {
        id: true,
        protocol: true,
        dailyNumber: true,
        customerName: true,
        paymentMethod: true,
        totalCents: true,
        paidAt: true,
      },
    });
  }

  /** Fechamento diário: totais por modalidade de pagamento. */
  async dailySummary(date: string) {
    const { start, end } = dayRange(date);

    const grouped = await this.prisma.order.groupBy({
      by: ['paymentMethod'],
      where: {
        paymentStatus: PaymentStatus.PAID,
        status: { not: 'CANCELED' },
        paidAt: { gte: start, lt: end },
      },
      _count: { _all: true },
      _sum: { totalCents: true },
    });

    const byMethod: Record<string, { count: number; totalCents: number }> = {};
    let totalCents = 0;
    let count = 0;
    for (const g of grouped) {
      const c = g._count._all;
      const sum = g._sum.totalCents ?? 0;
      byMethod[g.paymentMethod] = { count: c, totalCents: sum };
      count += c;
      totalCents += sum;
    }

    return {
      date,
      count,
      totalCents,
      byMethod,
    };
  }
}
