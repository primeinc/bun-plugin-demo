use bun_native_plugin::{Result, anyhow, bun, define_bun_plugin};
use napi_derive::napi;

define_bun_plugin!("replace-foo-with-bar");

/// Upper bound on a single source file the plugin will accept.
/// Bun's bundler passes user-owned files, but a malicious or pathological
/// input shouldn't force the plugin to allocate an unbounded copy — cap
/// explicitly and return an error rather than OOM the bundler.
const MAX_SOURCE_BYTES: usize = 100 * 1024 * 1024; // 100 MiB

#[bun]
pub fn replace_foo_with_bar(handle: &mut bun_native_plugin::OnBeforeParse) -> Result<()> {
    let input = handle.input_source_code()?;

    if input.len() > MAX_SOURCE_BYTES {
        return Err(anyhow::anyhow!(
            "source file exceeds plugin limit: {} bytes > {} bytes",
            input.len(),
            MAX_SOURCE_BYTES
        ));
    }

    let loader = handle.output_loader();
    let output = input.replace("foo", "bar");
    handle.set_output_source_code(output, loader);
    Ok(())
}
