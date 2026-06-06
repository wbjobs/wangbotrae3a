#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod crypto;
mod drm;
mod keychain;

use crypto::{
    decrypt_video_chunk, create_decryption_session, decrypt_video_chunk_with_session,
    close_decryption_session, reset_decryption_session,
    start_stream_decryption, read_next_stream_window, seek_stream,
    close_stream_decryption, get_stream_progress,
};
use drm::{enable_drm_protection, disable_drm_protection};
use keychain::{store_key, get_key, delete_key};
use serde::Serialize;
use std::io::Write;

#[derive(Serialize)]
struct StreamWindowPayload {
    video_id: String,
    chunk_index: u64,
    data: Vec<u8>,
    bytes_read: u64,
    total_bytes: u64,
    is_last: bool,
}

#[tauri::command]
fn decrypt_chunk(encrypted_data: Vec<u8>, key_hex: String, iv_hex: String) -> Result<Vec<u8>, String> {
    decrypt_video_chunk(&encrypted_data, &key_hex, &iv_hex)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_decrypt_session(video_id: String, key_hex: String, base_iv_hex: String) -> Result<(), String> {
    create_decryption_session(&video_id, &key_hex, &base_iv_hex)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn decrypt_chunk_with_session(
    video_id: String,
    encrypted_data: Vec<u8>,
    chunk_index: Option<u64>,
) -> Result<Vec<u8>, String> {
    decrypt_video_chunk_with_session(&video_id, &encrypted_data, chunk_index)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn close_decrypt_session(video_id: String) -> Result<(), String> {
    close_decryption_session(&video_id);
    Ok(())
}

#[tauri::command]
fn reset_decrypt_session(video_id: String) -> Result<(), String> {
    reset_decryption_session(&video_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn start_stream(
    video_id: String,
    file_path: String,
    key_hex: String,
    base_iv_hex: String,
) -> Result<u64, String> {
    start_stream_decryption(&video_id, &file_path, &key_hex, &base_iv_hex)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn read_stream_window(video_id: String) -> Result<Option<StreamWindowPayload>, String> {
    let window = read_next_stream_window(&video_id)
        .map_err(|e| e.to_string())?;
    
    Ok(window.map(|w| StreamWindowPayload {
        video_id: w.video_id,
        chunk_index: w.chunk_index,
        data: w.data,
        bytes_read: w.bytes_read,
        total_bytes: w.total_bytes,
        is_last: w.is_last,
    }))
}

#[tauri::command]
fn seek_stream_position(video_id: String, byte_offset: u64) -> Result<(), String> {
    seek_stream(&video_id, byte_offset)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn close_stream(video_id: String) -> Result<(), String> {
    close_stream_decryption(&video_id);
    Ok(())
}

#[tauri::command]
fn stream_progress(video_id: String) -> Result<(u64, u64), String> {
    get_stream_progress(&video_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn stream_video_to_frontend(
    window: tauri::Window,
    video_id: String,
    file_path: String,
    key_hex: String,
    base_iv_hex: String,
) -> Result<u64, String> {
    let vid = video_id.clone();
    let file_size = start_stream_decryption(&vid, &file_path, &key_hex, &base_iv_hex)
        .map_err(|e| e.to_string())?;
    
    let win = window.clone();
    let vid_emit = vid.clone();
    
    std::thread::spawn(move || {
        loop {
            let window_result = read_next_stream_window(&vid_emit);
            match window_result {
                Ok(Some(w)) => {
                    let payload = StreamWindowPayload {
                        video_id: w.video_id.clone(),
                        chunk_index: w.chunk_index,
                        data: w.data,
                        bytes_read: w.bytes_read,
                        total_bytes: w.total_bytes,
                        is_last: w.is_last,
                    };
                    
                    let is_last = w.is_last;
                    let _ = win.emit("stream-chunk", &payload);
                    
                    if is_last {
                        let _ = win.emit("stream-end", &vid_emit);
                        break;
                    }
                }
                Ok(None) => {
                    let _ = win.emit("stream-end", &vid_emit);
                    break;
                }
                Err(e) => {
                    let _ = win.emit("stream-error", serde_json::json!({
                        "videoId": vid_emit,
                        "error": e.to_string()
                    }));
                    break;
                }
            }
        }
        
        close_stream_decryption(&vid_emit);
    });
    
    Ok(file_size)
}

#[tauri::command]
fn store_encryption_key(video_id: String, key: String, iv: String) -> Result<(), String> {
    store_key(&video_id, &key, &iv).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_encryption_key(video_id: String) -> Result<Option<(String, String)>, String> {
    get_key(&video_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_encryption_key(video_id: String) -> Result<(), String> {
    delete_key(&video_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_temp_file(file_name: String, data: Vec<u8>) -> Result<String, String> {
    let temp_dir = std::env::temp_dir().join("drm-player-temp");
    std::fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
    
    let file_path = temp_dir.join(file_name);
    let mut file = std::fs::File::create(&file_path).map_err(|e| e.to_string())?;
    file.write_all(&data).map_err(|e| e.to_string())?;
    
    Ok(file_path.to_string_lossy().to_string())
}

#[tauri::command]
fn enable_screen_protection(window: tauri::Window) -> Result<(), String> {
    enable_drm_protection(&window).map_err(|e| e.to_string())
}

#[tauri::command]
fn disable_screen_protection(window: tauri::Window) -> Result<(), String> {
    disable_drm_protection(&window).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            decrypt_chunk,
            create_decrypt_session,
            decrypt_chunk_with_session,
            close_decrypt_session,
            reset_decrypt_session,
            start_stream,
            read_stream_window,
            seek_stream_position,
            close_stream,
            stream_progress,
            stream_video_to_frontend,
            write_temp_file,
            store_encryption_key,
            get_encryption_key,
            delete_encryption_key,
            enable_screen_protection,
            disable_screen_protection,
        ])
        .setup(|app| {
            let main_window = app.get_window("main").unwrap();
            let _ = enable_drm_protection(&main_window);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
