import { 命中多选, 命中字段搜索, 校验字段搜索, 命中时间范围, 校验时间范围, 排序列表, 读取排序时刻, type 列表排序条件 } from '@/组件/筛选/筛选工具'
import type { 全渠道订单, 脱敏收件信息, 订单路由, 订单商品行 } from '../全渠道订单/类型'
import { 关联演示数据 } from '../订单处理/库存关联模型'
import { 人工发货完整收件身份 } from '../订单处理/拆合发货模型'
import { 创建仓配样例, type 仓配单据, type 历史记录, type 调用记录, type 作业动作 } from './仓配模型'

export type 出库作业动作 = 作业动作 | '截单'
export interface 出库截单影响范围 {
  outboundNo: string; fulfillmentNo: string; provider: string; warehouse: string; account: string; status: string
  sourceOrders: Array<出库来源订单 & { processingStatus: string | null }>
  quantitySummary: 出库详情['quantitySummary']; isShared: boolean; versions: Record<string, number>; blocker: string
}

/** 仅补充已定义共享场景的固定虚构能力证据，不构成任何服务商的通用能力声明。 */
export function 命中截单能力样例(row: 仓配单据): boolean {
  return row.id === 'shared-OUT-DEMO-ACTION-SHARED' && row.no === 'OUT-DEMO-ACTION-SHARED'
    && row.fulfillment === 'FL-DEMO-ACTION-SHARED' && row.provider === '谷仓'
    && row.account === '谷仓 · 北美主体' && row.warehouse === '谷仓美东仓'
}

export interface 出库来源订单 { systemOrderNo: string; platformOrderNo: string; platform: string; shopId: string; shop: string }
export interface 出库商品明细 {
  id: string; fulfillmentItemId: string | null; externalLineId: string | null; sourceOrderNo: string
  platformSku: string | null; systemSku: string | null; warehouseSku: string | null; goods: string
  plannedQuantity: number | null; shippedQuantity: number | null; unit: string | null; lineStatus: string
}
export interface 出库详情 {
  sourceOrders: 出库来源订单[]; items: 出库商品明细[]; recipient: 脱敏收件信息 | null; route: 订单路由 | null
  warehouseStatusRaw: string | null; submittedAt: string | null; acceptedAt: string | null; operationStartedAt: string | null; shippedAt: string | null; lastSyncedAt: string | null
  actualWeight: number | null; weightUnit: string | null; length: number | null; width: number | null; height: number | null; dimensionUnit: string | null; trackingUrl: string | null; labelFileRef: string | null
  snapshotReliable: boolean; compositionReason: string; history: 历史记录[]; attempts: 调用记录[]
  quantitySummary: { plannedQuantity: number | null; shippedQuantity: number | null; unit: string | null }
}
export type 出库快照 = Omit<出库详情, 'history' | 'attempts'>
function 空详情(): 出库详情 {
  return { sourceOrders: [], items: [], recipient: null, route: null, warehouseStatusRaw: null, submittedAt: null, acceptedAt: null, operationStartedAt: null, shippedAt: null, lastSyncedAt: null, actualWeight: null, weightUnit: null, length: null, width: null, height: null, dimensionUnit: null, trackingUrl: null, labelFileRef: null, snapshotReliable: false, compositionReason: '本次出库的逐商品分配尚未核实', history: [], attempts: [], quantitySummary: { plannedQuantity: null, shippedQuantity: null, unit: null } }
}
export function 取得出库详情(row: 仓配单据): 出库详情 {
  if (row.outboundDetail) return { ...row.outboundDetail, history: row.history, attempts: row.attempts }
  return { ...空详情(), sourceOrders: row.order.split('、').filter(Boolean).map(systemOrderNo => ({ systemOrderNo, platformOrderNo: '', platform: row.platform, shopId: '', shop: '' })), submittedAt: row.createdAt || null, history: row.history, attempts: row.attempts }
}
export function 出库仓库筛选键(row: 仓配单据): string { return JSON.stringify([row.provider, row.warehouse]) }
export function 出库账号筛选键(row: 仓配单据): string { return JSON.stringify([row.provider, row.account]) }
export function 出库渠道筛选键(row: 仓配单据): string { return JSON.stringify([row.provider, row.account, row.warehouse, row.channelCode]) }

/** 新推单已通过全来源门禁，固化该命令实际确认的剩余范围；不用于反推历史履约组成。 */
export function 创建推单出库快照(orders: 全渠道订单[], fulfillmentNo: string, submittedAt: string): 出库快照 {
  const fulfillment = orders[0]?.fulfillmentOrders.find(f => f.fulfillmentOrderNo === fulfillmentNo)
  const sourceOrders = orders.map(order => ({ systemOrderNo: order.systemOrderNo, platformOrderNo: order.platformOrderNo, platform: order.platformCode, shopId: order.storeId, shop: order.storeName }))
  // 人工拆合方案每个来源保存完整的包裹分配；有明细时绝不能再按整单剩余量推仓。
  // 无明细的既有样例继续沿用其已核实整单提交范围，不反推历史出库组成。
  const explicit = orders.some(order => order.fulfillmentOrders.find(f => f.fulfillmentOrderNo === fulfillmentNo)?.items !== undefined)
  const allocations = fulfillment?.items ?? []
  const allocationKey = (items: typeof allocations) => JSON.stringify(items.map(item => [item.orderNo, item.externalLineId, item.quantity]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))))
  const allocationScope = allocationKey(allocations)
  const allocatedRows: Array<{ order: 全渠道订单; item: 订单商品行; quantity: number }> = []
  const allocationIdentities = new Set<string>()
  let allocationValid = allocations.length > 0 && new Set(orders.map(order => order.systemOrderNo)).size === orders.length
  if (explicit) for (const allocation of allocations) {
    const order = orders.find(candidate => candidate.systemOrderNo === allocation.orderNo)
    const candidates = order?.items.filter(item => item.externalLineId === allocation.externalLineId) ?? []
    const item = candidates[0]
    const identity = JSON.stringify([allocation.orderNo, allocation.externalLineId])
    if (!order || !item || candidates.length !== 1 || !allocation.externalLineId || allocationIdentities.has(identity)
      || !Number.isInteger(allocation.quantity) || allocation.quantity <= 0
      || !Number.isInteger(item.fulfillableQuantity) || allocation.quantity > item.fulfillableQuantity!
      || item.fulfillableQuantity! > item.orderedQuantity || !item.systemSku || item.skuResolutionStatus !== '成功') allocationValid = false
    else allocatedRows.push({ order, item, quantity: allocation.quantity })
    allocationIdentities.add(identity)
  }
  const planned = explicit ? allocations.reduce((sum, allocation) => sum + allocation.quantity, 0) : orders.reduce((sum, order) => sum + order.items.reduce((sub, item) => sub + (item.fulfillableQuantity ?? 0), 0), 0)
  const routes = orders.map(order => order.fulfillmentOrders.find(f => f.fulfillmentOrderNo === fulfillmentNo)?.route)
  const sameRecipient = new Set(orders.map(order => explicit ? 人工发货完整收件身份(order) : JSON.stringify(order.address))).size === 1
  const reliable = !!fulfillment && orders.length > 0 && planned > 0 && new Set(routes.map(route => JSON.stringify(route))).size === 1 && sameRecipient && orders.every(order => {
    const f = order.fulfillmentOrders.find(candidate => candidate.fulfillmentOrderNo === fulfillmentNo)
    if (!f || f.plannedQuantity !== planned || f.shippedQuantity !== 0) return false
    if (explicit) return allocationValid && f.items !== undefined && allocationKey(f.items) === allocationScope && allocations.some(item => item.orderNo === order.systemOrderNo)
    return order.items.length > 0 && new Set(order.items.map(item => item.externalLineId)).size === order.items.length && order.items.every(item => !!item.externalLineId && Number.isInteger(item.fulfillableQuantity) && item.fulfillableQuantity! >= 0 && item.fulfillableQuantity! <= item.orderedQuantity && !!item.systemSku && item.skuResolutionStatus === '成功')
  })
  const scopeRows = explicit ? allocatedRows : orders.flatMap(order => order.items.filter(item => item.fulfillableQuantity! > 0).map(item => ({ order, item, quantity: item.fulfillableQuantity! })))
  const items: 出库商品明细[] = reliable ? scopeRows.map(({ order, item, quantity }) => {
    const scope = 关联演示数据.scopes.filter(candidate => candidate.provider === fulfillment!.route.warehouseProvider && candidate.account === fulfillment!.route.warehouseAccount && candidate.warehouse === fulfillment!.route.warehouse)
    const mappings = scope.length === 1 ? [...new Set(关联演示数据.mappings.filter(mapping => {
      const anchor = 关联演示数据.scopes.find(candidate => candidate.id === mapping.scopeId)
      return mapping.status === '已映射' && mapping.systemSku === item.systemSku && anchor?.organization === scope[0]!.organization && anchor.provider === scope[0]!.provider && anchor.accountId === scope[0]!.accountId
    }).map(mapping => mapping.warehouseSku).filter(Boolean))] : []
    const warehouseSku = mappings.length === 1 ? mappings[0]! : null
    const units = scope.length === 1 && warehouseSku ? [...new Set(关联演示数据.inventory.filter(source => source.organization === scope[0]!.organization && source.provider === scope[0]!.provider && source.accountId === scope[0]!.accountId && source.warehouseId === scope[0]!.warehouseId && source.warehouseSku === warehouseSku).map(source => source.unit).filter(Boolean))] : []
    return { id: JSON.stringify([order.systemOrderNo, item.externalLineId]), fulfillmentItemId: null, externalLineId: item.externalLineId || null, sourceOrderNo: order.systemOrderNo, platformSku: item.platformSku ?? null, systemSku: item.systemSku ?? null, warehouseSku, goods: item.systemItemName || item.platformItemTitle || '', plannedQuantity: quantity, shippedQuantity: 0, unit: units.length === 1 ? units[0]! : null, lineStatus: '待出库' }
  }) : []
  const { history: _history, attempts: _attempts, ...base } = 空详情()
  const unit = items.length && items.every(item => !!item.unit && item.unit === items[0]!.unit) ? items[0]!.unit : null
  return { ...base, sourceOrders, items, recipient: orders[0] && sameRecipient ? JSON.parse(JSON.stringify(orders[0].address)) as 脱敏收件信息 : null, route: fulfillment ? { ...fulfillment.route } : null, submittedAt, snapshotReliable: reliable, compositionReason: reliable ? '' : !sameRecipient ? '来源订单完整收件资料不一致，请先核实共同收件人与联系方式' : '本次出库的逐商品分配尚未核实', quantitySummary: { plannedQuantity: reliable ? planned : null, shippedQuantity: reliable ? 0 : null, unit } }
}
export function 创建历史出库快照(orders: 全渠道订单[], fulfillmentNo: string): 出库快照 {
  const base = 创建推单出库快照(orders, fulfillmentNo, '')
  // 旧仓单没有提交快照时，改址后的有效地址不能用于回填其历史收件人。
  if (orders.some(order => order.addressHistory?.length)) base.recipient = null
  return { ...base, items: [], snapshotReliable: false, compositionReason: '尚未取得本次出库的逐商品分配', submittedAt: null, quantitySummary: { plannedQuantity: null, shippedQuantity: null, unit: null } }
}

export const 出库搜索字段 = [
  { value: 'no', label: '出库单号' }, { value: 'externalNo', label: '三方仓出库单号' }, { value: 'fulfillment', label: '履约单号' }, { value: 'order', label: '系统订单号' },
  { value: 'platformOrderNo', label: '平台订单号' }, { value: 'tracking', label: '跟踪号' }, { value: 'sku', label: '系统 SKU' }, { value: 'warehouseSku', label: '仓库 SKU' },
]
export interface 出库筛选条件 {
  keyword: string; searchType: string; searchMatch: 'contains' | 'exact'; provider: string[]; warehouse: string[]; account: string[]; platform: string[]; shop: string[]; channel: string[]; review: string[]
  dates: null | string[]; dateType: 'submittedAt' | 'acceptedAt' | 'operationStartedAt' | 'shippedAt' | 'lastSyncedAt' | 'createdAt' | 'updatedAt'
}
export function 默认出库筛选(): 出库筛选条件 { return { keyword: '', searchType: 'no', searchMatch: 'contains', provider: [], warehouse: [], account: [], platform: [], shop: [], channel: [], review: [], dates: null, dateType: 'submittedAt' } }
export function 校验出库筛选(filter: 出库筛选条件): string | undefined { return 校验字段搜索(filter.keyword, filter.searchMatch, 'identifier') || 校验时间范围(filter.dates) }
export function 取得出库关注(row: 仓配单据): string[] {
  const d = 取得出库详情(row), result: string[] = []
  if (row.awaitingCheck) result.push('待核查')
  if (['下单中', '待出库', '取消中'].includes(row.status)) result.push('执行中')
  if (row.status === '下单失败' && !row.awaitingCheck) result.push('明确失败')
  if (row.shipped > 0 && row.shipped < row.planned) result.push('部分出库')
  if (row.status === '已出库' && !row.tracking) result.push('缺跟踪号')
  if (!d.snapshotReliable) result.push('商品待核实')
  return result
}
export function 命中出库筛选(row: 仓配单据, filter: 出库筛选条件): boolean {
  if (校验出库筛选(filter)) return false
  const d = 取得出库详情(row), type = 出库搜索字段.some(item => item.value === filter.searchType) ? filter.searchType : 'no'
  const sourceField = ['order', 'platformOrderNo', 'sku', 'warehouseSku'].includes(type)
  const sourceMatches = d.sourceOrders.some(source => {
    if (!命中多选(filter.platform, source.platform) || !命中多选(filter.shop, source.shopId)) return false
    if (!sourceField) return true
    const values = type === 'order' ? source.systemOrderNo : type === 'platformOrderNo' ? source.platformOrderNo : d.items.filter(item => item.sourceOrderNo === source.systemOrderNo).map(item => type === 'sku' ? item.systemSku || '' : item.warehouseSku || '')
    return 命中字段搜索(values, filter.keyword, filter.searchMatch)
  })
  const headerValue = type === 'no' ? row.no : type === 'externalNo' ? row.externalNo : type === 'fulfillment' ? row.fulfillment : row.tracking
  const date = filter.dateType === 'createdAt' ? row.createdAt : filter.dateType === 'updatedAt' ? row.updatedAt : d[filter.dateType] || undefined
  return sourceMatches && (sourceField || 命中字段搜索(headerValue, filter.keyword, filter.searchMatch)) && 命中多选(filter.provider, row.provider)
    && 命中多选(filter.warehouse, 出库仓库筛选键(row)) && 命中多选(filter.account, 出库账号筛选键(row)) && 命中多选(filter.channel, 出库渠道筛选键(row))
    && (!filter.review.length || filter.review.some(item => 取得出库关注(row).includes(item))) && 命中时间范围(date, filter.dates, true)
}
export function 排序出库单据(rows: 仓配单据[], sort: 列表排序条件): 仓配单据[] {
  if (!sort.field) return rows
  return 排序列表(rows, row => {
    const d = 取得出库详情(row), value = sort.field === 'updatedAt' ? row.updatedAt : sort.field === 'createdAt' ? row.createdAt : d[sort.field as Exclude<出库筛选条件['dateType'], 'createdAt' | 'updatedAt'>]
    return 读取排序时刻(typeof value === 'string' ? value : undefined, true)
  }, sort.direction, row => row.id)
}

/** 五仓、七态固定虚构样例；每行计划、出库及来源明确赋值，不由查询生成发运事实。 */
export function 创建出库工作台样例(): 仓配单据[] {
  const providers = ['万邑通', '谷仓', '4PX', '西邮', '出口易'], warehouses = ['万邑通美西仓', '谷仓美东仓', '4PX德国仓', '西邮英国仓', '出口易澳洲仓']
  const accounts = ['北美主体', '北美主体', '欧洲主体', '欧洲主体', '澳洲主体'], channels = ['USPS Ground Advantage', 'FedEx Home Delivery', 'DHL Paket', 'Royal Mail Tracked 48', 'Australia Post Standard']
  const countries = ['美国 US', '美国 US', '德国 DE', '英国 GB', '澳大利亚 AU'], platforms = ['eBay', 'Temu', 'Mercado Libre', 'Coupang', 'OZON', 'TikTok Shop', 'Rakuten']
  const goods = [{ sku: 'YY-CA-1048-US', wh: 'WH-CA-1048', name: '汽车空气滤芯' }, { sku: 'YY-DH-2006-US', wh: 'WH-DH-2006', name: '车门把手组件' }, { sku: 'YY-BP-8821-EU', wh: 'WH-BP-8821', name: '刹车片套装' }, { sku: 'YY-WP-3066-UK', wh: 'WH-WP-3066', name: '雨刷器组件' }]
  return 创建仓配样例('仓库').map((row, i) => {
    const p = i % 5, suffix = String(i + 1).padStart(4, '0'), g = goods[i % goods.length]!
    const time = `2026-10-10 ${String(8 + i % 5).padStart(2, '0')}:${String(10 + i * 3).padStart(2, '0')}:00`
    Object.assign(row, { no: `CK261010${suffix}`, fulfillment: `LY261010${suffix}`, order: `OMS261010${suffix}`, provider: providers[p]!, warehouse: warehouses[p]!, account: `${providers[p]} · ${accounts[p]}`, channel: channels[p]!, channelCode: `WH-${p + 1}-STD`, platform: platforms[i % 7]!, sku: g.sku, goods: g.name, country: countries[p]!, externalNo: row.externalNo ? `${['WIN', 'GC', '4PX', 'XY', 'CKY'][p]}-261010-${suffix}` : '', tracking: row.tracking ? ['9400111899223000000001', '772800001234', '00340434161000001234', 'RN123456789GB', '33A1234567890'][p]! : '', createdAt: time, updatedAt: time })
    row.reason = row.awaitingCheck ? '请求响应超时，需核查仓库是否受理' : row.status === '出库异常' ? '仓库短拣，请核对剩余商品数量' : row.status === '下单失败' ? row.blocker || '仓库明确未受理，原请求可在重新校验后提交' : ''
    const sourceOrders: 出库来源订单[] = [{ systemOrderNo: row.order, platformOrderNo: `PO-261010-${suffix}`, platform: row.platform, shopId: `sample-shop-${row.platform}`, shop: `${row.platform} · 汽配直营店` }]
    const items: 出库商品明细[] = [{ id: `${row.id}-item-1`, fulfillmentItemId: `${row.fulfillment}-item-1`, externalLineId: row.externalNo ? `LINE-${suffix}-1` : null, sourceOrderNo: row.order, platformSku: `AUTO-${suffix}`, systemSku: g.sku, warehouseSku: g.wh, goods: g.name, plannedQuantity: row.planned, shippedQuantity: row.shipped, unit: '件', lineStatus: row.status === '已取消' ? '已终止' : row.status === '已出库' ? '已出库' : row.shipped > 0 ? '部分出库' : '待出库' }]
    if (i === 7) {
      const secondNo = 'OMS261010M0002'
      sourceOrders.push({ systemOrderNo: secondNo, platformOrderNo: 'PO-261010-M0002', platform: 'Temu', shopId: 'sample-shop-Temu-2', shop: 'Temu · 北美配件店' })
      items[0]!.plannedQuantity = 1
      items.push({ ...items[0]!, id: `${row.id}-item-2`, fulfillmentItemId: `${row.fulfillment}-item-2`, externalLineId: `LINE-${suffix}-2`, sourceOrderNo: secondNo, platformSku: `AUTO-${suffix}-2`, systemSku: goods[1]!.sku, warehouseSku: goods[1]!.wh, goods: goods[1]!.name, plannedQuantity: 1 })
      row.order = sourceOrders.map(source => source.systemOrderNo).join('、'); row.planned = 2; row.sku = items.map(item => item.systemSku).join('、')
    }
    const accepted = ['待出库', '出库异常', '已出库', '取消中', '已取消'].includes(row.status)
    const raw = ({ 下单中: 'SAMPLE_CREATING', 下单失败: 'SAMPLE_REJECTED', 待出库: 'SAMPLE_ACCEPTED', 出库异常: 'SAMPLE_SHORT_PICK', 已出库: 'SAMPLE_SHIPPED', 取消中: 'SAMPLE_CANCEL_PENDING', 已取消: 'SAMPLE_CANCELED' } as Record<string, string>)[row.status] || null
    const { history: _history, attempts: _attempts, ...base } = 空详情()
    row.outboundDetail = { ...base, sourceOrders, items, recipient: { fullName: 'J*** S***', mobilePhone: '+1 *** *** 0186', countryCode: countries[p]!.split(' ')[1]!, stateProvince: ['CA', 'NY', 'Bayern', 'England', 'NSW'][p]!, city: ['Los Angeles', 'New York', 'Munich', 'London', 'Sydney'][p]!, addressLine1: '*** Industrial Road', postalCode: ['90012', '10001', '80331', 'SW1A 1AA', '2000'][p]! }, route: { warehouse: row.warehouse, warehouseProvider: row.provider, warehouseAccount: row.account, shippingChannel: row.channel, shippingChannelCode: row.channelCode, labelMode: '仓配一体' }, warehouseStatusRaw: raw, submittedAt: row.createdAt, acceptedAt: accepted ? row.createdAt : null, operationStartedAt: ['出库异常', '已出库'].includes(row.status) ? row.updatedAt : null, shippedAt: row.status === '已出库' ? row.updatedAt : null, lastSyncedAt: row.updatedAt, actualWeight: row.status === '已出库' && i === 4 ? 1.26 : null, weightUnit: row.status === '已出库' && i === 4 ? 'kg' : null, length: row.status === '已出库' && i === 4 ? 32 : null, width: row.status === '已出库' && i === 4 ? 24 : null, height: row.status === '已出库' && i === 4 ? 16 : null, dimensionUnit: row.status === '已出库' && i === 4 ? 'cm' : null, snapshotReliable: true, compositionReason: '' }
    row.outboundDetail.quantitySummary = { plannedQuantity: row.planned, shippedQuantity: row.shipped, unit: '件' }
    row.history = [{ time: row.updatedAt, title: `仓库状态 · ${row.status}`, detail: row.reason || '已读取仓库作业结果，保留本次执行快照。' }, { time: row.createdAt, title: '提交仓库', detail: `按履约 ${row.fulfillment} 的商品、收件和仓库物流快照提交。` }]
    row.attempts = [{ id: `ATT-${row.id}-1`, time: row.createdAt, action: '创建仓库出库单', result: row.awaitingCheck || row.status === '下单失败' ? '失败' : '成功', reason: row.reason || '已取得明确接口结果' }]
    return row
  })
}
