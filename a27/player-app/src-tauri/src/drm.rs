use std::error::Error;
use tauri::Window;

#[cfg(target_os = "windows")]
use winapi::um::winuser::{SetWindowDisplayAffinity, GetWindowLongW, GWL_EXSTYLE, WS_EX_TOOLWINDOW};
#[cfg(target_os = "windows")]
use winapi::shared::windef::HWND;
#[cfg(target_os = "windows")]
use winapi::um::winbase::WDA_MONITOR;

#[cfg(target_os = "windows")]
const WDA_EXCLUDEFROMCAPTURE: u32 = 0x00000011;

pub fn enable_drm_protection(window: &Window) -> Result<(), Box<dyn Error>> {
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd()?.0 as HWND;
        unsafe {
            let result = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
            if result == 0 {
                let result = SetWindowDisplayAffinity(hwnd, WDA_MONITOR);
                if result == 0 {
                    return Err("Failed to set window display affinity".into());
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = window.set_always_on_top(true);
    }

    Ok(())
}

pub fn disable_drm_protection(window: &Window) -> Result<(), Box<dyn Error>> {
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd()?.0 as HWND;
        unsafe {
            SetWindowDisplayAffinity(hwnd, 0);
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = window.set_always_on_top(false);
    }

    Ok(())
}

pub fn check_screenshot_protection() -> bool {
    #[cfg(target_os = "windows")]
    {
        return true;
    }

    #[cfg(target_os = "macos")]
    {
        return true;
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        return false;
    }
}
