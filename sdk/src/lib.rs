#![no_std]
//! ARQ v1 contract imports. High-level wrappers below borrow guest memory
//! for the duration of each synchronous host call.
#[cfg(target_arch = "wasm32")]
pub mod guest {
    #[link(wasm_import_module = "arq_v1")]
    unsafe extern "C" {
        fn read_args(dst: *mut u8, capacity: u32) -> i32;
        fn write_result(src: *const u8, len: u32) -> i32;
        fn storage_load(key: *const u8, value: *mut u8) -> i32;
        fn storage_store(key: *const u8, value: *const u8) -> i32;
        fn emit_log(topics: *const u8, count: u32, data: *const u8, len: u32) -> i32;
        fn pq_verify(
            alg: u32,
            pk: *const u8,
            kl: u32,
            msg: *const u8,
            ml: u32,
            sig: *const u8,
            sl: u32,
        ) -> i32;
        fn msg_sender(out: *mut u8);
        fn msg_value(out: *mut u8);
        fn call_contract(
            addr: *const u8,
            value: *const u8,
            args: *const u8,
            len: u32,
            gas: u64,
        ) -> i32;
        fn read_return_data(dst: *mut u8, cap: u32) -> i32;
        fn return_data_size() -> i32;
    }
    pub fn args(dst: &mut [u8]) -> Option<usize> {
        unsafe { usize::try_from(read_args(dst.as_mut_ptr(), dst.len() as u32)).ok() }
    }
    pub fn result(b: &[u8]) {
        unsafe {
            write_result(b.as_ptr(), b.len() as u32);
        }
    }
    pub fn load(k: &[u8; 32]) -> [u8; 32] {
        let mut v = [0; 32];
        unsafe {
            storage_load(k.as_ptr(), v.as_mut_ptr());
        }
        v
    }
    pub fn store(k: &[u8; 32], v: &[u8; 32]) {
        unsafe {
            storage_store(k.as_ptr(), v.as_ptr());
        }
    }
    pub fn log(topics: &[[u8; 32]], data: &[u8]) {
        unsafe {
            emit_log(
                topics.as_ptr().cast(),
                topics.len() as u32,
                data.as_ptr(),
                data.len() as u32,
            );
        }
    }
    pub fn verify(alg: u32, pk: &[u8], msg: &[u8], sig: &[u8]) -> bool {
        unsafe {
            pq_verify(
                alg,
                pk.as_ptr(),
                pk.len() as u32,
                msg.as_ptr(),
                msg.len() as u32,
                sig.as_ptr(),
                sig.len() as u32,
            ) == 1
        }
    }
    pub fn sender() -> [u8; 32] {
        let mut v = [0; 32];
        unsafe { msg_sender(v.as_mut_ptr()) };
        v
    }
    pub fn value() -> u128 {
        let mut v = [0; 16];
        unsafe { msg_value(v.as_mut_ptr()) };
        u128::from_le_bytes(v)
    }
    pub fn call(address: &[u8; 32], value: u128, args: &[u8], gas: u64) -> bool {
        unsafe {
            call_contract(
                address.as_ptr(),
                value.to_le_bytes().as_ptr(),
                args.as_ptr(),
                args.len() as u32,
                gas,
            ) == 0
        }
    }
    pub fn return_len() -> usize {
        unsafe { return_data_size() as usize }
    }
    pub fn read_return(dst: &mut [u8]) -> Option<usize> {
        unsafe { usize::try_from(read_return_data(dst.as_mut_ptr(), dst.len() as u32)).ok() }
    }
}
