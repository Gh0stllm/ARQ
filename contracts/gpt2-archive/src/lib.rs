//! An immutable publisher and ordered, one-shot upload. The data is in the
//! finalized Call envelopes. Readers must hash all bytes before use.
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
    const OWNER: [u8; 32] = [1; 32];
    const HASH: [u8; 32] = [2; 32];
    const NEXT: [u8; 32] = [3; 32];
    const PART: usize = 55000;
    const SIZE: usize = 127716426;
    const COUNT: usize = SIZE.div_ceil(PART);
    let mut buf = [0u8; PART + 4];
    let Some(n) = args(&mut buf) else { return 1 };
    if value() != 0 {
        return 1;
    }
    let owner = load(&OWNER);
    if owner == [0; 32] {
        if n < 48 || n > 4096 || &buf[..12] != b"ARQ_GPT2_V1\0" || sender() == [0; 32] {
            return 1;
        }
        let digest: [u8; 32] = buf[12..44].try_into().unwrap();
        if digest == [0; 32] {
            return 1;
        }
        store(&HASH, &digest);
        store(&OWNER, &sender());
        result(&digest);
        return 0;
    }
    if n == 0 {
        result(&load(&NEXT));
        return 0;
    }
    if sender() != owner || n < 5 {
        return 1;
    }
    let mut state = load(&NEXT);
    let i = u32::from_le_bytes(state[..4].try_into().unwrap()) as usize;
    if i >= COUNT || buf[..4] != state[..4] || n != 4 + PART.min(SIZE - i * PART) {
        return 1;
    }
    state[..4].copy_from_slice(&((i + 1) as u32).to_le_bytes());
    store(&NEXT, &state);
    result(&state[..4]);
    0
}
