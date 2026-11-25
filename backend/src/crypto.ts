import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM: guarda credenciais dos motores (tokens/chaves) cifradas no banco.
// Formato: v1:<iv b64>:<tag b64>:<dados b64>
export function makeCipher(hexKey: string) {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) throw new Error('APP_ENCRYPTION_KEY precisa ter 64 caracteres hexadecimais (32 bytes)');
  return {
    encrypt(plain: string) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
    },
    decrypt(blob: string) {
      const [v, iv, tag, data] = blob.split(':');
      if (v !== 'v1' || !iv || !tag || !data) throw new Error('Valor cifrado inválido');
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
    },
  };
}
export type Cipher = ReturnType<typeof makeCipher>;
