import {
  extractAddressBeforeCity,
  matchRegisteredNeighborhood,
} from '../neighborhood-matcher';

const NEIGHBORHOODS = [
  { id: '1', name: 'Cruz das Almas' },
  { id: '2', name: 'Jatiúca' },
  { id: '3', name: 'Mangabeiras' },
  { id: '4', name: 'Pajuçara' },
  { id: '5', name: 'Poço' },
  { id: '6', name: 'Ponta da Terra' },
  { id: '7', name: 'Ponta Verde' },
  { id: '8', name: 'Pontal da Barra' },
];

describe('extractAddressBeforeCity', () => {
  it('recorta tudo antes de ", Maceió - AL"', () => {
    expect(
      extractAddressBeforeCity(
        'Rua Santa Luzia, 22 Jacintinho, Maceió - AL vizinho ao depósito',
      ),
    ).toBe('Rua Santa Luzia, 22 Jacintinho');
  });

  it('tolera quebra de linha na cidade (Macei ó) e na UF (A L)', () => {
    expect(
      extractAddressBeforeCity(
        'Avenida Brasil, 1334 Poço, Macei ó - A L Na rua da confraria',
      ),
    ).toBe('Avenida Brasil, 1334 Poço');
  });
});

describe('matchRegisteredNeighborhood', () => {
  it('casa bairro mesmo quando parsedNeighborhood inclui complemento antes', () => {
    const match = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      'apartamento. 405 Ponta Verde',
      'Rua Hélio Pradines, 758 apartamento. 405 Ponta Verde, Maceió - AL',
    );
    expect(match?.name).toBe('Ponta Verde');
  });

  it('não se deixa enganar por nome de outro bairro na referência após Maceió - AL', () => {
    const m1 = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      null,
      'Avenida Comendador Gustavo Paiva, 374 1 Mangabeiras, Maceió - AL condomínio alto das alamedas, Edf ponta verde, ap 901',
    );
    expect(m1?.name).toBe('Mangabeiras');

    const m2 = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      null,
      'Rua J, 66 Poço, Maceió - AL Conjunto Pajucara',
    );
    expect(m2?.name).toBe('Poço');
  });

  it('não faz falso positivo com UF curta ("AL") em "Cruz das Almas" ou "Pontal da Barra"', () => {
    const match = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      'AL',
      'Rua Josefa Cavalcante Suruagy, 703 Santo Eduardo, Maceió - AL CASA PRIMEIRO ANDAR',
    );
    expect(match).toBeUndefined();
  });

  it('tolera bairro partido com espaço ou sem espaço pela térmica', () => {
    const m1 = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      'Jatiu ca',
      'Rua X, 10 Jatiu ca, Maceió - AL',
    );
    expect(m1?.name).toBe('Jatiúca');

    const m2 = matchRegisteredNeighborhood(
      NEIGHBORHOODS,
      null,
      'Rua Y, 50 Cruzdas Almas, Maceió - AL',
    );
    expect(m2?.name).toBe('Cruz das Almas');
  });
});
