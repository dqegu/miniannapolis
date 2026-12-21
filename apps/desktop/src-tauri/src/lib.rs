// MiniAnnapolis desktop shell. Native features (Obsidian vault access, macOS
// calendar access, menu-bar quick capture) will be added here as Tauri commands.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running MiniAnnapolis");
}
