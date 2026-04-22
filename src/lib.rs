//! Native Bun plugin exemplar — `onBeforeParse` hook written in Rust.
//!
//! See [`replace_foo_with_bar`] for the single hook this crate exposes.
//! The `#[bun]` proc macro (re-exported from `bun-native-plugin`) inspects
//! the function signature, decides which lifecycle hook it implements, and
//! generates the raw C ABI glue. `define_bun_plugin!` emits the NAPI
//! registration symbol that Bun looks up at load time.

// Safety floor — this crate's *own* code is pure-safe Rust. We use `deny`
// rather than `forbid` because `define_bun_plugin!` (from `bun-native-plugin`)
// expands into a `ctor_entry` block that internally toggles `allow(unsafe_code)`
// to emit the NAPI registration symbol. `forbid` is irrevocable and breaks that
// expansion; `deny` holds the line while letting the macro carve its own
// narrow exception.
#![deny(unsafe_code)]
// Aggressive lints beyond the napi-rs reference template's `deny(clippy::all)`.
// Pedantic + nursery + cargo catch real issues in plugin code that tends to
// deal with strings, lifetimes, and FFI boundaries.
#![warn(clippy::all)]
#![warn(clippy::pedantic)]
#![warn(clippy::nursery)]
#![warn(clippy::cargo)]
// Explicit allow-list — each entry documents why the lint doesn't fit here.
#![allow(clippy::missing_errors_doc)] // the macro rewrites return types; doc'd at handle level
#![allow(clippy::multiple_crate_versions)] // bun-macro transitively pulls napi v2 alongside our v3; upstream concern
#![allow(clippy::cargo_common_metadata)] // metadata lives in Cargo.toml; the lint double-flags descriptions

use bun_native_plugin::{Result, anyhow, bun, define_bun_plugin};
use napi_derive::napi;

define_bun_plugin!("replace-foo-with-bar");

/// Upper bound on a single source file the plugin will accept.
///
/// Bun's bundler passes user-owned files, but a malicious or pathological
/// input shouldn't force the plugin to allocate an unbounded copy. Cap
/// explicitly and surface an error rather than letting the bundler OOM.
///
/// 100 MiB is the same order of magnitude as Bun's own internal source-file
/// limit — anything over that is almost certainly a misconfiguration, not a
/// real module. Adjust if your use case legitimately exceeds this.
pub const MAX_SOURCE_BYTES: usize = 100 * 1024 * 1024;

/// Core transformation factored out for unit testing.
///
/// Returns the input with every `foo` replaced by `bar`, or an error if the
/// input exceeds [`MAX_SOURCE_BYTES`]. The hook itself is a thin wrapper
/// around this function that also handles the NAPI boundary.
///
/// # Errors
///
/// Returns an error if `input` exceeds [`MAX_SOURCE_BYTES`].
pub fn rewrite(input: &str) -> Result<String> {
    if input.len() > MAX_SOURCE_BYTES {
        return Err(anyhow::anyhow!(
            "source file exceeds plugin limit: {} bytes > {} bytes",
            input.len(),
            MAX_SOURCE_BYTES
        ));
    }
    Ok(input.replace("foo", "bar"))
}

#[bun]
pub fn replace_foo_with_bar(handle: &mut bun_native_plugin::OnBeforeParse) -> Result<()> {
    let input = handle.input_source_code()?;
    let output = rewrite(&input)?;
    let loader = handle.output_loader();
    handle.set_output_source_code(output, loader);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_single_occurrence() {
        let got = rewrite("foo").expect("under limit");
        assert_eq!(got, "bar");
    }

    #[test]
    fn rewrites_multiple_occurrences_preserves_surrounding_text() {
        let got = rewrite("let foo = { foo: 'foo' };").expect("under limit");
        assert_eq!(got, "let bar = { bar: 'bar' };");
    }

    #[test]
    fn leaves_text_without_foo_unchanged() {
        let got = rewrite("const hello = 'world';").expect("under limit");
        assert_eq!(got, "const hello = 'world';");
    }

    #[test]
    fn empty_input_returns_empty() {
        let got = rewrite("").expect("empty is under limit");
        assert_eq!(got, "");
    }

    #[test]
    fn handles_unicode_boundaries_safely() {
        // 'foo' must match literally — multibyte chars around it must survive.
        let got = rewrite("日本語 foo 中文").expect("under limit");
        assert_eq!(got, "日本語 bar 中文");
    }

    #[test]
    fn rejects_oversize_input() {
        let oversize = "a".repeat(MAX_SOURCE_BYTES + 1);
        let err = rewrite(&oversize).expect_err("should exceed limit");
        let msg = err.to_string();
        assert!(msg.contains("exceeds plugin limit"), "actual: {msg}");
    }

    #[test]
    fn accepts_input_at_exact_limit() {
        let at_limit = "a".repeat(MAX_SOURCE_BYTES);
        let got = rewrite(&at_limit).expect("at the limit is allowed");
        assert_eq!(got.len(), MAX_SOURCE_BYTES);
    }
}
