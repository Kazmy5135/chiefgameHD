// 预先算好的无缝噪声，启动时画一次（simulate/wet_detail.wgsl）：
// r 地面的高低，0 最低；g 竖直的流痕；b 细颗粒；a 大块的分布。

@group(1) @binding(183) var wetDetail: texture_2d<f32>;

/** 图案多大一块重复，米。 */
const WET_DETAIL_TILE = 6.0;
