// napi-build wires target-specific linker flags when cross-compiling.
// The host-only build works without this (napi-rs 3's #[napi] macro handles
// the basics), but cross-compile steps in CI need it for some target triples.
// Insurance for 3 extra crate-seconds of build time.
fn main() {
    napi_build::setup();
}
