//! Export helpers pin the ABI and exact host symbol names. The caller is
//! responsible for symbol uniqueness and for preventing panics from escaping.

/// Define a direct ExternalObject method. The body must honor the host pointer
/// contract, must not unwind across the C boundary, and must manage ownership.
/// Invoke once per unique symbol in a cdylib.
#[macro_export]
macro_rules! direct_function {
    ($name:ident($argv:ident, $argc:ident, $retval:ident) $body:block) => {
        #[doc = "# Safety\nThe caller must uphold the ExternalObject ABI, pointer, lifetime, and ownership contract for this entry point."]
        #[allow(non_snake_case)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn $name(
            $argv: *mut $crate::Value,
            $argc: $crate::Long,
            $retval: *mut $crate::Value,
        ) -> $crate::Error $body
    };
}

/// Define the fixed ESInitialize entry point. Returned metadata must remain
/// valid under the host's initialization ownership contract.
#[macro_export]
macro_rules! initialize_function {
    ($argv:ident, $argc:ident, $body:block) => {
        #[doc = "# Safety\nThe caller must uphold the ExternalObject ABI, pointer, lifetime, and ownership contract for this entry point."]
        #[allow(non_snake_case)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn ESInitialize(
            $argv: *mut $crate::Value, $argc: $crate::Long,
        ) -> *mut ::core::ffi::c_char $body
    };
}

/// Define the fixed ESGetVersion entry point.
#[macro_export]
macro_rules! version_function {
    ($body:block) => {
        #[doc = "# Safety\nThe caller must uphold the ExternalObject ABI, pointer, lifetime, and ownership contract for this entry point."]
        #[allow(non_snake_case)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn ESGetVersion() -> $crate::Long $body
    };
}

/// Define the fixed ESFreeMem entry point. Match the producing allocator.
#[macro_export]
macro_rules! free_function {
    ($pointer:ident, $body:block) => {
        #[doc = "# Safety\nThe caller must uphold the ExternalObject ABI, pointer, lifetime, and ownership contract for this entry point."]
        #[allow(non_snake_case)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn ESFreeMem($pointer: *mut ::core::ffi::c_void) $body
    };
}

/// Define the fixed ESTerminate entry point.
#[macro_export]
macro_rules! terminate_function {
    ($body:block) => {
        #[doc = "# Safety\nThe caller must uphold the ExternalObject ABI, pointer, lifetime, and ownership contract for this entry point."]
        #[allow(non_snake_case)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn ESTerminate() $body
    };
}
