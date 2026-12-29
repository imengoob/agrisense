import { createHash, randomBytes } from 'crypto';

/** For high-entropy random tokens only; passwords go through Argon2id. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
