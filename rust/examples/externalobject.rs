//! Real cdylib example and C interoperability fixture. Not part of the rlib.
#![deny(unsafe_op_in_unsafe_fn)]
use esabi::*;
use std::ffi::{CStr, CString};
use std::sync::atomic::{AtomicUsize, Ordering};

const SIGNATURE: &core::ffi::CStr = signature_table!(
    add_one => "d",
    ping => "",
    echo => "a",
    greeting => "",
    tagAny => "a",
    tagSigned => "d",
    tag_signed => "d",
    tagUnsigned => "u",
    tagDouble => "f",
    tagString => "s",
    tagBool => "b",
    addStrict => "d",
    copyString => "s",
    returnScript => "",
    allocationBalance => "",
);
// Illustrator retains the initialization metadata rather than calling
// ESFreeMem immediately. Use stable library-owned storage, not a heap return.
// ESFreeMem explicitly recognizes this one non-owned address.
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

static ALLOCATED: AtomicUsize = AtomicUsize::new(0);
static FREED: AtomicUsize = AtomicUsize::new(0);

fn owned_string(value: &CStr) -> *mut core::ffi::c_char {
    let p = CString::from(value).into_raw();
    ALLOCATED.fetch_add(1, Ordering::Relaxed);
    p
}

initialize_function!(_argv, _argc, { (&raw mut METADATA).cast() });
version_function!({ 1 });
free_function!(pointer, {
    // Initialization metadata has library lifetime. All method-returned
    // strings/scripts are owned CString allocations paired with this function.
    if !pointer.is_null() && pointer != (&raw mut METADATA).cast() {
        drop(unsafe { CString::from_raw(pointer.cast()) });
        FREED.fetch_add(1, Ordering::Relaxed);
    }
});
terminate_function!({});

direct_function!(add_one(argv, argc, retval) {
    let args = match unsafe { Args::from_raw(argv, argc) } {
        Ok(args) if args.len() == 1 => args,
        _ => return ERR_BAD_ARGUMENTS,
    };
    let Some(input) = args.get_exact_i32(0) else { return ERR_BAD_ARGUMENTS; };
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

// Round-trip scalars for native ABI tests. This method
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
    if argc != 0 || !is_value_pointer_compatible(retval) {
        return ERR_BAD_ARGUMENTS;
    }
    let mut value = Value::undefined();
    value.set_string(owned_string(c"hello from Rust"));
    unsafe { write_result(retval, value) }
});

// These diagnostics distinguish metadata-driven coercion from native record layout.
macro_rules! tag_probe {
    ($name:ident) => {
        direct_function!($name(argv, argc, retval) {
            let args = match unsafe { Args::from_raw(argv, argc) } {
                Ok(args) if args.len() == 1 => args,
                _ => return ERR_BAD_ARGUMENTS,
            };
            let mut value = Value::undefined();
            let tag = args.get(0).unwrap().tag();
            #[cfg(feature = "long64")]
            let Ok(tag) = i32::try_from(tag) else { return ERR_RANGE; };
            value.set_i32(tag);
            unsafe { write_result(retval, value) }
        });
    };
}
tag_probe!(tagAny);
tag_probe!(tagSigned);
tag_probe!(tag_signed);
tag_probe!(tagUnsigned);
tag_probe!(tagDouble);
tag_probe!(tagString);
tag_probe!(tagBool);

direct_function!(addStrict(argv, argc, retval) {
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

direct_function!(copyString(argv, argc, retval) {
    if !is_value_pointer_compatible(retval) { return ERR_BAD_ARGUMENTS; }
    let args = match unsafe { Args::from_raw(argv, argc) } {
        Ok(args) if args.len() == 1 => args,
        _ => return ERR_BAD_ARGUMENTS,
    };
    let Some(p) = args.get_string(0) else { return ERR_BAD_ARGUMENTS; };
    if p.is_null() { return ERR_BAD_ARGUMENTS; }
    // The host's documented string argument contract supplies a live NUL-terminated buffer.
    let source = unsafe { CStr::from_ptr(p) };
    let mut value = Value::undefined();
    value.set_string(owned_string(source));
    unsafe { write_result(retval, value) }
});

direct_function!(returnScript(_argv, argc, retval) {
    if argc != 0 || !is_value_pointer_compatible(retval) { return ERR_BAD_ARGUMENTS; }
    let mut value = Value::undefined();
    value.set_script(owned_string(c"6 * 7"));
    unsafe { write_result(retval, value) }
});

direct_function!(allocationBalance(_argv, argc, retval) {
    if argc != 0 { return ERR_BAD_ARGUMENTS; }
    let allocated = ALLOCATED.load(Ordering::Relaxed);
    let freed = FREED.load(Ordering::Relaxed);
    let Some(balance) = allocated.checked_sub(freed) else { return ERR_RANGE; };
    let Ok(balance) = u32::try_from(balance) else { return ERR_RANGE; };
    let mut value = Value::undefined();
    value.set_u32(balance);
    unsafe { write_result(retval, value) }
});

const _: DirectFunction = add_one;
const _: DirectFunction = ping;
const _: InitializeFunction = ESInitialize;
const _: VersionFunction = ESGetVersion;
const _: FreeFunction = ESFreeMem;
const _: TerminateFunction = ESTerminate;
