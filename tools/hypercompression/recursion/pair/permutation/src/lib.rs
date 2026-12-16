#![no_std]
// Private replacement exclusively for SHA-3 in the RISC Zero 3.2 guest.
#[cfg(not(target_os = "zkvm"))]
compile_error!("guest-only permutation adapter");
extern "Rust" {
    fn risc0_keccak_update(state: &mut [u64; 25]);
}
pub fn p1600(state: &mut [u64; 25], rounds: usize) {
    assert_eq!(rounds, 24);
    // SAFETY: matching exported RISC Zero Rust ABI, KeccakState = [u64;25].
    unsafe { risc0_keccak_update(state) }
}
pub fn f1600(state: &mut [u64; 25]) {
    p1600(state, 24)
}
