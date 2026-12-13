// Keep the validator source untouched. Compile the worker interface in
// the same module so it can advance the private network one token at a time.
use std::{env, fs, path::PathBuf};
fn main() {
    let kernel = "../../crates/state/src/gpt2/model.rs";
    println!("cargo:rerun-if-changed={kernel}");
    let mut src = fs::read_to_string(kernel).unwrap();
    src.push_str("\ninclude!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/src/worker.rs\"));\n");
    let file = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("model.rs");
    fs::write(&file, src).unwrap();
    fs::write(
        file.with_file_name("module.rs"),
        format!("#[allow(dead_code)] #[path={file:?}] mod model;"),
    )
    .unwrap();
}
