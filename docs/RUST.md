# Native Rust ESABI

ESABI includes a dependency-free, `#![no_std]` Rust crate for writing
Adobe ExtendScript ExternalObject dynamic libraries without a C/C++ shim.
The C headers remain unchanged. Both language surfaces target ABI revision 1.

## Add the crate

Minimum Rust version: 1.85 (edition 2024). Until the crate is published,
use a pinned Git revision or a local path dependency:

```toml
[dependencies]
esabi = { path = "../esabi" }

[lib]
crate-type = ["cdylib"]
```

Windows automatically selects LONG32. For other platforms select one explicit
Cargo feature (`long32` or `long64`). Features are mutually exclusive;
Cargo feature unification must not request both. LONG64 on a 32-bit target,
unsupported pointer widths, and mismatched natural alignment fail compilation.

| Profile | Word | Value size | Alignment | Tag offset | Reserved offset |
| --- | --- | --- | --- | --- | --- |
| LONG32 | 32 | 16 | 8 | 8 | 12 |
| LONG64 | 64 | 24 | 8 | 8 | 16 |

Both profiles have an 8-byte payload. LONG64 is structural, not a claim
of live Adobe LP64 host support.

## Author a native method

```rust
use esabi::*;

direct_function!(add_one(argv, argc, retval) {
    let args = match unsafe { Args::from_raw(argv, argc) } {
        Ok(args) if args.len() == 1 => args,
        _ => return ERR_BAD_ARGUMENTS,
    };
    let Some(n) = args.get_exact_i32(0) else { return ERR_BAD_ARGUMENTS; };
    let Some(n) = n.checked_add(1) else { return ERR_RANGE; };
    let mut result = Value::undefined();
    result.set_i32(n);
    unsafe { write_result(retval, result) }
});
```

For a complete loadable library, including ESInitialize, ESGetVersion,
ESFreeMem, ESTerminate, checked exports and matching Rust string deallocation,
see [the cdylib example](../rust/examples/externalobject.rs).

```rust
let metadata = esabi::signature_table!(add_one => "d", ping => "");
assert_eq!(metadata.to_bytes(), b"add_one_d,ping_");
```

The macro emits static immutable CStr metadata. Do not cast it to a mutable
host buffer if the host can write to it. The example stores initialization metadata in a stable library-owned writable
buffer. Its ESFreeMem recognizes that buffer and does not free it; method
returns are separately allocated CString values and are freed with the matching
allocator. Illustrator 31.0.1 retained the initialization pointer during the
session, so it must not be confused with a method-returned allocation. Never
free a borrowed input or static buffer as if it were a Rust-owned CString. CString::from_raw must only receive
an original CString::into_raw pointer whose length has not changed.

## API and safety boundary

- `Long`, `ULong`, `TypeTag`, `Error`, `LiveObject`, `Payload`, and `Value`
  encode the same representation as the C declarations; raw tags and statuses
  are integers so unknown values remain representable.
- `Value` setters reset the payload and reserved field, preserve binary64
  bits, and distinguish string/script and both LiveObject tags. Checked
  getters return Option, reject mismatches and LONG64 integer overflow,
  and never dereference raw pointers. A tagged null pointer is Some(null).
  Strict integer getters do not coerce. Opt-in `get_exact_i32`, `get_exact_u32`
  and `get_number` accept numeric tags without silent truncation, overflow or
  nonnumeric conversion. This handles hosts that pass JavaScript numbers as
  DOUBLE despite integer signature metadata. On Illustrator 31.0.1, `tagSigned_d`
  received INTEGER (123), while `tag_signed_d` received DOUBLE (3). Use
  `coercion_signature_table!` for underscore-free names if host coercion is
  required, or use the exact numeric helpers for underscore-containing exports.
- `Args::from_raw` rejects negative counts, null nonempty arrays, misalignment,
  and lengths exceeding Rust's slice size bound. It cannot prove that foreign
  memory is readable, its tag and active payload initialized, in one live allocation or free of concurrent
  writes. The caller must establish those facts. Zero arguments may use null.
  Reserved storage is represented by MaybeUninit so inbound hosts need not initialize it.
  Windows x86 permits four-byte-aligned legacy C stack storage without forming
  misaligned Rust references; all other targets require eight-byte alignment.
  `Args::get` returns a copied value, and `Args::as_slice` returns `None` for
  those legacy x86 slots. `write_result` likewise uses an unaligned store on x86.
  The nominal C record layout and eight-byte alignment are unchanged.
- `write_result` writes without reading uninitialized output storage. Its
  caller must establish writability and absence of overlapping live Rust
  references. Finish borrowing arguments before writing an aliased output.
- `Value::from_raw_parts` is unsafe because the known tag's active member must
  be initialized and valid. Reading the raw union's inactive bytes can be
  undefined behavior (including uninitialized bytes or pointer provenance).
- The entry macros pin extern "C" and exact names. Export names must be unique.
  Do not let panics or foreign exceptions cross the ABI. In std consumers,
  catch panics inside the boundary only if the application can recover safely;
  in no_std or panic=abort builds, avoid panics in exported functions entirely.
- No allocator, host loader, C compiler, build script, or runtime dependency
  is required by the library itself. The example uses std, not the library.
- This covers direct-access ExternalObject ABI only, not Adobe's larger indirect
  client/object API.

## Validation

On Windows:

```powershell
cargo test
cargo test --features long64
cargo build --release --example rust_externalobject
```

On Unix-like systems (structural testing):

```sh
cargo test --features long32
cargo test --features long64
cargo build --release --example rust_externalobject --features long64
cc -std=c11 -DESABI_ABI_PROFILE=2 -Iinclude tests/rust_ffi_smoke.c -ldl -o rust-ffi-smoke
./rust-ffi-smoke ./target/release/examples/librust_externalobject.so
```

On macOS omit -ldl and use the .dylib extension.

The integration tests check C header constants, layouts, scalar transitions,
opaque pointers, unknown tags, bounds, output initialization and semantic
overflow. The independent C smoke program loads the actual Rust shared library,
resolves every required export by its exact name, invokes the native function
pointers and tests allocator pairing. See the Rust CI workflow for the planned
platform/profile matrix. These tests do not replace a live Illustrator test.

For an Adobe host probe, build or obtain the Windows LONG32 cdylib from the
CI artifact, set `ESABI_RUST_DLL` to its absolute path, and execute
[`tests/rust_host_smoke.jsx`](../tests/rust_host_smoke.jsx) in ExtendScript.
It tests direct calls and repeated host-managed returned strings without
modifying an Illustrator document. For three independent load/terminate cycles
against the running Windows Illustrator instance:

```powershell
powershell -ExecutionPolicy Bypass -File tests/run-rust-host.ps1 -Dll path/to/rust_externalobject.dll
```

The runner copies the same verified DLL bytes to unique paths because a
terminated ExternalObject may be cached by path in Illustrator. The JSON
result records the input hash, cycle count, host result and elapsed time.
