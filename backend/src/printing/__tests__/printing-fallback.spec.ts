import {
  parseInterfaceCandidates,
  parseTcpEndpoint,
} from '../printing.service';

describe('parseInterfaceCandidates', () => {
  it('retorna lista vazia para undefined ou string vazia', () => {
    expect(parseInterfaceCandidates(undefined)).toEqual([]);
    expect(parseInterfaceCandidates('   ')).toEqual([]);
  });

  it('separa lista por vírgula, remove espaços e deduplica preservando ordem', () => {
    expect(
      parseInterfaceCandidates(
        'tcp://192.168.1.104:9100, tcp://192.168.1.102:9100 , tcp://192.168.1.104:9100',
      ),
    ).toEqual(['tcp://192.168.1.104:9100', 'tcp://192.168.1.102:9100']);
  });
});

describe('parseTcpEndpoint', () => {
  it('extrai host e porta explícita', () => {
    expect(parseTcpEndpoint('tcp://192.168.1.104:9100')).toEqual({
      host: '192.168.1.104',
      port: 9100,
    });
  });

  it('assume porta 9100 quando omitida', () => {
    expect(parseTcpEndpoint('tcp://192.168.1.102')).toEqual({
      host: '192.168.1.102',
      port: 9100,
    });
  });

  it('retorna null para caminhos UNC/USB', () => {
    expect(parseTcpEndpoint('//localhost/COZINHA')).toBeNull();
  });
});
