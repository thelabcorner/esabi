/* Independent byte-level ABI oracle. No foreign pointer dereferencing. */
#define ESABI_EXPORT
#include <esabi/esabi.h>
#include <stdio.h>
#include <string.h>
static void emit(const char *name, const esabi_value *value) {
    const unsigned char *bytes = (const unsigned char *)(const void *)value;
    size_t i;
    printf("%s ", name);
    for (i = 0; i < sizeof(*value); ++i) printf("%02x", (unsigned)bytes[i]);
    putchar('\n');
}
int main(void) {
    esabi_value v;
    uint64_t bits = UINT64_C(0x7ff8123456789abc);
    double d;
    esabi_value_set_undefined(&v); emit("undefined", &v);
    esabi_value_set_bool(&v, 1); emit("true", &v);
    esabi_value_set_bool(&v, 0); emit("false", &v);
    esabi_value_set_i32(&v, INT32_MIN); emit("i32min", &v);
    esabi_value_set_i32(&v, INT32_MAX); emit("i32max", &v);
    esabi_value_set_i32(&v, -42); emit("negative", &v);
    esabi_value_set_u32(&v, UINT32_MAX); emit("u32max", &v);
    esabi_value_set_double(&v, -0.0); emit("negativezero", &v);
    esabi_value_set_double(&v, 1.25); emit("fraction", &v);
    memcpy(&d, &bits, sizeof(d));
    esabi_value_set_double(&v, d); emit("nanpayload", &v);
    esabi_value_set_string(&v, NULL); emit("nullstring", &v);
    esabi_value_set_script(&v, NULL); emit("nullscript", &v);
    esabi_value_set_live_object(&v, NULL); emit("nullobject", &v);
    esabi_value_set_live_object_release(&v, NULL); emit("nullrelease", &v);
    return 0;
}
