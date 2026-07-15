/**
 * BlockCache 读缓存 — 步骤生成器
 *
 * 动画展示 HBase RegionServer 读路径中的 BlockCache：
 * 读 Block 先查缓存；命中直接返回；未命中则从 HDFS 读入并缓存；
 * 采用 LRU 淘汰策略，维护 single / multi / memory 三个优先级队列；
 * BucketCache 分为内存层与堆外层。
 */
import type { Step, VisualElement, VariableState } from '../types'

/** BlockCache 读路径伪代码 */
export const TEMPLATE_CODE = `// HBase 读路径：先查 BlockCache
public Block getBlock(BlockCacheKey cacheKey) {
    // 1. 查 LRU BlockCache
    Block block = blockCache.getBlock(cacheKey);
    if (block == null) {
        // 2. 未命中：从 HDFS 读入 HFile Block
        block = hdfsReader.readBlock(blockKey);
        // 3. 缓存进 BlockCache（LRU 队列）
        blockCache.cacheBlock(cacheKey, block);
        cacheHit = false;
    } else {
        cacheHit = true;          // 命中：直接返回
    }
    // 4. 命中率统计
    hitRate = hits / (hits + misses);
    return block;
}`

// 画布布局常量
const LAYOUT = {
  client: { x: 40, y: 220, w: 120, h: 60, label: 'Get 请求' },
  rs: { x: 200, y: 220, w: 140, h: 60, label: 'RegionServer' },
  lru: { x: 380, y: 70, w: 240, h: 130, label: 'LRU BlockCache' },
  single: { x: 390, y: 110, w: 70, h: 30, label: 'single' },
  multi: { x: 470, y: 110, w: 70, h: 30, label: 'multi' },
  memory: { x: 550, y: 110, w: 60, h: 30, label: 'memory' },
  bucket: { x: 380, y: 230, w: 240, h: 80, label: 'BucketCache' },
  bucketMem: { x: 390, y: 250, w: 100, h: 45, label: 'heap' },
  bucketOff: { x: 500, y: 250, w: 110, h: 45, label: 'off-heap' },
  hfile: { x: 680, y: 220, w: 140, h: 60, label: 'HFile Block' },
  hdfs: { x: 860, y: 220, w: 110, h: 60, label: 'HDFS' },
}

function makeElements(highlight?: string): VisualElement[] {
  const mk = (
    key: keyof typeof LAYOUT,
    type: string,
    state: string
  ): VisualElement => {
    const l = LAYOUT[key]
    return {
      id: key,
      type,
      label: l.label,
      x: l.x,
      y: l.y,
      width: l.w,
      height: l.h,
      state: key === highlight ? 'active' : state,
    }
  }
  return [
    mk('client', 'client', 'idle'),
    mk('rs', 'rs', 'idle'),
    mk('lru', 'cache', 'idle'),
    mk('single', 'queue', 'idle'),
    mk('multi', 'queue', 'idle'),
    mk('memory', 'queue', 'idle'),
    mk('bucket', 'bucket', 'idle'),
    mk('bucketMem', 'bucket', 'idle'),
    mk('bucketOff', 'bucket', 'idle'),
    mk('hfile', 'block', 'idle'),
    mk('hdfs', 'hdfs', 'idle'),
  ]
}

export function generateSteps(): Step[] {
  const steps: Step[] = []
  let idx = 0

  const push = (
    desc: string,
    line: number,
    vars: VariableState[],
    elements: VisualElement[],
    arrows: { from: string; to: string; label?: string }[] = [],
    actionLabel?: string,
    statusText?: string
  ) => {
    steps.push({
      index: idx++,
      description: desc,
      currentLine: line,
      variables: vars,
      elements,
      connections: arrows.map((a, i) => ({
        id: `arrow-${i}`,
        fromId: a.from,
        toId: a.to,
        kind: 'arrow' as const,
        label: a.label,
      })),
      annotations: [],
      actionLabel,
      statusText: statusText ?? desc,
    })
  }

  // 步骤 0：BlockCache 总览
  push(
    'BlockCache：读请求先查缓存，命中则免读 HDFS；LRU 维护三个优先级队列，BucketCache 分内存/堆外两层',
    0,
    [],
    makeElements(),
    [
      { from: 'client', to: 'rs', label: 'Get' },
      { from: 'rs', to: 'lru', label: '查缓存' },
      { from: 'lru', to: 'bucket', label: '分层' },
      { from: 'rs', to: 'hfile', label: '未命中回源' },
      { from: 'hfile', to: 'hdfs', label: '存储' },
    ],
    'OVERVIEW',
    'BlockCache 总览'
  )

  // 步骤 1：Client 发起读
  push(
    'Client 发起 Get 请求，RegionServer 构造 cacheKey 准备查 BlockCache',
    4,
    [{ name: 'cacheKey', value: 'tableA/rk1/fam:cf/0', line: 4, type: 'BlockCacheKey' }],
    makeElements('client'),
    [{ from: 'client', to: 'rs', label: '1.Get' }],
    'GET',
    'Client 发起读'
  )

  // 步骤 2：查 LRU BlockCache（未命中）
  push(
    '在 LRU BlockCache 中查找 cacheKey，本次未命中',
    6,
    [
      { name: 'cacheHit', value: 'false (未命中)', line: 6 },
      { name: 'block', value: 'null', line: 6, type: 'Block' },
    ],
    makeElements('lru'),
    [{ from: 'rs', to: 'lru', label: '2.查找 miss' }],
    'LOOKUP',
    '查缓存未命中'
  )

  // 步骤 3：从 HDFS 读入 Block
  push(
    '未命中，从 HDFS 读入对应 HFile Block（默认 64KB）',
    8,
    [
      { name: 'block', value: 'Block[64KB]', line: 8, type: 'Block' },
      { name: 'blockSize', value: '64KB', line: 8 },
    ],
    makeElements('hfile'),
    [
      { from: 'rs', to: 'hfile', label: '3.回源' },
      { from: 'hfile', to: 'hdfs', label: 'read' },
    ],
    'READ',
    '从 HDFS 读入'
  )

  // 步骤 4：缓存进 LRU 队列
  push(
    '将 Block 缓存进 LRU：首次访问进入 single 队列，多次访问晋升到 multi 队列',
    10,
    [
      { name: 'lruQueues', value: "['single','multi','memory']", line: 10, type: 'String[]' },
      { name: 'block', value: 'Block→single', line: 10 },
    ],
    makeElements('single'),
    [{ from: 'hfile', to: 'lru', label: '4.cacheBlock' }],
    'CACHE',
    '缓存进 LRU'
  )

  // 步骤 5：BucketCache 分层
  push(
    'BucketCache 分两层：热数据放堆外内存（off-heap，GC 友好），冷数据下沉到 heap',
    10,
    [
      { name: 'bucketMem', value: 'heap (冷)', line: 10 },
      { name: 'bucketOff', value: 'off-heap (热)', line: 10 },
    ],
    makeElements('bucketOff'),
    [{ from: 'lru', to: 'bucket', label: '分桶' }],
    'BUCKET',
    'BucketCache 分层'
  )

  // 步骤 6：LRU 淘汰
  push(
    '缓存满时触发 LRU 淘汰：优先淘汰 single 队列中最近最少使用的 Block',
    11,
    [
      { name: 'cacheHit', value: 'false', line: 6 },
      { name: 'evicted', value: 'Block(旧, single)', line: 11 },
    ],
    makeElements('single'),
    [],
    'EVICT',
    'LRU 淘汰'
  )

  // 步骤 7：再次读 — 命中缓存
  push(
    '再次读同一 Block：本次命中 BlockCache，直接返回，无需访问 HDFS',
    14,
    [
      { name: 'cacheHit', value: 'true (命中)', line: 14 },
      { name: 'block', value: 'Block[64KB]', line: 14, type: 'Block' },
    ],
    makeElements('lru'),
    [{ from: 'rs', to: 'lru', label: 'hit' }],
    'HIT',
    '缓存命中'
  )

  // 步骤 8：命中率统计
  push(
    '命中率统计：hits/(hits+misses)，典型约 85%，显著降低 HDFS 读压力',
    16,
    [
      { name: 'hitRate', value: '85%', line: 16 },
      { name: 'cacheHit', value: 'true', line: 14 },
    ],
    makeElements('rs'),
    [],
    'STATS',
    '命中率 85%'
  )

  // 步骤 9：返回 Block
  push(
    '返回 Block 给 Client，读路径完成；命中时延迟 <1ms，未命中需回源 HDFS',
    17,
    [{ name: 'block', value: 'Block[64KB]', line: 17, type: 'Block' }],
    makeElements('client'),
    [{ from: 'rs', to: 'client', label: 'return' }],
    'DONE',
    '返回 Block'
  )

  return steps
}
