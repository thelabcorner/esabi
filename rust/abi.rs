//! Binary declarations. Numeric tags are deliberately not Rust enums.
use core::ffi::{c_char, c_void};
use core::mem::{MaybeUninit, align_of, offset_of, size_of};

#[cfg(all(feature = "long32", feature = "long64"))]
compile_error!("esabi: long32 and long64 are mutually exclusive");
#[cfg(all(not(windows), not(any(feature = "long32", feature = "long64"))))]
compile_error!("esabi: select long32 or long64 explicitly on non-Windows targets");
#[cfg(all(feature = "long64", not(target_pointer_width = "64")))]
compile_error!("esabi: LONG64 requires a 64-bit pointer ABI");
#[cfg(not(any(target_pointer_width = "32", target_pointer_width = "64")))]
compile_error!("esabi: unsupported pointer width");

/// ABI signed storage word, distinct from the 32-bit semantic integer.
#[cfg(feature = "long64")]
pub type Long = i64;
/// ABI signed storage word, distinct from the 32-bit semantic integer.
#[cfg(not(feature = "long64"))]
pub type Long = i32;
/// ABI unsigned storage word.
#[cfg(feature = "long64")]
pub type ULong = u64;
/// ABI unsigned storage word.
#[cfg(not(feature = "long64"))]
pub type ULong = u32;
/// Raw tag; unknown host values must remain representable.
pub type TypeTag = Long;
/// Raw host status.
pub type Error = Long;
/// Opaque host-owned LiveObject. Never dereference through ESABI.
#[repr(C)]
pub struct LiveObjectOpaque {
    _private: [u8; 0],
}
/// Opaque LiveObject handle.
pub type LiveObject = *mut LiveObjectOpaque;

/// Version of the shared binary ABI (not the Cargo package version).
pub const ABI_REVISION: u32 = 1;
/// ABI storage width in bits.
pub const ABI_LONG_BITS: usize = Long::BITS as usize;
/// Current profile name.
pub const ABI_PROFILE_NAME: &str = if ABI_LONG_BITS == 32 {
    "LONG32"
} else {
    "LONG64"
};
/// Numeric C profile identifier.
pub const ABI_PROFILE: u32 = if ABI_LONG_BITS == 32 { 1 } else { 2 };
/// Value size in bytes.
pub const VALUE_SIZE: usize = 8 + 2 * size_of::<Long>();
/// Value alignment in bytes.
pub const VALUE_ALIGNMENT: usize = 8;
/// Payload size in bytes.
pub const PAYLOAD_SIZE: usize = 8;
/// Tag offset in bytes.
pub const VALUE_TYPE_OFFSET: usize = 8;
/// Reserved word offset in bytes.
pub const VALUE_RESERVED_OFFSET: usize = 8 + size_of::<Long>();

/// Corresponding C ABI constant.
pub const TYPE_UNDEFINED: TypeTag = 0;
/// Corresponding C ABI constant.
pub const TYPE_BOOL: TypeTag = 2;
/// Corresponding C ABI constant.
pub const TYPE_DOUBLE: TypeTag = 3;
/// Corresponding C ABI constant.
pub const TYPE_STRING: TypeTag = 4;
/// Corresponding C ABI constant.
pub const TYPE_LIVE_OBJECT: TypeTag = 6;
/// Corresponding C ABI constant.
pub const TYPE_LIVE_OBJECT_RELEASE: TypeTag = 7;
/// Corresponding C ABI constant.
pub const TYPE_INTEGER: TypeTag = 123;
/// Corresponding C ABI constant.
pub const TYPE_UINTEGER: TypeTag = 124;
/// Corresponding C ABI constant.
pub const TYPE_SCRIPT: TypeTag = 125;
/// Corresponding C ABI constant.
pub const OK: Error = 0;
/// Corresponding C ABI constant.
pub const ERR_NO_ASSIGNMENT_TARGET: Error = 3;
/// Corresponding C ABI constant.
pub const ERR_UNTERMINATED_STRING: Error = 4;
/// Corresponding C ABI constant.
pub const ERR_BAD_DIGIT: Error = 6;
/// Corresponding C ABI constant.
pub const ERR_SYNTAX: Error = 8;
/// Corresponding C ABI constant.
pub const ERR_BAD_ARGUMENTS: Error = 20;
/// Corresponding C ABI constant.
pub const ERR_OUT_OF_MEMORY: Error = -28;
/// Corresponding C ABI constant.
pub const ERR_UNCAUGHT_EXCEPTION: Error = -29;
/// Corresponding C ABI constant.
pub const ERR_BAD_URI: Error = 31;
/// Corresponding C ABI constant.
pub const ERR_BAD_ACTION: Error = 32;
/// Corresponding C ABI constant.
pub const ERR_INTERNAL: Error = -33;
/// Corresponding C ABI constant.
pub const ERR_NOT_IMPLEMENTED: Error = -36;
/// Corresponding C ABI constant.
pub const ERR_RANGE: Error = 41;
/// Corresponding C ABI constant.
pub const ERR_EVAL: Error = 43;
/// Corresponding C ABI constant.
pub const ERR_CONVERSION: Error = 44;
/// Corresponding C ABI constant.
pub const ERR_INVALID_OBJECT: Error = 45;
/// Corresponding C ABI constant.
pub const ERR_TYPE_MISMATCH: Error = 47;
/// Corresponding C ABI constant.
pub const ERR_NO_FILE: Error = 48;
/// Corresponding C ABI constant.
pub const ERR_FILE_EXISTS: Error = 49;
/// Corresponding C ABI constant.
pub const ERR_NOT_OPEN: Error = 50;
/// Corresponding C ABI constant.
pub const ERR_EOF: Error = 51;
/// Corresponding C ABI constant.
pub const ERR_IO: Error = 52;
/// Corresponding C ABI constant.
pub const ERR_PERMISSION: Error = 53;
/// Corresponding C ABI constant.
pub const ERR_CANNOT_RESOLVE: Error = 57;
/// Corresponding C ABI constant.
pub const ERR_IO_TIMEOUT: Error = 58;
/// Corresponding C ABI constant.
pub const ERR_NO_RESPONSE: Error = 59;

/// Raw payload union. Reading a member is unsafe unless initialized as that member.
#[repr(C)]
#[derive(Clone, Copy)]
pub union Payload {
    /// Full storage (not necessarily initialized by an inbound host).
    pub raw_bits: u64,
    /// Boolean or signed integer word.
    pub signed_value: Long,
    /// Unsigned integer word.
    pub unsigned_value: ULong,
    /// IEEE binary64.
    pub double_value: f64,
    /// String or script pointer.
    pub string_value: *mut c_char,
    /// LiveObject pointer.
    pub object_value: LiveObject,
}

/// Raw host value with checked accessors. Private fields prevent safe Rust code
/// from constructing mismatched tags and uninitialized active union members.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Value {
    pub(crate) payload: Payload,
    pub(crate) tag: TypeTag,
    // Foreign callers may leave this opaque word uninitialized.
    pub(crate) reserved: MaybeUninit<Long>,
}

/// Direct method signature. The caller must uphold the method's FFI contract.
pub type DirectFunction = unsafe extern "C" fn(*mut Value, Long, *mut Value) -> Error;
/// Initialization entry point.
pub type InitializeFunction = unsafe extern "C" fn(*mut Value, Long) -> *mut c_char;
/// Version entry point.
pub type VersionFunction = unsafe extern "C" fn() -> Long;
/// Matching deallocator for host-returned memory.
pub type FreeFunction = unsafe extern "C" fn(*mut c_void);
/// Termination entry point.
pub type TerminateFunction = unsafe extern "C" fn();

/// Fixed host symbol, including terminating NUL.
pub const ENTRY_INITIALIZE: &core::ffi::CStr = c"ESInitialize";
/// Fixed host symbol, including terminating NUL.
pub const ENTRY_VERSION: &core::ffi::CStr = c"ESGetVersion";
/// Fixed host symbol, including terminating NUL.
pub const ENTRY_FREE: &core::ffi::CStr = c"ESFreeMem";
/// Fixed host symbol, including terminating NUL.
pub const ENTRY_TERMINATE: &core::ffi::CStr = c"ESTerminate";

const _: () = {
    assert!(size_of::<Long>() == size_of::<ULong>());
    assert!(size_of::<LiveObject>() == size_of::<*mut c_void>());
    assert!(size_of::<Payload>() == PAYLOAD_SIZE);
    assert!(align_of::<Payload>() == VALUE_ALIGNMENT);
    assert!(size_of::<Value>() == VALUE_SIZE);
    assert!(align_of::<Value>() == VALUE_ALIGNMENT);
    assert!(offset_of!(Value, payload) == 0);
    assert!(offset_of!(Value, tag) == VALUE_TYPE_OFFSET);
    assert!(offset_of!(Value, reserved) == VALUE_RESERVED_OFFSET);
};

/// True exactly for a zero status.
#[inline]
pub const fn error_is_ok(error: Error) -> bool {
    error == OK
}
/// True for negative host statuses.
#[inline]
pub const fn error_is_fatal(error: Error) -> bool {
    error < 0
}
/// Check a raw tag without coercing unknown values.
#[inline]
pub const fn type_is_known(tag: TypeTag) -> bool {
    matches!(
        tag,
        TYPE_UNDEFINED
            | TYPE_BOOL
            | TYPE_DOUBLE
            | TYPE_STRING
            | TYPE_LIVE_OBJECT
            | TYPE_LIVE_OBJECT_RELEASE
            | TYPE_INTEGER
            | TYPE_UINTEGER
            | TYPE_SCRIPT
    )
}
