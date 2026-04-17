import type { StylePreset } from './styleLock'

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'cinematic',
    name: '电影感',
    include_terms: {
      style: ['电影感', '自然色彩', '质感真实'],
      lighting: ['电影感光影'],
    },
    exclude_terms: ['二次元', '动漫', '日漫', '赛璐璐', '卡通', 'Q版', '像素风', '扁平插画', '插画风'],
    preferred_terms: {
      lighting: { pool: ['电影感光影', '黄昏光', '逆光', '侧光', '柔和补光', '轮廓光'], pick: 1 },
      details: { pool: ['细节丰富', '层次分明', '纹理清晰', '焦点锐利'], pick: 2 },
      quality: { pool: ['超清，最佳质量'], pick: 1 },
    },
  },
  {
    id: 'anime',
    name: '二次元',
    include_terms: {
      style: ['二次元', '日系动漫风', '干净线条'],
    },
    exclude_terms: ['写实', '真实摄影', '超写实', '照片', '胶片', '摄影', 'photorealistic'],
    preferred_terms: {
      lighting: { pool: ['柔和光', '层次分明的光影', '边缘光'], pick: 1 },
      details: { pool: ['细节丰富', '线条清晰', '发丝清晰', '画面干净'], pick: 2 },
      quality: { pool: ['超清，最佳质量'], pick: 1 },
    },
  },
  {
    id: 'realistic',
    name: '写实',
    include_terms: {
      style: ['写实', '真实质感'],
    },
    exclude_terms: ['二次元', '动漫', '赛璐璐', '卡通', 'Q版', '插画风', '水彩', '油画', '像素风'],
    preferred_terms: {
      lighting: { pool: ['自然光', '柔和补光', '高光与阴影层次清晰', '侧光'], pick: 1 },
      details: { pool: ['细节丰富', '皮肤细腻', '材质纹理清晰', '焦点清晰'], pick: 2 },
      quality: { pool: ['超清，最佳质量'], pick: 1 },
    },
  },
]

export function findStylePreset(id: string | null | undefined) {
  const s = String(id || '').trim()
  return STYLE_PRESETS.find((p) => p.id === s) || null
}

