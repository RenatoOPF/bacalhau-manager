import * as fs from 'fs';
import * as path from 'path';
import { isNoventa_Nove, parseNoventa_Nove } from '../noventa-nove.parser';
import { decodeEscPosBase64, toLines } from '../escpos';

jest.mock('@prisma/client', () => ({
  OrderChannel: { IFOOD: 'IFOOD', NOVENTA_NOVE: 'NOVENTA_NOVE', OWN: 'OWN' },
}));

const SAMPLE_PATH = path.resolve(__dirname, '../../../..', 'amostra-99-captura-real.b64.txt');

function loadSampleLines(): string[] {
  const b64 = fs.readFileSync(SAMPLE_PATH, { encoding: 'utf-8' }).replace(/^﻿/, '').trim();
  return toLines(decodeEscPosBase64(b64));
}

describe('isNoventa_Nove', () => {
  it('reconhece o cabeçalho da comanda real', () => {
    expect(isNoventa_Nove(loadSampleLines())).toBe(true);
  });

  it('retorna false para linhas vazias', () => {
    expect(isNoventa_Nove([])).toBe(false);
  });

  it('retorna false para comanda iFood', () => {
    expect(isNoventa_Nove(['iFood', 'Bacalhau & Cia'])).toBe(false);
  });
});

describe('parseNoventa_Nove', () => {
  let result: ReturnType<typeof parseNoventa_Nove>;

  beforeAll(() => {
    result = parseNoventa_Nove(loadSampleLines());
  });

  it('retorna um pedido não-nulo', () => {
    expect(result).not.toBeNull();
  });

  it('canal correto', () => {
    expect(result!.channel).toBe('NOVENTA_NOVE');
  });

  it('externalId do localizador (quebrado entre linhas)', () => {
    expect(result!.externalId).toBe('00000000');
  });

  it('número curto do pedido', () => {
    expect(result!.shortNumber).toBe('467002');
  });

  it('nome do cliente', () => {
    expect(result!.customerName).toBe('Cliente Teste');
  });

  it('telefone do cliente', () => {
    expect(result!.customerPhone).toBe('(082)00000000');
  });

  it('bairro extraído do endereço', () => {
    expect(result!.addressNeighborhood).toBe('Bairro Teste');
  });

  it('pelo menos um item parseado', () => {
    expect(result!.items.length).toBeGreaterThan(0);
  });

  it('preço do item vem da opção quando base é R$0', () => {
    const item = result!.items[0];
    expect(item.priceCents).toBe(12500);
  });

  it('taxa de entrega zero (99 não imprime na comanda)', () => {
    expect(result!.deliveryFeeCents).toBe(0);
  });

  it('total do pedido', () => {
    expect(result!.totalCents).toBe(13199);
  });

  it('pago online (cobrar do cliente R$0,00)', () => {
    expect(result!.paidOnline).toBe(true);
  });

  it('retorna null para linhas sem localizador', () => {
    expect(parseNoventa_Nove(['99Food', '1x Prato R$10,00'])).toBeNull();
  });

  it('retorna null para linhas sem itens', () => {
    expect(parseNoventa_Nove(['99Food', 'Localizador:123456'])).toBeNull();
  });

  describe('extração de bairro em formatos reais da 99Food', () => {
    const makeReceipt = (addrLines: string[]) => [
      '99Food',
      'Bacalhau & Cia',
      '#123456',
      'Cliente Real',
      'Telefone (082)99999999 Localizador:99887766',
      ...addrLines,
      '--------------------------------',
      '1x Bolinho de Bacalhau R$35,00',
      'Total do pedido R$35,00',
      'Cobrar do cliente R$0,00',
    ];

    it('extrai bairro sem hífen (formato atual da 99Food)', () => {
      const parsed = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Avenida Prof . Vital Barbosa,',
          '           635 Ponta Verde, Maceió - AL',
          '           Restaurante Bel',
        ]),
      );
      expect(parsed?.addressNeighborhood).toBe('Ponta Verde');
    });

    it('não captura complemento após Maceió - AL quando há vírgula na referência', () => {
      const parsed = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Rua Dr . Noel Nutels, 181 Pon',
          '           ta Verde, Maceió - AL apt 304,',
          '           uma rua depois',
          '           do hotel',
        ]),
      );
      expect(parsed?.addressNeighborhood).toBe('Ponta Verde');
      expect(parsed?.addressStreet).toContain('depois do hotel');
    });

    it('recompõe palavras acentuadas partidas pela impressora (Macei ó, Jatiú ca)', () => {
      const parsed = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Rua Santa Luzia, 22 Jatiú',
          '           ca, Macei',
          '           ó - AL vizinho ao depósito',
        ]),
      );
      expect(parsed?.addressNeighborhood).toBe('Jatiúca');
      expect(parsed?.addressStreet).toContain('Maceió - AL');
    });

    it('ignora hífen no nome do edifício antes do logradouro', () => {
      const parsed = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Edifício Neo 2.0 - Av . Dr .',
          '           Antônio Gouveia, 1081 Pajuçara,',
          '           Maceió - AL apt 311',
        ]),
      );
      expect(parsed?.addressNeighborhood).toBe('Pajuçara');
    });

    it('lida com número S/N e UF quebrada em duas linhas (A / L)', () => {
      const parsed = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Avenida Comendador Leão, S /',
          '           N Poço, Maceió - A',
          '           L na triagem',
        ]),
      );
      expect(parsed?.addressNeighborhood).toBe('Poço');
    });

    it('lida com número partido em duas linhas (84 / 0) e apartamento com hífen', () => {
      const parsedSplitNum = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Av. Sandoval Arroxelas, 84',
          '           0 Ponta Verde, Maceió - AL edf caliate, apto 103',
        ]),
      );
      expect(parsedSplitNum?.addressNeighborhood).toBe('Ponta Verde');

      const parsedDashApt = parseNoventa_Nove(
        makeReceipt([
          'Endereço:  Avenida Dr. Antônio Gouveia, 877 - 5',
          '           05 Pajuçara, Maceió - AL ed tenerife',
        ]),
      );
      expect(parsedDashApt?.addressNeighborhood).toBe('Pajuçara');
    });
  });

  describe('comanda com margem esquerda (recuo uniforme)', () => {
    it('parseia corretamente comanda com 4 espaços de margem à esquerda', () => {
      const receipt = [
        '    ----------------------------------------',
        '',
        '    99Food',
        '',
        '    Bacalhau & Cia',
        '    ----------------------------------------',
        '                #467001',
        '',
        '            Cliente Exemplo',
        '    ----------------------------------------',
        '    Telefone  (082)99990000 Localizador:3968',
        '              3467',
        '    Endereço:  Condomínio Residencial Mangab',
        '               eiras Avenida Comendador Gust',
        '               avo Paiva, 2220 Mangabeiras,',
        '               Maceió - AL bl 10 apt 101',
        '    ----------------------------------------',
        '    1x Executivo de Moqueca de Peixe R$59,99',
        '      [Acompanhamento]',
        '      1x Arroz Branco                 R$0,00',
        '    ----------------------------------------',
        '    Total do pedido                  R$35,61',
        '    Cobrar do cliente                 R$0,00',
        '    ----------------------------------------',
      ];

      expect(isNoventa_Nove(receipt)).toBe(true);
      const parsed = parseNoventa_Nove(receipt);
      expect(parsed).not.toBeNull();
      expect(parsed!.externalId).toBe('39683467');
      expect(parsed!.shortNumber).toBe('467001');
      expect(parsed!.customerName).toBe('Cliente Exemplo');
      expect(parsed!.addressNeighborhood).toBe('Mangabeiras');
      expect(parsed!.addressStreet).toBe(
        'Condomínio Residencial Mangabeiras Avenida Comendador Gustavo Paiva, 2220 Mangabeiras, Maceió - AL bl 10 apt 101',
      );
      expect(parsed!.items).toHaveLength(1);
      expect(parsed!.items[0].name).toBe('Executivo de Moqueca de Peixe');
      expect(parsed!.items[0].priceCents).toBe(5999);
      expect(parsed!.items[0].notes).toBe('1 Arroz Branco');
      expect(parsed!.totalCents).toBe(3561);
      expect(parsed!.paidOnline).toBe(true);
    });
  });
});
