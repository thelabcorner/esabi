use core::mem::{MaybeUninit, align_of, size_of};
use core::ptr;
use esabi::*;

#[test]
fn layout_contract() {
    assert_eq!(size_of::<Payload>(), 8);
    assert_eq!(align_of::<Payload>(), 8);
    assert_eq!(
        size_of::<Value>(),
        if ABI_LONG_BITS == 32 { 16 } else { 24 }
    );
    assert_eq!(align_of::<Value>(), 8);
    assert_eq!(VALUE_TYPE_OFFSET, 8);
    assert_eq!(
        VALUE_RESERVED_OFFSET,
        if ABI_LONG_BITS == 32 { 12 } else { 16 }
    );
}

#[test]
fn constants_match_c_header() {
    let c = include_str!("../../include/esabi/externalobject.h");
    let values: &[(&str, Long)] = &[
        ("ESABI_TYPE_UNDEFINED", TYPE_UNDEFINED),
        ("ESABI_TYPE_BOOL", TYPE_BOOL),
        ("ESABI_TYPE_DOUBLE", TYPE_DOUBLE),
        ("ESABI_TYPE_STRING", TYPE_STRING),
        ("ESABI_TYPE_LIVE_OBJECT", TYPE_LIVE_OBJECT),
        ("ESABI_TYPE_LIVE_OBJECT_RELEASE", TYPE_LIVE_OBJECT_RELEASE),
        ("ESABI_TYPE_INTEGER", TYPE_INTEGER),
        ("ESABI_TYPE_UINTEGER", TYPE_UINTEGER),
        ("ESABI_TYPE_SCRIPT", TYPE_SCRIPT),
        ("ESABI_OK", OK),
        ("ESABI_ERR_NO_ASSIGNMENT_TARGET", ERR_NO_ASSIGNMENT_TARGET),
        ("ESABI_ERR_UNTERMINATED_STRING", ERR_UNTERMINATED_STRING),
        ("ESABI_ERR_BAD_DIGIT", ERR_BAD_DIGIT),
        ("ESABI_ERR_SYNTAX", ERR_SYNTAX),
        ("ESABI_ERR_BAD_ARGUMENTS", ERR_BAD_ARGUMENTS),
        ("ESABI_ERR_OUT_OF_MEMORY", ERR_OUT_OF_MEMORY),
        ("ESABI_ERR_UNCAUGHT_EXCEPTION", ERR_UNCAUGHT_EXCEPTION),
        ("ESABI_ERR_BAD_URI", ERR_BAD_URI),
        ("ESABI_ERR_BAD_ACTION", ERR_BAD_ACTION),
        ("ESABI_ERR_INTERNAL", ERR_INTERNAL),
        ("ESABI_ERR_NOT_IMPLEMENTED", ERR_NOT_IMPLEMENTED),
        ("ESABI_ERR_RANGE", ERR_RANGE),
        ("ESABI_ERR_EVAL", ERR_EVAL),
        ("ESABI_ERR_CONVERSION", ERR_CONVERSION),
        ("ESABI_ERR_INVALID_OBJECT", ERR_INVALID_OBJECT),
        ("ESABI_ERR_TYPE_MISMATCH", ERR_TYPE_MISMATCH),
        ("ESABI_ERR_NO_FILE", ERR_NO_FILE),
        ("ESABI_ERR_FILE_EXISTS", ERR_FILE_EXISTS),
        ("ESABI_ERR_NOT_OPEN", ERR_NOT_OPEN),
        ("ESABI_ERR_EOF", ERR_EOF),
        ("ESABI_ERR_IO", ERR_IO),
        ("ESABI_ERR_PERMISSION", ERR_PERMISSION),
        ("ESABI_ERR_CANNOT_RESOLVE", ERR_CANNOT_RESOLVE),
        ("ESABI_ERR_IO_TIMEOUT", ERR_IO_TIMEOUT),
        ("ESABI_ERR_NO_RESPONSE", ERR_NO_RESPONSE),
    ];
    for &(name, value) in values {
        let line = c
            .lines()
            .find(|line| line.trim_start().starts_with(&format!("{name} ")))
            .unwrap();
        let number = line
            .split_once('=')
            .unwrap()
            .1
            .trim()
            .trim_end_matches(',')
            .parse::<Long>()
            .unwrap();
        assert_eq!(value, number, "{name}");
    }
    assert_eq!(
        c.lines()
            .filter(|line| {
                let line = line.trim_start();
                (line.starts_with("ESABI_TYPE_")
                    || line.starts_with("ESABI_ERR_")
                    || line.starts_with("ESABI_OK "))
                    && line.contains('=')
            })
            .count(),
        values.len()
    );
}

#[test]
fn scalar_transitions_and_clear() {
    let mut v = Value::undefined();
    assert_eq!(v.tag(), TYPE_UNDEFINED);
    assert_eq!(unsafe { v.payload().raw_bits }, 0);
    for n in [i32::MIN, -1, 0, 1, i32::MAX] {
        v.set_double(f64::from_bits(u64::MAX));
        v.set_i32(n);
        assert_eq!(v.get_i32(), Some(n));
        assert_eq!(v.get_bool(), None);
        assert_eq!(unsafe { v.reserved().assume_init() }, 0);
        if ABI_LONG_BITS == 32 {
            let bytes = unsafe { v.payload().raw_bits }.to_ne_bytes();
            assert_eq!(&bytes[..4], &n.to_ne_bytes());
            assert_eq!(&bytes[4..], &[0; 4]);
        }
    }
    for n in [0, 1, u32::MAX] {
        v.set_u32(n);
        assert_eq!(v.get_u32(), Some(n));
        assert_eq!(v.get_i32(), None);
    }
    for n in [false, true] {
        v.set_bool(n);
        assert_eq!(v.get_bool(), Some(n));
    }
    let noncanonical = unsafe { Value::from_raw_parts(Payload { signed_value: -7 }, TYPE_BOOL, 8) };
    assert_eq!(noncanonical.get_bool(), Some(true));
    for bits in [
        0,
        1,
        1 << 63,
        0x7ff8_1234_5678_9abc,
        0x7ff0_0000_0000_0000,
        u64::MAX,
    ] {
        v.set_double(f64::from_bits(bits));
        assert_eq!(v.get_double().unwrap().to_bits(), bits);
    }
    v.set_undefined();
    assert_eq!(v.tag(), TYPE_UNDEFINED);
    assert_eq!(unsafe { v.payload().raw_bits }, 0);
}

#[test]
fn pointers_are_opaque_and_tagged() {
    let mut v = Value::undefined();
    let mut text = *b"hello\0";
    let ptr = text.as_mut_ptr().cast();
    v.set_string(ptr);
    assert_eq!(v.get_string(), Some(ptr.cast_const()));
    assert_eq!(v.get_script(), None);
    v.set_script(ptr);
    assert_eq!(v.get_script(), Some(ptr.cast_const()));
    assert_eq!(v.get_string(), None);
    v.set_string(core::ptr::null_mut());
    assert_eq!(v.get_string(), Some(core::ptr::null()));
    let handle: LiveObject = (&mut text as *mut [u8; 6]).cast();
    v.set_live_object(handle);
    assert_eq!(v.get_live_object(), Some(handle));
    v.set_live_object_release(handle);
    assert_eq!(v.tag(), TYPE_LIVE_OBJECT_RELEASE);
    assert_eq!(v.get_live_object(), Some(handle));
    let unknown = unsafe { Value::from_raw_parts(Payload { raw_bits: u64::MAX }, 999, 12) };
    assert!(!type_is_known(unknown.tag()));
    assert_eq!(unknown.get_i32(), None);
    assert_eq!(unknown.get_live_object(), None);
    assert_eq!(unsafe { unknown.reserved().assume_init() }, 12);
}

#[cfg(feature = "long64")]
#[test]
fn wide_storage_rejects_semantic_overflow() {
    for n in [i64::MIN, i32::MIN as i64 - 1, i32::MAX as i64 + 1, i64::MAX] {
        let v = unsafe { Value::from_raw_parts(Payload { signed_value: n }, TYPE_INTEGER, 0) };
        assert_eq!(v.get_i32(), None);
    }
    let v = unsafe {
        Value::from_raw_parts(
            Payload {
                unsigned_value: u64::MAX,
            },
            TYPE_UINTEGER,
            0,
        )
    };
    assert_eq!(v.get_u32(), None);
}

#[test]
fn argument_bounds_and_raw_output() {
    let mut v = Value::undefined();
    v.set_i32(7);
    let values = [v];
    let args = unsafe { Args::from_raw(values.as_ptr(), 1) }.unwrap();
    assert_eq!(args.get_i32(0), Some(7));
    assert_eq!(args.as_slice().unwrap().len(), 1);
    assert!(args.get(-1).is_none());
    assert!(args.get(1).is_none());
    assert!(args.get_string(0).is_none());
    assert!(
        unsafe { Args::from_raw(ptr::null(), 0) }
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        unsafe { Args::from_raw(ptr::null(), 1) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
    assert_eq!(
        unsafe { Args::from_raw(ptr::null(), -1) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
    let misaligned = values.as_ptr().cast::<u8>().wrapping_add(1).cast::<Value>();
    assert_eq!(
        unsafe { Args::from_raw(misaligned, 1) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
    #[cfg(any(feature = "long64", target_pointer_width = "32"))]
    assert_eq!(
        unsafe { Args::from_raw(values.as_ptr(), Long::MAX) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
    let mut output = MaybeUninit::<Value>::uninit();
    assert_eq!(unsafe { write_result(output.as_mut_ptr(), v) }, OK);
    assert_eq!(unsafe { output.assume_init() }.get_i32(), Some(7));
    assert_eq!(
        unsafe { write_result(ptr::null_mut(), v) },
        ERR_BAD_ARGUMENTS
    );
    assert_eq!(
        unsafe { write_result(misaligned.cast_mut(), v) },
        ERR_BAD_ARGUMENTS
    );
}

#[test]
fn signature_and_errors() {
    assert_eq!(signature_table!(ping => "").to_bytes_with_nul(), b"ping_\0");
    assert_eq!(
        signature_table!(foo => "abdufs", bar => "",).to_bytes(),
        b"foo_abdufs,bar_"
    );
    assert!(error_is_ok(OK));
    assert!(error_is_fatal(ERR_OUT_OF_MEMORY));
    assert!(!error_is_fatal(ERR_BAD_ARGUMENTS));
}

#[test]
fn foreign_input_may_leave_inactive_bytes_uninitialized() {
    let mut input = MaybeUninit::<Value>::uninit();
    let base = input.as_mut_ptr().cast::<u8>();
    // Model a C producer writing only the active integer member and tag.
    // Neither the reserved word nor the unused part of the union is read.
    unsafe {
        base.cast::<Long>().write(-17);
        base.add(VALUE_TYPE_OFFSET)
            .cast::<Long>()
            .write(TYPE_INTEGER);
        let args = Args::from_raw(input.as_ptr(), 1).unwrap();
        assert_eq!(args.get_i32(0), Some(-17));
        let mut copy = args.get(0).unwrap();
        copy.set_i32(42);
        assert_eq!(copy.get_i32(), Some(42));
        assert_eq!(copy.reserved().assume_init(), 0);
    }
}

#[cfg(all(windows, target_arch = "x86"))]
#[test]
fn legacy_x86_four_byte_aligned_slots() {
    #[repr(align(8))]
    struct Storage([MaybeUninit<u8>; 4 + 3 * VALUE_SIZE]);
    let mut storage = Storage([MaybeUninit::uninit(); 4 + 3 * VALUE_SIZE]);
    let mut input = Value::undefined();
    input.set_i32(-42);
    let mut second = Value::undefined();
    second.set_double(1.25);
    unsafe {
        let p = storage.0.as_mut_ptr().add(4).cast::<Value>();
        assert!(!p.is_aligned());
        assert!(is_value_pointer_compatible(p));
        p.write_unaligned(input);
        p.add(1).write_unaligned(second);
        let args = Args::from_raw(p, 2).unwrap();
        assert!(args.as_slice().is_none());
        assert_eq!(args.get_i32(0), Some(-42));
        assert_eq!(args.get_double(1), Some(1.25));
        assert!(args.get(2).is_none());
        assert_eq!(write_result(p.add(2), input), OK);
        assert_eq!(p.add(2).read_unaligned().get_i32(), Some(-42));
    }
}

#[test]
fn exact_numeric_conversion_boundaries() {
    let mut v = Value::undefined();
    for n in [
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NAN,
        -2147483649.0,
        -2147483648.5,
        -0.5,
        0.5,
        2147483647.5,
        2147483648.0,
        4294967295.5,
        4294967296.0,
    ] {
        v.set_double(n);
        assert_eq!(v.get_exact_i32(), None, "{n}");
    }
    for n in [-2147483648.0, -1.0, -0.0, 0.0, 1.0, 2147483647.0] {
        v.set_double(n);
        assert_eq!(v.get_exact_i32(), Some(n as i32));
        assert_eq!(v.get_i32(), None);
    }
    for n in [0.0, -0.0, 1.0, 2147483648.0, 4294967295.0] {
        v.set_double(n);
        assert_eq!(v.get_exact_u32(), Some(n as u32));
        assert_eq!(v.get_u32(), None);
    }
    for n in [
        f64::NAN,
        f64::INFINITY,
        f64::NEG_INFINITY,
        -1.0,
        -0.5,
        0.5,
        4294967296.0,
    ] {
        v.set_double(n);
        assert_eq!(v.get_exact_u32(), None, "{n}");
    }
    v.set_i32(-1);
    assert_eq!(v.get_exact_u32(), None);
    assert_eq!(v.get_number(), Some(-1.0));
    v.set_u32(u32::MAX);
    assert_eq!(v.get_exact_i32(), None);
    assert_eq!(v.get_number(), Some(4294967295.0));
    v.set_bool(true);
    assert_eq!(v.get_exact_i32(), None);
    assert_eq!(v.get_exact_u32(), None);
    assert_eq!(v.get_number(), None);
    v.set_string(ptr::null_mut());
    assert_eq!(v.get_number(), None);
}

#[test]
fn deterministic_numeric_differential() {
    let mut state = 0x6a09e667f3bcc909u64;
    let mut v = Value::undefined();
    // Bounded under Miri, broad under native debug and release tests.
    let iterations = if cfg!(miri) { 256 } else { 65536 };
    for _ in 0..iterations {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        let i = state as i32;
        v.set_i32(i);
        assert_eq!(v.get_exact_i32(), Some(i));
        assert_eq!(v.get_number(), Some(f64::from(i)));
        v.set_double(f64::from(i));
        assert_eq!(v.get_exact_i32(), Some(i));
        v.set_double(f64::from(i) + 0.25);
        assert_eq!(v.get_exact_i32(), None);
        let u = state as u32;
        v.set_u32(u);
        assert_eq!(v.get_exact_u32(), Some(u));
        v.set_double(f64::from(u));
        assert_eq!(v.get_exact_u32(), Some(u));
        v.set_double(f64::from(u) + 0.25);
        assert_eq!(v.get_exact_u32(), None);
        v.set_double(f64::from_bits(state));
        assert_eq!(v.get_double().unwrap().to_bits(), state);
    }
}

#[test]
fn address_wrap_rejected_before_access() {
    let address = usize::MAX & !(FOREIGN_VALUE_ALIGNMENT - 1);
    let p = core::ptr::without_provenance::<Value>(address);
    assert!(!is_value_pointer_compatible(p));
    assert_eq!(
        unsafe { Args::from_raw(p, 1) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
    assert_eq!(
        unsafe { write_result(p.cast_mut(), Value::undefined()) },
        ERR_BAD_ARGUMENTS
    );
    let address = (usize::MAX - VALUE_SIZE) & !(FOREIGN_VALUE_ALIGNMENT - 1);
    let p = core::ptr::without_provenance::<Value>(address);
    assert!(is_value_pointer_compatible(p));
    assert_eq!(
        unsafe { Args::from_raw(p, 2) }.err(),
        Some(ERR_BAD_ARGUMENTS)
    );
}
