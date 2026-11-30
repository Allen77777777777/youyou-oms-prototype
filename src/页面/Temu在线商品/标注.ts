import type { 原型标注 } from '@/类型/标注'

type Content = Pick<原型标注, '标题' | '分类' | '说明' | '交互规则'>

function annotation(key: string, content: Content): 原型标注 {
  const id = `temu-products-${key}`
  return {
    ...content, id, 锚点: id, 路由: '/oms/orders/temu-products',
    版本: 'V0.1 / 2026-11-26', 状态: '待评审', 事实等级: '合理假设',
    prd引用: ['PRD/Temu在线商品功能PRD.md', 'https://www.lingxing.com/help/article/temuListing'],
    数据来源: ['本地虚构的 Temu 在线商品、已有 Temu 店铺授权样例和系统 SKU 样例。'],
    权限与审计: ['本地浏览器保存演示商品与配对。正式版需校验店铺数据权限、商品 API 授权和映射写入权限，记录操作前后值。'],
  }
}

export const productAnnotation = {
  list: annotation('list', {
    标题: 'Temu 在线商品规格', 分类: '字段',
    说明: '同一店铺按平台规格 ID 区分商品行。平台分配的 MSKU ID 与卖家填写的 MSKU 分列展示。',
    交互规则: ['卖家 MSKU 可为空，仍可按平台 MSKU ID 配对。不同店铺的同编码分别处理。', '系统 SKU 为空表示尚未配对。同步时间统一显示北京时间。'],
  }),
  filters: annotation('filters', {
    标题: '查找在线商品', 分类: '交互',
    说明: '可按指定字段搜索，并按店铺、商品状态和配对状态筛选。',
    交互规则: ['查询应用筛选草稿，重置恢复默认范围。筛选不决定同步范围。'],
  }),
  sync: annotation('sync', {
    标题: '同步 Temu 商品', 分类: '交互',
    说明: '主动选择店铺及区域并获取商品规格，完成后显示新增、更新和无变化条数。',
    交互规则: ['停用店铺及失效的授权范围不可同步。按店铺和平台规格 ID 更新，保留已有配对。', '原型根据现有授权资料模拟同步。生产需要另行核验各托管模式和区域的商品接口权限。'],
  }),
  pair: annotation('pair', {
    标题: '维护系统 SKU 配对', 分类: '交互',
    说明: '按系统 SKU 或品名查询已有商品，选择一项后确认；已配对行可更换或解除。',
    交互规则: ['一个店铺的同一规格同时只可配对一个系统 SKU；多个在线规格可使用同一个系统 SKU。', '生产复用现有平台 SKU 映射。原型改动保存在当前浏览器，不回写历史订单。'],
  }),
  remove: annotation('remove', {
    标题: '解除系统 SKU 配对', 分类: '交互',
    说明: '核对店铺、平台规格 ID 和原系统 SKU 后确认解除。',
    交互规则: ['取消保留配对。确认只解除当前商品规格的关系。'],
  }),
}
