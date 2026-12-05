import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { 全渠道订单, 脱敏收件信息 } from '../全渠道订单/类型'
import { 创建历史出库快照 } from '../仓配管理/三方仓出库模型'
import { 人工发货完整收件身份 } from './拆合发货模型'
import { 读取合单分组身份 } from './自动合单模型'
import { 仓库执行记录, 共享订单, 当前版本, 订单版本 } from './演示会话'
import { 准备包裹收件请求, 保存包裹收件请求 } from './请求收件准备'
import { 修改收货地址阻断原因, 执行演示修改收货地址 } from './修改收货地址模型'

const 样例号 = 'OMS260912000001'
const 单号 = 'TEST-待审改址'
let 订单: 全渠道订单
beforeEach(() => {
  const 样例 = 共享订单.value.find(单 => 单.systemOrderNo === 样例号)!
  const 新单: 全渠道订单 = JSON.parse(JSON.stringify(样例))
  新单.systemOrderNo = 单号
  新单.address = { fullName: 'Demo A', countryCode: 'US', addressLine1: 'Demo Road', city: 'Demo City', houseNumber: '20', buyerMessage: '保留买家留言', telephone: '000000' }
  共享订单.value.push(新单)
  订单 = 共享订单.value.find(单 => 单.systemOrderNo === 单号)!
})
afterEach(() => {
  共享订单.value = 共享订单.value.filter(单 => 单.systemOrderNo !== 单号)
  仓库执行记录.value = 仓库执行记录.value.filter(执行 => !执行.订单号.includes(单号))
  delete 订单版本.value[单号]
})

const 保存 = (修改: Partial<脱敏收件信息>, 版本 = 当前版本(单号)) => 执行演示修改收货地址(单号, 版本, { ...订单.address, ...修改 })
const 请求 = (requestId: string) => 准备包裹收件请求({ requestId, trigger: 'warehouse_push', orders: [订单], rules: [], channels: [] })

describe('待审核修改收货地址', () => {
  it('保存独立地址版本，后续请求使用新值，之前的请求及非编辑字段保留', () => {
    const 旧地址 = { ...订单.address }
    const 旧请求 = 请求('old')
    保存包裹收件请求([订单], 旧请求)
    expect(保存({ addressLine1: 'New Demo Road', city: ' Demo Town ', countryCode: 'de', buyerMessage: '表单越界', telephone: '' }).成功).toBe(true)
    const 改后 = { ...旧地址, addressLine1: 'New Demo Road', city: 'Demo Town', countryCode: 'DE' }
    expect(订单.address).toEqual(改后)
    expect(订单.processingStatus).toBe('待审核')
    expect(请求('new').address).toEqual(改后)
    expect(旧请求.address).toEqual(旧地址)
    expect(订单.recipientRequestRecords?.[0]?.requestInput.originalAddress).toEqual(旧地址)
    expect(保存({ houseNumber: '' }).成功).toBe(true)
    expect(订单.addressHistory).toEqual([{ version: 1, address: 旧地址 }, { version: 2, address: 改后 }, { version: 3, address: 订单.address }])
    expect(订单.address.houseNumber).toBeUndefined()
    expect(订单.addressHistory?.[2]?.address).not.toBe(订单.address)
    const 日志 = 订单.operationLogs.filter(行 => 行.operationType === '修改收货地址')
    expect(日志).toHaveLength(2)
    expect(日志[0]?.content).toContain('城市')
    expect(JSON.stringify(日志)).not.toContain('Demo')
  })

  it('无修改、缺项、无效国家代码、旧版本及开窗后阶段变更均不写入', () => {
    const 旧版本 = 当前版本(单号)
    订单.address.countryCode = 'us'
    for (const 修改 of [{}, { city: ' Demo City ' }, { fullName: '' }, { countryCode: 'U' }, { addressLine1: '  ' }]) expect(保存(修改).成功).toBe(false)
    expect(订单.addressHistory).toBeUndefined()
    expect(保存({ city: 'New Demo City' }, 旧版本).成功).toBe(true)
    expect(订单.address.countryCode).toBe('US')
    const 地址历史 = JSON.stringify(订单.addressHistory)
    expect(保存({ city: 'Stale' }, 旧版本).成功).toBe(false)
    订单.processingStatus = '待推单'
    expect(保存({ city: 'Different' }).成功).toBe(false)
    expect(JSON.stringify(订单.addressHistory)).toBe(地址历史)
  })

  it('阻止有效履约、执行待核查及已出库，允许明确结束的零出库历史', () => {
    订单.fulfillmentOrders.push({ fulfillmentOrderNo: 'TEST-履约', isActive: true, status: '待执行', route: 订单.defaultRoute!, plannedQuantity: 1, shippedQuantity: 0 })
    expect(保存({ city: 'New' }).成功).toBe(false)
    const 履约 = 订单.fulfillmentOrders[0]!
    履约.isActive = false
    履约.status = '已终止'
    仓库执行记录.value.push({ 履约单号: 履约.fulfillmentOrderNo, 出库单号: 'TEST-OUT', 订单号: [单号], 状态: '取消中', 待核查: true, 原因: '', 更新时间: '' })
    expect(保存({ city: 'New' }).成功).toBe(false)
    const 历史执行 = 仓库执行记录.value.find(项 => 项.出库单号 === 'TEST-OUT')!
    历史执行.状态 = '已取消'
    历史执行.待核查 = false
    历史执行.出库事实 = { planned: 1, shipped: 1, shippedAt: null, tracking: null }
    expect(保存({ city: 'New' }).成功).toBe(false)
    历史执行.出库事实.shipped = 0
    const 执行前 = JSON.stringify(历史执行)
    expect(保存({ city: 'New' }).成功).toBe(true)
    expect(JSON.stringify(历史执行)).toBe(执行前)
    expect(创建历史出库快照([订单], 履约.fulfillmentOrderNo).recipient).toBeNull()
  })

  it('已保存合并安排需先撤销；独立门牌改变会刷新人工和自动合单身份', () => {
    订单.manualShippingPlan = { id: 'TEST-PLAN', kind: '合并发货', orderNos: [单号, 'OTHER'], packages: [], reason: '', updatedAt: '' }
    expect(修改收货地址阻断原因(订单).join('')).toContain('撤销')
    delete 订单.manualShippingPlan
    订单.buyerExternalId = 'TEST-BUYER'
    const 人工组 = 人工发货完整收件身份(订单)
    const 自动组 = 读取合单分组身份(订单).key
    expect(保存({ houseNumber: '21' }).成功).toBe(true)
    expect(人工发货完整收件身份(订单)).not.toBe(人工组)
    expect(读取合单分组身份(订单).key).not.toBe(自动组)
  })
})
