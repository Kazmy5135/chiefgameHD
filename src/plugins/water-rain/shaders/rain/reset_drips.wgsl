@group(1) @binding(0) var<storage, read_write> drawArguments: array<u32, 4>;

@compute @workgroup_size(1)
fn main() {
  drawArguments = array(4u, 0u, 0u, 0u);
}
