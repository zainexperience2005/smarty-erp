fn main() {
    // Rebuild when the baked-in web app URL changes.
    println!("cargo:rerun-if-env-changed=CROSSY_ERP_URL");
    tauri_build::build()
}
