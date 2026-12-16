//! Real cdylib example and C interoperability fixture. Not part of the rlib.
#![deny(unsafe_op_in_unsafe_fn)]
use esabi::*;
use std::ffi::CString;

const SIGNATURE: &core::ffi::CStr = signature_table!(
    add_one => "d",
    ping => "",
    echo => "a",
    greeting => "",
);
const METADATA_LEN: usize = SIGNATURE.to_bytes_with_nul().len();
static mut METADATA: [u8; METADATA_LEN] = {
    let src = SIGNATURE.to_bytes_with_nul();
    let mut dst = [0; METADATA_LEN];
    let mut i = 0;
    while i < METADATA_LEN {
        dst[i] = src[i];
        i += 1;
    }
    dst
};

initialize_function!(_argv, _argc, { (&raw mut METADATA).cast() });
version_function!({ 1 });
free_function!(pointer, {
    // Only pointers created by CString::into_raw are passed to ESFreeMem.
    if !pointer.is_null() {
        drop(unsafe { CString::from_raw(pointer.cast()) });
    }
});
terminate_function!({});

direct_function!(add_one(argv, argc, retval) {
    let args = match unsafe { Args::from_raw(argv, argc) } {
        Ok(args) if args.len() == 1 => args,
        _ => return ERR_BAD_ARGUMENTS,
    };
    let Some(input) = args.get_i32(0) else { return ERR_BAD_ARGUMENTS; };
    let Some(sum) = input.checked_add(1) else { return ERR_RANGE; };
    let mut value = Value::undefined();
    value.set_i32(sum);
    unsafe { write_result(retval, value) }
});

direct_function!(ping(_argv, argc, retval) {
    if argc != 0 { return ERR_BAD_ARGUMENTS; }
    let mut value = Value::undefined();
    value.set_i32(42);
    unsafe { write_result(retval, value) }
});

// Round-trip scalars and opaque pointers for native ABI tests. This method
// deliberately does not echo borrowed string/script pointers to the host.
direct_function!(echo(argv, argc, retval) {
    let args = match unsafe { Args::from_raw(argv, argc) } {
        Ok(args) if args.len() == 1 => args,
        _ => return ERR_BAD_ARGUMENTS,
    };
    let input = args.get(0).unwrap();
    let mut value = Value::undefined();
    match input.tag() {
        TYPE_UNDEFINED => {},
        TYPE_BOOL => value.set_bool(input.get_bool().unwrap()),
        TYPE_INTEGER => match input.get_i32() {
            Some(n) => value.set_i32(n),
            None => return ERR_RANGE,
        },
        TYPE_UINTEGER => match input.get_u32() {
            Some(n) => value.set_u32(n),
            None => return ERR_RANGE,
        },
        TYPE_DOUBLE => value.set_double(input.get_double().unwrap()),
        _ => return ERR_BAD_ARGUMENTS,
    }
    unsafe { write_result(retval, value) }
});

direct_function!(greeting(_argv, argc, retval) {
    if argc != 0 || retval.is_null() || !retval.is_aligned() {
        return ERR_BAD_ARGUMENTS;
    }
    let mut value = Value::undefined();
    value.set_string(CString::from(c"hello from Rust").into_raw());
    unsafe { write_result(retval, value) }
});

const _: DirectFunction = add_one;
const _: DirectFunction = ping;
const _: InitializeFunction = ESInitialize;
const _: VersionFunction = ESGetVersion;
const _: FreeFunction = ESFreeMem;
const _: TerminateFunction = ESTerminate;
