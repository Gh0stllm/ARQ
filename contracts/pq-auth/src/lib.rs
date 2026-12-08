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
    // Arguments: algorithm byte, fixed-width public key, fixed-width signature, message.
    let mut b = [0; 32768];
    let Some(n) = args(&mut b) else { return 1 };
    if n == 0 {
        return 0;
    }
    let (k, s) = match b[0] {
        1 => (1952, 3309),
        2 => (48, 16224),
        _ => return 1,
    };
    if n < 1 + k + s {
        return 1;
    }
    let ok = verify(
        b[0] as u32,
        &b[1..1 + k],
        &b[1 + k + s..n],
        &b[1 + k..1 + k + s],
    );
    result(&[u8::from(ok)]);
    0
}
