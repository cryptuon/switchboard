import { createHash } from 'crypto';

/**
 * CAIP-2 chain ids (https://chainagnostic.org/CAIPs/caip-2).
 *
 * See docs/CHAIN_IDS.md for how the registry chooses them.
 */

/** `namespace:reference`, case-sensitive, at most 41 characters. */
const CAIP2_PATTERN = /^[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}$/;

/**
 * Namespace for chains that have no registered CAIP-2 namespace. Ids in it are
 * valid CAIP-2 syntax but only mean something inside this project.
 */
export const LOCAL_CAIP2_NAMESPACE = 'x-local';

/** True if `id` is a well-formed CAIP-2 chain id. */
export function isCaip2(id: string): boolean {
  return CAIP2_PATTERN.test(id);
}

/** True if `id` is one of this project's own placeholders, not a registered chain id. */
export function isLocalCaip2(id: string): boolean {
  return id.startsWith(`${LOCAL_CAIP2_NAMESPACE}:`);
}

/**
 * The key the Solana programs use for a chain: SHA-256 of its CAIP-2 id. Needed
 * here only to derive PDA addresses; the programs compute it themselves.
 */
export function chainKey(caip2: string): Buffer {
  if (!isCaip2(caip2)) {
    throw new Error(`Not a CAIP-2 chain id: ${JSON.stringify(caip2)}`);
  }
  return createHash('sha256').update(caip2, 'utf8').digest();
}
