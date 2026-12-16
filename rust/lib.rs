//! Checked, allocation-free Adobe ExtendScript ExternalObject ABI.
//! Windows defaults to LONG32; other platforms must select an explicit profile.
//! See the repository's ABI.md and docs/RUST.md for the native host contract.
#![no_std]
#![deny(unsafe_op_in_unsafe_fn)]
#![warn(missing_docs)]

mod abi;
mod arguments;
mod exports;
mod signature;
mod value;

pub use abi::*;
pub use arguments::*;
pub use signature::*;
