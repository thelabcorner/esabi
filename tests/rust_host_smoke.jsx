// Live Adobe ExtendScript host probe for the Rust-built cdylib.
// Set ESABI_RUST_DLL in the invoking script or environment to an absolute path.
// Does not change the active document or write files.
(function () {
    var path = typeof ESABI_RUST_DLL !== "undefined" ? ESABI_RUST_DLL : $.getenv("ESABI_RUST_DLL");
    if (!path || !(new File(path)).exists) {
        throw new Error("Set ESABI_RUST_DLL to the Rust ExternalObject library");
    }
    var lib = null;
    var passed = 0;
    function check(ok, label) {
        if (!ok) { throw new Error("ESABI Rust host smoke failed: " + label); }
        passed++;
    }
    try {
        lib = new ExternalObject("lib:" + new File(path).fsName);
        check(lib.ping() === 42, "zero-argument export");
        check(lib.add_one(41) === 42, "integer argument and result");
        check(lib.add_one(-43) === -42, "negative integer");
        check(lib.echo(true) === true, "boolean value");
        check(lib.echo(1.25) === 1.25, "binary64 value");
        check(lib.greeting() === "hello from Rust", "owned UTF-8 string");
        for (var i = 0; i < 100; i++) {
            check(lib.greeting() === "hello from Rust", "repeated string allocation " + i);
        }
        return "PASS: " + passed + " Rust ExternalObject host checks; host=" + app.name + " " + app.version;
    } finally {
        if (lib !== null) { lib.unload(); }
    }
}());
