use crate::utils::{console_log, u32_to_be_bytes};
use crate::crypto::encrypt_data;

pub fn embed_message(
    pixel_data: &[u8],
    width: u32,
    height: u32,
    text: &str,
    password: &str,
) -> Result<Vec<u8>, String> {
    let plaintext_bytes = text.as_bytes();
    
    console_log(&format!(
        "Encrypting {} bytes of text with AES-256-GCM...",
        plaintext_bytes.len()
    ));
    
    let encrypted_data = encrypt_data(plaintext_bytes, password)?;
    let encrypted_len = encrypted_data.len() as u32;
    
    let total_pixels = (width * height) as usize;
    let available_bits = total_pixels * 3;
    let required_bits = (4 + encrypted_len as usize) * 8;
    
    if required_bits > available_bits {
        return Err(format!(
            "Message too long after encryption! Required: {} bits, Available: {} bits. Try a shorter message or larger image.",
            required_bits, available_bits
        ));
    }
    
    console_log(&format!(
        "Embedding encrypted message: {} bytes ({} bytes plaintext + {} bytes overhead), using {} pixels",
        encrypted_len,
        plaintext_bytes.len(),
        encrypted_len as usize - plaintext_bytes.len(),
        (required_bits + 2) / 3
    ));
    
    let mut result = pixel_data.to_vec();
    let len_bytes = u32_to_be_bytes(encrypted_len);
    
    let mut bit_index = 0usize;
    
    for &byte in len_bytes.iter().chain(encrypted_data.iter()) {
        for bit_pos in (0..8).rev() {
            let bit = (byte >> bit_pos) & 1;
            let pixel_idx = (bit_index / 3) * 4;
            let channel_offset = bit_index % 3;
            
            if pixel_idx >= result.len() {
                return Err("Pixel data too short for message".to_string());
            }
            
            let channel_idx = pixel_idx + channel_offset;
            result[channel_idx] = (result[channel_idx] & 0xFE) | bit;
            
            bit_index += 1;
        }
    }
    
    Ok(result)
}
