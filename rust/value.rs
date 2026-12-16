use crate::*;
use core::ffi::c_char;
use core::mem::MaybeUninit;

impl Value {
    /// Empty, deterministically cleared value.
    #[inline]
    pub const fn undefined() -> Self {
        Self {
            payload: Payload { raw_bits: 0 },
            tag: TYPE_UNDEFINED,
            reserved: MaybeUninit::new(0),
        }
    }

    /// Construct a value from a raw host representation.
    ///
    /// # Safety
    /// The member selected by a known tag must be initialized and valid for
    /// that Rust field type. Unknown and undefined tags do not read payloads.
    /// Pointer members may be null or dangling; this API never dereferences them.
    #[inline]
    pub const unsafe fn from_raw_parts(payload: Payload, tag: TypeTag, reserved: Long) -> Self {
        Self {
            payload,
            tag,
            reserved: MaybeUninit::new(reserved),
        }
    }

    /// Raw tag, including unknown host values.
    #[inline]
    pub const fn tag(&self) -> TypeTag {
        self.tag
    }
    /// Raw host reserved word. Rust-created values initialize it to zero;
    /// a foreign caller may leave it uninitialized. Do not assume initialization
    /// without evidence from the producer.
    #[inline]
    pub const fn reserved(&self) -> MaybeUninit<Long> {
        self.reserved
    }
    /// Test the exact tag.
    #[inline]
    pub const fn is(&self, tag: TypeTag) -> bool {
        self.tag == tag
    }
    /// Copy the raw union without interpreting its bytes.
    #[inline]
    pub const fn payload(&self) -> Payload {
        self.payload
    }
    /// Reset all payload and reserved bytes.
    #[inline]
    pub fn reset(&mut self) {
        *self = Self::undefined();
    }

    /// Reset to undefined.
    #[inline]
    pub fn set_undefined(&mut self) {
        self.reset();
    }

    /// Set a canonical boolean.
    #[inline]
    pub fn set_bool(&mut self, value: bool) {
        self.reset();
        self.payload.signed_value = Long::from(value);
        self.tag = TYPE_BOOL;
    }

    /// Set a semantic signed 32-bit integer.
    #[inline]
    pub fn set_i32(&mut self, value: i32) {
        self.reset();
        #[cfg(feature = "long64")]
        let value = Long::from(value);
        self.payload.signed_value = value;
        self.tag = TYPE_INTEGER;
    }

    /// Set a semantic unsigned 32-bit integer.
    #[inline]
    pub fn set_u32(&mut self, value: u32) {
        self.reset();
        #[cfg(feature = "long64")]
        let value = ULong::from(value);
        self.payload.unsigned_value = value;
        self.tag = TYPE_UINTEGER;
    }

    /// Set a binary64 value, preserving NaN and signed-zero bits.
    #[inline]
    pub fn set_double(&mut self, value: f64) {
        self.reset();
        self.payload.double_value = value;
        self.tag = TYPE_DOUBLE;
    }

    /// Encode a raw string pointer without allocating, borrowing or transferring ownership.
    #[inline]
    pub fn set_string(&mut self, value: *mut c_char) {
        self.reset();
        self.payload.string_value = value;
        self.tag = TYPE_STRING;
    }

    /// Encode a raw script pointer without allocating or transferring ownership.
    #[inline]
    pub fn set_script(&mut self, value: *mut c_char) {
        self.reset();
        self.payload.string_value = value;
        self.tag = TYPE_SCRIPT;
    }

    /// Encode an opaque LiveObject handle.
    #[inline]
    pub fn set_live_object(&mut self, value: LiveObject) {
        self.reset();
        self.payload.object_value = value;
        self.tag = TYPE_LIVE_OBJECT;
    }

    /// Encode a LiveObject release request.
    #[inline]
    pub fn set_live_object_release(&mut self, value: LiveObject) {
        self.reset();
        self.payload.object_value = value;
        self.tag = TYPE_LIVE_OBJECT_RELEASE;
    }

    /// Read a boolean; any nonzero host word is true.
    #[inline]
    pub fn get_bool(&self) -> Option<bool> {
        if self.is(TYPE_BOOL) {
            Some(unsafe { self.payload.signed_value } != 0)
        } else {
            None
        }
    }

    /// Read a signed semantic integer; reject LONG64 overflow.
    #[inline]
    pub fn get_i32(&self) -> Option<i32> {
        if !self.is(TYPE_INTEGER) {
            return None;
        }
        let n = unsafe { self.payload.signed_value };
        #[cfg(feature = "long64")]
        {
            i32::try_from(n).ok()
        }
        #[cfg(not(feature = "long64"))]
        {
            Some(n)
        }
    }

    /// Read an unsigned semantic integer; reject LONG64 overflow.
    #[inline]
    pub fn get_u32(&self) -> Option<u32> {
        if !self.is(TYPE_UINTEGER) {
            return None;
        }
        let n = unsafe { self.payload.unsigned_value };
        #[cfg(feature = "long64")]
        {
            u32::try_from(n).ok()
        }
        #[cfg(not(feature = "long64"))]
        {
            Some(n)
        }
    }

    /// Read an integer-valued number without truncation or implicit string/boolean conversion.
    /// Unlike get_i32, this accepts all three numeric tags when the value is
    /// exactly representable as a signed 32-bit integer.
    #[inline]
    pub fn get_exact_i32(&self) -> Option<i32> {
        match self.tag() {
            TYPE_INTEGER => self.get_i32(),
            TYPE_UINTEGER => i32::try_from(self.get_u32()?).ok(),
            TYPE_DOUBLE => {
                let n = self.get_double()?;
                if !(f64::from(i32::MIN)..=f64::from(i32::MAX)).contains(&n) {
                    return None;
                }
                let integer = n as i32;
                (f64::from(integer) == n).then_some(integer)
            }
            _ => None,
        }
    }

    /// Read an exactly representable unsigned 32-bit numeric value.
    /// Rejects fractions, negative numbers, NaN, infinity and nonnumeric tags.
    #[inline]
    pub fn get_exact_u32(&self) -> Option<u32> {
        match self.tag() {
            TYPE_INTEGER => u32::try_from(self.get_i32()?).ok(),
            TYPE_UINTEGER => self.get_u32(),
            TYPE_DOUBLE => {
                let n = self.get_double()?;
                if !(0.0..=f64::from(u32::MAX)).contains(&n) {
                    return None;
                }
                let integer = n as u32;
                (f64::from(integer) == n).then_some(integer)
            }
            _ => None,
        }
    }

    /// Read a number from any numeric tag, retaining all 32-bit integer values exactly.
    /// Invalid wider integer payloads and nonnumeric tags are rejected.
    #[inline]
    pub fn get_number(&self) -> Option<f64> {
        match self.tag() {
            TYPE_INTEGER => self.get_i32().map(f64::from),
            TYPE_UINTEGER => self.get_u32().map(f64::from),
            TYPE_DOUBLE => self.get_double(),
            _ => None,
        }
    }

    /// Read a binary64 payload.
    #[inline]
    pub fn get_double(&self) -> Option<f64> {
        if self.is(TYPE_DOUBLE) {
            Some(unsafe { self.payload.double_value })
        } else {
            None
        }
    }

    /// Read a string pointer. Some(null) is distinct from a wrong tag.
    #[inline]
    pub fn get_string(&self) -> Option<*const c_char> {
        if self.is(TYPE_STRING) {
            Some(unsafe { self.payload.string_value }.cast_const())
        } else {
            None
        }
    }

    /// Read a script pointer without dereferencing it.
    #[inline]
    pub fn get_script(&self) -> Option<*const c_char> {
        if self.is(TYPE_SCRIPT) {
            Some(unsafe { self.payload.string_value }.cast_const())
        } else {
            None
        }
    }

    /// Read either LiveObject tag without dereferencing it.
    #[inline]
    pub fn get_live_object(&self) -> Option<LiveObject> {
        if self.is(TYPE_LIVE_OBJECT) || self.is(TYPE_LIVE_OBJECT_RELEASE) {
            Some(unsafe { self.payload.object_value })
        } else {
            None
        }
    }
}

impl Default for Value {
    #[inline]
    fn default() -> Self {
        Self::undefined()
    }
}
