use crate::utils::{be_bytes_to_u32, console_log};
use crate::crypto::decrypt_data;

pub fn extract_message(
    pixel_data: &[u8],
    _width: u32,
    _height: u32,
    password: &str,
) -> Result<String, String> {
    console_log("Extracting encrypted message from pixel data...");
    
    let mut bit_index = 0usize;
    let mut len_bytes = [0u8; 4];
    
    for byte in len_bytes.iter_mut() {
        for bit_pos in (0..8).rev() {
            let pixel_idx = (bit_index / 3) * 4;
            let channel_offset = bit_index % 3;
            
            if pixel_idx >= pixel_data.len() {
                return Err("Pixel data too short to extract length".to_string());
            }
            
            let channel_idx = pixel_idx + channel_offset;
            let bit = pixel_data[channel_idx] & 1;
            *byte |= bit << bit_pos;
            
            bit_index += 1;
        }
    }
    
    let encrypted_len = be_bytes_to_u32(&len_bytes) as usize;
    
    console_log(&format!("Extracted length header: {} bytes (encrypted data)", encrypted_len));
    
    if encrypted_len == 0 {
        return Ok(String::new());
    }
    
    let total_bits_needed = encrypted_len * 8;
    let available_pixels = pixel_data.len() / 4;
    let available_bits = available_pixels * 3 - 32;
    
    if total_bits_needed > available_bits {
        return Err(format!(
            "Invalid message length or corrupted data. Need {} bits, but only {} bits available after length header",
            total_bits_needed, available_bits
        ));
    }
    
    let mut encrypted_bytes = vec![0u8; encrypted_len];
    
    for byte in encrypted_bytes.iter_mut() {
        for bit_pos in (0..8).rev() {
            let pixel_idx = (bit_index / 3) * 4;
            let channel_offset = bit_index % 3;
            
            if pixel_idx >= pixel_data.len() {
                return Err("Pixel data too short to extract message".to_string());
            }
            
            let channel_idx = pixel_idx + channel_offset;
            let bit = pixel_data[channel_idx] & 1;
            *byte |= bit << bit_pos;
            
            bit_index += 1;
        }
    }
    
    console_log(&format!(
        "Decrypting {} bytes of encrypted data with AES-256-GCM...",
        encrypted_len
    ));
    
    let decrypted_bytes = decrypt_data(&encrypted_bytes, password)?;
    
    console_log(&format!(
        "Decryption successful! Recovered {} bytes of plaintext",
        decrypted_bytes.len()
    ));
    
    String::from_utf8(decrypted_bytes).map_err(|e| format!("Invalid UTF-8 data after decryption: {}", e))
}
