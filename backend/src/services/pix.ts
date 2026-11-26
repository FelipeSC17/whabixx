/**
 * Pix "copia e cola" estático (BR Code / EMV), gerado localmente a partir da chave Pix da plataforma.
 * Padrão do Banco Central: campos ID + tamanho (2 dígitos) + valor, fechado com CRC16-CCITT (0x1021, início 0xFFFF).
 */

export function crc16(payload: string) {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const field = (id: string, value: string) => `${id}${String(Buffer.byteLength(value, 'utf8')).padStart(2, '0')}${value}`;

/** Remove acentos e caracteres fora do permitido; recorta no tamanho máximo do campo. */
const plain = (s: string, max: number) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim().toUpperCase().slice(0, max);

export interface PixInput {
  key: string;
  name: string;
  city: string;
  amountCents?: number;
  /** Identificador da cobrança (até 25 letras/números). */
  txid?: string;
  description?: string;
}

export function pixPayload(p: PixInput) {
  const key = p.key.trim();
  if (!key) throw new Error('Chave Pix não configurada');
  const account = field('00', 'br.gov.bcb.pix') + field('01', key) + (p.description ? field('02', plain(p.description, 40)) : '');
  const txid = (p.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  let s =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    (p.amountCents ? field('54', (p.amountCents / 100).toFixed(2)) : '') +
    field('58', 'BR') +
    field('59', plain(p.name, 25) || 'RECEBEDOR') +
    field('60', plain(p.city, 15) || 'BRASIL') +
    field('62', field('05', txid));
  s += '6304';
  return s + crc16(s);
}
