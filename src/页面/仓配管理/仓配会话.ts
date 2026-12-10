import { ref, watch } from 'vue'
import { 共享订单, 仓库执行记录, 操作核查证据, 预置仓库评审执行身份, 当前版本, 执行演示Temu物流动作, 预检Temu物流动作, 读取Temu购单渠道候选, 推单阻断原因, type 仓库执行 } from '../订单处理/演示会话'
import { Temu物流动作名称, type Temu物流动作, type 人工面单资料 } from '../订单处理/Temu仓配分离'
import { 同步演示仓库状态, 同步仓库状态阻断原因, 重新推单阻断原因, 执行演示重新推单, 仓单期望版本, 仓单来源订单, 截单阻断原因, 执行演示截单 } from '../订单处理/操作功能模型'
import { 取得操作拦截, 执行样例动作, 演示时间, type 仓配单据, type 关联物流单据 } from './仓配模型'
import { 创建出库工作台样例, 创建历史出库快照, 创建推单出库快照, 取得出库详情, 命中截单能力样例, type 出库快照, type 出库作业动作, type 出库截单影响范围 } from './三方仓出库模型'
import { type 渠道配置, type 渠道操作记录 } from './物流渠道配置'
import { 渠道会话, 渠道会话审计 } from './渠道状态'
export { 渠道会话, 渠道会话审计 } from './渠道状态'

export const 仓库会话单据 = ref<仓配单据[]>(创建出库工作台样例())
export const 物流会话单据 = ref<关联物流单据[]>([])
// 只收敛领域初始化时固化的旧预置评审对象，领域事实仍用于原门禁。
// 会话模块首次加载或HMR前已新推的对象不属于该固定集合，仍会正常投影。
const 启动评审执行 = new Set(预置仓库评审执行身份)

function 标准时间(time: string) {
  const date = new Date(time.replace(' UTC+8', '+08:00').replace(' UTC', 'Z').replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? time : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date)
}
function 复制快照(snapshot: 出库快照): 出库快照 { return JSON.parse(JSON.stringify(snapshot)) as 出库快照 }
/** 只读投影本出库执行；专项测试可显式展示旧评审对象，不重编号或反推历史逐商品分配。 */
export function 创建仓库执行投影(execution: 仓库执行, existing?: 仓配单据): 仓配单据 {
    const sources = execution.订单号.map(no => 共享订单.value.find(order => order.systemOrderNo === no)).filter((order): order is NonNullable<typeof order> => !!order)
    const id = `shared-${execution.出库单号}`
    // 路由、收件、来源、计划和逐商品组成在提交时固定；刷新只更新仓库已知执行事实。
    // 旧对象可能只有未核实历史投影；本次明确失败后重提形成的已提交快照应取代它，不能继续丢失新推仓时间和范围。
    const 新提交快照 = execution.收件请求历史?.length && execution.出库快照?.submittedAt ? execution.出库快照 : undefined
    const snapshot = 新提交快照 && !existing?.outboundDetail?.submittedAt ? 复制快照(新提交快照)
      : existing?.outboundDetail ? 复制快照(existing.outboundDetail) : (execution.出库快照 ? 复制快照(execution.出库快照) : 创建历史出库快照(sources, execution.履约单号))
    const 本次收件请求 = execution.收件请求历史?.slice(-1)[0]
    if (本次收件请求?.address) snapshot.recipient = JSON.parse(JSON.stringify(本次收件请求.address))
    if (snapshot.submittedAt) snapshot.submittedAt = 标准时间(snapshot.submittedAt)
    const route = snapshot.route
    const facts = execution.出库事实
    if (facts) {
      snapshot.quantitySummary.plannedQuantity = facts.planned
      snapshot.quantitySummary.shippedQuantity = facts.shipped
      if (facts.shippedAt && execution.状态 === '已出库') snapshot.shippedAt = 标准时间(facts.shippedAt)
      // 只有履约累计量不能证明逐来源、逐商品出库归属；保留累计事实，将缺少来源明细的实际量置为未知。
      if (facts.shipped !== null && snapshot.items.length && snapshot.items.every(item => item.shippedQuantity !== null) && snapshot.items.reduce((sum, item) => sum + item.shippedQuantity!, 0) !== facts.shipped) {
        for (const item of snapshot.items) { item.shippedQuantity = null; item.lineStatus = '出库量待核实' }
      }
    }
    return {
      id, kind: '仓库', no: execution.出库单号, fulfillment: execution.履约单号, order: snapshot.sourceOrders.map(source => source.systemOrderNo).join('、') || execution.订单号.join('、'),
      provider: route?.warehouseProvider || '待补充', warehouse: route?.warehouse || '待补充', account: route?.warehouseAccount || '待补充', channel: route?.shippingChannel || '待补充', channelCode: route?.shippingChannelCode || '', platform: snapshot.sourceOrders[0]?.platform || '',
      status: execution.状态, labelMode: route?.labelMode === '仓配一体' ? '仓库回传' : '仓配分离', externalNo: execution.三方仓出库单号 || '', externalLogisticsOrderNo: execution.externalLogisticsOrderNo, tracking: facts?.tracking || existing?.tracking || '', createdAt: existing ? existing.createdAt : (snapshot.submittedAt ? 标准时间(snapshot.submittedAt) : ''), updatedAt: 标准时间(execution.更新时间),
      planned: snapshot.quantitySummary.plannedQuantity ?? 0, shipped: snapshot.quantitySummary.shippedQuantity ?? 0,
      sku: snapshot.items.map(item => item.systemSku).filter(Boolean).join('、'), goods: snapshot.items.map(item => item.goods).filter(Boolean).join('、'), country: snapshot.recipient?.countryCode || '',
      reason: execution.原因, reasonCode: execution.待核查 ? 'EXTERNAL_RESULT_PENDING_CHECK' : execution.原因 ? 'DEMO_SHARED_EXECUTION_BLOCKED' : '', awaitingCheck: execution.待核查, blocker: '',
      history: existing?.history || [{ time: 标准时间(execution.更新时间), title: `仓库状态 · ${execution.状态}`, detail: `关联履约 ${execution.履约单号}；来源订单：${execution.订单号.join('、')}。` }], attempts: existing?.attempts || [], outboundDetail: snapshot,
      ...(execution.temuLabel ? { submittedPlatformLabel: {
        logisticsOrderNo: execution.temuLabel.logisticsOrderNo, packageSn: execution.temuLabel.packageSn,
        tracking: execution.temuLabel.trackingNumber, labelFileRef: execution.temuLabel.label.ref,
      } } : {}),
    }
}
function 同步共享执行() {
  for (const execution of 仓库执行记录.value) {
    const existing = 仓库会话单据.value.find(row => row.id === `shared-${execution.出库单号}`)
    if (!existing && 启动评审执行.has(JSON.stringify([execution.出库单号, execution.履约单号]))) continue
    const row = 创建仓库执行投影(execution, existing)
    if (existing) Object.assign(existing, row)
    else 仓库会话单据.value.unshift(row)
  }
}
watch([仓库执行记录, 共享订单], 同步共享执行, { deep: true, immediate: true })

function 取得共享物流执行() {
  return 共享订单.value.flatMap(order => order.fulfillmentOrders.flatMap(fulfillment => fulfillment.temuLogistics
    ? [{ order, fulfillment, logistics: fulfillment.temuLogistics }] : []))
}

function 同步共享物流() {
  const executions = 取得共享物流执行()
  const activeIds = new Set(executions.map(({ logistics }) => `temu-logistics-${logistics.no}`))
  if (物流会话单据.value.some(row => !activeIds.has(row.id))) {
    物流会话单据.value = 物流会话单据.value.filter(row => activeIds.has(row.id))
  }
  for (const { order, fulfillment, logistics } of executions) {
    const id = `temu-logistics-${logistics.no}`
    const existing = 物流会话单据.value.find(row => row.id === id)
    const { route } = fulfillment
    const items = fulfillment.items?.length
      ? order.items.filter(item => fulfillment.items!.some(line => line.externalLineId === item.externalLineId && line.orderNo === order.systemOrderNo))
      : order.items
    const history = logistics.events.slice().reverse().map(event => ({ time: 标准时间(event.time), title: `${Temu物流动作名称(event.action)} · ${event.result}`, detail: event.reason }))
    const attempts = logistics.events.filter(event => ['申请面单', '重新下单', '查询购单', '取面单', '上传面单'].includes(event.action))
      .map((event, index) => ({ ...event, action: Temu物流动作名称(event.action), id: `${logistics.no}-ATT-${index + 1}`, time: 标准时间(event.time) })).reverse()
    const outbounds = 仓库执行记录.value.filter(execution => execution.履约单号 === fulfillment.fulfillmentOrderNo && execution.订单号.includes(order.systemOrderNo) && execution.temuLabel?.logisticsOrderNo === logistics.no)
    const outbound = outbounds.length === 1 ? outbounds[0] : undefined
    const row: 关联物流单据 = {
      id, kind: '物流', no: logistics.no, fulfillment: fulfillment.fulfillmentOrderNo, order: order.systemOrderNo,
      provider: route.warehouseProvider, warehouse: route.warehouse, account: route.warehouseAccount,
      channel: route.shippingChannel, channelCode: route.shippingChannelCode, platform: order.platformCode, labelMode: route.labelMode,
      status: logistics.status, externalNo: '', tracking: logistics.trackingNumber ?? '',
      createdAt: 标准时间(logistics.createdAt), updatedAt: 标准时间(logistics.updatedAt),
      planned: fulfillment.plannedQuantity, shipped: fulfillment.shippedQuantity,
      sku: items.map(item => item.systemSku).filter(Boolean).join('、'),
      goods: items.map(item => item.systemItemName || item.platformItemTitle).filter(Boolean).join('、'), country: order.address.countryCode,
      reason: logistics.reason ?? '', reasonCode: logistics.phase === '待核查' ? 'EXTERNAL_RESULT_PENDING_CHECK' : '',
      awaitingCheck: logistics.phase === '待核查', blocker: '', history, attempts,
      platformLogistics: {
        packageSn: logistics.packageSn ?? '', tracking: logistics.trackingNumber ?? '', labelFileRef: logistics.label?.ref ?? '', labelUri: logistics.label?.uri,
        labelFormat: logistics.label?.format, preferredServiceId: route.labelChannelId, lastServiceId: logistics.binding.serviceId,
        channelType: logistics.binding.channelType,
        service: logistics.binding?.serviceName ?? '', progress: logistics.phase, requestRef: logistics.requestRef,
        shop: order.storeName, siteCode: logistics.binding?.siteCode ?? order.temuShippingDemo?.siteCode ?? '', warehouseId: logistics.binding?.warehouseId ?? '',
        platformOrderNo: order.platformOrderNo, automaticPending: logistics.automaticPending,
        ...(outbound ? { outbound: { id: `shared-${outbound.出库单号}`, no: outbound.出库单号, status: outbound.状态, awaitingCheck: outbound.待核查 } } : {}),
      },
    }
    if (existing) Object.assign(existing, row)
    else 物流会话单据.value.unshift(row)
  }
}
watch([共享订单, 仓库执行记录], 同步共享物流, { deep: true, immediate: true })

function 取得原物流执行(row: 仓配单据) {
  const matches = 取得共享物流执行().filter(item => item.logistics.no === row.no)
  const match = matches[0]
  return matches.length === 1 && match?.order.systemOrderNo === row.order && match.fulfillment.fulfillmentOrderNo === row.fulfillment ? match : undefined
}

export function 取得平台物流作业版本(row: 关联物流单据): number | undefined {
  return 取得原物流执行(row) ? 当前版本(row.order) : undefined
}

export function 读取物流可用渠道(row: 关联物流单据) {
  const execution = 取得原物流执行(row)
  return execution ? 读取Temu购单渠道候选(execution.order, execution.fulfillment) : []
}

export function 物流操作拦截(row: 关联物流单据, action: Temu物流动作, serviceId?: string): string {
  const execution = 取得原物流执行(row)
  return execution ? 预检Temu物流动作(execution.order, execution.fulfillment, action, serviceId) : '物流单关联已变化或不唯一，请刷新后重新核查'
}

export function 读取物流推仓拦截(row: 关联物流单据): string {
  const execution = 取得原物流执行(row)
  return execution ? 推单阻断原因(execution.order, row.fulfillment).join('；') : '物流单关联已变化或不唯一，请刷新后重新核查'
}

export function 执行物流作业(row: 关联物流单据, action: Temu物流动作, version: number, serviceId?: string, reason?: string, label?: 人工面单资料) {
  const blocker = 物流操作拦截(row, action, serviceId)
  if (blocker) return { success: false, reason: blocker }
  const result = 执行演示Temu物流动作(row.order, row.fulfillment, version, action, serviceId, reason, '人工', label)
  同步共享物流()
  return { success: result.成功, reason: result.信息 }
}

export type 物流批量办理动作 = '申请面单' | '重新下单' | '作废'
export interface 物流批量结果 { no: string; status: '成功' | '失败' | '跳过'; reason: string }

/** 每张物流单单独复验并留结果，复用单笔提交路径。 */
export function 执行物流批量作业(action: 物流批量办理动作, items: readonly { no: string; version: number | undefined; serviceId?: string }[], reason?: string): 物流批量结果[] {
  const targets = [...new Map(items.map(item => [item.no, item])).values()]
  return targets.map(({ no, version, serviceId }) => {
    const matches = 物流会话单据.value.filter(row => row.no === no)
    const row = matches[0]
    if (matches.length !== 1 || !row || version === undefined || 取得平台物流作业版本(row) !== version) {
      return { no, status: '跳过', reason: '物流单或来源订单已变化，请重新核对' }
    }
    const blocker = 物流操作拦截(row, action, serviceId)
    if (blocker) return { no, status: '跳过', reason: blocker }
    if (action !== '作废') {
      const 候选 = 读取物流可用渠道(row)
      const 选中 = 候选.find(项 => 项.serviceId === (serviceId || row.platformLogistics.preferredServiceId)) ?? (候选.length === 1 ? 候选[0] : undefined)
      if (选中?.channelType === '自定义物流') return { no, status: '跳过', reason: '请逐单上传自定义物流面单并登记跟踪号' }
    }
    const result = 执行物流作业(row, action, version, serviceId, reason)
    return { no, status: result.success ? '成功' : '失败', reason: result.reason }
  })
}

export function 仓配会话操作拦截(row: 仓配单据, action: 出库作业动作, options?: { 批量?: boolean }): string {
  if (row.kind !== '仓库') return '此操作仅适用于仓库出库单'
  if (!row.id.startsWith('shared-')) return action === '截单' ? '尚未取得关联订单、仓库执行及已核验的截单能力，请联系仓库核实' : 取得操作拦截(row, action)
  const matches = 仓库执行记录.value.filter(item => item.出库单号 === row.no && item.履约单号 === row.fulfillment)
  const execution = matches[0]
  if (matches.length !== 1 || !execution) return '出库单关联已变化或不唯一，请刷新后重新核查'
  if (action === '截单') {
    const reasons = 截单阻断原因(execution, options?.批量 === true)
    const sources = 仓单来源订单(execution), detail = 取得出库详情(row)
    if (JSON.stringify([...new Set(detail.sourceOrders.map(source => source.systemOrderNo))].sort()) !== JSON.stringify([...new Set(sources.map(source => source.systemOrderNo))].sort())) reasons.push('本次执行的来源范围已变化，请先核对原仓单的完整影响范围')
    if (detail.quantitySummary.shippedQuantity !== 0 || sources.some(source => 操作核查证据.value[source.systemOrderNo]?.零出库已核实 !== true)) reasons.push('本出库单的最新零出库事实尚未核实，不能提交截单')
    if (!命中截单能力样例(row) && sources.some(source => 操作核查证据.value[source.systemOrderNo]?.截单阶段可撤 !== true)) reasons.push('尚未取得当前仓库账号及作业阶段的截单能力，请联系仓库核实')
    if (sources.some(source => ['未知', '未查到', '查询失败'].includes(操作核查证据.value[source.systemOrderNo]?.同步结果 ?? ''))) reasons.push('仓库最新执行结果尚未核实，请先查询或联系仓库核查')
    if (sources.some(source => { const route = source.fulfillmentOrders.find(item => item.fulfillmentOrderNo === row.fulfillment)?.route; return !route || route.warehouseProvider !== row.provider || route.warehouseAccount !== row.account || route.warehouse !== row.warehouse })) reasons.push('仓库执行快照与来源关联不一致，请先核对原仓库账号及影响范围')
    return [...new Set(reasons)].join('；')
  }
  if (action === '查询结果') return 同步仓库状态阻断原因(execution).join('；')
  if (action !== '重新提交') return '当前出库单不支持此操作'
  const reasons = 重新推单阻断原因(execution)
  const candidate = execution.出库快照 || 创建推单出库快照(仓单来源订单(execution), execution.履约单号, '')
  if (!candidate.snapshotReliable) reasons.push(candidate.compositionReason)
  return [...new Set(reasons)].join('；')
}
export function 取得出库截单影响范围(row: 仓配单据, 批量 = false): 出库截单影响范围 {
  const execution = 仓库执行记录.value.find(item => item.出库单号 === row.no && item.履约单号 === row.fulfillment)
  const detail = 取得出库详情(row), sources = execution ? 仓单来源订单(execution) : []
  const numbers = [...new Set([...(execution?.订单号 || []), ...sources.map(source => source.systemOrderNo), ...detail.sourceOrders.map(source => source.systemOrderNo)])]
  return {
    outboundNo: row.no, fulfillmentNo: row.fulfillment, provider: row.provider, warehouse: row.warehouse, account: row.account, status: row.status,
    sourceOrders: numbers.map(systemOrderNo => {
      const source = sources.find(order => order.systemOrderNo === systemOrderNo), stored = detail.sourceOrders.find(order => order.systemOrderNo === systemOrderNo)
      return { systemOrderNo, platformOrderNo: source?.platformOrderNo || stored?.platformOrderNo || '', platform: source?.platformCode || stored?.platform || '', shopId: source?.storeId || stored?.shopId || '', shop: source?.storeName || stored?.shop || '', processingStatus: source?.processingStatus || null }
    }), quantitySummary: { ...detail.quantitySummary }, isShared: numbers.length > 1, versions: execution ? 仓单期望版本(execution) : {}, blocker: 仓配会话操作拦截(row, '截单', { 批量 }),
  }
}
export function 执行仓配会话动作(row: 仓配单据, action: 出库作业动作, options?: { 修复说明?: string; 版本表?: Record<string, number>; 截单原因?: string; 批量?: boolean; 确认全部来源?: boolean }): { success: boolean; reason: string } {
  if (action === '截单') {
    if (options?.确认全部来源 !== true) return { success: false, reason: '请确认已核对本出库单及全部来源订单的影响范围' }
    const reason = options.截单原因?.trim() || ''
    if (!reason || reason.length > 500) return { success: false, reason: '请填写 1～500 字的截单原因' }
    const impact = 取得出库截单影响范围(row, options?.批量 === true)
    if (!options.版本表 || impact.sourceOrders.some(source => !Number.isInteger(options.版本表![source.systemOrderNo]) || options.版本表![source.systemOrderNo]! <= 0)) return { success: false, reason: '全部来源订单版本尚未确认，请重新打开截单预检' }
  }
  if (!row.id.startsWith('shared-')) {
    if (action === '截单') return { success: false, reason: 仓配会话操作拦截(row, action, { 批量: options?.批量 }) }
    const result = 执行样例动作(row, action)
    if (result.success && action === '查询结果' && row.outboundDetail) row.outboundDetail.lastSyncedAt = 演示时间()
    return result
  }
  const blocker = 仓配会话操作拦截(row, action, { 批量: options?.批量 })
  if (blocker) return { success: false, reason: blocker }
  const execution = 仓库执行记录.value.find(item => item.出库单号 === row.no && item.履约单号 === row.fulfillment)!
  const before = execution.状态
  const result = action === '查询结果' ? 同步演示仓库状态(row.no) : action === '截单' ? 执行演示截单(row.no, options!.版本表!, options?.截单原因?.trim() || '', options?.批量 === true) : 执行演示重新推单(row.no, options?.版本表 || 仓单期望版本(execution), options?.修复说明 || '')
  // 截单命令的版本、文本或资格预检失败尚未发送外部请求，不追加接口尝试。
  if (action === '截单' && !result.成功) return { success: false, reason: result.信息 }
  if (result.成功 && action === '重新提交' && !execution.出库快照) {
    execution.出库快照 = 创建推单出库快照(仓单来源订单(execution), execution.履约单号, execution.更新时间)
    row.outboundDetail = 复制快照(execution.出库快照)
  }
  同步共享执行()
  const time = 演示时间()
  if (row.outboundDetail && action === '查询结果') {
    if (result.成功) {
      row.outboundDetail.lastSyncedAt = time
      // 状态查询没有仓库受理时间字段；确认已受理不等于取得该事件的发生时间。
    }
    // 查询失败只补查询原因；保留最后可信状态、时间和数量。未知结果不开放重提。
    else if (result.待核查) { execution.待核查 = true; execution.原因 = result.信息; row.awaitingCheck = true; row.reason = result.信息; row.reasonCode = 'EXTERNAL_RESULT_PENDING_CHECK' }
  }
  row.history.unshift({ time, title: action === '查询结果' ? '同步仓库状态' : action === '截单' ? '截单' : '重新推单', detail: `${before} → ${row.status}；${result.信息}；操作者：当前用户` })
  row.attempts.unshift({ id: `ATT-${row.id}-${row.attempts.length + 1}`, time, action, result: result.成功 ? '成功' : '失败', reason: result.信息 })
  return { success: result.成功, reason: result.信息 }
}
