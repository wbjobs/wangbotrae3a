use keyring::Entry;
use std::error::Error;
use serde_json;

const KEYCHAIN_SERVICE: &str = "DRM-Video-Player";
const KEYCHAIN_USER_PREFIX: &str = "video-key-";

#[derive(serde::Serialize, serde::Deserialize)]
struct KeyData {
    key: String,
    iv: String,
    timestamp: u64,
}

pub fn store_key(video_id: &str, key: &str, iv: &str) -> Result<(), Box<dyn Error>> {
    let key_data = KeyData {
        key: key.to_string(),
        iv: iv.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_secs(),
    };

    let json_data = serde_json::to_string(&key_data)?;
    let username = format!("{}{}", KEYCHAIN_USER_PREFIX, video_id);

    let entry = Entry::new(KEYCHAIN_SERVICE, &username)?;
    entry.set_password(&json_data)?;

    Ok(())
}

pub fn get_key(video_id: &str) -> Result<Option<(String, String)>, Box<dyn Error>> {
    let username = format!("{}{}", KEYCHAIN_USER_PREFIX, video_id);
    let entry = Entry::new(KEYCHAIN_SERVICE, &username)?;

    match entry.get_password() {
        Ok(password) => {
            let key_data: KeyData = serde_json::from_str(&password)?;
            Ok(Some((key_data.key, key_data.iv)))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn delete_key(video_id: &str) -> Result<(), Box<dyn Error>> {
    let username = format!("{}{}", KEYCHAIN_USER_PREFIX, video_id);
    let entry = Entry::new(KEYCHAIN_SERVICE, &username)?;

    match entry.delete_password() {
        Ok(_) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub fn clear_all_keys() -> Result<(), Box<dyn Error>> {
    Ok(())
}
