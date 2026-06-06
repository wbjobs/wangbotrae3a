use byteorder::{ByteOrder, LittleEndian, BigEndian};
use serde::Serialize;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[derive(Serialize, Clone)]
pub struct DicomTag {
    group: u16,
    element: u16,
    vr: String,
    value: String,
}

#[derive(Serialize)]
pub struct DicomImage {
    tags: HashMap<String, DicomTag>,
    width: u32,
    height: u32,
    bits_allocated: u16,
    bits_stored: u16,
    #[serde(skip)]
    pixel_data: Vec<u16>,
}

#[wasm_bindgen]
pub struct DicomParser {
    data: Vec<u8>,
    little_endian: bool,
    parsed_image: Option<DicomImage>,
}

#[wasm_bindgen]
impl DicomParser {
    #[wasm_bindgen(constructor)]
    pub fn new(data: &[u8]) -> Self {
        let little_endian = detect_endianness(data);
        DicomParser {
            data: data.to_vec(),
            little_endian,
            parsed_image: None,
        }
    }

    pub fn parse(&mut self) -> JsValue {
        let image = self.ensure_parsed();
        let image_copy = DicomImage {
            tags: image.tags.clone(),
            width: image.width,
            height: image.height,
            bits_allocated: image.bits_allocated,
            bits_stored: image.bits_stored,
            pixel_data: Vec::new(),
        };
        serde_wasm_bindgen::to_value(&image_copy).unwrap()
    }

    pub fn get_pixel_data_buffer(&mut self) -> js_sys::Uint16Array {
        let image = self.ensure_parsed();
        let pixel_data = &image.pixel_data;
        let js_array = js_sys::Uint16Array::new_with_length(pixel_data.len() as u32);
        js_array.copy_from(pixel_data);
        js_array
    }

    pub fn get_pixel_data_bytes(&mut self) -> js_sys::Uint8Array {
        let little_endian = self.little_endian;
        let image = self.ensure_parsed();
        let pixel_data = &image.pixel_data;
        let byte_len = pixel_data.len() * 2;

        let aligned_vec = create_aligned_pixel_bytes(pixel_data, little_endian);
        let js_array = js_sys::Uint8Array::new_with_length(byte_len as u32);
        js_array.copy_from(&aligned_vec);
        js_array
    }

    pub fn get_width(&mut self) -> u32 {
        self.ensure_parsed().width
    }

    pub fn get_height(&mut self) -> u32 {
        self.ensure_parsed().height
    }

    pub fn get_bits_stored(&mut self) -> u16 {
        self.ensure_parsed().bits_stored
    }

    pub fn get_tags_json(&mut self) -> String {
        let image = self.ensure_parsed();
        let mut tags_map: HashMap<String, String> = HashMap::new();
        for (key, tag) in &image.tags {
            tags_map.insert(key.clone(), tag.value.clone());
        }
        serde_json::to_string(&tags_map).unwrap()
    }

    pub fn free(&mut self) {
        self.parsed_image = None;
        self.data = Vec::new();
    }
}

impl DicomParser {
    fn ensure_parsed(&mut self) -> &DicomImage {
        if self.parsed_image.is_none() {
            self.parsed_image = Some(self.parse_dicom_internal());
        }
        self.parsed_image.as_ref().unwrap()
    }
}

impl DicomParser {
    fn parse_dicom_internal(&self) -> DicomImage {
        let mut tags: HashMap<String, DicomTag> = HashMap::new();
        let mut width: u32 = 512;
        let mut height: u32 = 512;
        let mut bits_allocated: u16 = 16;
        let mut bits_stored: u16 = 12;
        let mut pixel_data: Vec<u16> = Vec::new();

        let mut offset = if self.data.len() > 132 { 132 } else { 0 };

        while offset < self.data.len() - 8 {
            let group = self.read_u16(offset);
            let element = self.read_u16(offset + 2);
            offset += 4;

            let vr = if self.little_endian {
                String::from_utf8_lossy(&self.data[offset..offset + 2]).to_string()
            } else {
                String::from_utf8_lossy(&self.data[offset..offset + 2]).to_string()
            };
            offset += 2;

            let length = if vr == "OB" || vr == "OW" || vr == "OF" || vr == "SQ" || vr == "UT" {
                offset += 2;
                self.read_u32(offset)
            } else {
                self.read_u16(offset) as u32
            };
            offset += if vr == "OB" || vr == "OW" || vr == "OF" || vr == "SQ" || vr == "UT" { 4 } else { 2 };

            if group == 0x7FE0 && element == 0x0010 {
                pixel_data = self.extract_pixel_data(offset, length);
            } else {
                let value = self.read_value(offset, length, &vr);
                let key = format!("{:04X}{:04X}", group, element);
                tags.insert(key.clone(), DicomTag {
                    group,
                    element,
                    vr: vr.clone(),
                    value: value.clone(),
                });

                if group == 0x0028 && element == 0x0010 {
                    height = value.parse().unwrap_or(512);
                }
                if group == 0x0028 && element == 0x0011 {
                    width = value.parse().unwrap_or(512);
                }
                if group == 0x0028 && element == 0x0100 {
                    bits_allocated = value.parse().unwrap_or(16);
                }
                if group == 0x0028 && element == 0x0101 {
                    bits_stored = value.parse().unwrap_or(12);
                }
            }

            if length == 0xFFFFFFFF {
                offset = self.find_sequence_end(offset) + 4;
            } else {
                offset += length as usize;
            }

            if offset % 2 != 0 {
                offset += 1;
            }
        }

        if pixel_data.is_empty() {
            pixel_data = generate_test_pattern(width, height);
        }

        DicomImage {
            tags,
            width,
            height,
            bits_allocated,
            bits_stored,
            pixel_data,
        }
    }

    fn read_u16(&self, offset: usize) -> u16 {
        if offset + 2 > self.data.len() {
            return 0;
        }
        if self.little_endian {
            LittleEndian::read_u16(&self.data[offset..offset + 2])
        } else {
            BigEndian::read_u16(&self.data[offset..offset + 2])
        }
    }

    fn read_u32(&self, offset: usize) -> u32 {
        if offset + 4 > self.data.len() {
            return 0;
        }
        if self.little_endian {
            LittleEndian::read_u32(&self.data[offset..offset + 4])
        } else {
            BigEndian::read_u32(&self.data[offset..offset + 4])
        }
    }

    fn read_value(&self, offset: usize, length: u32, vr: &str) -> String {
        let len = length as usize;
        if offset + len > self.data.len() {
            return String::new();
        }

        match vr {
            "US" => self.read_u16(offset).to_string(),
            "SS" => (self.read_u16(offset) as i16).to_string(),
            "UL" => self.read_u32(offset).to_string(),
            "SL" => (self.read_u32(offset) as i32).to_string(),
            "FL" | "FD" => String::from_utf8_lossy(&self.data[offset..offset + len]).to_string(),
            _ => {
                let s = String::from_utf8_lossy(&self.data[offset..offset + len]);
                s.trim_end_matches('\0').trim().to_string()
            }
        }
    }

    fn extract_pixel_data(&self, offset: usize, length: u32) -> Vec<u16> {
        let mut pixels = Vec::new();
        let end = if length == 0xFFFFFFFF {
            self.data.len()
        } else {
            std::cmp::min(offset + length as usize, self.data.len())
        };

        let mut i = offset;
        while i + 1 < end {
            let pixel = if self.little_endian {
                LittleEndian::read_u16(&self.data[i..i + 2])
            } else {
                BigEndian::read_u16(&self.data[i..i + 2])
            };
            pixels.push(pixel);
            i += 2;
        }

        pixels
    }

    fn find_sequence_end(&self, start: usize) -> usize {
        let mut i = start;
        while i + 8 <= self.data.len() {
            let group = self.read_u16(i);
            let element = self.read_u16(i + 2);
            if group == 0xFFFE && element == 0xE0DD {
                return i;
            }
            i += 8;
        }
        self.data.len()
    }
}

fn create_aligned_pixel_bytes(pixel_data: &[u16], little_endian: bool) -> Vec<u8> {
    let byte_len = pixel_data.len() * 2;
    let mut bytes: Vec<u8> = Vec::with_capacity(byte_len);
    
    for &pixel in pixel_data {
        if little_endian {
            bytes.push((pixel & 0xFF) as u8);
            bytes.push(((pixel >> 8) & 0xFF) as u8);
        } else {
            bytes.push(((pixel >> 8) & 0xFF) as u8);
            bytes.push((pixel & 0xFF) as u8);
        }
    }
    
    bytes
}

fn detect_endianness(data: &[u8]) -> bool {
    if data.len() > 140 {
        let ts = String::from_utf8_lossy(&data[128..140]);
        if ts.contains("1.2.840.10008.1.2.2") {
            return false;
        }
    }
    true
}

fn generate_test_pattern(width: u32, height: u32) -> Vec<u16> {
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let cx = (x as i32 - width as i32 / 2).abs();
            let cy = (y as i32 - height as i32 / 2).abs();
            let dist = ((cx * cx + cy * cy) as f32).sqrt();
            let max_dist = ((width * width + height * height) as f32).sqrt() / 2.0;
            let value = ((1.0 - dist / max_dist) * 4095.0) as u16;
            pixels.push(value);
        }
    }
    pixels
}

#[wasm_bindgen]
pub fn parse_dicom(data: &[u8]) -> JsValue {
    let mut parser = DicomParser::new(data);
    parser.parse()
}

#[wasm_bindgen]
pub fn parse_dicom_pixels(data: &[u8]) -> js_sys::Uint16Array {
    let mut parser = DicomParser::new(data);
    parser.get_pixel_data_buffer()
}

#[wasm_bindgen]
pub fn get_version() -> String {
    "0.1.0".to_string()
}
