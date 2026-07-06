use aes_gcm::{
    Aes256Gcm, Key, Nonce,
    aead::{Aead, AeadCore, KeyInit, OsRng},
};
use domain::error::DomainError;

/// Encrypt `plaintext` with AES-256-GCM. Returns `nonce (12 bytes) || ciphertext`.
pub fn encrypt(plaintext: &[u8], key: &[u8; 32]) -> Result<Vec<u8>, DomainError> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ciphertext = cipher
        .encrypt(&nonce, plaintext)
        .map_err(|e| DomainError::Internal(format!("encryption failed: {e}")))?;
    let mut blob = Vec::with_capacity(12 + ciphertext.len());
    blob.extend_from_slice(&nonce);
    blob.extend_from_slice(&ciphertext);
    Ok(blob)
}

/// Decrypt a blob produced by `encrypt`. Expects `nonce (12 bytes) || ciphertext`.
pub fn decrypt(blob: &[u8], key: &[u8; 32]) -> Result<Vec<u8>, DomainError> {
    if blob.len() < 12 {
        return Err(DomainError::Internal("ciphertext too short".into()));
    }
    let (nonce_bytes, ciphertext) = blob.split_at(12);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let nonce = Nonce::from_slice(nonce_bytes);
    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|e| DomainError::Internal(format!("decryption failed: {e}")))
}

/// Parse a 64-character hex string into a 32-byte key.
pub fn derive_key_from_hex(hex_str: &str) -> Result<[u8; 32], DomainError> {
    let bytes = hex::decode(hex_str)
        .map_err(|e| DomainError::Internal(format!("invalid API_KEY_SECRET hex: {e}")))?;
    bytes
        .try_into()
        .map_err(|_| DomainError::Internal("API_KEY_SECRET must be 32 bytes (64 hex chars)".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_key() -> [u8; 32] {
        [0x42; 32]
    }

    #[test]
    fn round_trip() {
        let key = test_key();
        let plaintext = b"sk-test-1234567890abcdef";
        let blob = encrypt(plaintext, &key).unwrap();
        let decrypted = decrypt(&blob, &key).unwrap();
        assert_eq!(decrypted, plaintext);
    }

    #[test]
    fn wrong_key_fails() {
        let key = test_key();
        let blob = encrypt(b"secret", &key).unwrap();
        let bad_key = [0x00; 32];
        assert!(decrypt(&blob, &bad_key).is_err());
    }

    #[test]
    fn derive_hex_key_valid() {
        let hex = "a".repeat(64);
        let key = derive_key_from_hex(&hex).unwrap();
        assert_eq!(key, [0xaa; 32]);
    }

    #[test]
    fn derive_hex_key_wrong_length() {
        assert!(derive_key_from_hex("abcd").is_err());
    }
}
