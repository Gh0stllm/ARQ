#![cfg_attr(target_arch = "wasm32", no_std)]
#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
#[cfg(target_arch = "wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn arq_main() -> i32 {
    use arq_sdk::guest::*;
    let mut arg = [0; 1];
    let Some(n) = args(&mut arg) else { return 1 };
    let mut slot = load(&[0; 32]);
    match &arg[..n] {
        [] | [0] => {}
        [1] => {
            let n = u64::from_le_bytes(slot[..8].try_into().unwrap());
            let Some(next) = n.checked_add(1) else {
                return 1;
            };
            slot[..8].copy_from_slice(&next.to_le_bytes());
            store(&[0; 32], &slot);
            log(&[], &slot[..8]);
        }
        _ => return 1,
    }
    result(&slot[..8]);
    0
}
