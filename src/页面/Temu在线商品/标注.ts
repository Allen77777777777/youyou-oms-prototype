import type { 原型标注 } from '@/类型/标注'

type Content = Pick<原型标注, '标题' | '分类' | '说明' | '交互规则'>

function annotation(key: string, content: Content): 原型标注 {
  const id = `temu-products-${key}`
  return {
    ...content, id, 锚点: id, 路由: '/oms/orders/temu-products',
    版本: 'V0.15 / 2026-12-09', 状态: '待评审', 事实等级: '合理假设',
    prd引用: [
      'PRD/Temu在线商品功能PRD.md', 'PRD/Temu半托管平台对接PRD.md',
      'https://www.lingxing.com/help/article/temuListing',
      'https://partner-us.temu.com/documentation?menu_code=fb16b05f7a904765aac4af3a24b87d4a&sub_menu_code=7b50a3af47824c4482c7238c6e11aedc',
      'https://partner-us.temu.com/documentation?menu_code=fb16b05f7a904765aac4af3a24b87d4a&sub_menu_code=9ebbd5d269014322ad4a6c123b1dfdae',
      'https://agentpartner.temu.com/document?cataId=875198836203&docId=924479235154',
    ],
    数据来源: ['本地虚构的 Temu 在线商品、已有 Temu 店铺授权样例和系统 SKU 样例。'],
    权限与审计: ['本地浏览器保存演示商品与配对。正式版需校验店铺数据权限、商品 API 授权和映射写入权限，记录操作前后值。'],
  }
}

export const productAnnotation = {
  list: annotation('list', {
    标题: 'Temu 在线商品列表', 分类: '字段',
    说明: '跨境半托管默认逐条列出货品 SKU，可切为 SPU 分组。货品主图、类目、ID、货号、绑定站点及本地配对同屏核对。',
    交互规则: ['点击绑定站点可直达当前 SKC 的来源明细。SPU 分组展示整款绑定站点及配对进度。', '跨境供货价单独按货品 SKU 查询，展示金额及币种，有站点报价时可按站点核对。', '本土一行一个销售 SKU，销售 SKU ID、SKU 货号、商品 ID 和商品货号分别展示并可以复制。图片按线上版本 SKU 图、商品缩略图的顺序读取。', '本土零售价和币种来自已上线详情的 price.retailPrice，平台库存来自商品列表的 SKU 库存。明确的 0 原样显示，缺值显示横线。'],
  }),
  detail: annotation('detail', {
    标题: '跨境半托管商品规格', 分类: '字段',
    说明: '按 SPU → SKC → 货品 SKU 展示来源关系，选择 SKC 后可查看该分组的规格及配对。',
    交互规则: ['SPU 取 productId，SKC 取 productSkcId，货品 SKU 取 productSkuId。SKC 货号与 SKU 货号分别取各自层级的 extCode。', '按同步区域展示绑定站点及 SKC 原始状态。各站点的上架状态待单独核对。', 'SKU 行从「查看同款」或绑定站点打开整款并选中当前 SKC。SPU 分组从「查看规格」打开当前命中范围。'],
  }),
  filters: annotation('filters', {
    标题: '查找在线商品', 分类: '交互',
    说明: '各店型提供对应字段。跨境可按 SPU ID、SKC ID、货品 SKU ID 和货号定位，按绑定站点、SKC 状态及配对状态筛选。',
    交互规则: ['绑定站点按返回的 siteId 筛选，历史名称来源可继续按原名称定位。站点与状态须命中同一来源记录。', '本土已知状态的大小写写法共用一个筛选项，来源值继续保留。', '查询应用草稿，重置恢复当前店型默认范围。切换店型时清空条件。'],
  }),
  sync: annotation('sync', {
    标题: '同步 Temu 商品', 分类: '交互',
    说明: '选择店铺及区域同步。跨境店铺以整店商品授权读取所选区域对应站点的货品，当前使用本地样例。',
    交互规则: [
      '跨境店铺须已启用、已配置同步区域且整店商品授权有效。区域订单授权单独判断。',
      '本土按已核实销售站点同步。旧授权只记录网关时，先核验站点。',
      '按 SKU 更新并保留配对。身份冲突的记录保留旧值，其余有效记录继续保存。结果可查待核对原因及上次完整同步时间。',
      '原型模拟单条冲突及结果展示。生产分页失败时，保留已确认数据并补取失败范围。',
    ],
  }),
  pair: annotation('pair', {
    标题: '维护系统 SKU 配对', 分类: '交互',
    说明: '按系统 SKU 或品名查询已有商品，选择一项后确认；已配对行可更换或解除。',
    交互规则: [
      '跨境按店铺与货品 productSkuId 定位，本土商品和订单统一按店铺、已核实销售站点及销售 skuId 定位。',
      '同一规格同时只可配对一个系统 SKU，多个在线规格可使用同一个系统 SKU。生产复用现有平台 SKU 映射。',
      '生产待审核订单补配后，通过订单处理的「审核」重读当前配对并复验发货条件。',
    ],
  }),
  inventory: annotation('inventory', {
    标题: '修改跨境虚拟库存', 分类: '交互',
    说明: '在已取得仓库库存的卖家自发货 SKU 行发起，选择一个 Temu 发货仓并确认调整后的总数量。',
    交互规则: [
      '按店铺、货品 SKU 和发货仓定位。显示当前值与目标值，允许将库存改为 0。',
      '原型保存到当前浏览器并刷新该仓展示。生产取数和写入单独联调，核定可写范围、自动同步写入权及异常回查后开放。',
    ],
  }),
  batch: annotation('batch', {
    标题: '批量维护货品配对', 分类: '交互',
    说明: '对勾选的跨境货品分别选择系统 SKU，再一起保存。',
    交互规则: ['本页全选以当前页为范围，跨页继续保留已经勾选的货品。应用筛选或切换视图会清空勾选。', '逐行复核原配对与拟配对。确认后统一校验并保存明确的改动，冲突时保留草稿并提示。'],
  }),
  remove: annotation('remove', {
    标题: '解除系统 SKU 配对', 分类: '交互',
    说明: '核对商品、规格、店铺、平台 SKU ID 和原系统 SKU 后确认解除。本土弹窗还显示该行销售站点。',
    交互规则: ['取消保留配对。确认只解除当前商品规格的关系。'],
  }),
}
