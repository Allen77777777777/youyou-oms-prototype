import { ref } from 'vue'
import { 保存包裹投保, 读取包裹投保, 投保副本一致 } from './履约投保'
import { 渠道会话 } from '../仓配管理/渠道状态'
import { 全渠道订单模拟数据 } from '../全渠道订单/模拟数据'
import Temu沙盒快照 from '../全渠道订单/Temu沙盒订单.json'
import { 生成Temu沙盒订单 } from '../全渠道订单/Temu沙盒订单适配'
import { 是未匹配审单异常 } from '../全渠道订单/类型'
import type { 全渠道订单, 订单路由, 履约单摘要, 人工发货方案, 审核记录 } from '../全渠道订单/类型'
import { 创建订单标志演示, 订单标志演示证据 } from './订单标志演示'
import { 计算订单标志 } from './订单标志模型'
import { 创建操作演示 } from './操作演示数据'
import { 创建推单出库快照, type 出库快照 } from '../仓配管理/三方仓出库模型'
import { 创建拆合发货演示 } from './拆合发货演示'
import { 创建拆分发货阶段演示 } from './拆分发货阶段演示'
import { 创建已发货详情演示 } from './已发货详情演示'
import { 创建拆单重拆详情演示 } from './拆单重拆详情演示'
import { 创建评价跟踪OMS演示 } from '../eBay评价/未收到评价OMS演示'
import { 创建取消申请OMS演示 } from '../eBay取消订单申请/关联OMS演示'
import { createMailReshipHistoryOrder } from '../eBay站内信/重发历史样例'
import { 关联人工发货订单号, 人工发货组完整阻断原因, 校验人工发货方案, 保存人工发货方案, 校验多组合并发货方案, 保存多组合并发货方案, type 拆合发货上下文 } from './拆合发货模型'
import { 核查发货仓库SKU, 查询人工方案库存 } from './拆合发货库存'
import { 是手工订单, 手工发货条件阻断 } from '../手工订单/来源规则'
import { 创建投保演示 } from './投保演示'
import { 创建手工订单演示 } from '../手工订单/演示数据'
import { 初始化订单处理人 } from './处理人模型'
import { 订单正在等单 } from './自动合单状态'
import { 共享规则 } from '../订单规则/演示会话'
import { 审单运费输入快照 } from '../订单规则/审单条件判定'
import { 准备包裹收件请求, 保存包裹收件请求, 创建包裹收件请求标识, 读取共同履约请求路由, 校验推仓请求收件资料, type 包裹收件请求准备 } from './请求收件准备'
import { Temu仓配分离试点 } from '../仓配管理/Temu仓配分离配置'
import { 读取仓渠道关联面单渠道, type 渠道配置 } from '../仓配管理/物流渠道配置'
import type { 面单渠道 } from '../仓配管理/面单渠道目录'
import { 查找Temu发货仓映射 } from '../仓配管理/平台物流模型'
import { platformServiceRows } from '../仓配管理/平台物流服务目录'
import { Temu本包平台已发货, Temu请求来源, Temu物流作废原因上限, Temu物流动作名称, 当前Temu推仓面单, 生成Temu模拟面单, 校验人工面单资料, type 人工面单资料, type Temu履约绑定, type Temu物流动作, type Temu推仓面单, type Temu物流单 } from './Temu仓配分离'

// 所有写操作只在本次浏览器会话内演示；订单详情与作业工作台引用同一主事实。
export const 演示路由: 订单路由[] = [
  { warehouse: '万邑通美西仓', warehouseProvider: '万邑通', warehouseAccount: '万邑通 · 北美主体', shippingChannel: 'USPS Ground Advantage', shippingChannelCode: 'WYT-USPS-GA', shippingChannelId: 'DEMO-CF-CHANNEL-WYT', labelMode: '仓配一体' },
  { warehouse: '谷仓美东仓', warehouseProvider: '谷仓', warehouseAccount: '谷仓 · 北美主体', shippingChannel: 'FedEx Home Delivery', shippingChannelCode: 'GC-FEDEX-HD', shippingChannelId: 'DEMO-CF-CHANNEL-GC', labelMode: '仓配一体' },
]

const 试点仓 = Temu仓配分离试点
const Temu演示路由: 订单路由 = {
  warehouse: 试点仓.warehouse, warehouseProvider: 试点仓.warehouseProvider, warehouseAccount: 试点仓.warehouseAccount,
  shippingChannel: 试点仓.channelName, shippingChannelCode: 试点仓.channelCode, shippingChannelId: 试点仓.channelId, labelMode: '仓配分离',
}

function 路由仓渠道(路由: 订单路由): 渠道配置 | undefined {
  const 匹配 = 渠道会话.value.filter(项 => 项.id === 路由.shippingChannelId && 项.provider === 路由.warehouseProvider && 项.account === 路由.warehouseAccount && 项.warehouse === 路由.warehouse && 项.code === 路由.shippingChannelCode)
  return 匹配.length === 1 ? 匹配[0] : undefined
}

function 渠道转路由(渠道: 渠道配置): 订单路由 {
  return { warehouse: 渠道.warehouse, warehouseProvider: 渠道.provider, warehouseAccount: 渠道.account,
    shippingChannel: 渠道.name, shippingChannelCode: 渠道.code, shippingChannelId: 渠道.id,
    labelMode: 渠道.temuSeparationEnabled && 渠道.labelMode === '仓配分离' ? '仓配分离' : '仓配一体' }
}

export function 当前待审核仓库物流(订单: 全渠道订单): 订单路由 | undefined {
  const 路由 = 订单.defaultRoute
  if (!路由) return
  const 渠道 = 路由仓渠道(路由)
  if (!渠道) return 路由
  const 当前 = 渠道转路由(渠道)
  if (当前.labelMode === '仓配分离' && 路由.labelChannelId) 当前.labelChannelId = 路由.labelChannelId
  return 当前
}

function 解析Temu履约绑定(订单: 全渠道订单, 路由: 订单路由): Temu履约绑定[] | string {
  const 包裹 = 订单.temuShippingDemo
  if (订单.platformCode !== 'Temu' || 订单.fulfillmentMode !== '自配送' || !包裹?.siteCode || 订单.manualShippingPlan) return '仓配分离原型仅适用于已准备包裹资料的 Temu 卖家自发货单包订单'
  if (![包裹.weightKg, 包裹.lengthCm, 包裹.widthCm, 包裹.heightCm].every(值 => Number.isFinite(值) && 值 > 0)) return '请先核实包裹实际重量和尺寸'
  const 渠道 = 路由仓渠道(路由)
  if (!渠道) return '仓渠道不存在或身份不唯一，请重新核对仓库物流'
  const 关联 = 读取仓渠道关联面单渠道(渠道).filter(项 => !项.siteCode || 项.siteCode === 包裹.siteCode)
  if (!关联.length) return '仓渠道未启用仓配分离，或未关联订单销售站点的面单渠道'
  const 三边 = [包裹.lengthCm, 包裹.widthCm, 包裹.heightCm].sort((a, b) => b - a)
  const 上限 = [渠道.maxLength, 渠道.maxWidth, 渠道.maxHeight]
  if ((渠道.countries.length && !渠道.countries.includes(订单.address.countryCode)) ||
      (渠道.minWeight != null && 包裹.weightKg < 渠道.minWeight) || (渠道.maxWeight != null && 包裹.weightKg > 渠道.maxWeight) ||
      上限.some((值, i) => 值 != null && 三边[i]! > 值)) return '当前地址或包裹重量尺寸超出所选仓渠道限制'
  const 平台仓 = 关联.some(项 => 项.type === '平台物流') ? 查找Temu发货仓映射(渠道, 订单.storeId, 包裹.siteCode) : undefined
  if (平台仓?.pushOrderToOpenPlatform === true) return '该 Temu 发货仓存在平台代推能力，当前直连仓演示不使用此路径'
  const 候选 = 关联.flatMap((项): Temu履约绑定[] => {
    const 平台服务 = 项.type === '平台物流'
    if (平台服务 && !平台仓) return []
    const 服务 = 平台服务 ? platformServiceRows.value.find(记录 => 记录.id === 项.id) : undefined
    return [{ shopId: 订单.storeId, siteCode: 包裹.siteCode, serviceId: 项.id,
      serviceName: 服务 ? `${服务.shippingCompanyName} · ${服务.shipLogisticsType}` : 项.name,
      warehouseId: 平台服务 ? 平台仓!.warehouseId : '', channelType: 项.type }]
  })
  return 候选.length ? 候选 : '该订单店铺或站点缺少有效授权，或没有唯一可购单的 Temu 发货仓映射'
}

export function 解析订单面单渠道(订单: 全渠道订单, 路由: 订单路由): 面单渠道[] | string {
  if (路由.labelMode !== '仓配分离') return []
  const 候选 = 解析Temu履约绑定(订单, 路由)
  return typeof 候选 === 'string' ? 候选 : 候选.map(项 => ({
    id: 项.serviceId, name: 项.serviceName, type: 项.channelType ?? '平台物流', siteCode: 项.siteCode,
  }))
}

export function 订单可选仓库物流(订单?: 全渠道订单): 订单路由[] {
  if (!订单) return 演示路由
  const 已有候选 = 演示路由.map(路由 => { const 渠道 = 路由仓渠道(路由); return 渠道 ? 渠道转路由(渠道) : 路由 })
  const Temu候选 = 订单.temuShippingDemo ? 渠道会话.value.filter(渠道 => 渠道.enabled && (渠道.id === 试点仓.channelId || 渠道.temuSeparationEnabled)).map(渠道转路由) : []
  return [...new Map([...已有候选, ...Temu候选].map(路由 => [路由.shippingChannelId, 路由])).values()]
    .filter(路由 => 路由.labelMode === '仓配一体' || typeof 解析Temu履约绑定(订单, 路由) !== 'string')
}

export function 创建作业样例(序号: number, 覆盖: Partial<全渠道订单> = {}): 全渠道订单 {
  const 原单 = structuredClone(全渠道订单模拟数据[0]!)
  return {
    ...原单,
    systemOrderNo: `OMS26091200${String(序号).padStart(4, '0')}`,
    platformOrderId: `DEMO-EB-260912-${序号}`,
    platformOrderNo: `DEMO-EB-260912-${序号}`,
    storeName: '北美汽配演示店',
    storeId: 'demo-ebay-us',
    professionalOrder: undefined,
    platformOrderStatus: 'NOT_STARTED',
    processingStatus: '待审核',
    defaultRoute: structuredClone(演示路由[序号 % 2]!),
    orderedAt: '2026-09-12 08:20:00 UTC+8',
    paidAt: '2026-09-12 08:21:00 UTC+8',
    createdAt: '2026-09-12 08:22:00 UTC+8',
    lastSyncedAt: '2026-09-12 09:00:00 UTC+8',
    platformUpdatedAt: undefined,
    shipByAt: '2026-09-13 18:00:00 UTC+8',
    shipByLabel: '09-13 18:00',
    urgency: '正常',
    tags: [],
    buyerExternalId: 'demo-buyer',
    items: [structuredClone(原单.items[0]!)],
    fulfillmentOrders: [],
    reviews: [],
    operationLogs: [{ operatedAt: '2026-09-12 09:00:00 UTC+8', operationType: '演示样例初始化', operationResult: '成功', operator: '原型演示', content: '虚构自配送订单已通过准入，等待审核；不会调用外部平台或仓库。' }],
    sync: { status: '待同步', normalizationStatus: '已标准化', latestAttempt: '—', message: '纯虚构原型样例；展示标准化与履约交互，不代表发生过真实平台同步。' },
    ...覆盖,
  }
}

const 待审样例 = [1, 2, 3, 4, 5].map((序号) => 创建作业样例(序号))
// 两笔独立的虚构仓库报价，固定为各自发货方案的整单结果。
for (const [index, amount] of ['8.50', '12.00'].entries()) {
  const order = 待审样例[index]!
  order.reviewFreightQuote = {
    orderNo: order.systemOrderNo, quoteId: `DEMO-REVIEW-QUOTE-${index + 1}`, status: '成功',
    inputSnapshot: 审单运费输入快照(order), totalAmount: amount, currencyCode: 'USD',
  }
}
待审样例[2]!.defaultRoute = undefined
待审样例[3]!.items[0]!.systemSku = undefined
待审样例[3]!.items[0]!.skuResolutionStatus = '缺失'
const 推单样例 = [6, 7, 8].map((序号) => {
  const 订单 = 创建作业样例(序号, { processingStatus: '待推单' })
  订单.reviews = [{ round: 1, type: '自动审核', triggerSource: '演示审核', status: '已通过', completedAt: '2026-09-12 09:05:00 UTC+8', decisionNote: '演示规则校验通过；默认路由已固化为履约快照。' }]
  订单.fulfillmentOrders = [{ fulfillmentOrderNo: `FL-DEMO-260912-${序号}`, status: '待执行', isActive: true, route: structuredClone(订单.defaultRoute!), plannedQuantity: 1, shippedQuantity: 0 }]
  return 订单
})
const 取消中样例 = 创建作业样例(9, { processingStatus: '异常', blockReason: '平台取消处理中（cancelStatus.cancelState=IN_PROGRESS）；已由待审核转入异常，停止后续发货，等待人工复核后操作不发货。', admissionReason: '订单已付款并进入待审核，后收到平台取消中更新转为异常；尚非最终取消。此为固定结果样例，实时增量与人工不发货操作尚未实现。', operationLogs: [{ operatedAt: '2026-09-14 09:00:00 UTC+8', operationType: '平台变化转异常（演示）', operationResult: '成功', operator: '原型演示', content: '待审核 → 异常：cancelStatus.cancelState 由 NONE_REQUESTED 变为 IN_PROGRESS；OMS 发货量为零，尚无仓库任务。等待人工复核，不伪造最终取消。' }] })
const 系统外样例 = 创建作业样例(10, { processingStatus: '不发货', platformOrderStatus: 'FULFILLED', noShipmentReason: 'EBAY_FULFILLED_OUTSIDE_OMS：系统外履约已确认，OMS 有效出库量为零，未结束执行已核查。' })
// 历史轮次为固定样例；后续执行读取当前规则，已发和剩余数量仍须另行核实。
const 部分履约待审样例 = 创建作业样例(11, {
  platformOrderStatus: 'IN_PROGRESS',
  processingStatus: '待审核',
  admissionReason: '首次下载样例：订单级 orderPaymentStatus=PAID，cancelState=NONE_REQUESTED，其他接入条件满足，已进入待审核。平台部分履约由审核规则拦截；人工解除与剩余范围处置尚未在原型实现。',
  items: structuredClone(全渠道订单模拟数据[0]!.items).map((商品, 索引) => ({ ...商品, externalLineId: `DEMO-LINE-PARTIAL-${索引 + 1}`, fulfillableQuantity: undefined })),
  reviews: [{ round: 1, type: '自动审核', triggerSource: '演示系统审核规则', status: '已拦截', completedAt: '2026-09-12 09:05:00 UTC+8', decisionNote: '命中用户配置规则：orderFulfillmentStatus=IN_PROGRESS。订单保持待审核，人工核实已履约范围及剩余数量前不得审核通过，不生成整单履约；本地仅演示规则命中结果。' }],
})
const 标发样例 = [1, 2, 3, 4, 5, 6].map((序号) => {
  const 后缀 = String(序号).padStart(2, '0')
  const 订单 = 创建作业样例(20 + 序号, { systemOrderNo: `OMS-DEMO-CF-${后缀}`, processingStatus: '已发货', platformOrderStatus: 序号 === 3 ? 'FULFILLED' : 'NOT_STARTED' })
  订单.fulfillmentOrders = [{ fulfillmentOrderNo: `FL-DEMO-CF-${后缀}`, status: '已发货', isActive: true, route: structuredClone(订单.defaultRoute!), plannedQuantity: 1, shippedQuantity: 1, trackingNumber: `DEMO-TRACK-CF-${后缀}`, shippedAt: '2026-09-12 09:30:00 UTC+8' }]
  订单.reviews = [{ round: 1, type: '自动审核', triggerSource: '演示审核', status: '已通过', completedAt: '2026-09-12 09:05:00 UTC+8', decisionNote: '演示审核通过，当前订单全部可履约数量已有有效仓库出库事实。' }]
  return 订单
})
const 操作样例 = 创建操作演示(创建作业样例)
const Temu平台面单演示单 = 创建作业样例(631, {
  systemOrderNo: 'OMS-DEMO-TEMU-LABEL-01', platformCode: 'Temu', platformOrderId: 'PO-DEMO-TEMU-LABEL-01', platformOrderNo: 'PO-DEMO-TEMU-LABEL-01',
  storeId: 试点仓.shopId, storeName: '优优家居跨境店', platformOrderStatus: '2', defaultRoute: { ...Temu演示路由 },
  orderedAt: '2026-12-09 08:20:00 UTC+8', paidAt: '2026-12-09 08:21:00 UTC+8', createdAt: '2026-12-09 08:22:00 UTC+8',
  lastSyncedAt: '2026-12-09 08:22:00 UTC+8', shipByAt: '2026-12-10 18:00:00 UTC+8', shipByLabel: '12-10 18:00',
  temuShippingDemo: { siteCode: 试点仓.siteCode, weightKg: 1.2, lengthCm: 28, widthCm: 20, heightCm: 12, result: '平台先显示已发货' },
  address: { ...全渠道订单模拟数据[0]!.address, fullName: 'Temu 演示收件人', addressLine1: '120 Demo Avenue', addressLine2: '', city: 'Los Angeles', postalCode: '90001' },
  items: ['折叠收纳盒', '桌垫'].map((名称, 序号) => ({ ...全渠道订单模拟数据[0]!.items[序号]!,
    externalLineId: `O-DEMO-TEMU-LABEL-0${序号 + 1}`, platformItemId: `TM-DEMO-${序号 + 1}`, platformSku: `TM-US-DEMO-${序号 + 1}`,
    platformItemTitle: 名称, platformVariant: '标准款', systemItemName: 名称, systemSku: `DEMO-TEMU-LABEL-0${序号 + 1}`,
    orderedQuantity: 2 - 序号, fulfillableQuantity: 2 - 序号,
  })),
})
function 创建Temu物流作业样例(序号: number, 阶段: '待下单' | '待核查' | '已确认未生效' | '可推仓'): 全渠道订单 {
  const 单 = structuredClone(Temu平台面单演示单)
  单.systemOrderNo = `OMS-DEMO-TEMU-LABEL-0${序号}`
  单.platformOrderId = 单.platformOrderNo = `PO-DEMO-TEMU-LABEL-0${序号}`
  单.processingStatus = '待推单'
  单.defaultRoute = { ...Temu演示路由, ...(序号 === 4 ? { labelChannelId: 试点仓.serviceId } : {}) }
  单.items = 单.items.map((行, index) => ({ ...行, externalLineId: `O-DEMO-TEMU-${序号}-0${index + 1}` }))
  const 时间 = `2026-12-09 09:0${序号}:00 UTC+8`
  单.reviews = [{ round: 1, type: '人工审核', triggerSource: '人工审核', status: '已通过', completedAt: 时间 }]
  const fulfillmentOrderNo = `FL-${单.systemOrderNo}-R1`
  const 履约: 履约单摘要 = { fulfillmentOrderNo, isActive: true, status: '待执行', route: { ...单.defaultRoute },
    plannedQuantity: 3, shippedQuantity: 0, items: 单.items.map(行 => ({ orderNo: 单.systemOrderNo, externalLineId: 行.externalLineId, quantity: 行.fulfillableQuantity! })) }
  const 服务 = platformServiceRows.value.find(项 => 项.id === 试点仓.serviceId)
  const 绑定 = { shopId: 单.storeId, siteCode: 试点仓.siteCode, serviceId: 试点仓.serviceId, warehouseId: 试点仓.temuWarehouseId,
    serviceName: 服务 ? `${服务.shippingCompanyName} · ${服务.shipLogisticsType}` : 'USPS · Ground Advantage' }
  // 待下单和确认未生效的样例允许在审核时选定的美国服务范围内，验证本次实际配置的渠道。
  const 下单候选 = 阶段 === '待下单' || 阶段 === '已确认未生效'
    ? platformServiceRows.value.filter(项 => 项.siteCode === 绑定.siteCode).map(项 => ({ ...绑定, serviceId: 项.id, serviceName: `${项.shippingCompanyName} · ${项.shipLogisticsType}` }))
    : [绑定]
  const no = `LO-${fulfillmentOrderNo}`
  const packageSn = `PKG-${fulfillmentOrderNo}`
  const trackingNumber = `TM-${fulfillmentOrderNo}`
  const 物流单: NonNullable<履约单摘要['temuLogistics']> = { no, binding: 阶段 === '待下单' && !单.defaultRoute.labelChannelId ? { ...绑定, serviceId: '', serviceName: '' } : 绑定, serviceOptions: 下单候选,
    status: 阶段 === '待下单' ? '待下单' : 阶段 === '可推仓' ? '下单成功' : '下单失败', phase: 阶段,
    createdAt: 时间, updatedAt: 时间, events: [{ time: 时间, action: '审核通过', result: '待下单', reason: '已固化本次仓路由、平台仓和候选平台渠道' }] }
  if (阶段 !== '待下单') {
    物流单.requestRef = `${no}-1`
    物流单.request = { source: Temu请求来源(单, 履约), channelId: `DEMO-CHANNEL-${fulfillmentOrderNo}` }
    物流单.replay = 阶段 === '待核查' ? '购单超时' : '平台先显示已发货'
    物流单.events.push({ time: 时间, action: '申请面单', result: 阶段 === '待核查' ? '待核查' : '已受理',
      reason: 阶段 === '待核查' ? '提交超时，须使用原申请编号核对' : '已提交购单请求', requestRef: 物流单.requestRef })
  }
  if (阶段 === '待核查') 物流单.reason = '提交超时，结果待核查。请同步下单结果。'
  if (阶段 === '已确认未生效') {
    物流单.reason = '平台已明确返回原购单未生效，未创建包裹或面单'
    物流单.events.push({ time: 时间, action: '查询购单', result: 阶段, reason: 物流单.reason, requestRef: 物流单.requestRef })
  }
  if (阶段 === '可推仓') {
    单.platformOrderStatus = '4'
    Object.assign(物流单, { packageSn, trackingNumber, platformShippedForPackage: packageSn, label: 生成Temu模拟面单(packageSn, trackingNumber) })
    物流单.events.push({ time: 时间, action: '查询购单', result: '购单成功', reason: '按原包取得运单及跟踪号' },
      { time: 时间, action: '取面单', result: '面单可用', reason: '已取得原包面单，等待推仓' })
  }
  履约.temuLogistics = 物流单
  单.fulfillmentOrders = [履约]
  return 单
}
const 拆分阶段样例 = 创建拆分发货阶段演示(创建作业样例, 演示路由)
export const 已发货详情样例 = 创建已发货详情演示(创建作业样例, 演示路由)
export const 评价跟踪OMS样例 = 创建评价跟踪OMS演示(创建作业样例, 演示路由)
export const 取消申请OMS样例 = 创建取消申请OMS演示(创建作业样例)
export const 操作核查证据 = ref({ ...操作样例.证据, ...拆分阶段样例.证据 })
export const 共享订单 = ref<全渠道订单[]>([
  ...structuredClone(全渠道订单模拟数据), ...待审样例, ...推单样例, 取消中样例, 系统外样例, 部分履约待审样例, ...标发样例,
  ...创建订单标志演示(创建作业样例),
  ...操作样例.订单,
  ...创建拆合发货演示(创建作业样例),
  ...拆分阶段样例.订单,
  ...已发货详情样例.订单,
  ...评价跟踪OMS样例.订单,
  ...取消申请OMS样例.订单,
  创建拆单重拆详情演示(创建作业样例, 演示路由),
  ...创建手工订单演示(演示路由[0]!),
  ...创建投保演示(创建作业样例, 演示路由[0]!),
  createMailReshipHistoryOrder(演示路由[0]!),
  Temu平台面单演示单,
  创建Temu物流作业样例(2, '待核查'), 创建Temu物流作业样例(3, '可推仓'),
  创建Temu物流作业样例(4, '待下单'), 创建Temu物流作业样例(5, '已确认未生效'),
  创建Temu物流作业样例(6, '待下单'), 创建Temu物流作业样例(7, '已确认未生效'),
  ...生成Temu沙盒订单(Temu沙盒快照),
])
// 固定样例完整组装后只保存一次分配依据；后续读取和 SKU 主数据变化均不重算存量。
for (const 订单 of 共享订单.value) {
  if (订单.prototypeSource !== 'temuSandbox') 初始化订单处理人(订单, '2026-11-13T00:00:00Z')
}

export interface 仓库执行 {
  temuLabel?: Temu推仓面单
  /** 首次本地推仓读取的投保要求，重试继续沿用。 */
  insuranceRequired?: boolean
  履约单号: string
  订单号: string[]
  出库单号: string
  三方仓出库单号?: string
  /** 来源明确返回的物流业务编号；与仓单号、跟踪号独立，缺失不补。 */
  externalLogisticsOrderNo?: string
  状态: '下单中' | '下单失败' | '待出库' | '出库异常' | '已出库' | '取消中' | '已取消'
  待核查: boolean
  原因: string
  更新时间: string
  出库快照?: 出库快照
  /** 每次确已提交的本地请求快照；已提交／待核查的请求不重算或覆盖。 */
  收件请求历史?: 包裹收件请求准备[]
  出库事实?: { planned: number | null; shipped: number | null; tracking: string | null; shippedAt: string | null }
}
export const 仓库执行记录 = ref<仓库执行[]>(共享订单.value.flatMap((订单) => 订单.fulfillmentOrders
  .filter((履约) => 履约.isActive && ['执行中', '已发货'].includes(履约.status))
  .map((履约) => ({ 履约单号: 履约.fulfillmentOrderNo, 订单号: [订单.systemOrderNo], 出库单号: `OUT-${履约.fulfillmentOrderNo}`, 三方仓出库单号: `WH-DEMO-${履约.fulfillmentOrderNo}`, 状态: 履约.status === '已发货' ? '已出库' as const : '待出库' as const, 待核查: false, 原因: 履约.shippedQuantity > 0 && 履约.shippedQuantity < 履约.plannedQuantity ? '已部分出库；剩余范围暂停，状态及恢复规则待确认。' : '', 更新时间: 履约.fulfillmentOrderNo === 'FL-DEMO-FLAG-08' ? '2026-09-12 09:35:00 UTC+8' : '2026-09-12 09:00:00 UTC+8' }))))
仓库执行记录.value.push({ 履约单号: 'FL-DEMO-260912-7', 订单号: [推单样例[1]!.systemOrderNo], 出库单号: 'OUT-DEMO-260912-7', 状态: '下单失败', 待核查: false, 原因: '仓库明确拒绝：当前账号未开通所选渠道。修复账号与渠道配置后再重试。', 更新时间: '2026-09-12 09:08:00 UTC+8' }, { 履约单号: 'FL-DEMO-260912-8', 订单号: [推单样例[2]!.systemOrderNo], 出库单号: 'OUT-DEMO-260912-8', 状态: '下单中', 待核查: true, 原因: '请求超时，仓库是否已建单尚待核查；不可重复推仓。', 更新时间: '2026-09-12 09:09:00 UTC+8' })
仓库执行记录.value = 仓库执行记录.value.filter(项 => !项.履约单号.startsWith('FL-DEMO-OP-') && !项.履约单号.startsWith('FL-DEMO-ACTION-') && !项.履约单号.startsWith('FL-DEMO-SPLIT-STAGE-') && !项.履约单号.startsWith('FL-DEMO-DETAIL-') && !项.履约单号.startsWith('FL-DEMO-AWAIT-') && !项.履约单号.startsWith('FL-DEMO-CXL-'))
仓库执行记录.value.push(...操作样例.执行)
仓库执行记录.value.push(...拆分阶段样例.执行)
仓库执行记录.value.push(...已发货详情样例.执行)
仓库执行记录.value.push(...评价跟踪OMS样例.执行)
仓库执行记录.value.push(...取消申请OMS样例.执行)
export const 预置仓库评审执行身份: readonly string[] = Object.freeze(仓库执行记录.value.filter(执行 => !执行.履约单号.startsWith('FL-DEMO-SPLIT-STAGE-') && !执行.履约单号.startsWith('FL-DEMO-DETAIL-') && !执行.履约单号.startsWith('FL-DEMO-AWAIT-') && !执行.履约单号.startsWith('FL-DEMO-CXL-')).map(执行 => JSON.stringify([执行.出库单号, 执行.履约单号])))

// 既有固定虚构样例的数量来自初始化时明确给定的履约摘要；只认领唯一出库路径一次。
// 后续履约改路由、改组成或出现另一历史仓单，不覆盖该出库对象的原有事实。
for (const 执行 of 仓库执行记录.value) {
  const 同履约路径 = new Set(仓库执行记录.value.filter(项 => 项.履约单号 === 执行.履约单号).map(项 => 项.出库单号))
  const 履约 = 共享订单.value.find(项 => 项.systemOrderNo === 执行.订单号[0])?.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 执行.履约单号)
  if (同履约路径.size === 1 && 履约) 执行.出库事实 = { planned: 履约.plannedQuantity, shipped: 履约.shippedQuantity, tracking: 履约.trackingNumber || null, shippedAt: 履约.shippedAt || null }
}

const 物流商单号样例 = 仓库执行记录.value.find(执行 => 执行.出库单号 === 'OUT-FL-DEMO-CF-01')
if (物流商单号样例) 物流商单号样例.externalLogisticsOrderNo = 'DEMO-LOGISTICS-20261012-001'

export const 演示库存 = ref<Record<string, '充足' | '不足' | '结果未知'>>({ [待审样例[4]!.systemOrderNo]: '结果未知' })
Object.assign(演示库存.value, 操作样例.库存)
export const 订单版本 = ref<Record<string, number>>({})
export function 当前版本(订单号: string) { return 订单版本.value[订单号] ?? 1 }
export function 演示时间() { return `${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC` }
export function 记录操作(订单: 全渠道订单, 类型: string, 内容: string, 成功 = true, 操作人 = '演示操作员') {
  订单.operationLogs.push({ operatedAt: 演示时间(), operationType: 类型, operationResult: 成功 ? '成功' : '失败', operator: 操作人, content: 内容 })
  订单版本.value[订单.systemOrderNo] = 当前版本(订单.systemOrderNo) + 1
}

export function 人工发货上下文(): 拆合发货上下文 {
  return { 订单: 共享订单.value, 仓库执行: 仓库执行记录.value, 当前版本, 记录操作, 当前时间: 演示时间, 可选路由: 演示路由, 库存检查: 方案 => 方案.kind === '拆分发货' ? 查询人工方案库存(方案, 共享订单.value).reasons : [] }
}

function 可发数量有效(订单: 全渠道订单): boolean {
  return 订单.items.every(行 => Number.isSafeInteger(行.orderedQuantity) && 行.orderedQuantity > 0 && Number.isSafeInteger(行.fulfillableQuantity) && 行.fulfillableQuantity! >= 0 && 行.fulfillableQuantity! <= 行.orderedQuantity) && 订单.items.some(行 => 行.fulfillableQuantity! > 0)
}

export function 审核资格原因(订单: 全渠道订单): string {
  if (订单.ruleSplitDraft) return '拆分结果尚未完成逐包分仓，请先完成分仓再审核'
  if (订单正在等单(订单.systemOrderNo)) return '订单正在等单，请先结束合单等待；放单后仍须完成分仓及发货条件校验'
  if (订单.initialReviewPending) return '平台新单尚未完成首轮审单规则，请先完成首轮处理'
  if (订单.fulfillmentMode !== '自配送' || 订单.processingStatus !== '待审核') return '当前对象不在待审核自配送队列'
  if (订单.reviews.some(记录 => 记录.status === '审核中')) return '本轮审核尚未结束，请查看当前结果'
  if (!是手工订单(订单) && 订单.platformCode === 'eBay' && 订单.platformOrderStatus === 'IN_PROGRESS' &&
    (操作核查证据.value[订单.systemOrderNo]?.剩余已核实 !== true || !可发数量有效(订单))) return '请先人工核实已履约范围和剩余数量，不能按整单重复发货'
  return ''
}

function 审核单项阻断原因(订单: 全渠道订单, 库存: string = '充足'): string[] {
  const 原因: string[] = 手工发货条件阻断(订单, 共享订单.value, 仓库执行记录.value)
  const 资格 = 审核资格原因(订单)
  if (资格) 原因.push(资格)
  if (订单.blockReason || 订单.cancelledAt) 原因.push(订单.blockReason || '已确认最终取消，禁止继续履约')
  const 核查 = 操作核查证据.value[订单.systemOrderNo]
  if (!是手工订单(订单) && 核查?.平台允许 === false) 原因.push('当前平台付款或取消状态不满足发货条件，请先核实订单')
  if (核查?.剩余已核实 === false || 核查?.范围已核清 === false || 核查?.范围无重叠 === false) 原因.push('该订单需逐单人工核实剩余范围及其他发货路径')
  if (核查?.发货资料有效 === false || 核查?.路由适用 === false) 原因.push('当前商品、收件或仓库物流资料不满足发货要求')
  // paidAt 仅用于展示，不能代替当前 Order.orderPaymentStatus。
  // 本工作台只接收已准入六态；准入前非 PAID 不进入，准入后非 PAID 更新先由平台适配链路转为异常。
  if (订单.items.some((行) => 行.skuResolutionStatus !== '成功' || !行.systemSku?.trim())) 原因.push('SKU 映射未完整识别；请由中台商品资料责任方处理')
  if (![订单.address.fullName, 订单.address.countryCode, 订单.address.addressLine1].every(项 => 项?.trim())) 原因.push('收件人、收货国家或详细地址缺失')
  const 当前路由 = 当前待审核仓库物流(订单)
  if (!订单.manualShippingPlan) {
    const 路由 = 当前路由
    if (!路由?.warehouse?.trim()) 原因.push('未分配发货仓库，请先修改仓库物流')
    if (!路由?.warehouseProvider?.trim() || !路由.warehouseAccount?.trim()) 原因.push('仓储服务商或仓库账号缺失')
    if (!路由?.shippingChannel?.trim() || !路由.shippingChannelCode?.trim()) 原因.push('未分配物流渠道或渠道代码缺失，请先修改仓库物流')
  }
  // 拆分方案按包校验库存时已经逐行验证仓库 SKU；普通和合并发货按本次实际仓库账号取配对。
  if (订单.manualShippingPlan?.kind !== '拆分发货') {
    const 路由 = 订单.manualShippingPlan?.packages[0]?.route ?? 当前路由
    if (路由?.warehouse && 路由.warehouseProvider && 路由.warehouseAccount) {
      for (const 行 of 订单.items.filter(行 => 行.systemSku && 行.skuResolutionStatus === '成功' && (行.fulfillableQuantity ?? 0) > 0)) {
        const 结果 = 核查发货仓库SKU(路由, 行.systemSku!)
        if (结果.reason) 原因.push(`${行.systemSku}：${结果.reason}`)
      }
    }
  }
  const 标志 = 计算订单标志(订单, 订单标志演示证据).filter(项 => 项.code === 'REFUND' || 项.code === 'CANCEL')
  if (标志.length) 原因.push(`当前订单含${标志.map(项 => `“${项.text}”`).join('、')}标志，默认不允许审核通过，请先核实退款或取消事实`)
  if (!订单.manualShippingPlan && 当前路由?.labelMode === '仓配分离') {
    const 绑定 = 解析Temu履约绑定(订单, 当前路由)
    if (typeof 绑定 === 'string') 原因.push(绑定)
    else if (当前路由.labelChannelId && !绑定.some(项 => 项.serviceId === 当前路由.labelChannelId)) 原因.push('预选面单渠道对本单已不可用，请重新选择')
    if (订单.platformOrderStatus !== '2') 原因.push('仓配分离履约须在平台仍待发货时开始审核')
  }
  if (订单.manualShippingPlan?.packages.some(包 => 路由仓渠道(包.route)?.temuSeparationEnabled)) 原因.push('拆合发货方案中的仓渠道已切换至仓配分离，请重新选择适用渠道')
  if (订单.manualShippingPlan?.kind !== '拆分发货' && 库存 !== '充足') 原因.push(`中台库存${库存}；本轮不允许审核通过`)
  if (订单.fulfillmentOrders.some((履约) => 履约.isActive)) 原因.push('已有有效履约路径，禁止重复生成')
  if (!可发数量有效(订单)) 原因.push('可履约数量缺失或不合法')
  if (订单.fulfillmentOrders.some(项 => !Number.isInteger(项.shippedQuantity) || 项.shippedQuantity !== 0 || 项.status === '已发货' || 项.shippedAt)) 原因.push('历史实际出库未核清，禁止整单重复发货')
  const 履约号 = new Set(订单.fulfillmentOrders.map(项 => 项.fulfillmentOrderNo))
  const 原执行 = 仓库执行记录.value.filter(项 => 项.订单号.includes(订单.systemOrderNo) || 履约号.has(项.履约单号))
  if (原执行.some(项 => 项.待核查 || !['下单失败', '已取消'].includes(项.状态) || !履约号.has(项.履约单号))) 原因.push('已有其他发货路径或历史仓库请求结果未明，请先核查')
  if (原执行.some(项 => 项.订单号.some(号 => 号 !== 订单.systemOrderNo)) || 共享订单.value.some(项 => 项.systemOrderNo !== 订单.systemOrderNo && 项.fulfillmentOrders.some(履约 => 履约号.has(履约.fulfillmentOrderNo)))) 原因.push('历史关联共享履约，需专项核实后再审核')
  return 原因
}

export function 审核阻断原因(订单: 全渠道订单, 库存: string = '充足'): string[] {
  if (!订单.manualShippingPlan) return 审核单项阻断原因(订单, 库存)
  const 方案 = 订单.manualShippingPlan
  const 来源 = 共享订单.value.filter(单 => 方案.orderNos.includes(单.systemOrderNo))
  const 当前渠道阻断: string[] = []
  if (方案.kind === '拆分发货' && 方案.createdByRule) for (const [index, parcel] of 方案.packages.entries()) {
    const matches = 渠道会话.value.filter(channel => channel.id === parcel.route.shippingChannelId)
    const channel = matches[0]
    if (matches.length !== 1 || !channel?.enabled || channel.labelMode !== '仓库回传' || channel.provider !== parcel.route.warehouseProvider || channel.account !== parcel.route.warehouseAccount || channel.warehouse !== parcel.route.warehouse || channel.code !== parcel.route.shippingChannelCode || channel.name !== parcel.route.shippingChannel) 当前渠道阻断.push(`包裹 ${index + 1} 的物流渠道已停用、失效或身份发生变化，请重新核实仓库物流`)
  }
  return [...new Set([...当前渠道阻断, ...校验人工发货方案(人工发货上下文(), 方案), ...来源.flatMap(单 => 审核单项阻断原因(单, 单.systemOrderNo === 订单.systemOrderNo ? 库存 : 演示库存.value[单.systemOrderNo] ?? '充足').map(原因 => `${单.systemOrderNo}：${原因}`))])]
}

export { 是未匹配审单异常 }
export const 专项人工审核权限 = ref(true)

export function 是售后重发订单(单: 全渠道订单): boolean {
  return 单.orderType === '手工订单' && 单.manualOrder?.scenario === '售后补寄' && Boolean(单.manualOrder.afterSaleNo)
}

/** 仅允许未匹配异常重新进入审单；普通资料缺项由后续发货条件判断，不能借此解除其他异常。 */
export function 未匹配异常重跑阻断原因(订单: 全渠道订单): string[] {
  if (!是未匹配审单异常(订单)) return ['仅未匹配到审单规则的异常订单可以自动重跑']
  const 原因: string[] = []
  const 核查 = 操作核查证据.value[订单.systemOrderNo]
  if (是售后重发订单(订单)) 原因.push('售后重发订单须人工审核')
  if (订单.blockReason || 订单.cancelledAt) 原因.push(订单.blockReason || '已确认最终取消，不能自动恢复审单')
  if (!是手工订单(订单) && 核查?.平台允许 === false) 原因.push('当前平台付款或取消状态不允许自动恢复审单')
  const 标志 = 计算订单标志(订单, 订单标志演示证据).filter(项 => 项.code === 'REFUND' || 项.code === 'CANCEL')
  if (标志.length) 原因.push('当前存在退款或取消标志，请人工核查')
  if (!可发数量有效(订单) || 核查?.剩余已核实 === false || 核查?.范围已核清 === false || 核查?.范围无重叠 === false) 原因.push('真实待发范围或数量尚未核清，请人工处理')
  if (!是手工订单(订单) && 订单.platformCode === 'eBay' && 订单.platformOrderStatus === 'IN_PROGRESS' && 核查?.剩余已核实 !== true) 原因.push('部分履约的剩余范围须先人工核实')
  if (订单.fulfillmentOrders.some(项 => 项.isActive)) 原因.push('已有有效履约路径，请人工核查后处理')
  if (核查?.零出库已核实 === false || 订单.fulfillmentOrders.some(项 => !Number.isInteger(项.shippedQuantity) || 项.shippedQuantity !== 0 || 项.status === '已发货' || 项.shippedAt)) 原因.push('历史实际出库未核清，不能自动恢复审单')
  const 履约号 = new Set(订单.fulfillmentOrders.map(项 => 项.fulfillmentOrderNo))
  const 执行 = 仓库执行记录.value.filter(项 => 项.订单号.includes(订单.systemOrderNo) || 履约号.has(项.履约单号))
  if (执行.some(项 => 项.待核查 || !['下单失败', '已取消'].includes(项.状态) || !履约号.has(项.履约单号))) 原因.push('原仓库执行未结束或结果未明，请先人工核查')
  if (执行.some(项 => 项.出库事实 && (!Number.isInteger(项.出库事实.shipped) || 项.出库事实.shipped !== 0))) 原因.push('原仓库存在出库事实或出库数量未知，请先核清剩余范围')
  if (关联人工发货订单号(人工发货上下文(), [订单.systemOrderNo]).length !== 1 ||
    执行.some(项 => 项.订单号.some(号 => 号 !== 订单.systemOrderNo)) ||
    共享订单.value.some(项 => 项.systemOrderNo !== 订单.systemOrderNo && 项.fulfillmentOrders.some(履约 => 履约号.has(履约.fulfillmentOrderNo)))) 原因.push('关联共享发货路径，请先处理合并安排并核清全部来源')
  // 手工订单继续使用其本单付款及关联原单防重发保护，不借平台异常重跑绕过。
  原因.push(...手工发货条件阻断(订单, 共享订单.value, 仓库执行记录.value))
  return [...new Set(原因)]
}

export function 专项人工审核阻断原因(订单: 全渠道订单): string[] {
  if (!专项人工审核权限.value) return ['当前操作人无人工审核权限']
  if (!是未匹配审单异常(订单)) return ['仅未匹配到审单规则的异常订单可办理专项人工审核']
  if (是售后重发订单(订单)) return ['售后重发须在待审核队列人工审核']
  const 上下文 = 人工发货上下文()
  if (关联人工发货订单号(上下文, [订单.systemOrderNo]).length !== 1) return ['该单属于合并发货安排，请先撤销原方案，再逐单审核']
  // 仅在预检副本中进入现有审核校验。原单一直保留在异常，直至审核和履约都成功。
  const 预检单: 全渠道订单 = { ...订单, processingStatus: '待审核' }
  const 原因 = 审核单项阻断原因(预检单, 演示库存.value[订单.systemOrderNo] ?? '充足')
  if (操作核查证据.value[订单.systemOrderNo]?.零出库已核实 === false) 原因.push('历史实际出库未核清，请先核实')
  if (订单.manualShippingPlan) {
    const 预检上下文 = { ...上下文, 订单: 上下文.订单.map(单 => 单.systemOrderNo === 订单.systemOrderNo ? 预检单 : 单) }
    原因.push(...校验人工发货方案(预检上下文, 订单.manualShippingPlan))
  }
  return [...new Set(原因)]
}

export interface 命令结果 { 成功: boolean; 信息: string; 对象号?: string; 待核查?: boolean }
export type 规则轮次来源 = '立即执行' | '定时执行' | '新单首轮'
export type 规则分流结果 = NonNullable<审核记录['ruleOutcome']>

export function 记录审核结论(单: 全渠道订单, 类型: 审核记录['type'], 来源: string, 通过: boolean, 摘要: string, 分类?: 规则分流结果) {
  单.reviews.push({ round: Math.max(0, ...单.reviews.map(项 => 项.round)) + 1, type: 类型, triggerSource: 来源, status: 通过 ? '已通过' : '已拦截', decisionNote: 摘要, completedAt: 演示时间(), ...(分类 && { ruleOutcome: 分类 }) })
  记录操作(单, 来源 === '手动审核' ? '审核' : 来源, 摘要, 通过, 类型 === '自动审核' ? '规则执行器' : '演示操作员')
}

export function 执行演示审核(订单号: string, 期望版本: number, 审核说明 = '', 来源版本?: Record<string, number>): 命令结果 {
  return 提交审核轮次(订单号, 期望版本, 审核说明, 来源版本)
}

export function 执行异常人工审核(订单号: string, 期望版本: number, 审核说明 = ''): 命令结果 {
  return 提交审核轮次(订单号, 期望版本, 审核说明, undefined, undefined, true)
}

export function 提交审核轮次(订单号: string, 期望版本: number, 审核说明: string, 来源版本?: Record<string, number>, 规则轮次?: { 来源: 规则轮次来源; 命中说明: string; 邮编拦截?: string[] }, 专项 = false): 命令结果 {
  const 审核类型 = 规则轮次 ? '自动审核' : '人工审核'
  const 触发来源 = 规则轮次 ? `${规则轮次.来源}审单规则` : 专项 ? '发货审核失败人工审核' : '手动审核'
  const 订单 = 共享订单.value.find(项 => 项.systemOrderNo === 订单号)
  if (!订单) return { 成功: false, 信息: '订单不存在，请刷新列表' }
  if (专项 && (!专项人工审核权限.value || !是未匹配审单异常(订单))) return { 成功: false, 信息: 专项人工审核阻断原因(订单).join('；') }
  if (当前版本(订单号) !== 期望版本) {
    const 原因 = 专项 ? 专项人工审核阻断原因(订单) : []
    return { 成功: false, 信息: ['订单已变化，请重新打开预检后提交', ...原因].join('；') }
  }
  if (审核说明.trim().length > 2000) return { 成功: false, 信息: '审核说明最多 2000 字符' }
  const 方案 = 订单.manualShippingPlan
  const 来源号 = 关联人工发货订单号(人工发货上下文(), [订单号])
  const 来源 = 共享订单.value.filter(单 => 来源号.includes(单.systemOrderNo))
  if (规则轮次 && 来源.some(是售后重发订单)) return { 成功: false, 信息: '售后重发订单须人工审核，请在订单处理中核对后审核' }
  if (来源.some(单 => 订单正在等单(单.systemOrderNo))) return { 成功: false, 信息: '来源订单正在等单或等待整组分仓，请先完成合单放单及分仓，再重新审核' }
  if (!专项) {
    const 关联错误 = 人工发货组完整阻断原因(人工发货上下文(), 来源号)
    if (关联错误.length) return { 成功: false, 信息: 关联错误.join('；') }
    if (来源.length !== 来源号.length || 来源.some(单 => 单.processingStatus !== '待审核' || 单.fulfillmentMode !== '自配送')) return { 成功: false, 信息: ['全部来源必须处于待审核自配送队列，不能重复审核或部分通过', ...来源.map(单 => 单.blockReason)].filter(Boolean).join('；') }
    if (来源.some(单 => 单.reviews.some(项 => 项.status === '审核中'))) return { 成功: false, 信息: '本轮审核尚未结束，请查看当前结果' }
    if (来源.some(单 => (来源版本?.[单.systemOrderNo] ?? (来源.length === 1 ? 期望版本 : undefined)) !== 当前版本(单.systemOrderNo))) return { 成功: false, 信息: '全部来源订单版本尚未确认或已变化，请重新打开审核窗口' }
    if (!规则轮次) {
      const 资格 = 来源.map(审核资格原因).find(Boolean)
      if (资格) return { 成功: false, 信息: 资格 }
    }
  }
  const 原因 = 专项 ? 专项人工审核阻断原因(订单) : 审核阻断原因(订单, 演示库存.value[订单号] ?? '充足')
  if (规则轮次?.邮编拦截) 原因.push(...规则轮次.邮编拦截)
  const 通过 = !原因.length
  const 摘要 = [规则轮次?.命中说明, 方案 && `${方案.kind}方案 ${方案.id}；全部来源：${来源号.join('、')}。`, 通过
    ? `审核已通过，已生成${方案 ? 方案.packages.length : 1}张履约单并固化仓库及物流渠道，进入待推单。`
    : `审核未通过：${原因.join('；')}。订单保留${专项 ? '异常' : '待审核'}。`, 审核说明.trim() && `审核说明：${审核说明.trim()}`].filter(Boolean).join('')
  const 新履约 = new Map<string, 履约单摘要>()
  // 同一拆合方案退回重审时保留旧履约和它的投保决定，新单使用未占用的履约号。
  const 已有编号 = new Set(来源.flatMap(单 => 单.fulfillmentOrders.map(项 => 项.fulfillmentOrderNo)))
  const 包裹编号 = 方案?.packages.map((_, index) => {
    const 首次号 = `FL-${方案.id}-${index + 1}`
    let 号 = 首次号
    for (let 轮 = 2; 已有编号.has(号); 轮 += 1) 号 = `${首次号}-R${轮}`
    return 号
  })
  // 专项入口始终只提交当前单；共享方案须先撤销，失败不会给其他来源写入审核或履约。
  for (const 单 of 专项 ? [订单] : 来源) {
    记录审核结论(单, 审核类型, 触发来源, 通过, 摘要, 规则轮次 ? (通过 ? '审核通过' : '发货条件拦截') : undefined)
    if (!通过) continue
    if (方案) {
      for (const [索引, 包裹] of 方案.packages.entries()) {
        if (!包裹.items.some(行 => 行.orderNo === 单.systemOrderNo)) continue
        const 履约: 履约单摘要 = { fulfillmentOrderNo: 包裹编号![索引]!, status: '待执行', isActive: true, route: { ...包裹.route }, plannedQuantity: 包裹.items.reduce((总, 行) => 总 + 行.quantity, 0), shippedQuantity: 0, items: 包裹.items.map(行 => ({ ...行 })), manualPlanId: 方案.id }
        单.fulfillmentOrders.push(履约)
        新履约.set(履约.fulfillmentOrderNo, 履约)
      }
    } else {
      const 当前路由 = 当前待审核仓库物流(单)!
      const 履约: 履约单摘要 = { fulfillmentOrderNo: `FL-${单.systemOrderNo}-R${单.reviews.length}`, status: '待执行', isActive: true, route: { ...当前路由 }, plannedQuantity: 单.items.reduce((总, 行) => 总 + 行.fulfillableQuantity!, 0), shippedQuantity: 0,
        items: 单.items.filter(行 => (行.fulfillableQuantity ?? 0) > 0).map(行 => ({ orderNo: 单.systemOrderNo, externalLineId: 行.externalLineId, quantity: 行.fulfillableQuantity! })) }
      if (履约.route.labelMode === '仓配分离') {
        const 候选 = 解析Temu履约绑定(单, 履约.route)
        if (typeof 候选 !== 'string' && 候选.length) {
          const 时间 = 演示时间()
          履约.temuLogistics = { no: `LO-${履约.fulfillmentOrderNo}`, status: '待下单', phase: '待下单',
            binding: 候选.find(项 => 项.serviceId === 履约.route.labelChannelId) ?? (候选.length === 1 ? 候选[0]! : { ...候选[0]!, serviceId: '', serviceName: '', channelType: undefined }), serviceOptions: 候选,
            createdAt: 时间, updatedAt: 时间, events: [{ time: 时间, action: '审核通过', result: '待下单', reason: '已固化本次仓路由和可选面单渠道' }] }
        }
      }
      if (单.defaultRoute?.labelMode !== 当前路由.labelMode) 单.defaultRoute = { ...当前路由 }
      单.fulfillmentOrders.push(履约)
      新履约.set(履约.fulfillmentOrderNo, 履约)
    }
    delete 单.reviewExceptionCode
    单.processingStatus = '待推单'
  }
  for (const 包 of 新履约.values()) {
    const 来源号集合 = new Set(包.items?.map(行 => 行.orderNo))
    保存包裹投保(包, 来源.filter(单 => 来源号集合.has(单.systemOrderNo)), 演示时间())
  }
  return { 成功: 通过, 信息: 摘要, 对象号: 通过 ? 订单.fulfillmentOrders[订单.fulfillmentOrders.length - 1]?.fulfillmentOrderNo : undefined }
}

/** 同步预检后保存并审核；任何前置失败均保留旧方案，不推仓。 */
export function 执行演示保存并审核(方案: 人工发货方案, 来源版本: Record<string, number>): 命令结果 {
  if (方案.orderNos.some(号 => !Number.isInteger(来源版本[号]) || 来源版本[号] !== 当前版本(号))) return { 成功: false, 信息: '全部来源订单版本尚未确认或已变化；本次未保存方案或提交审核，请重新打开' }
  const 上下文 = 人工发货上下文()
  const 来源 = 共享订单.value.filter(单 => 方案.orderNos.includes(单.systemOrderNo))
  const 原因 = [...校验人工发货方案(上下文, 方案), ...来源.flatMap(单 => 审核单项阻断原因({ ...单, manualShippingPlan: 方案 }, 演示库存.value[单.systemOrderNo] ?? '充足').map(原因项 => `${单.systemOrderNo}：${原因项}`))]
  if (原因.length) return { 成功: false, 信息: `方案未保存，未提交审核：${[...new Set(原因)].join('；')}` }
  const 保存 = 保存人工发货方案(上下文, 方案, 来源版本)
  if (!保存.成功) return { 成功: false, 信息: `方案未保存，未提交审核：${保存.信息}` }
  const 新版本 = Object.fromEntries(方案.orderNos.map(号 => [号, 当前版本(号)]))
  const 审核 = 执行演示审核(方案.orderNos[0]!, 当前版本(方案.orderNos[0]!), '保存并审核订单', 新版本)
  if (!审核.成功) return { ...审核, 成功: false, 信息: `方案已保存，审核未通过；来源订单保留待审核：${审核.信息}` }
  return { ...审核, 成功: true, 信息: `方案已保存并审核通过，${方案.orderNos.length} 张来源订单进入待推单，生成 ${方案.packages.length} 张履约单；本次未推仓` }
}

/** 全组选定方案先纯预检；任何来源不通过都不保存或提交其他组的审核。 */
export function 执行演示合并保存并审核(方案列表: 人工发货方案[], 来源版本: Record<string, number>): 命令结果 {
  const 上下文 = 人工发货上下文()
  const 原因 = 校验多组合并发货方案(上下文, 方案列表, 来源版本)
  for (const [索引, 方案] of 方案列表.entries()) {
    const 来源 = 共享订单.value.filter(单 => 方案.orderNos.includes(单.systemOrderNo))
    for (const 单 of 来源) {
      原因.push(...审核单项阻断原因({ ...单, manualShippingPlan: 方案 }, 演示库存.value[单.systemOrderNo] ?? '充足').map(项 => `第 ${索引 + 1} 组 ${单.systemOrderNo}：${项}`))
    }
  }
  if (原因.length) return { 成功: false, 信息: `合并方案未保存，未提交审核：${[...new Set(原因)].join('；')}` }
  const 保存 = 保存多组合并发货方案(上下文, 方案列表, 来源版本)
  if (!保存.成功) return { 成功: false, 信息: `合并方案未保存，未提交审核：${保存.信息}` }
  // 同一同步命令中，各组来源互不重叠；全部条件已在任何保存和审核之前复验。
  for (const 方案 of 方案列表) {
    const 新版本 = Object.fromEntries(方案.orderNos.map(号 => [号, 当前版本(号)]))
    const 审核 = 执行演示审核(方案.orderNos[0]!, 当前版本(方案.orderNos[0]!), '合并发货保存并审核', 新版本)
    if (!审核.成功) return { ...审核, 成功: false, 信息: `合并方案已保存，审核结果需核实：${审核.信息}` }
  }
  const 来源数 = 方案列表.reduce((总, 方案) => 总 + 方案.orderNos.length, 0)
  return { 成功: true, 信息: `已保存并审核 ${方案列表.length} 组合并发货方案，${来源数} 张来源订单进入待推单，生成 ${方案列表.length} 张共享履约单；本次未推仓` }
}

function Temu购单候选结果(订单: 全渠道订单, 履约: 履约单摘要): Temu履约绑定[] | string {
  const 单 = 履约.temuLogistics
  if (!单) return '缺少物流下单记录'
  const 当前候选 = 解析Temu履约绑定(订单, 履约.route)
  if (typeof 当前候选 === 'string') return 当前候选
  const 审核候选 = 单.serviceOptions ?? [单.binding]
  const 有效候选 = 当前候选.filter(项 => 审核候选.some(原 => 原.serviceId === 项.serviceId &&
    原.shopId === 项.shopId && 原.siteCode === 项.siteCode && 原.warehouseId === 项.warehouseId &&
    (原.channelType ?? '平台物流') === (项.channelType ?? '平台物流')))
  return 有效候选.length ? 有效候选 : '审核后的发货仓或关联面单渠道已变更，请重新确认履约'
}

export function 读取Temu购单渠道候选(订单: 全渠道订单, 履约: 履约单摘要): Temu履约绑定[] {
  const 结果 = Temu购单候选结果(订单, 履约)
  return typeof 结果 === 'string' ? [] : 结果
}

export function 预检Temu物流动作(订单: 全渠道订单, 履约: 履约单摘要, 动作: Temu物流动作, serviceId?: string): string {
  const 单 = 履约.temuLogistics
  if (!单 || !履约.isActive || 履约.route.labelMode !== '仓配分离') return '物流单或有效履约已变化，请刷新后核实'
  if (动作 === '查询购单') return 单.requestRef && ['待查询', '待核查'].includes(单.phase) ? '' : '当前没有需要查询的购单请求'
  if (动作 === '重新下单' || 动作 === '作废') {
    if (单.phase === '待核查') return '原购单结果待核查，请先同步下单结果'
    if (单.phase !== '已确认未生效' || 单.status !== '下单失败' || !单.requestRef || !单.request ||
      单.packageSn || 单.trackingNumber || 单.label || 单.platformShippedForPackage) return '仅原下单已确认未生效且未生成包裹或面单的失败单可再次提交物流下单或作废'
    if (履约.shippedQuantity !== 0 || 履约.shippedAt || 仓库执行记录.value.some(项 => 项.履约单号 === 履约.fulfillmentOrderNo)) return '当前履约已有关联仓单或出库事实，请先核查原执行'
    if (动作 === '作废') return ''
  }
  const 可作业 = 订单.processingStatus === '待推单' && !订单.blockReason && !订单.cancelledAt && !履约.shippedQuantity &&
    订单.reviews[订单.reviews.length - 1]?.status === '已通过' && 操作核查证据.value[订单.systemOrderNo]?.平台允许 !== false &&
    !仓库执行记录.value.some(项 => 项.履约单号 === 履约.fulfillmentOrderNo)
  if (!可作业) return '当前履约不可申请或交付面单，请先核查订单和仓库执行'
  if (动作 === '取面单') {
    if (单.phase !== '待取面单' || !单.packageSn || !单.trackingNumber) return '当前尚未取得已确认的包裹和跟踪号'
    if (单.request?.source !== Temu请求来源(订单, 履约) || (订单.platformOrderStatus !== '2' && !Temu本包平台已发货(订单, 履约))) return '原包资料或平台状态已变化，请核查原运单'
    return ''
  }
  if (动作 === '申请面单' && (单.phase !== '待下单' || 单.requestRef)) return '已有购单请求，请核对本单当前下单结果'
  if (订单.platformOrderStatus !== '2' || (演示库存.value[订单.systemOrderNo] ?? '充足') !== '充足') return '平台状态或库存已变化，暂不能申请面单'
  if (订单.fulfillmentOrders.some(项 => 项 !== 履约 && 项.temuLogistics?.requestRef && 项.temuLogistics.status !== '已作废')) return '已有覆盖本订单的面单办理记录，请先处理原运单'
  const 候选 = Temu购单候选结果(订单, 履约)
  if (typeof 候选 === 'string') return 候选
  const 预选 = serviceId || (动作 === '申请面单' ? 履约.route.labelChannelId : undefined)
  if (预选) return 候选.some(项 => 项.serviceId === 预选) ? '' : '所选面单渠道已无效，请重新选择'
  return 候选.length === 1 ? '' : '请选择本包裹使用的面单渠道'
}

/** 浏览器会话内模拟原单异步回执。每次只认领当前原请求及对应阶段。 */
function 安排Temu自动处理(订单号: string, 履约单号: string, 单: Temu物流单, 动作: '查询购单' | '取面单') {
  const 原请求 = 单.requestRef
  const 期望阶段 = 动作 === '查询购单' ? '待查询' : '待取面单'
  if (!原请求 || 单.automaticPending || 单.phase !== 期望阶段) return
  单.automaticPending = true
  setTimeout(() => {
    const 订单 = 共享订单.value.find(项 => 项.systemOrderNo === 订单号)
    const 现行物流单 = 订单?.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)?.temuLogistics
    if (现行物流单 !== 单 || 单.requestRef !== 原请求 || 单.phase !== 期望阶段 || !单.automaticPending) return
    单.automaticPending = false
    const 结果 = 执行演示Temu物流动作(订单号, 履约单号, 当前版本(订单号), 动作, undefined, undefined, '系统')
    if (!结果.成功 && 单.phase === 期望阶段) 单.reason = 结果.信息
  }, 350)
}

export function 执行演示Temu物流动作(订单号: string, 履约单号: string, 期望版本: number, 动作: Temu物流动作, serviceId?: string, 原因?: string, 执行方: '系统' | '人工' = '人工', 人工面单?: 人工面单资料): 命令结果 {
  const 订单 = 共享订单.value.find(项 => 项.systemOrderNo === 订单号)
  const 履约 = 订单?.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)
  const 单 = 履约?.temuLogistics
  if (!订单 || !履约 || !单 || 当前版本(订单号) !== 期望版本) return { 成功: false, 信息: '订单或关联物流单已变化，请刷新后重试' }
  const 阻断 = 预检Temu物流动作(订单, 履约, 动作, serviceId)
  if (阻断) return { 成功: false, 信息: 阻断 }
  if (动作 === '查询购单' || 动作 === '取面单') 单.automaticPending = false
  const 时间 = 演示时间()
  const 本包来源 = Temu请求来源(订单, 履约)
  let 信息: string
  let 记录动作: string = 动作
  if (动作 === '作废') {
    const 作废原因 = 原因?.trim()
    if (!作废原因 || 作废原因.length > Temu物流作废原因上限) return { 成功: false, 信息: `请填写作废原因，最多 ${Temu物流作废原因上限} 字` }
    单.status = '已作废'; 单.phase = '已作废'
    信息 = `作废原因：${作废原因}。如仍需发货，请返回订单处理退回待审核并重新安排。`
  } else if (动作 === '申请面单' || 动作 === '重新下单') {
    const 当前候选 = 读取Temu购单渠道候选(订单, 履约)
    const 预选 = serviceId || (动作 === '申请面单' ? 履约.route.labelChannelId : undefined)
    const 选定渠道 = 预选 ? 当前候选.find(项 => 项.serviceId === 预选) : 当前候选[0]
    if (!选定渠道) return { 成功: false, 信息: '没有可提交的面单渠道' }
    const 人工上传 = 选定渠道.channelType === '自定义物流'
    if (人工上传) {
      const 错误 = 校验人工面单资料(人工面单)
      if (错误) return { 成功: false, 信息: 错误 }
    }
    const 回放 = 动作 === '重新下单' || 选定渠道.channelType === 'API 对接物流' ? '正常购单' : 订单.temuShippingDemo?.result ?? '正常购单'
    const 原请求号 = 单.requestRef
    const requestId = 创建包裹收件请求标识(单.no, [订单])
    if (requestId === 原请求号) return { 成功: false, 信息: '购单请求号与原请求重复，请核对原申请记录' }
    const 收件请求 = 准备包裹收件请求({ requestId, trigger: 'logistics_order', orders: [订单], route: 履约.route,
      rules: 共享规则.value, channels: 渠道会话.value, processedAt: 时间 })
    if (收件请求.blocked) return { 成功: false, 信息: 收件请求.reason }
    const 收件错误 = 校验推仓请求收件资料(收件请求.address)
    if (收件错误) return { 成功: false, 信息: 收件错误 }
    保存包裹收件请求([订单], 收件请求)
    单.binding = 选定渠道
    单.requestRef = requestId
    单.request = { source: 本包来源, channelId: `DEMO-CHANNEL-${履约单号}` }
    if (人工上传 && 人工面单) {
      单.packageSn = `MANUAL-${履约单号}`
      单.trackingNumber = 人工面单.trackingNumber.trim()
      单.label = { ...人工面单.label }
      单.phase = '可推仓'; 单.status = '下单成功'
      记录动作 = '上传面单'
      信息 = '已登记跟踪号并保存面单，可以提交仓库。'
    } else {
      单.replay = 回放
      const 超时 = 回放 === '购单超时' || 回放 === '超时后确认未生效'
      单.phase = 超时 ? '待核查' : '待查询'
      单.status = 超时 ? '下单失败' : '下单中'
      信息 = 超时 ? '提交超时，结果待核查。请同步原请求的下单结果。' : '购单请求已受理，系统将同步下单结果并获取面单。'
    }
    if (原请求号) 信息 = `原请求 ${原请求号} 已确认未生效，本次请求 ${requestId}。${信息}`
  } else if (动作 === '查询购单' && 单.replay === '超时后确认未生效' && !单.packageSn && !单.trackingNumber && !单.label) {
    单.status = '下单失败'; 单.phase = '已确认未生效'
    信息 = '平台确认原下单未生效，未创建包裹或面单。可再次提交物流下单，或在「下单失败」页签作废。'
  } else if (动作 === '查询购单') {
    单.packageSn = `PKG-${履约单号}`
    单.trackingNumber = `${单.binding.channelType === 'API 对接物流' ? 'API' : 'TM'}-${履约单号}`
    单.status = '下单中'; 单.phase = '待取面单'
    信息 = '已核对到原包裹和跟踪号，系统将获取对应面单。'
    if (单.replay !== '正常购单' && 单.replay !== '首次取件失败' && 订单.platformOrderStatus === '2' && 单.request?.source === 本包来源) {
      单.platformShippedForPackage = 单.packageSn
      订单.platformOrderStatus = '4'
      订单.platformUpdatedAt = 时间
      信息 += '；Temu 已显示已发货，本次仓库执行仍按接单与出库回执推进'
    }
  } else {
    if (执行方 === '系统' && 单.replay === '首次取件失败') {
      信息 = '原包裹面单暂不可用，可稍后获取面单。'
      单.reason = 信息; 单.updatedAt = 时间
      单.events.push({ time: 时间, action: 动作, result: '取件失败', reason: 信息, requestRef: 单.requestRef })
      记录操作(订单, Temu物流动作名称(动作), `${单.no}：${信息}`, false, '系统')
      return { 成功: false, 信息, 对象号: 单.no }
    }
    单.label = 生成Temu模拟面单(单.packageSn!, 单.trackingNumber!, 单.binding.channelType)
    单.status = '下单成功'; 单.phase = '可推仓'
    信息 = '已取得原包的跟踪号和可预览面单，可以提交仓库'
  }
  单.reason = 单.status === '下单失败' || 单.status === '已作废' ? 信息 : undefined
  单.updatedAt = 时间
  单.events.push({ time: 时间, action: 记录动作, result: 单.phase, reason: 信息, requestRef: 单.requestRef })
  记录操作(订单, Temu物流动作名称(记录动作), `${单.no}：${信息}`, 单.phase !== '待核查', 执行方 === '系统' ? '系统' : undefined)
  if ((动作 === '申请面单' || 动作 === '重新下单') && 单.phase === '待查询') 安排Temu自动处理(订单号, 履约单号, 单, '查询购单')
  if (动作 === '查询购单' && 单.phase === '待取面单') 安排Temu自动处理(订单号, 履约单号, 单, '取面单')
  return { 成功: 单.phase !== '待核查', 待核查: 单.phase === '待核查', 信息, 对象号: 单.no }
}

export function 推单阻断原因(订单: 全渠道订单, 履约单号: string): string[] {
  const 履约 = 订单.fulfillmentOrders.find((项) => 项.fulfillmentOrderNo === 履约单号)
  const 执行 = 仓库执行记录.value.find((项) => 项.履约单号 === 履约单号)
  const 原因: string[] = []
  if (订单.processingStatus !== '待推单' || 订单.blockReason || 订单.cancelledAt) 原因.push('当前订单状态或发货条件不允许推仓')
  if (!履约?.isActive || 履约.shippedQuantity > 0) 原因.push('履约路径无效或已有出库事实')
  if (!订单.reviews.some((项) => 项.status === '已通过')) 原因.push('没有有效审核通过记录')
  if (!履约?.route.warehouseAccount || !履约.route.shippingChannel) 原因.push('履约路由不完整')
  if (履约?.route.labelMode === '仓配分离') {
    if (履约.temuLogistics?.phase === '已作废') 原因.push('物流单已作废，请退回待审核后重新安排发货')
    else if (!当前Temu推仓面单(订单, 履约)) 原因.push('请先为本履约取得有效面单和跟踪号')
    if (订单.platformOrderStatus !== '2' && !Temu本包平台已发货(订单, 履约)) 原因.push('当前 Temu 平台状态与原购单未核实，须先核查原包裹')
  }
  if (执行?.待核查 || 执行?.状态 === '下单中') 原因.push('已有外部请求，必须先核查原请求')
  else if (执行 && 执行.状态 !== '下单失败') 原因.push('仓库已有明确执行结果，不允许重复建单')
  else if (执行?.状态 === '下单失败') 原因.push('仓库已明确拒绝；先到三方仓出库单修复原因并执行受控重试')
  const 来源 = 共享订单.value.filter(项 => 项.fulfillmentOrders.some(路径 => 路径.fulfillmentOrderNo === 履约单号))
  if (履约 && !投保副本一致(来源, 履约)) 原因.push('履约投保快照不一致，请核实全部来源后处理')
  if (履约 && !执行) {
    const 判断 = 履约.insuranceDecision ?? 读取包裹投保(履约, 来源, 演示时间())
    if (判断.required === null) 原因.push(`本包投保待核实：${判断.reason}`)
  }
  const 明细 = 履约?.items
  const 来源待发总量 = 明细 ? 明细.reduce((总, 行) => 总 + 行.quantity, 0) : 来源.reduce((总, 单) => 总 + 单.items.reduce((小计, 行) => 小计 + (行.fulfillableQuantity ?? 0), 0), 0)
  if (明细) {
    const 来源不明 = 明细.some(行 => !来源.some(单 => 单.systemOrderNo === 行.orderNo && 单.items.some(商品 => 商品.externalLineId === 行.externalLineId && Number.isInteger(行.quantity) && 行.quantity > 0 && 行.quantity <= (商品.fulfillableQuantity ?? 0))))
    if (!明细.length || 来源不明) 原因.push('本包裹商品来源或分配数量不合法')
    if (来源.some(单 => JSON.stringify(单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)?.items) !== JSON.stringify(明细))) 原因.push('共享履约的来源明细不一致，请先核查')
    for (const 单 of 来源) for (const 行 of 单.items) {
      const 已分配 = 单.fulfillmentOrders.filter(项 => 项.isActive).flatMap(项 => 项.items ?? []).filter(项 => 项.orderNo === 单.systemOrderNo && 项.externalLineId === 行.externalLineId).reduce((总, 项) => 总 + 项.quantity, 0)
      if (已分配 !== 行.fulfillableQuantity) 原因.push(`来源订单 ${单.systemOrderNo} 商品分配不完整或重复`)
    }
  }
  if (明细 && 订单.manualShippingPlan?.kind === '拆分发货') {
    const 方案 = 订单.manualShippingPlan
    const 尚未明确受理 = 订单.fulfillmentOrders.filter(项 => {
      if (!项.isActive || 项.manualPlanId !== 方案.id) return false
      const 执行记录 = 仓库执行记录.value.filter(执行项 => 执行项.履约单号 === 项.fulfillmentOrderNo)
      // 已明确建仓的兄弟包可能已占用库存，不再次要求当前可用量覆盖；未知请求继续保留需求。
      return 执行记录.length !== 1 || 执行记录[0]!.待核查 || !['待出库', '出库异常', '已出库'].includes(执行记录[0]!.状态)
    })
    const 执行方案: 人工发货方案 = { ...方案, packages: 尚未明确受理.map(项 => ({ key: 项.fulfillmentOrderNo, route: 项.route, items: 项.items ?? [] })) }
    原因.push(...查询人工方案库存(执行方案, 共享订单.value).reasons)
  }
  for (const 单 of 来源) {
    原因.push(...手工发货条件阻断(单, 共享订单.value, 仓库执行记录.value))
    const 证据 = 操作核查证据.value[单.systemOrderNo]
    const 计划 = 单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)!
    if (单.processingStatus !== '待推单' || 单.blockReason || 单.cancelledAt || (!是手工订单(单) && 证据?.平台允许 === false)) 原因.push(`来源订单 ${单.systemOrderNo} 当前状态不允许推单`)
    if (单.reviews[单.reviews.length - 1]?.status !== '已通过' || 证据?.原方案有效 === false) 原因.push(`来源订单 ${单.systemOrderNo} 没有当前有效的审核通过方案`)
    if (!计划.isActive || !Number.isInteger(计划.plannedQuantity) || 计划.plannedQuantity <= 0 || 单.items.some(行 => !Number.isInteger(行.fulfillableQuantity) || 行.fulfillableQuantity! < 0 || 行.fulfillableQuantity! > 行.orderedQuantity) || 计划.plannedQuantity !== 来源待发总量) 原因.push(`来源订单 ${单.systemOrderNo} 计划商品或数量尚未核实`)
    if (单.items.some(行 => !行.systemSku || 行.skuResolutionStatus !== '成功') || 证据?.发货资料有效 === false || 证据?.路由适用 === false || !单.address.fullName?.trim() || !单.address.countryCode?.trim() || !单.address.addressLine1?.trim()) 原因.push(`来源订单 ${单.systemOrderNo} 本次发货资料或渠道不满足要求`)
    if (单.manualShippingPlan?.kind !== '拆分发货' && (演示库存.value[单.systemOrderNo] ?? '充足') !== '充足') 原因.push(`来源订单 ${单.systemOrderNo} 库存不足或结果尚未核实`)
    if (证据?.剩余已核实 === false || 证据?.零出库已核实 === false || 证据?.范围无重叠 === false || 证据?.范围已核清 === false || 单.fulfillmentOrders.some(项 => !Number.isInteger(项.shippedQuantity) || (明细 && 项.isActive && 项.manualPlanId === 履约?.manualPlanId ? 项.shippedQuantity < 0 || 项.shippedQuantity > 项.plannedQuantity : 项.shippedQuantity !== 0 || 项.shippedAt || 项.status === '已发货'))) 原因.push(`来源订单 ${单.systemOrderNo} 历史发货范围未核清，不能重复推单`)
    const 历史号 = new Set(单.fulfillmentOrders.map(项 => 项.fulfillmentOrderNo))
    if (仓库执行记录.value.some(项 => 项.履约单号 !== 履约单号 && (项.订单号.includes(单.systemOrderNo) || 历史号.has(项.履约单号)) && !(明细 && 单.fulfillmentOrders.some(路径 => 路径.isActive && 路径.items?.length && 路径.manualPlanId === 履约?.manualPlanId && 路径.fulfillmentOrderNo === 项.履约单号)) && (项.待核查 || !['下单失败', '已取消'].includes(项.状态) || !历史号.has(项.履约单号)))) 原因.push(`来源订单 ${单.systemOrderNo} 存在其他有效发货执行或未明请求`)
  }
  return [...new Set(原因)]
}

export function 重新判定包裹投保(履约单号: string): 命令结果 {
  const 来源 = 共享订单.value.filter(单 => 单.fulfillmentOrders.some(包 => 包.fulfillmentOrderNo === 履约单号))
  const 履约 = 来源[0]?.fulfillmentOrders.find(包 => 包.fulfillmentOrderNo === 履约单号)
  if (!履约 || !投保副本一致(来源, 履约) || 来源.some(单 => 单.processingStatus !== '待推单' || !单.fulfillmentOrders.some(包 =>
    包.fulfillmentOrderNo === 履约单号 && 包.isActive && !包.shippedQuantity && 包.insuranceRequired == null))
    || 仓库执行记录.value.some(项 => 项.履约单号 === 履约单号)) return { 成功: false, 信息: '仅待首次推仓且投保结论未确定的履约单可重新判定' }
  const 判断 = 保存包裹投保(履约, 来源, 演示时间())
  for (const 单 of 来源) 记录操作(单, '重新判定投保', `${履约单号}：${判断.reason}`)
  return { 成功: true, 待核查: 判断.required === null, 信息: 判断.reason }
}

export function 执行演示推单(订单号: string, 履约单号: string, 期望版本: number, 来源版本?: Record<string, number>, 操作人 = '演示操作员'): 命令结果 {
  const 订单 = 共享订单.value.find((项) => 项.systemOrderNo === 订单号)
  if (!订单 || 当前版本(订单号) !== 期望版本) return { 成功: false, 信息: '对象已变化，请刷新后重新预检' }
  const 来源 = 共享订单.value.filter(项 => 项.fulfillmentOrders.some(路径 => 路径.fulfillmentOrderNo === 履约单号))
  if (来源.some(项 => (来源版本?.[项.systemOrderNo] ?? (来源.length === 1 ? 期望版本 : undefined)) !== 当前版本(项.systemOrderNo))) return { 成功: false, 信息: '全部来源订单版本尚未确认或已变化，请重新预检' }
  const 原因 = 推单阻断原因(订单, 履约单号)
  if (原因.length) {
    const 包 = 订单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)
    if (包?.isActive && !包.insuranceDecision && 来源.every(单 => 单.processingStatus === '待推单') &&
      !仓库执行记录.value.some(项 => 项.履约单号 === 履约单号) && 投保副本一致(来源, 包) &&
      原因.some(项 => 项.startsWith('本包投保待核实'))) 保存包裹投保(包, 来源, 演示时间())
    return { 成功: false, 信息: 原因.join('；') }
  }
  const 出库单号 = `CK-${履约单号}`
  const 提交时间 = 演示时间()
  const 本次路由 = 读取共同履约请求路由(来源, 履约单号)
  if (!本次路由) return { 成功: false, 信息: '本次履约的全部来源实际路由缺失或不一致，请先核实' }
  const 收件请求 = 准备包裹收件请求({ requestId: 创建包裹收件请求标识(出库单号, 来源), trigger: 'warehouse_push',
    orders: 来源, route: 本次路由, rules: 共享规则.value, channels: 渠道会话.value, processedAt: 提交时间,
  })
  if (收件请求.blocked) return { 成功: false, 信息: 收件请求.reason }
  const 收件错误 = 校验推仓请求收件资料(收件请求.address)
  if (收件错误) return { 成功: false, 信息: 收件错误 }
  const 出库快照 = 创建推单出库快照(来源, 履约单号, 提交时间)
  if (!出库快照.snapshotReliable) return { 成功: false, 信息: 出库快照.compositionReason || '本次出库来源及商品范围未核实，不能推仓' }
  出库快照.recipient = JSON.parse(JSON.stringify(收件请求.address))
  const 履约 = 订单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约单号)!
  const 投保 = 履约.insuranceDecision ?? 保存包裹投保(履约, 来源, 提交时间)
  if (投保.required === null) return { 成功: false, 信息: 投保.reason }
  const temuLabel = 当前Temu推仓面单(订单, 履约)
  仓库执行记录.value.push({ 履约单号, insuranceRequired: 投保.required, 订单号: 来源.map(项 => 项.systemOrderNo), 出库单号, 状态: '下单中', 待核查: true, 原因: '演示请求已受理，等待读取仓库结果；提交受理不代表建仓成功。', 更新时间: 提交时间, 出库快照, 收件请求历史: [JSON.parse(JSON.stringify(收件请求))], 出库事实: { planned: 出库快照.quantitySummary.plannedQuantity, shipped: 0, tracking: null, shippedAt: null }, ...(temuLabel ? { temuLabel } : {}) })
  保存包裹收件请求(来源, 收件请求)
  for (const 单 of 来源) 记录操作(单, '提交仓库', `创建 ${出库单号}；全部来源：${来源.map(项 => 项.systemOrderNo).join('、')}；${temuLabel ? `携带原面单 ${temuLabel.logisticsOrderNo}；` : ''}状态为下单中，订单保持待推单。演示不调用外部接口。`, true, 操作人)
  return { 成功: true, 信息: '推单已受理，订单保持待推单；请同步仓库状态查看结果。', 对象号: 出库单号, 待核查: true }
}

export function 核查演示仓库结果(履约单号: string): 命令结果 {
  const 执行 = 仓库执行记录.value.find((项) => 项.履约单号 === 履约单号)
  if (!执行) return { 成功: false, 信息: '尚无仓库请求' }
  if (履约单号 === 'FL-DEMO-260912-8') return { 成功: false, 待核查: true, 信息: '演示查询仍未取得明确结果；保留下单中，禁止重复推仓。' }
  if (执行.状态 !== '下单中') return { 成功: true, 信息: `已读取最后可信仓库事实：${执行.状态}` }
  执行.状态 = '待出库'; 执行.待核查 = false; 执行.原因 = ''; 执行.三方仓出库单号 = `WH-DEMO-${履约单号}`; 执行.更新时间 = 演示时间()
  for (const 订单号 of 执行.订单号) {
    const 订单 = 共享订单.value.find((项) => 项.systemOrderNo === 订单号)
    if (!订单) continue
    const 履约 = 订单.fulfillmentOrders.find((项) => 项.fulfillmentOrderNo === 履约单号)
    if (履约) 履约.status = '执行中'
    const 全部建仓 = 订单.fulfillmentOrders.filter((项) => 项.isActive).every((项) => 仓库执行记录.value.some((仓单) => 仓单.履约单号 === 项.fulfillmentOrderNo && ['待出库', '出库异常', '已出库'].includes(仓单.状态)))
    if (订单.processingStatus === '待推单' && !订单.blockReason && !订单.cancelledAt && 全部建仓) 订单.processingStatus = '待发货'
    记录操作(订单, '核查仓库结果', `模拟仓库明确建单成功，已认领 ${执行.三方仓出库单号}；订单当前为${订单.processingStatus}。`)
  }
  return { 成功: true, 信息: '模拟仓库已明确建单成功，进入待出库；订单已按全部有效履约范围重新聚合。', 对象号: 执行.出库单号 }
}
