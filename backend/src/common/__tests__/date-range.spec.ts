import {
  orderOperationalDayWhere,
  orderOperationalPeriodWhere,
} from '../date-range';

describe('orderOperationalDayWhere', () => {
  it('inclui pedidos imediatos criados no dia e agendados exatamente para o dia', () => {
    const where = orderOperationalDayWhere('2026-12-20');
    expect(where).toEqual({
      OR: [
        {
          scheduledFor: null,
          createdAt: {
            gte: new Date('2026-12-20T00:00:00'),
            lt: new Date('2026-12-21T00:00:00'),
          },
        },
        { scheduledFor: '2026-12-20' },
      ],
    });
  });
});

describe('orderOperationalPeriodWhere', () => {
  it('retorna undefined quando nenhuma data é informada', () => {
    expect(orderOperationalPeriodWhere()).toBeUndefined();
  });

  it('filtra imediatos por createdAt e agendados pelo intervalo de scheduledFor', () => {
    const where = orderOperationalPeriodWhere('2026-12-15', '2026-12-20');
    expect(where).toEqual({
      OR: [
        {
          scheduledFor: null,
          createdAt: {
            gte: new Date('2026-12-15T00:00:00'),
            lt: new Date('2026-12-21T00:00:00'),
          },
        },
        { scheduledFor: { gte: '2026-12-15', lte: '2026-12-20' } },
      ],
    });
  });
});
