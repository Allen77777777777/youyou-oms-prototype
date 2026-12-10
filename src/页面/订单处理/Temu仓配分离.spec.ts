import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { 渠道会话 } from '../仓配管理/渠道状态'
import { Temu仓配分离试点 } from '../仓配管理/Temu仓配分离配置'
import { 更新渠道面单设置 } from '../仓配管理/物流渠道配置'
import { platformServiceRows } from '../仓配管理/平台物流服务目录'
import { 获取平台状态说明 } from '../全渠道订单/订单工具'
import { 共享标发单 } from '../订单标发/演示会话'
import { 运行自动推单轮次 } from '../业务配置/自动推单执行'
import { 共享订单, 仓库执行记录, 当前版本, 订单版本, 执行演示审核, 执行演示推单, 执行演示Temu物流动作 } from './演示会话'
import { 同步演示仓库状态, 退回待审核阻断原因, 执行演示退回待审核 } from './操作功能模型'
import type { Temu物流动作 } from './Temu仓配分离'

const 试点单号 = 'OMS-DEMO-TEMU-LABEL-01'
const 初始订单 = JSON.stringify(共享订单.value.find(单 => 单.systemOrderNo === 试点单号))
const 试点渠道 = () => 渠道会话.value.find(项 => 项.id === Temu仓配分离试点.channelId)!
const 试点订单 = () => 共享订单.value.find(单 => 单.systemOrderNo === 试点单号)!
const 推荐平台渠道 = { siteCode: Temu仓配分离试点.siteCode, serviceId: Temu仓配分离试点.serviceId }

beforeEach(() => {
  共享订单.value[共享订单.value.findIndex(单 => 单.systemOrderNo === 试点单号)] = JSON.parse(初始订单)
  delete 订单版本.value[试点单号]
  更新渠道面单设置(试点渠道(), true, [推荐平台渠道])
})
afterEach(() => {
  vi.useRealTimers()
  更新渠道面单设置(试点渠道(), false, [], [])
  仓库执行记录.value = 仓库执行记录.value.filter(单 => !单.订单号.includes(试点单号))
})

function 审核() {
  const 结果 = 执行演示审核(试点单号, 当前版本(试点单号))
  expect(结果.成功, 结果.信息).toBe(true)
  return 试点订单().fulfillmentOrders.find(项 => 项.isActive)!
}

const 动作 = (履约单号: string, 操作: Temu物流动作, 渠道ID?: string) => 执行演示Temu物流动作(试点单号, 履约单号, 当前版本(试点单号), 操作, 渠道ID)
const 推仓 = (履约单号: string) => 执行演示推单(试点单号, 履约单号, 当前版本(试点单号))

describe('Temu 直连仓配分离', () => {
  it('开关保持关闭时审核走仓配一体，不创建平台物流单', () => {
    更新渠道面单设置(试点渠道(), false, [推荐平台渠道])
    const 履约 = 审核()
    expect(履约.route.labelMode).toBe('仓配一体')
    expect(履约.temuLogistics).toBeUndefined()
  })

  it('同一个销售站点绑定多项渠道时须明确选择，本包记录实际提交的渠道', () => {
    const 另一渠道 = platformServiceRows.value.find(项 => 项.siteCode === 推荐平台渠道.siteCode && 项.id !== 推荐平台渠道.serviceId)!
    更新渠道面单设置(试点渠道(), true, [推荐平台渠道, { siteCode: 推荐平台渠道.siteCode, serviceId: 另一渠道.id }])
    const 履约 = 审核()
    expect(动作(履约.fulfillmentOrderNo, '申请面单').信息).toContain('请选择本包裹')
    expect(动作(履约.fulfillmentOrderNo, '申请面单', 'other').成功).toBe(false)
    expect(动作(履约.fulfillmentOrderNo, '申请面单', 另一渠道.id).成功).toBe(true)
    expect(履约.temuLogistics?.binding.serviceId).toBe(另一渠道.id)
  })

  it('审核保留预选 API 面单渠道，购单按该渠道出回执且不写平台已发货', () => {
    const API渠道 = 'DEMO-LABEL-API-US'
    更新渠道面单设置(试点渠道(), true, [推荐平台渠道], [API渠道])
    试点订单().defaultRoute!.labelChannelId = API渠道
    const 履约 = 审核()
    expect(履约.route.labelChannelId).toBe(API渠道)
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
    expect(履约.temuLogistics).toMatchObject({ phase: '可推仓', binding: { serviceId: API渠道, channelType: 'API 对接物流' } })
    expect(试点订单().platformOrderStatus).toBe('2')
    expect(推仓(履约.fulfillmentOrderNo).成功).toBe(true)
  })

  it('自定义渠道登记跟踪号和文件后才能随原履约推仓', () => {
    const 自定义渠道 = 'DEMO-LABEL-MANUAL-US'
    更新渠道面单设置(试点渠道(), true, [], [自定义渠道])
    const 履约 = 审核()
    expect(动作(履约.fulfillmentOrderNo, '申请面单', 自定义渠道).成功).toBe(false)
    expect(履约.temuLogistics?.phase).toBe('待下单')
    const 上传 = 执行演示Temu物流动作(试点单号, 履约.fulfillmentOrderNo, 当前版本(试点单号), '申请面单', 自定义渠道, undefined, '人工', {
      trackingNumber: ' LOCAL-TRACK-01 ', label: { ref: 'label.pdf', uri: 'data:application/pdf;base64,JVBERi0xLjQK', format: 'PDF' },
    })
    expect(上传.成功, 上传.信息).toBe(true)
    expect(履约.temuLogistics).toMatchObject({ phase: '可推仓', trackingNumber: 'LOCAL-TRACK-01', label: { ref: 'label.pdf' } })
    expect(试点订单().platformOrderStatus).toBe('2')
    expect(推仓(履约.fulfillmentOrderNo).成功).toBe(true)
  })

  it('仓渠已关联本销售站点时，仍须使用订单实际店铺的授权和发货仓映射', () => {
    试点订单().storeId = 'DEMO-SHOP-WITHOUT-WAREHOUSE-MAPPING'
    const 结果 = 执行演示审核(试点单号, 当前版本(试点单号))
    expect(结果.成功).toBe(false)
    expect(结果.信息).toContain('该订单店铺或站点缺少有效授权，或没有唯一可购单的 Temu 发货仓映射')
    expect(试点订单().fulfillmentOrders).toHaveLength(0)
  })

  it('平台先显示已发货，OMS 仍能携原面单推仓并按真实模拟回执推进', () => {
    const 订单 = 试点订单()
    const 履约 = 审核()
    const 单 = 履约.temuLogistics!
    expect(单.status).toBe('待下单')
    expect(履约.items).toHaveLength(2)
    expect(推仓(履约.fulfillmentOrderNo).信息).toContain('有效面单和跟踪号')
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(false)
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(获取平台状态说明(订单).text).toBe('已发货')
    expect(订单.processingStatus).toBe('待推单')
    expect(仓库执行记录.value.some(项 => 项.履约单号 === 履约.fulfillmentOrderNo)).toBe(false)
    expect(推仓(履约.fulfillmentOrderNo).成功).toBe(false)
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
    expect(单.label?.uri).toMatch(/^data:image\/svg\+xml/)
    const 提交 = 推仓(履约.fulfillmentOrderNo)
    expect(提交.成功, 提交.信息).toBe(true)
    const 仓单 = 仓库执行记录.value.find(项 => 项.出库单号 === 提交.对象号)!
    expect(仓单.temuLabel).toEqual({ logisticsOrderNo: 单.no, packageSn: 单.packageSn, trackingNumber: 单.trackingNumber, label: 单.label })
    expect(仓单.出库事实).toMatchObject({ shipped: 0, tracking: null, shippedAt: null })
    expect(订单.processingStatus).toBe('待推单')
    expect(仓单.状态).toBe('下单中')
    expect(推仓(履约.fulfillmentOrderNo).成功).toBe(false)
    expect(同步演示仓库状态(仓单.出库单号).成功).toBe(true)
    expect(订单.processingStatus).toBe('待发货')
    expect(仓单.出库事实?.shipped).toBe(0)
    expect(同步演示仓库状态(仓单.出库单号).成功).toBe(true)
    expect(订单.processingStatus).toBe('已发货')
    expect(仓单.出库事实).toMatchObject({ shipped: 3, tracking: 单.trackingNumber })
    expect(共享标发单.value.some(项 => 项.orderNo === 试点单号)).toBe(false)
  })

  it('正常受理后系统沿原请求自动同步并取得面单，推仓仍由订单履约办理', async () => {
    vi.useFakeTimers()
    const 履约 = 审核()
    const 单 = 履约.temuLogistics!
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    const 原请求 = 单.requestRef
    expect(单).toMatchObject({ phase: '待查询', automaticPending: true })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(单).toMatchObject({ phase: '可推仓', automaticPending: false, requestRef: 原请求 })
    expect(单.events.map(event => event.action)).toEqual(['审核通过', '申请面单', '查询购单', '取面单'])
    expect(试点订单()).toMatchObject({ platformOrderStatus: '4', processingStatus: '待推单' })
    expect(仓库执行记录.value.some(item => item.履约单号 === 履约.fulfillmentOrderNo)).toBe(false)
  })

  it('自动未取得面单时保留原包，按原包手动获取可恢复', async () => {
    vi.useFakeTimers()
    试点订单().temuShippingDemo!.result = '首次取件失败'
    const 履约 = 审核()
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    await vi.advanceTimersByTimeAsync(1_000)
    const 单 = 履约.temuLogistics!
    expect(单).toMatchObject({ phase: '待取面单', automaticPending: false, reason: expect.stringContaining('暂不可用') })
    const 原包 = 单.packageSn
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
    expect(单).toMatchObject({ phase: '可推仓', packageSn: 原包 })
  })

  it('关闭仓渠道开关停止新申请，已提交的原包仍可查询和取面单', () => {
    const 履约 = 审核()
    更新渠道面单设置(试点渠道(), false, [推荐平台渠道])
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(false)
    expect(履约.temuLogistics?.requestRef).toBeUndefined()
    更新渠道面单设置(试点渠道(), true, [推荐平台渠道])
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    更新渠道面单设置(试点渠道(), false, [推荐平台渠道])
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
  })

  it('超时只认领原购单，异常状态仍阻止交付面单及推仓', () => {
    试点订单().temuShippingDemo!.result = '购单超时'
    const 履约 = 审核()
    expect(动作(履约.fulfillmentOrderNo, '申请面单')).toMatchObject({ 成功: false, 待核查: true })
    const 原请求 = 履约.temuLogistics?.requestRef
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(false)
    expect(动作(履约.fulfillmentOrderNo, '重新下单').信息).toContain('先同步下单结果')
    expect(执行演示Temu物流动作(试点单号, 履约.fulfillmentOrderNo, 当前版本(试点单号), '作废', undefined, '渠道不可用').成功).toBe(false)
    expect(退回待审核阻断原因(试点订单()).join('')).toContain('原 Temu 购单已提交')
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(履约.temuLogistics?.requestRef).toBe(原请求)
    试点订单().blockReason = 'Temu 改址待核实'
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(false)
    expect(推仓(履约.fulfillmentOrderNo).成功).toBe(false)
  })

  it('查明未生效后在原物流单重新下单，保留原请求并记录新请求', () => {
    试点订单().temuShippingDemo!.result = '超时后确认未生效'
    const 履约 = 审核()
    const 物流单 = 履约.temuLogistics!
    expect(动作(履约.fulfillmentOrderNo, '申请面单')).toMatchObject({ 待核查: true })
    const 原请求 = 物流单.requestRef
    const 业务单号 = 物流单.no
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(物流单).toMatchObject({ phase: '已确认未生效', status: '下单失败' })
    expect(物流单.packageSn).toBeUndefined()
    expect(动作(履约.fulfillmentOrderNo, '重新下单').成功).toBe(true)
    const 新请求 = 物流单.requestRef
    expect(物流单.no).toBe(业务单号)
    expect(新请求).not.toBe(原请求)
    expect(物流单.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: '查询购单', result: '已确认未生效', requestRef: 原请求 }),
      expect.objectContaining({ action: '重新下单', requestRef: 新请求 }),
    ]))
    expect(动作(履约.fulfillmentOrderNo, '重新下单').成功).toBe(false)
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
  })

  it('已确认未生效的物流单可填原因作废，原订单留待推单并可退回待审核', () => {
    const orderNo = 'OMS-DEMO-TEMU-LABEL-05'
    const index = 共享订单.value.findIndex(单 => 单.systemOrderNo === orderNo)
    const before = JSON.stringify(共享订单.value[index])
    const oldVersion = 当前版本(orderNo)
    const 订单 = 共享订单.value[index]!
    const 履约 = 订单.fulfillmentOrders[0]!
    const 原请求 = 履约.temuLogistics?.requestRef
    更新渠道面单设置(试点渠道(), false, [推荐平台渠道])
    try {
      const 作废 = (原因: string) => 执行演示Temu物流动作(orderNo, 履约.fulfillmentOrderNo, 当前版本(orderNo), '作废', undefined, 原因)
      expect(作废('  ').成功).toBe(false)
      expect(作废('改用仓库提供面单').成功).toBe(true)
      expect(履约.temuLogistics).toMatchObject({ phase: '已作废', status: '已作废', requestRef: 原请求 })
      expect(履约.temuLogistics?.reason).toContain('改用仓库提供面单')
      expect(订单.processingStatus).toBe('待推单')
      expect(执行演示推单(orderNo, 履约.fulfillmentOrderNo, 当前版本(orderNo)).信息).toContain('物流单已作废')
      expect(执行演示退回待审核(orderNo, 当前版本(orderNo), '重新安排发货').成功).toBe(true)
      expect(订单.processingStatus).toBe('待审核')
      expect(履约.temuLogistics?.status).toBe('已作废')
    } finally {
      共享订单.value[index] = JSON.parse(before)
      订单版本.value[orderNo] = oldVersion
    }
  })

  it('手工选择面单试点，平台状态来源不明时拦截，定时任务不接手', () => {
    试点订单().temuShippingDemo!.result = '正常购单'
    const 履约 = 审核()
    expect(动作(履约.fulfillmentOrderNo, '申请面单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '查询购单').成功).toBe(true)
    expect(动作(履约.fulfillmentOrderNo, '取面单').成功).toBe(true)
    // 仅让本试点订单被扫描，以免在测试中修改其他演示样例。
    const 原订单 = 共享订单.value
    共享订单.value = [试点订单()]
    try { expect(运行自动推单轮次()?.rows).toEqual([expect.objectContaining({ status: '跳过' })]) }
    finally { 共享订单.value = 原订单 }
    试点订单().platformOrderStatus = '4'
    expect(推仓(履约.fulfillmentOrderNo).信息).toContain('平台状态与原购单未核实')
  })

  it('退回未购单的履约只作废本地物流单，重审生成新物流单', () => {
    const 原单 = 审核().temuLogistics!
    expect(执行演示退回待审核(试点单号, 当前版本(试点单号), '重新核实仓路由').成功).toBe(true)
    expect(原单.status).toBe('已作废')
    expect(审核().temuLogistics?.no).not.toBe(原单.no)
  })
})
