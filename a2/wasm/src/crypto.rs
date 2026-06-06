use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Key, Nonce
};
use sha2::{Sha256, Digest};
use rand::RngCore;
use rand::rngs::OsRng;

const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;

pub fn derive_key_from_password(password: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(password.as_bytes());
    let result = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&result);
    key
}

pub fn encrypt_data(plaintext: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let key_bytes = derive_key_from_password(password);
    let key = Key::<Aes256Gcm>::from_slice(&key_bytes);
    let cipher = Aes256Gcm::new(key);

    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext_with_tag = cipher.encrypt(nonce, plaintext)
        .map_err(|e| format!("Encryption failed: {:?}", e))?;

    let mut result = Vec::with_capacity(NONCE_LEN + ciphertext_with_tag.len());
    result.extend_from_slice(&nonce_bytes);
    result.extend_from_slice(&ciphertext_with_tag);

    Ok(result)
}

pub fn decrypt_data(encrypted_data: &[u8], password: &str) -> Result<Vec<u8>, String> {
    if encrypted_data.len() < NONCE_LEN + TAG_LEN {
        return Err("Encrypted data too short".to_string());
    }

    let key_bytes = derive_key_from_password(password);
    let key = Key::<Aes256Gcm>::from_slice(&key_bytes);
    let cipher = Aes256Gcm::new(key);

    let nonce_bytes = &encrypted_data[0..NONCE_LEN];
    let nonce = Nonce::from_slice(nonce_bytes);

    let ciphertext_with_tag = &encrypted_data[NONCE_LEN..];

    let plaintext = cipher.decrypt(nonce, ciphertext_with_tag)
        .map_err(|e| format!("Decryption failed: wrong password or corrupted data. {:?}", e))?;

    Ok(plaintext)
}

pub fn get_encrypted_overhead() -> usize {
    NONCE_LEN + TAG_LEN
}
