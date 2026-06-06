use aes::Aes256;
use block_modes::{BlockMode, Cbc};
use block_modes::block_padding::Pkcs7;
use hex::{FromHex, ToHex};
use std::error::Error;
use std::sync::Mutex;
use once_cell::sync::Lazy;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, BufReader};
use std::path::PathBuf;

type Aes256Cbc = Cbc<Aes256, Pkcs7>;

const SLIDING_WINDOW_SIZE: usize = 64 * 1024;
const AES_BLOCK_SIZE: usize = 16;

pub struct DecryptionSession {
    pub video_id: String,
    pub key: Vec<u8>,
    pub base_iv: Vec<u8>,
    pub current_iv: Vec<u8>,
    pub chunk_index: u64,
    pub last_decrypted_hash: Vec<u8>,
}

impl DecryptionSession {
    pub fn new(video_id: &str, key_hex: &str, base_iv_hex: &str) -> Result<Self, Box<dyn Error>> {
        let key = Vec::from_hex(key_hex)?;
        let base_iv = Vec::from_hex(base_iv_hex)?;
        
        Ok(Self {
            video_id: video_id.to_string(),
            key,
            base_iv: base_iv.clone(),
            current_iv: base_iv,
            chunk_index: 0,
            last_decrypted_hash: Vec::new(),
        })
    }

    pub fn compute_iv_for_chunk(&self, chunk_index: u64) -> Vec<u8> {
        let mut iv = self.base_iv.clone();
        let index_bytes = chunk_index.to_le_bytes();
        
        for i in 0..8 {
            if i < iv.len() {
                iv[i] ^= index_bytes[i];
            }
        }
        
        iv
    }

    pub fn decrypt_next_chunk(&mut self, encrypted_data: &[u8]) -> Result<Vec<u8>, Box<dyn Error>> {
        let iv = self.compute_iv_for_chunk(self.chunk_index);
        let cipher = Aes256Cbc::new_from_slices(&self.key, &iv)?;
        let decrypted_data = cipher.decrypt_vec(encrypted_data)?;
        
        self.current_iv = self.extract_last_block(encrypted_data);
        self.last_decrypted_hash = self.compute_hash(&decrypted_data);
        self.chunk_index += 1;
        
        Ok(decrypted_data)
    }

    pub fn decrypt_chunk_at_index(&self, encrypted_data: &[u8], chunk_index: u64) -> Result<Vec<u8>, Box<dyn Error>> {
        let iv = self.compute_iv_for_chunk(chunk_index);
        let cipher = Aes256Cbc::new_from_slices(&self.key, &iv)?;
        let decrypted_data = cipher.decrypt_vec(encrypted_data)?;
        
        Ok(decrypted_data)
    }

    fn extract_last_block(&self, encrypted_data: &[u8]) -> Vec<u8> {
        if encrypted_data.len() >= AES_BLOCK_SIZE {
            encrypted_data[encrypted_data.len() - AES_BLOCK_SIZE..].to_vec()
        } else {
            self.base_iv.clone()
        }
    }

    fn compute_hash(&self, data: &[u8]) -> Vec<u8> {
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        hasher.update(data);
        hasher.finalize().to_vec()
    }

    pub fn reset(&mut self) {
        self.current_iv = self.base_iv.clone();
        self.chunk_index = 0;
        self.last_decrypted_hash.clear();
    }
}

static ACTIVE_SESSIONS: Lazy<Mutex<std::collections::HashMap<String, DecryptionSession>>> = 
    Lazy::new(|| Mutex::new(std::collections::HashMap::new()));

pub fn create_decryption_session(video_id: &str, key_hex: &str, base_iv_hex: &str) -> Result<(), Box<dyn Error>> {
    let session = DecryptionSession::new(video_id, key_hex, base_iv_hex)?;
    let mut sessions = ACTIVE_SESSIONS.lock().unwrap();
    sessions.insert(video_id.to_string(), session);
    Ok(())
}

pub fn close_decryption_session(video_id: &str) {
    let mut sessions = ACTIVE_SESSIONS.lock().unwrap();
    sessions.remove(video_id);
}

pub fn decrypt_video_chunk(
    encrypted_data: &[u8],
    key_hex: &str,
    iv_hex: &str,
) -> Result<Vec<u8>, Box<dyn Error>> {
    let key = Vec::from_hex(key_hex)?;
    let iv = Vec::from_hex(iv_hex)?;
    let cipher = Aes256Cbc::new_from_slices(&key, &iv)?;
    let decrypted_data = cipher.decrypt_vec(encrypted_data)?;
    Ok(decrypted_data)
}

pub fn decrypt_video_chunk_with_session(
    video_id: &str,
    encrypted_data: &[u8],
    chunk_index: Option<u64>,
) -> Result<Vec<u8>, Box<dyn Error>> {
    let mut sessions = ACTIVE_SESSIONS.lock().unwrap();
    let session = sessions.get_mut(video_id)
        .ok_or_else(|| "No active decryption session for this video")?;
    match chunk_index {
        Some(idx) => session.decrypt_chunk_at_index(encrypted_data, idx),
        None => session.decrypt_next_chunk(encrypted_data),
    }
}

pub fn reset_decryption_session(video_id: &str) -> Result<(), Box<dyn Error>> {
    let mut sessions = ACTIVE_SESSIONS.lock().unwrap();
    let session = sessions.get_mut(video_id)
        .ok_or_else(|| "No active decryption session for this video")?;
    session.reset();
    Ok(())
}

pub struct StreamDecryptor {
    video_id: String,
    file_path: PathBuf,
    file_size: u64,
    file_reader: BufReader<File>,
    window_buffer: Vec<u8>,
    bytes_read: u64,
    chunk_index: u64,
    key: Vec<u8>,
    base_iv: Vec<u8>,
    is_eof: bool,
}

impl StreamDecryptor {
    pub fn new(
        video_id: &str,
        file_path: &str,
        key_hex: &str,
        base_iv_hex: &str,
    ) -> Result<Self, Box<dyn Error>> {
        let key = Vec::from_hex(key_hex)?;
        let base_iv = Vec::from_hex(base_iv_hex)?;
        let path = PathBuf::from(file_path);
        
        let file = File::open(&path)?;
        let file_size = file.metadata()?.len();
        let file_reader = BufReader::with_capacity(SLIDING_WINDOW_SIZE, file);
        
        Ok(Self {
            video_id: video_id.to_string(),
            file_path: path,
            file_size,
            file_reader,
            window_buffer: Vec::with_capacity(SLIDING_WINDOW_SIZE + AES_BLOCK_SIZE),
            bytes_read: 0,
            chunk_index: 0,
            key,
            base_iv,
            is_eof: false,
        })
    }

    pub fn file_size(&self) -> u64 {
        self.file_size
    }

    pub fn bytes_read(&self) -> u64 {
        self.bytes_read
    }

    pub fn is_eof(&self) -> bool {
        self.is_eof
    }

    pub fn seek_to(&mut self, byte_offset: u64) -> Result<(), Box<dyn Error>> {
        self.file_reader.seek(SeekFrom::Start(byte_offset))?;
        self.bytes_read = byte_offset;
        self.is_eof = false;
        self.window_buffer.clear();
        let chunk_index = byte_offset / SLIDING_WINDOW_SIZE as u64;
        self.chunk_index = chunk_index;
        Ok(())
    }

    pub fn read_next_window(&mut self) -> Result<Option<DecryptedWindow>, Box<dyn Error>> {
        if self.is_eof {
            return Ok(None);
        }

        let mut read_buffer = vec![0u8; SLIDING_WINDOW_SIZE];
        let bytes = self.file_reader.read(&mut read_buffer)?;
        
        if bytes == 0 {
            self.is_eof = true;
            return Ok(None);
        }

        read_buffer.truncate(bytes);

        let encrypted_len = read_buffer.len();
        let aligned_len = if encrypted_len % AES_BLOCK_SIZE == 0 {
            encrypted_len
        } else if encrypted_len > AES_BLOCK_SIZE {
            let remainder = encrypted_len % AES_BLOCK_SIZE;
            let carry_over_len = remainder;
            let decryptable_len = encrypted_len - carry_over_len;
            
            if carry_over_len > 0 && !self.is_effectively_eof(encrypted_len) {
                self.file_reader.seek(SeekFrom::Current(-(carry_over_len as i64)))?;
                self.bytes_read -= carry_over_len as u64;
                decryptable_len
            } else {
                let padding_needed = AES_BLOCK_SIZE - remainder;
                read_buffer.extend(vec![padding_needed as u8; padding_needed]);
                read_buffer.len()
            }
        } else {
            if self.is_effectively_eof(encrypted_len) {
                let padding_needed = AES_BLOCK_SIZE - encrypted_len;
                read_buffer.extend(vec![padding_needed as u8; padding_needed]);
                read_buffer.len()
            } else {
                self.file_reader.seek(SeekFrom::Current(-(encrypted_len as i64)))?;
                return Ok(None);
            }
        };

        let encrypted_data = &read_buffer[..aligned_len];
        let iv = self.compute_iv_for_chunk(self.chunk_index);
        
        let cipher = Aes256Cbc::new_from_slices(&self.key, &iv)?;
        let decrypted_data = cipher.decrypt_vec(encrypted_data)?;

        self.bytes_read += (aligned_len.min(encrypted_len)) as u64;
        self.chunk_index += 1;
        
        if self.bytes_read >= self.file_size {
            self.is_eof = true;
        }

        Ok(Some(DecryptedWindow {
            video_id: self.video_id.clone(),
            chunk_index: self.chunk_index - 1,
            data: decrypted_data,
            bytes_read: self.bytes_read,
            total_bytes: self.file_size,
            is_last: self.is_eof,
        }))
    }

    fn is_effectively_eof(&self, bytes_just_read: usize) -> bool {
        if self.bytes_read + bytes_just_read as u64 >= self.file_size {
            return true;
        }
        let remaining = self.file_size - (self.bytes_read + bytes_just_read as u64);
        remaining < AES_BLOCK_SIZE as u64
    }

    fn compute_iv_for_chunk(&self, chunk_index: u64) -> Vec<u8> {
        let mut iv = self.base_iv.clone();
        let index_bytes = chunk_index.to_le_bytes();
        for i in 0..8 {
            if i < iv.len() {
                iv[i] ^= index_bytes[i];
            }
        }
        iv
    }
}

#[derive(Debug, Clone)]
pub struct DecryptedWindow {
    pub video_id: String,
    pub chunk_index: u64,
    pub data: Vec<u8>,
    pub bytes_read: u64,
    pub total_bytes: u64,
    pub is_last: bool,
}

static STREAM_DECRYPTORS: Lazy<Mutex<std::collections::HashMap<String, StreamDecryptor>>> =
    Lazy::new(|| Mutex::new(std::collections::HashMap::new()));

pub fn start_stream_decryption(
    video_id: &str,
    file_path: &str,
    key_hex: &str,
    base_iv_hex: &str,
) -> Result<u64, Box<dyn Error>> {
    let decryptor = StreamDecryptor::new(video_id, file_path, key_hex, base_iv_hex)?;
    let file_size = decryptor.file_size();
    let mut streams = STREAM_DECRYPTORS.lock().unwrap();
    streams.insert(video_id.to_string(), decryptor);
    Ok(file_size)
}

pub fn read_next_stream_window(video_id: &str) -> Result<Option<DecryptedWindow>, Box<dyn Error>> {
    let mut streams = STREAM_DECRYPTORS.lock().unwrap();
    let decryptor = streams.get_mut(video_id)
        .ok_or_else(|| "No active stream decryptor for this video")?;
    decryptor.read_next_window()
}

pub fn seek_stream(video_id: &str, byte_offset: u64) -> Result<(), Box<dyn Error>> {
    let mut streams = STREAM_DECRYPTORS.lock().unwrap();
    let decryptor = streams.get_mut(video_id)
        .ok_or_else(|| "No active stream decryptor for this video")?;
    decryptor.seek_to(byte_offset)
}

pub fn close_stream_decryption(video_id: &str) {
    let mut streams = STREAM_DECRYPTORS.lock().unwrap();
    streams.remove(video_id);
}

pub fn get_stream_progress(video_id: &str) -> Result<(u64, u64), Box<dyn Error>> {
    let streams = STREAM_DECRYPTORS.lock().unwrap();
    let decryptor = streams.get(video_id)
        .ok_or_else(|| "No active stream decryptor for this video")?;
    Ok((decryptor.bytes_read(), decryptor.file_size()))
}

pub fn encrypt_video_chunk(
    plain_data: &[u8],
    key_hex: &str,
    iv_hex: &str,
) -> Result<Vec<u8>, Box<dyn Error>> {
    let key = Vec::from_hex(key_hex)?;
    let iv = Vec::from_hex(iv_hex)?;
    let cipher = Aes256Cbc::new_from_slices(&key, &iv)?;
    let encrypted_data = cipher.encrypt_vec(plain_data);
    Ok(encrypted_data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use hex::ToHex;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn test_encrypt_decrypt() {
        let key: [u8; 32] = rand::random();
        let iv: [u8; 16] = rand::random();
        let key_hex = key.encode_hex::<String>();
        let iv_hex = iv.encode_hex::<String>();
        let plain_data = b"Hello, DRM Protected Video!";
        let encrypted = encrypt_video_chunk(plain_data, &key_hex, &iv_hex).unwrap();
        let decrypted = decrypt_video_chunk(&encrypted, &key_hex, &iv_hex).unwrap();
        assert_eq!(plain_data.to_vec(), decrypted);
    }

    #[test]
    fn test_hls_chunk_continuity() {
        let key: [u8; 32] = rand::random();
        let iv: [u8; 16] = rand::random();
        let key_hex = key.encode_hex::<String>();
        let iv_hex = iv.encode_hex::<String>();

        create_decryption_session("test_video", &key_hex, &iv_hex).unwrap();

        let chunk1 = b"This is HLS chunk number 1 with padding".to_vec();
        let chunk2 = b"This is HLS chunk number 2 with padding".to_vec();
        let chunk3 = b"This is HLS chunk number 3 with padding".to_vec();

        let encrypted1 = encrypt_video_chunk(&chunk1, &key_hex, &iv_hex).unwrap();
        let iv2 = compute_iv_for_chunk_test(&iv, 1);
        let encrypted2 = encrypt_video_chunk(&chunk2, &key_hex, &iv2.encode_hex::<String>()).unwrap();
        let iv3 = compute_iv_for_chunk_test(&iv, 2);
        let encrypted3 = encrypt_video_chunk(&chunk3, &key_hex, &iv3.encode_hex::<String>()).unwrap();

        let decrypted1 = decrypt_video_chunk_with_session("test_video", &encrypted1, None).unwrap();
        let decrypted2 = decrypt_video_chunk_with_session("test_video", &encrypted2, None).unwrap();
        let decrypted3 = decrypt_video_chunk_with_session("test_video", &encrypted3, None).unwrap();

        assert_eq!(decrypted1, chunk1);
        assert_eq!(decrypted2, chunk2);
        assert_eq!(decrypted3, chunk3);

        close_decryption_session("test_video");
    }

    #[test]
    fn test_stream_decryption() {
        let key: [u8; 32] = rand::random();
        let iv: [u8; 16] = rand::random();
        let key_hex = key.encode_hex::<String>();
        let iv_hex = iv.encode_hex::<String>();

        let original_data: Vec<u8> = (0..200_000).map(|i| (i % 256) as u8).collect();
        let mut temp_file = NamedTempFile::new().unwrap();
        temp_file.write_all(&original_data).unwrap();
        temp_file.flush().unwrap();
        let file_path = temp_file.path().to_str().unwrap().to_string();

        let encrypted_data = encrypt_video_chunk(&original_data, &key_hex, &iv_hex).unwrap();
        let mut enc_file = NamedTempFile::new().unwrap();
        enc_file.write_all(&encrypted_data).unwrap();
        enc_file.flush().unwrap();
        let enc_path = enc_file.path().to_str().unwrap().to_string();

        let file_size = start_stream_decryption("stream_test", &enc_path, &key_hex, &iv_hex).unwrap();
        assert!(file_size > 0);

        let mut all_decrypted = Vec::new();
        loop {
            let window = read_next_stream_window("stream_test").unwrap();
            match window {
                Some(w) => {
                    all_decrypted.extend_from_slice(&w.data);
                    if w.is_last {
                        break;
                    }
                }
                None => break,
            }
        }

        close_stream_decryption("stream_test");
        assert_eq!(all_decrypted, original_data);
    }

    fn compute_iv_for_chunk_test(base_iv: &[u8; 16], chunk_index: u64) -> [u8; 16] {
        let mut iv = base_iv.clone();
        let index_bytes = chunk_index.to_le_bytes();
        for i in 0..8 {
            iv[i] ^= index_bytes[i];
        }
        iv
    }
}
