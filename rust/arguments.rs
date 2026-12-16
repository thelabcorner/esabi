use crate::{ERR_BAD_ARGUMENTS, Error, Long, OK, Value};
use core::{ffi::c_char, mem::size_of, slice};

/// Borrowed host arguments. No allocation or implicit pointer dereference of
/// string or LiveObject payloads occurs.
#[derive(Clone, Copy)]
pub struct Args<'a>(&'a [Value]);

impl<'a> Args<'a> {
    /// Wrap an ordinary Rust slice.
    #[inline]
    pub const fn new(values: &'a [Value]) -> Self {
        Self(values)
    }

    /// Validate the representable count and basic pointer shape before borrowing.
    ///
    /// # Safety
    /// For positive, representable argc and a non-null aligned pointer, argv
    /// must reference that many valid Values in one live allocation, with
    /// initialized tags and active members (the reserved word may be uninitialized),
    /// and be readable and
    /// immutable for 'a. The allocation may not wrap the address space.
    /// No generic FFI library can verify these allocation/lifetime conditions.
    #[inline]
    pub unsafe fn from_raw(argv: *const Value, argc: Long) -> Result<Self, Error> {
        let len = usize::try_from(argc).map_err(|_| ERR_BAD_ARGUMENTS)?;
        if len == 0 {
            return Ok(Self(&[]));
        }
        if argv.is_null() || !argv.is_aligned() || len > isize::MAX as usize / size_of::<Value>() {
            return Err(ERR_BAD_ARGUMENTS);
        }
        Ok(Self(unsafe { slice::from_raw_parts(argv, len) }))
    }

    /// Number of arguments.
    #[inline]
    pub const fn len(self) -> usize {
        self.0.len()
    }
    /// Whether the list is empty.
    #[inline]
    pub const fn is_empty(self) -> bool {
        self.0.is_empty()
    }
    /// Underlying immutable slice.
    #[inline]
    pub const fn as_slice(self) -> &'a [Value] {
        self.0
    }
    /// Bounds-checked argument lookup.
    #[inline]
    pub fn get(self, index: Long) -> Option<&'a Value> {
        self.0.get(usize::try_from(index).ok()?)
    }
    /// Checked boolean argument.
    #[inline]
    pub fn get_bool(self, index: Long) -> Option<bool> {
        self.get(index)?.get_bool()
    }
    /// Checked signed integer argument.
    #[inline]
    pub fn get_i32(self, index: Long) -> Option<i32> {
        self.get(index)?.get_i32()
    }
    /// Checked unsigned integer argument.
    #[inline]
    pub fn get_u32(self, index: Long) -> Option<u32> {
        self.get(index)?.get_u32()
    }
    /// Checked binary64 argument.
    #[inline]
    pub fn get_double(self, index: Long) -> Option<f64> {
        self.get(index)?.get_double()
    }
    /// Checked string pointer argument; no dereferencing.
    #[inline]
    pub fn get_string(self, index: Long) -> Option<*const c_char> {
        self.get(index)?.get_string()
    }
    /// Checked script pointer argument; no dereferencing.
    #[inline]
    pub fn get_script(self, index: Long) -> Option<*const c_char> {
        self.get(index)?.get_script()
    }
    /// Checked opaque LiveObject handle.
    #[inline]
    pub fn get_live_object(self, index: Long) -> Option<crate::LiveObject> {
        self.get(index)?.get_live_object()
    }
}

/// Write an output without reading or requiring initialized output storage.
///
/// # Safety
/// A non-null aligned retval must be writable for one Value. It must not
/// overlap any still-live Rust reference, including an argument slice.
/// The caller is responsible for any returned string/script pointer ownership.
#[inline]
pub unsafe fn write_result(retval: *mut Value, value: Value) -> Error {
    if retval.is_null() || !retval.is_aligned() {
        return ERR_BAD_ARGUMENTS;
    }
    unsafe { retval.write(value) };
    OK
}
