mod lsb;
mod utils;
mod crypto;

use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn embed_text(
    pixel_data: &[u8],
    width: u32,
    height: u32,
    text: &str,
    password: &str,
) -> Result<Vec<u8>, JsValue> {
    lsb::embed_message(pixel_data, width, height, text, password)
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn extract_text(
    pixel_data: &[u8],
    width: u32,
    height: u32,
    password: &str,
) -> Result<String, JsValue> {
    lsb::extract_message(pixel_data, width, height, password)
        .map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn get_max_text_length(width: u32, height: u32) -> u32 {
    let total_pixels = width * height;
    let total_channels = total_pixels * 3;
    let total_bits = total_channels - 32;
    let total_bytes = total_bits / 8;
    let overhead = crypto::get_encrypted_overhead() as u32;
    total_bytes.saturating_sub(overhead)
}
