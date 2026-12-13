# ESABI Public Surface

ESABI is a header-only C/C++ library that provides explicit ABI declarations, compile-time layout checks, and zero-cost inline helpers for writing native libraries that interoperate with Adobe ExtendScript via the ExternalObject interface.

## When not to use it

Do not use ESABI when you need the indirect object/client interface, when you want the library to allocate or manage string memory, or when targeting a platform where you cannot explicitly select an ABI profile (LONG32 or LONG64). It is not a runtime library and provides no allocator.

## Building and testing

Include the headers:

```c
#include <esabi/esabi.h>
```

Use CMake:

```cmake
find_package(esabi 0.3 CONFIG REQUIRED)
target_link_libraries(your_target PRIVATE esabi::esabi)
```

The permanent test command is:

```powershell
powershell -ExecutionPolicy Bypass -File tests/run.ps1
```

The test runner accepts `-Clang "path/to/clang.exe"` or the `CLANG_PATH` environment variable.

## Public API

### Entry point macros (define these in your library)

- `ESABI_INITIALIZE_FUNCTION`
- `ESABI_VERSION_FUNCTION`
- `ESABI_FREE_FUNCTION`
- `ESABI_TERMINATE_FUNCTION`
- `ESABI_DIRECT_FUNCTION(name)`

These expand to the correct linkage, visibility, calling convention, and non-throwing declaration for `ESInitialize`, `ESGetVersion`, `ESFreeMem`, `ESTerminate`, and your direct methods.

### Value and argument helpers (value.h)

**Setters** (all reset the value first):
- `esabi_value_set_undefined`
- `esabi_value_set_bool`
- `esabi_value_set_i32`
- `esabi_value_set_u32`
- `esabi_value_set_double`
- `esabi_value_set_string`
- `esabi_value_set_script`
- `esabi_value_set_live_object`
- `esabi_value_set_live_object_release`

**Getters and checks**:
- `esabi_value_is`
- `esabi_value_get_bool`
- `esabi_value_get_i32`
- `esabi_value_get_u32`
- `esabi_value_get_double`
- `esabi_value_get_string`
- `esabi_value_get_script`
- `esabi_value_get_live_object`
- `esabi_error_is_ok`
- `esabi_error_is_fatal`
- `esabi_type_is_known`

**Argument helpers** (safe bounds + type check):
- `esabi_arg_at`
- `esabi_arg_get_bool`
- `esabi_arg_get_i32`
- `esabi_arg_get_u32`
- `esabi_arg_get_double`
- `esabi_arg_get_string`

### Type tags

- `ESABI_TYPE_UNDEFINED = 0`
- `ESABI_TYPE_BOOL = 2`
- `ESABI_TYPE_DOUBLE = 3`
- `ESABI_TYPE_STRING = 4`
- `ESABI_TYPE_LIVE_OBJECT = 6`
- `ESABI_TYPE_LIVE_OBJECT_RELEASE = 7`
- `ESABI_TYPE_INTEGER = 123`
- `ESABI_TYPE_UINTEGER = 124`
- `ESABI_TYPE_SCRIPT = 125`

### Error codes

- `ESABI_OK = 0`
- `ESABI_ERR_NO_ASSIGNMENT_TARGET = 3`
- `ESABI_ERR_UNTERMINATED_STRING = 4`
- `ESABI_ERR_BAD_DIGIT = 6`
- `ESABI_ERR_SYNTAX = 8`
- `ESABI_ERR_BAD_ARGUMENTS = 20`
- `ESABI_ERR_OUT_OF_MEMORY = -28`
- `ESABI_ERR_UNCAUGHT_EXCEPTION = -29`
- `ESABI_ERR_BAD_URI = 31`
- `ESABI_ERR_BAD_ACTION = 32`
- `ESABI_ERR_INTERNAL = -33`
- `ESABI_ERR_NOT_IMPLEMENTED = -36`
- `ESABI_ERR_RANGE = 41`
- `ESABI_ERR_EVAL = 43`
- `ESABI_ERR_CONVERSION = 44`
- `ESABI_ERR_INVALID_OBJECT = 45`
- `ESABI_ERR_TYPE_MISMATCH = 47`
- `ESABI_ERR_NO_FILE = 48`
- `ESABI_ERR_FILE_EXISTS = 49`
- `ESABI_ERR_NOT_OPEN = 50`
- `ESABI_ERR_EOF = 51`
- `ESABI_ERR_IO = 52`
- `ESABI_ERR_PERMISSION = 53`
- `ESABI_ERR_CANNOT_RESOLVE = 57`
- `ESABI_ERR_IO_TIMEOUT = 58`
- `ESABI_ERR_NO_RESPONSE = 59`

Negative values are fatal (`esabi_error_is_fatal`).

### Signature helpers

```c
ESABI_SIGNATURE(name, arguments)
ESABI_SIGNATURE0(name)
```

Constants: `ESABI_SIG_ANY "a"`, `ESABI_SIG_BOOL "b"`, `ESABI_SIG_I32 "d"`, `ESABI_SIG_U32 "u"`, `ESABI_SIG_DOUBLE "f"`, `ESABI_SIG_STRING "s"`, `ESABI_SIGNATURE_SEPARATOR ","`.

### ABI profiles and constants

Define `ESABI_ABI_PROFILE` before including on non-Windows. Windows defaults to `ESABI_ABI_PROFILE_LONG32`.

Layout constants (`ESABI_VALUE_SIZE`, offsets, `ESABI_PAYLOAD_SIZE`, `ESABI_VALUE_ALIGNMENT`) and version constants are available after inclusion.

## Hard limits

The library enforces these at compile time (static asserts) or runtime:

- `CHAR_BIT == 8`
- `sizeof(esabi_i32) == 4`, `sizeof(esabi_u32) == 4`
- `sizeof(esabi_long) * CHAR_BIT` matches selected profile (32 or 64)
- Exact `INT32_MIN`/`INT32_MAX`/`UINT32_MAX`
- `sizeof(double) == 8`, `DBL_MANT_DIG == 53`, `DBL_MAX_EXP == 1024`
- Pointer size 4 or 8 bytes (`LONG64` requires 8)
- Exact struct sizes and field offsets for `esabi_payload` and `esabi_value`
- 8-byte alignment of `esabi_value` (when `ESABI_ALIGNOF` available)
- `esabi_arg_at` rejects `NULL` argv, negative `argc`, negative index, or index >= argc
- On LONG64, integer getters reject values outside 32-bit range
- Setters safely no-op on `NULL` value pointer

## Rules an agent must not violate

- Always validate `argc` and argument types before use (helpers exist for this).
- Pair any string/script pointer you return with a matching `ESFreeMem` implementation.
- Do not let C++ exceptions cross the ExternalObject boundary.
- Treat `esabi_live_object` as an opaque host-owned handle.
- On non-Windows, define `ESABI_ABI_PROFILE` before including any header.
- Do not rely on implicit LONG64 selection or on the library allocating memory.
