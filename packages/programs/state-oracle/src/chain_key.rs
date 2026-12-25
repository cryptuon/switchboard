//! Chain identifiers shared by both programs. See docs/CHAIN_IDS.md.
//!
//! Instructions take a chain's CAIP-2 id (for example `eip155:1`). Accounts, seeds and
//! events use its chain key, the SHA-256 of that string, which always has 32 bytes and
//! is computed here, never accepted from the client.

use solana_sha256_hasher::hash;

/// Longest CAIP-2 id: an 8-byte namespace, `:` and a 32-byte reference.
pub const MAX_CAIP2_LEN: usize = 8 + 1 + 32;

/// Check the CAIP-2 syntax: `[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}`.
pub fn is_caip2(id: &str) -> bool {
    let Some((namespace, reference)) = id.split_once(':') else {
        return false;
    };
    (3..=8).contains(&namespace.len())
        && (1..=32).contains(&reference.len())
        && namespace.bytes().all(|b| matches!(b, b'-' | b'a'..=b'z' | b'0'..=b'9'))
        && reference.bytes().all(|b| matches!(b, b'-' | b'_' | b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9'))
}

/// The 32-byte key of a chain: SHA-256 of its CAIP-2 id.
pub fn chain_key(caip2: &str) -> [u8; 32] {
    hash(caip2.as_bytes()).to_bytes()
}
