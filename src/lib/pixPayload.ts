function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildSandboxPixPayload(params: {
  txId: string;
  amountCents: number;
  merchantName?: string;
  merchantCity?: string;
}): string {
  const amount = (params.amountCents / 100).toFixed(2);
  const cleanTx = params.txId.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || 'MAJESTICTEST';
  const merchantAccount = tlv('00', 'br.gov.bcb.pix') + tlv('01', 'sandbox@majestic.invalid');
  const additional = tlv('05', cleanTx);

  const raw =
    tlv('00', '01') +
    tlv('26', merchantAccount) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', amount) +
    tlv('58', 'BR') +
    tlv('59', (params.merchantName || 'MAJESTIC TESTE').slice(0, 25)) +
    tlv('60', (params.merchantCity || 'SAO PAULO').slice(0, 15)) +
    tlv('62', additional) +
    '6304';

  return raw + crc16Ccitt(raw);
}
