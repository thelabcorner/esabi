use core::ffi::CStr;

/// Any argument signature character.
pub const SIG_ANY: &str = "a";
/// Boolean signature character.
pub const SIG_BOOL: &str = "b";
/// Signed integer signature character.
pub const SIG_I32: &str = "d";
/// Unsigned integer signature character.
pub const SIG_U32: &str = "u";
/// Binary64 signature character.
pub const SIG_DOUBLE: &str = "f";
/// String signature character.
pub const SIG_STRING: &str = "s";
/// Metadata entry separator.
pub const SIGNATURE_SEPARATOR: &str = ",";

/// Validate one signature entry at compile time (also usable at runtime).
#[doc(hidden)]
pub const fn validate_signature(name: &str, args: &str) {
    let name = name.as_bytes();
    assert!(!name.is_empty(), "empty method name");
    assert!(
        name[0].is_ascii_alphabetic() || name[0] == b'_',
        "invalid method name"
    );
    let mut i = 0;
    while i < name.len() {
        assert!(
            name[i].is_ascii_alphanumeric() || name[i] == b'_',
            "invalid method name"
        );
        i += 1;
    }
    let args = args.as_bytes();
    i = 0;
    while i < args.len() {
        assert!(
            matches!(args[i], b'a' | b'b' | b'd' | b'u' | b'f' | b's'),
            "invalid signature character"
        );
        i += 1;
    }
}

/// Reject duplicate names: the host does not support overloaded native signatures.
#[doc(hidden)]
pub const fn validate_unique_names(names: &[&str]) {
    let mut i = 0;
    while i < names.len() {
        let mut j = 0;
        while j < i {
            let a = names[i].as_bytes();
            let b = names[j].as_bytes();
            if a.len() == b.len() {
                let mut k = 0;
                while k < a.len() && a[k] == b[k] {
                    k += 1;
                }
                assert!(k != a.len(), "duplicate ExternalObject method name");
            }
            j += 1;
        }
        i += 1;
    }
}

/// Validate a NUL-terminated metadata string produced by the macro.
#[doc(hidden)]
pub const fn signature_cstr(bytes: &'static [u8]) -> &'static CStr {
    match CStr::from_bytes_with_nul(bytes) {
        Ok(s) => s,
        Err(_) => panic!("invalid signature metadata"),
    }
}

/// Build a compile-time, NUL-terminated signature table with no trailing comma.
///
/// ```
/// let s = esabi::signature_table!(add_one => "d", ping => "");
/// assert_eq!(s.to_bytes(), b"add_one_d,ping_");
/// ```
/// Invalid signature characters are rejected at compile time.
///
/// ```compile_fail
/// let _ = esabi::signature_table!(invalid => "x");
/// ```
///
/// Duplicate method names are rejected rather than relying on undefined host behavior.
///
/// ```compile_fail
/// let _ = esabi::signature_table!(dup => "d", dup => "f");
/// ```
///
/// The returned CStr is immutable; use a separately owned writable buffer if
/// the host requires a mutable initialization pointer.
#[macro_export]
macro_rules! signature_table {
    ($first:ident => $args:literal $(, $name:ident => $rest:literal)* $(,)?) => {{
        const _: () = {
            $crate::validate_unique_names(&[stringify!($first), $(stringify!($name),)*]);
            $crate::validate_signature(stringify!($first), $args);
            $($crate::validate_signature(stringify!($name), $rest);)*
        };
        const TABLE: &::core::ffi::CStr = $crate::signature_cstr(
            concat!(stringify!($first), "_", $args, $(",", stringify!($name), "_", $rest,)* "\0").as_bytes()
        );
        TABLE
    }};
}
