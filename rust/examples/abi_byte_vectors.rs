//! Independently emit initialized record bytes for the cross-language oracle.
use esabi::Value;
use std::io::{self, Write};

fn emit(name: &str, v: &Value) {
    // Every record here is created through deterministic setters. The only
    // pointer members used are null; the reserved field is initialized.
    let bytes = unsafe {
        core::slice::from_raw_parts(
            core::ptr::from_ref(v).cast::<u8>(),
            core::mem::size_of::<Value>(),
        )
    };
    let mut stdout = io::stdout().lock();
    write!(stdout, "{name} ").unwrap();
    for byte in bytes {
        write!(stdout, "{byte:02x}").unwrap();
    }
    writeln!(stdout).unwrap();
}

fn main() {
    let mut v = Value::undefined();
    emit("undefined", &v);
    v.set_bool(true);
    emit("true", &v);
    v.set_bool(false);
    emit("false", &v);
    v.set_i32(i32::MIN);
    emit("i32min", &v);
    v.set_i32(i32::MAX);
    emit("i32max", &v);
    v.set_i32(-42);
    emit("negative", &v);
    v.set_u32(u32::MAX);
    emit("u32max", &v);
    v.set_double(-0.0);
    emit("negativezero", &v);
    v.set_double(1.25);
    emit("fraction", &v);
    v.set_double(f64::from_bits(0x7ff8_1234_5678_9abc));
    emit("nanpayload", &v);
    v.set_string(core::ptr::null_mut());
    emit("nullstring", &v);
    v.set_script(core::ptr::null_mut());
    emit("nullscript", &v);
    v.set_live_object(core::ptr::null_mut());
    emit("nullobject", &v);
    v.set_live_object_release(core::ptr::null_mut());
    emit("nullrelease", &v);
}
