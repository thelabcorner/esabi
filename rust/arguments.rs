use crate::{ERR_BAD_ARGUMENTS, Error, Long, OK, Value};
use core::{ffi::c_char, marker::PhantomData, mem::size_of, slice};

/// Minimum supported alignment of a foreign value pointer.
/// The record layout itself always retains its eight-byte C ABI alignment.
/// MSVC x86 stack storage can have only four-byte alignment.
pub const FOREIGN_VALUE_ALIGNMENT: usize = if cfg!(all(windows, target_arch = "x86")) {
    4
} else {
    crate::VALUE_ALIGNMENT
};

/// Check only the pointer's non-nullness and supported alignment.
/// This does not establish that memory is valid, readable, or writable.
#[inline]
pub fn is_value_pointer_compatible(pointer: *const Value) -> bool {
    !pointer.is_null()
        && pointer.addr() % FOREIGN_VALUE_ALIGNMENT == 0
        && pointer.addr().checked_add(size_of::<Value>()).is_some()
}

/// Borrowed host arguments. Reads copy one value at a time, without
/// dereferencing string or LiveObject pointers or allocating memory.
/// On Windows x86 this also accepts legacy four-byte-aligned stack slots.
#[derive(Clone, Copy)]
pub struct Args<'a> {
    pointer: *const Value,
    len: usize,
    _lifetime: PhantomData<&'a [Value]>,
}

impl<'a> Args<'a> {
    /// Wrap an ordinary Rust slice.
    #[inline]
    pub const fn new(values: &'a [Value]) -> Self {
        Self {
            pointer: values.as_ptr(),
            len: values.len(),
            _lifetime: PhantomData,
        }
    }

    /// Validate the representable count and basic pointer shape before borrowing.
    ///
    /// # Safety
    /// For positive, representable argc and a compatible pointer, argv must
    /// reference that many readable ABI records in one live allocation, with
    /// initialized tags and active members (reserved bytes may be uninitialized).
    /// The memory must remain immutable for 'a and not wrap the address space.
    /// Four-byte alignment is permitted only on Windows x86; other targets
    /// require the record's natural alignment. No generic FFI library can
    /// verify allocation, initialization, and lifetime conditions.
    #[inline]
    pub unsafe fn from_raw(argv: *const Value, argc: Long) -> Result<Self, Error> {
        let len = usize::try_from(argc).map_err(|_| ERR_BAD_ARGUMENTS)?;
        if len == 0 {
            return Ok(Self::new(&[]));
        }
        if !is_value_pointer_compatible(argv) || len > isize::MAX as usize / size_of::<Value>() {
            return Err(ERR_BAD_ARGUMENTS);
        }
        if argv.addr().checked_add(len * size_of::<Value>()).is_none() {
            return Err(ERR_BAD_ARGUMENTS);
        }
        Ok(Self {
            pointer: argv,
            len,
            _lifetime: PhantomData,
        })
    }

    /// Number of arguments.
    #[inline]
    pub const fn len(self) -> usize {
        self.len
    }

    /// Whether the list is empty.
    #[inline]
    pub const fn is_empty(self) -> bool {
        self.len == 0
    }

    /// Borrow the underlying slice only when naturally aligned.
    /// Four-byte-aligned legacy x86 records must use checked copying instead.
    #[inline]
    pub fn as_slice(self) -> Option<&'a [Value]> {
        if self.is_empty() {
            return Some(&[]);
        }
        if !self.pointer.is_aligned() {
            return None;
        }
        Some(unsafe { slice::from_raw_parts(self.pointer, self.len) })
    }

    /// Bounds-checked argument lookup, copying the selected record.
    #[inline]
    pub fn get(self, index: Long) -> Option<Value> {
        let index = usize::try_from(index).ok()?;
        if index >= self.len {
            return None;
        }
        let pointer = unsafe { self.pointer.add(index) };
        #[cfg(all(windows, target_arch = "x86"))]
        {
            Some(unsafe { pointer.read_unaligned() })
        }
        #[cfg(not(all(windows, target_arch = "x86")))]
        {
            Some(unsafe { pointer.read() })
        }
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

    /// Exact signed integer across the three numeric tags.
    #[inline]
    pub fn get_exact_i32(self, index: Long) -> Option<i32> {
        self.get(index)?.get_exact_i32()
    }

    /// Exact unsigned integer across the three numeric tags.
    #[inline]
    pub fn get_exact_u32(self, index: Long) -> Option<u32> {
        self.get(index)?.get_exact_u32()
    }

    /// Binary64 or exactly representable semantic integer.
    #[inline]
    pub fn get_number(self, index: Long) -> Option<f64> {
        self.get(index)?.get_number()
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
/// A compatible retval must be writable for one ABI record. It must not
/// overlap any still-live Rust reference or argument borrow. The caller
/// is responsible for any returned string/script pointer ownership.
#[inline]
pub unsafe fn write_result(retval: *mut Value, value: Value) -> Error {
    if !is_value_pointer_compatible(retval) {
        return ERR_BAD_ARGUMENTS;
    }
    #[cfg(all(windows, target_arch = "x86"))]
    unsafe {
        retval.write_unaligned(value)
    };
    #[cfg(not(all(windows, target_arch = "x86")))]
    unsafe {
        retval.write(value)
    };
    OK
}
