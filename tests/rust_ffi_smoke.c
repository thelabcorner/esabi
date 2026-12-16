/* Independent C consumer of a Rust-built ExternalObject cdylib. */
#define ESABI_EXPORT
#include <esabi/esabi.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#ifdef _WIN32
#include <windows.h>
typedef HMODULE library;
#define LOAD(path) LoadLibraryA(path)
#define SYMBOL(lib, name) GetProcAddress(lib, name)
#define CLOSE(lib) FreeLibrary(lib)
#else
#include <dlfcn.h>
typedef void *library;
#define LOAD(path) dlopen(path, RTLD_NOW | RTLD_LOCAL)
#define SYMBOL(lib, name) dlsym(lib, name)
#define CLOSE(lib) dlclose(lib)
#endif
#define CHECK(expr) do { if (!(expr)) { fprintf(stderr, "line %d: %s\n", __LINE__, #expr); return 1; } } while (0)
typedef char *(ESABI_CALL *init_fn)(esabi_value *, esabi_long);
typedef esabi_long (ESABI_CALL *version_fn)(void);
typedef void (ESABI_CALL *free_fn)(void *);
typedef void (ESABI_CALL *terminate_fn)(void);

int main(int argc, char **argv) {
    library lib;
    init_fn init;
    version_fn version;
    free_fn release;
    terminate_fn terminate;
    esabi_function add, ping, echo, greeting;
    esabi_value in, out;
    esabi_i32 n;
    esabi_u32 u;
    int b;
    double d;
    CHECK(argc == 2);
    lib = LOAD(argv[1]);
    CHECK(lib != NULL);
    init = (init_fn)SYMBOL(lib, "ESInitialize");
    version = (version_fn)SYMBOL(lib, "ESGetVersion");
    release = (free_fn)SYMBOL(lib, "ESFreeMem");
    terminate = (terminate_fn)SYMBOL(lib, "ESTerminate");
    add = (esabi_function)SYMBOL(lib, "add_one");
    ping = (esabi_function)SYMBOL(lib, "ping");
    echo = (esabi_function)SYMBOL(lib, "echo");
    greeting = (esabi_function)SYMBOL(lib, "greeting");
    CHECK(init && version && release && terminate && add && ping && echo && greeting);
    CHECK(strcmp(init(NULL, 0), "add_one_d,ping_,echo_a,greeting_") == 0);
    CHECK(version() == 1);
    memset(&out, 0xff, sizeof(out));
    CHECK(ping(NULL, 0, &out) == ESABI_OK);
    CHECK(esabi_value_get_i32(&out, &n) && n == 42 && out.reserved == 0);
    CHECK(out.payload.raw_bits == 42);
    CHECK(ping(NULL, 0, NULL) == ESABI_ERR_BAD_ARGUMENTS);
    esabi_value_set_i32(&in, -43);
    CHECK(add(&in, 1, &out) == ESABI_OK);
    CHECK(esabi_value_get_i32(&out, &n) && n == -42 && out.reserved == 0);
#if ESABI_ABI_PROFILE == ESABI_ABI_PROFILE_LONG32
    CHECK(out.payload.raw_bits == (uint64_t)(uint32_t)-42);
#endif
#if defined(_WIN32) && defined(_M_IX86)
    {
        /* MSVC x86 can place naturally 8-aligned records at a 4-aligned
         * stack address. Force that boundary deterministically. Use memcpy
         * for the C-side accesses rather than misaligned C lvalues. */
        __declspec(align(8)) static unsigned char storage[4 + 2 * sizeof(esabi_value)];
        esabi_value *legacy_in = (esabi_value *)(void *)(storage + 4);
        esabi_value *legacy_out = (esabi_value *)(void *)(storage + 4 + sizeof(esabi_value));
        CHECK(((uintptr_t)legacy_in & 7u) == 4u);
        CHECK(((uintptr_t)legacy_out & 7u) == 4u);
        memcpy(legacy_in, &in, sizeof(in));
        CHECK(add(legacy_in, 1, legacy_out) == ESABI_OK);
        memcpy(&out, legacy_out, sizeof(out));
        CHECK(esabi_value_get_i32(&out, &n) && n == -42);
        CHECK(ping(NULL, 0, legacy_out) == ESABI_OK);
        memcpy(&out, legacy_out, sizeof(out));
        CHECK(esabi_value_get_i32(&out, &n) && n == 42);
    }
#endif
    CHECK(add(NULL, 1, &out) == ESABI_ERR_BAD_ARGUMENTS);
    CHECK(add(&in, -1, &out) == ESABI_ERR_BAD_ARGUMENTS);
    CHECK(add(&in, 0, &out) == ESABI_ERR_BAD_ARGUMENTS);
    esabi_value_set_i32(&in, INT32_MAX);
    CHECK(add(&in, 1, &out) == ESABI_ERR_RANGE);
    esabi_value_set_i32(&in, INT32_MIN);
    CHECK(echo(&in, 1, &out) == ESABI_OK);
    CHECK(esabi_value_get_i32(&out, &n) && n == INT32_MIN);
    esabi_value_set_u32(&in, UINT32_MAX);
    CHECK(echo(&in, 1, &out) == ESABI_OK);
    CHECK(esabi_value_get_u32(&out, &u) && u == UINT32_MAX);
    esabi_value_set_bool(&in, 1);
    in.payload.signed_value = -9;
    CHECK(echo(&in, 1, &out) == ESABI_OK);
    CHECK(esabi_value_get_bool(&out, &b) && b && out.payload.raw_bits == 1);
    esabi_value_set_double(&in, -0.0);
    CHECK(echo(&in, 1, &out) == ESABI_OK);
    CHECK(esabi_value_get_double(&out, &d) && out.payload.raw_bits == UINT64_C(0x8000000000000000));
    esabi_value_set_double(&in, 0.0);
    in.payload.raw_bits = UINT64_C(0x7ff8123456789abc);
    CHECK(echo(&in, 1, &out) == ESABI_OK && out.payload.raw_bits == in.payload.raw_bits);
    in.type = 999;
    CHECK(echo(&in, 1, &out) == ESABI_ERR_BAD_ARGUMENTS);
#if ESABI_ABI_PROFILE == ESABI_ABI_PROFILE_LONG64
    in.type = ESABI_TYPE_INTEGER;
    in.payload.signed_value = (esabi_long)INT32_MAX + 1;
    CHECK(echo(&in, 1, &out) == ESABI_ERR_RANGE);
    in.type = ESABI_TYPE_UINTEGER;
    in.payload.unsigned_value = (esabi_ulong)UINT32_MAX + 1;
    CHECK(echo(&in, 1, &out) == ESABI_ERR_RANGE);
#endif
    esabi_value_set_undefined(&in);
    CHECK(echo(&in, 1, &out) == ESABI_OK && out.payload.raw_bits == 0 && out.type == ESABI_TYPE_UNDEFINED && out.reserved == 0);
    CHECK(greeting(NULL, 0, &out) == ESABI_OK);
    CHECK(esabi_value_get_string(&out) && strcmp(esabi_value_get_string(&out), "hello from Rust") == 0);
    CHECK(out.reserved == 0);
    release(out.payload.string_value);
    release(NULL);
    terminate();
    CLOSE(lib);
    printf("C/Rust dynamic ABI smoke passed: %s (%u bytes)\n", ESABI_ABI_PROFILE_NAME, (unsigned)sizeof(esabi_value));
    return 0;
}
