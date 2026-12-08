//! Experimental transport for pinned ARQ peers.

//! Callers supply a bounded stream with handshake deadlines and admission limits.
mod handshake;
mod session;
pub use handshake::{accept, connect};
pub use session::Session;
