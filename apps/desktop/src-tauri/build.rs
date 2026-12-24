fn main() {
    // Tauri embeds the raw PNG samples as RGBA8. A 16-bit icon crashes macOS at startup.
    let header = include_bytes!("icons/icon.png");
    assert_eq!(
        &header[24..26],
        &[8, 6],
        "icons/icon.png must be an 8-bit RGBA PNG"
    );
    tauri_build::build()
}
