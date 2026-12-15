import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'icons')
mkdirSync(outDir, { recursive: true })

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  header[10] = 0
  header[11] = 0
  header[12] = 0

  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function over(base, color, alpha) {
  if (alpha <= 0) return base
  const a = Math.min(1, alpha)
  return [base[0] * (1 - a) + color[0] * a, base[1] * (1 - a) + color[1] * a, base[2] * (1 - a) + color[2] * a]
}

/** 画一段圆角线段，返回覆盖度 0..1 */
function segmentCoverage(px, py, x1, y1, x2, y2, radius, softness) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSq = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSq))
  const cx = x1 + dx * t
  const cy = y1 + dy * t
  const distance = Math.hypot(px - cx, py - cy)
  return Math.max(0, Math.min(1, (radius - distance) / softness + 0.5))
}

function renderIcon(size) {
  const samples = 2
  const big = size * samples
  const rgba = Buffer.alloc(size * size * 4)
  const cx = 0.5
  const cy = 0.57
  const ringRadius = 0.285
  const halfBand = 0.038
  const needleEndY = cy - (ringRadius - 0.05)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const ux = (x * samples + sx + 0.5) / big
          const uy = (y * samples + sy + 0.5) / big

          // 背景：深咖啡色径向渐变
          const glow = Math.max(0, 1 - Math.hypot(ux - 0.5, uy - 0.42) / 0.78)
          let color = mix([0x14 / 255, 0x11 / 255, 0x0e / 255], [0x2f / 255, 0x22 / 255, 0x15 / 255], glow * 0.95)

          const dx = ux - cx
          const dy = uy - cy
          const distance = Math.hypot(dx, dy)
          const angle = Math.atan2(dx, -dy) // 0 = 正上，顺时针为正
          const band = Math.abs(distance - ringRadius)
          // 圆弧免费 AA：粗略用比例换算到像素尺度
          const edge = 1 / size
          const bandCoverage = Math.max(0, Math.min(1, (halfBand - band) / (edge * 1.2) + 0.5))
          const angleLimit = (60 * Math.PI) / 180
          const angleCoverage = Math.max(0, Math.min(1, (angleLimit - Math.abs(angle)) / (edge / ringRadius * 1.4) + 0.5))
          const insideArc = bandCoverage * angleCoverage

          // 圆弧底轨
          color = over(color, [0xf2 / 255, 0xb1 / 255, 0x5e / 255], insideArc * 0.38)
          // 中间绿色准音区
          const goodLimit = (8 * Math.PI) / 180
          const goodCoverage = Math.max(0, Math.min(1, (goodLimit - Math.abs(angle)) / (edge / ringRadius * 1.4) + 0.5))
          color = over(color, [0x57 / 255, 0xd3 / 255, 0x9b / 255], insideArc * goodCoverage * 0.95)
          // 两端圆帽
          const capX = ringRadius * Math.sin(angleLimit)
          const capY = -ringRadius * Math.cos(angleLimit)
          for (const sign of [-1, 1]) {
            const capDist = Math.hypot(dx - sign * capX, dy - capY)
            const cap = Math.max(0, Math.min(1, (halfBand - capDist) / (edge * 1.2) + 0.5))
            color = over(color, [0xf2 / 255, 0xb1 / 255, 0x5e / 255], cap * 0.38)
          }

          // 指针
          const needle = segmentCoverage(ux, uy, cx, cy, cx, needleEndY, 0.021, edge * 1.2)
          color = over(color, [0xff / 255, 0xc8 / 255, 0x7a / 255], needle)
          // 指针尖端小圆
          const tip = Math.max(0, Math.min(1, (0.032 - Math.hypot(ux - cx, uy - needleEndY)) / (edge * 1.2) + 0.5))
          color = over(color, [0xff / 255, 0xc8 / 255, 0x7a / 255], tip)

          // 中心轴
          const hub = Math.max(0, Math.min(1, (0.078 - distance) / (edge * 1.2) + 0.5))
          color = over(color, [0xf6 / 255, 0xf0 / 255, 0xe6 / 255], hub)
          const hubDot = Math.max(0, Math.min(1, (0.03 - distance) / (edge * 1.2) + 0.5))
          color = over(color, [0x1c / 255, 0x18 / 255, 0x14 / 255], hubDot)

          r += color[0]
          g += color[1]
          b += color[2]
        }
      }
      const count = samples * samples
      const offset = (y * size + x) * 4
      rgba[offset] = Math.round((r / count) * 255)
      rgba[offset + 1] = Math.round((g / count) * 255)
      rgba[offset + 2] = Math.round((b / count) * 255)
      rgba[offset + 3] = 255
    }
  }
  return encodePng(size, size, rgba)
}

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  const png = renderIcon(size)
  writeFileSync(join(outDir, name), png)
  console.log(`✓ ${name} (${size}x${size}, ${png.length} bytes)`)
}
