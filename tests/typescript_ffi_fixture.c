/* Independent C producer for the TypeScript FFI conformance harness. */
#include <esabi/esabi.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

static unsigned int balance = 0;
static const char metadata[] =
    "add_one_d,ping_,echo_a,greeting_,copyString_s,returnScript_,allocationBalance_,"
    "tagSigned_d,tagUnsigned_u,tagDouble_f,tagAny_a,tagBool_b,tagString_s,mix_dbufss,alias_s";

static char *owned(const char *s) {
    size_t len = strlen(s) + 1;
    char *p = (char *)malloc(len);
    if (p) { memcpy(p, s, len); ++balance; }
    return p;
}

ESABI_INITIALIZE_FUNCTION {
    (void)argv; (void)argc;
    return owned(metadata);
}
ESABI_VERSION_FUNCTION { return 1; }
ESABI_FREE_FUNCTION {
    if (pointer) { free(pointer); --balance; }
}
ESABI_TERMINATE_FUNCTION {}

static esabi_error output_string(esabi_value *retval, const char *s, int script) {
    char *p;
    if (!retval || !s) return ESABI_ERR_BAD_ARGUMENTS;
    p = owned(s);
    if (!p) return ESABI_ERR_OUT_OF_MEMORY;
    if (script) esabi_value_set_script(retval,p);
    else esabi_value_set_string(retval,p);
    return ESABI_OK;
}
ESABI_DIRECT_FUNCTION(add_one) {
    esabi_i32 n;
    if (argc != 1 || !retval || !esabi_arg_get_i32(argv,argc,0,&n)) return ESABI_ERR_BAD_ARGUMENTS;
    if (n == INT32_MAX) return ESABI_ERR_RANGE;
    esabi_value_set_i32(retval,n+1);
    return ESABI_OK;
}
ESABI_DIRECT_FUNCTION(ping) {
    (void)argv;
    if (argc != 0 || !retval) return ESABI_ERR_BAD_ARGUMENTS;
    esabi_value_set_i32(retval,42);
    return ESABI_OK;
}
ESABI_DIRECT_FUNCTION(echo) {
    const esabi_value *v;
    esabi_i32 n;
    esabi_u32 u;
    int b;
    double d;
    if (argc != 1 || !retval || !(v=esabi_arg_at(argv,argc,0))) return ESABI_ERR_BAD_ARGUMENTS;
    if (v->type == ESABI_TYPE_UNDEFINED) esabi_value_set_undefined(retval);
    else if (esabi_value_get_bool(v,&b)) esabi_value_set_bool(retval,b);
    else if (esabi_value_get_i32(v,&n)) esabi_value_set_i32(retval,n);
    else if (esabi_value_get_u32(v,&u)) esabi_value_set_u32(retval,u);
    else if (esabi_value_get_double(v,&d)) esabi_value_set_double(retval,d);
    else return ESABI_ERR_BAD_ARGUMENTS;
    return ESABI_OK;
}
ESABI_DIRECT_FUNCTION(greeting) {
    (void)argv;
    if (argc != 0) return ESABI_ERR_BAD_ARGUMENTS;
    return output_string(retval,"hello from C",0);
}
ESABI_DIRECT_FUNCTION(copyString) {
    if (argc != 1) return ESABI_ERR_BAD_ARGUMENTS;
    return output_string(retval,esabi_arg_get_string(argv,argc,0),0);
}
ESABI_DIRECT_FUNCTION(returnScript) {
    (void)argv;
    if (argc != 0) return ESABI_ERR_BAD_ARGUMENTS;
    return output_string(retval,"6 * 7",1);
}
ESABI_DIRECT_FUNCTION(allocationBalance) {
    (void)argv;
    if (argc != 0 || !retval) return ESABI_ERR_BAD_ARGUMENTS;
    esabi_value_set_u32(retval,balance);
    return ESABI_OK;
}
#define TAG_PROBE(name) ESABI_DIRECT_FUNCTION(name) { \
    const esabi_value *v; \
    if (argc != 1 || !retval || !(v=esabi_arg_at(argv,argc,0))) return ESABI_ERR_BAD_ARGUMENTS; \
    if (!esabi_type_is_known(v->type)) return ESABI_ERR_BAD_ARGUMENTS; \
    esabi_value_set_i32(retval,(esabi_i32)v->type); \
    return ESABI_OK; \
}
TAG_PROBE(tagSigned)
TAG_PROBE(tagUnsigned)
TAG_PROBE(tagDouble)
TAG_PROBE(tagAny)
TAG_PROBE(tagBool)
TAG_PROBE(tagString)

/* Multi-record stride, all scalar representations and two simultaneous borrows. */
ESABI_DIRECT_FUNCTION(mix) {
    esabi_i32 i;
    esabi_u32 u;
    int b;
    double d;
    const char *left, *right;
    if (argc != 6 || !esabi_arg_get_i32(argv,argc,0,&i) ||
        !esabi_arg_get_bool(argv,argc,1,&b) || !esabi_arg_get_u32(argv,argc,2,&u) ||
        !esabi_arg_get_double(argv,argc,3,&d)) return ESABI_ERR_BAD_ARGUMENTS;
    left = esabi_arg_get_string(argv,argc,4);
    right = esabi_arg_get_string(argv,argc,5);
    if (i != -42 || !b || u != UINT32_MAX || d != 1.25 || !left || !right ||
        strcmp(left,"left") || strcmp(right,"right")) return ESABI_ERR_BAD_ARGUMENTS;
    return output_string(retval,"mixed OK",0);
}

/* Intentionally invalid ownership for a negative client-side conformance test.
 * The client must reject without calling ESFreeMem on this interior pointer. */
ESABI_DIRECT_FUNCTION(alias) {
    const char *s;
    if (argc != 1 || !retval || !(s=esabi_arg_get_string(argv,argc,0)) || !*s)
        return ESABI_ERR_BAD_ARGUMENTS;
    esabi_value_set_string(retval,(char *)(s+1));
    return ESABI_OK;
}
