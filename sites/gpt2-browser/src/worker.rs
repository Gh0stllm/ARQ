use std::cell::RefCell;
thread_local! {
    static BUFFER: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
    static NET: RefCell<Option<Net<'static>>> = const { RefCell::new(None) };
    static SCORES: RefCell<Vec<i32>> = RefCell::new(vec![0; VOCAB]);
}

#[no_mangle]
pub extern "C" fn allocate() -> *mut u8 {
    BUFFER.with_borrow_mut(|slot| slot.get_or_insert_with(|| vec![0; SIZE]).as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn verify() -> bool {
    let Some(data) = BUFFER.take() else {
        return false;
    };
    // A single immutable allocation lives for the lifetime of this worker.
    let Ok(model) = Net::parse(Vec::leak(data)) else {
        return false;
    };
    NET.set(Some(model));
    true
}

#[no_mangle]
pub extern "C" fn reset() {
    NET.with_borrow_mut(|slot| {
        if let Some(model) = slot {
            model.kv = Default::default();
        }
    });
}

#[no_mangle]
pub extern "C" fn advance(token: usize, score: bool) -> *const i32 {
    NET.with_borrow_mut(|slot| {
        let Some(net) = slot else {
            return std::ptr::null();
        };
        let pos = net.kv[0].len();
        if token >= VOCAB || pos >= 256 {
            return std::ptr::null();
        }
        let state = net.step(token, pos);
        SCORES.with_borrow_mut(|scores| {
            if score {
                for (target, v) in scores.iter_mut().zip(net.linear(&state, 0)) {
                    *target = v.clamp(i32::MIN as i64, i32::MAX as i64) as i32;
                }
            }
            scores.as_ptr()
        })
    })
}
