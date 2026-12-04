// Chiffrement des jetons gardés en base (jeton de renouvellement Epic). AES-256-GCM, clé dérivée de SECRET_KEY par scrypt.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const VERSION = 'v1';
const derive = (key: string, salt: Buffer) => scryptSync(key, salt, 32);

export function encrypt(plain: string, key: string): string {
  const salt = randomBytes(16), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(key, salt), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, ...[salt, iv, cipher.getAuthTag(), data].map((b) => b.toString('base64'))].join('.');
}

/** Lève une erreur si le blob a été altéré ou si la clé n'est pas la bonne. */
export function decrypt(blob: string, key: string): string {
  const [version, salt, iv, tag, data] = blob.split('.');
  if (version !== VERSION || !salt || !iv || !tag || data === undefined) throw new Error('blob chiffré illisible');
  const decipher = createDecipheriv('aes-256-gcm', derive(key, Buffer.from(salt, 'base64')), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
