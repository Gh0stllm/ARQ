use arq_crypto::Keys;
use arq_p2p::{accept, connect};
use arq_types::Scheme;
use std::{
    io::{Read, Write},
    os::unix::net::UnixStream,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

fn pair() -> (UnixStream, UnixStream) {
    let (a, b) = UnixStream::pair().unwrap();
    for s in [&a, &b] {
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        s.set_write_timeout(Some(Duration::from_secs(10))).unwrap();
    }
    (a, b)
}
struct Damage {
    inner: UnixStream,
    armed: Arc<AtomicBool>,
}
impl Read for Damage {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        self.inner.read(b)
    }
}
impl Write for Damage {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        if b.len() > 16 && self.armed.swap(false, Ordering::SeqCst) {
            let mut altered = b.to_vec();
            let end = altered.len() - 1;
            altered[end] ^= 1;
            self.inner.write(&altered)
        } else {
            self.inner.write(b)
        }
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }
}
#[test]
fn pinned_peers_confirm_both_keys_and_reject_damaged_records() {
    let a = Keys::generate(Scheme::Ml).unwrap();
    let b = Keys::generate(Scheme::Ml).unwrap();
    let ap = a.policy();
    let bp = b.policy();
    let (io, remote) = pair();
    let armed = Arc::new(AtomicBool::new(false));
    let io = Damage {
        inner: io,
        armed: armed.clone(),
    };
    std::thread::scope(|scope| {
        let task = scope.spawn(move || {
            let mut peer = accept(remote, [1; 32], &b, &ap).unwrap();
            assert_eq!(peer.receive().unwrap(), b"one");
            peer.send(b"two").unwrap();
            assert!(peer.receive().is_err());
            assert!(peer.send(b"closed").is_err());
        });
        let mut peer = connect(io, [1; 32], &a, &bp).unwrap();
        peer.send(b"one").unwrap();
        assert_eq!(peer.receive().unwrap(), b"two");
        armed.store(true, Ordering::SeqCst);
        peer.send(b"damaged record").unwrap();
        task.join().unwrap();
    });
}
#[test]
fn different_chains_or_wrong_pinned_responder_fail() {
    for wrong_chain in [true, false] {
        let a = Keys::generate(Scheme::Ml).unwrap();
        let b = Keys::generate(Scheme::Ml).unwrap();
        let ap = a.policy();
        let bp = if wrong_chain {
            b.policy()
        } else {
            Keys::generate(Scheme::Ml).unwrap().policy()
        };
        let (io, remote) = pair();
        std::thread::scope(|scope| {
            let task = scope.spawn(move || assert!(accept(remote, [2; 32], &b, &ap).is_err()));
            assert!(connect(io, if wrong_chain { [1; 32] } else { [2; 32] }, &a, &bp).is_err());
            task.join().unwrap();
        });
    }
}
