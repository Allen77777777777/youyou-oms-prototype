import { beforeEach, describe, expect, it } from 'vitest'
import { parseReturnFull } from '../eBay退换货申请/接口契约'
import { resetReturnSession, returnSession } from '../eBay退换货申请/数据'
import { createReturnAddressMappings, returnAddressMappings, WINIT_RETURN_ADDRESS } from '../退货地址映射/模型'
import { afterSaleActors, activeAfterSaleActor, afterSaleRecords } from './会话'
import { initializeReturnRegistrationHistory } from './演示数据'
import { addVerifiedReturnTracking, linkExistingReturnWarehouse, refreshReturnWarehouse, returnRegistrationView, syncReturnRegistration,
  pauseReturnRegistration, resumeReturnRegistration, previewReturnRegistration, previewVerifiedReturnTracking } from './退货登记'

function demo(id: string) {
  const returnId = `DEMO-RT-WH-${id}`
  return {
    record: afterSaleRecords.value.find(record => record.returnId === returnId)!,
    row: returnSession.records.find(row => row.id === returnId)!,
  }
}

describe('退货登记原型', () => {
  beforeEach(() => {
    activeAfterSaleActor.value = afterSaleActors[0]!
    afterSaleRecords.value = []
    returnAddressMappings.value = createReturnAddressMappings()
    resetReturnSession()
    initializeReturnRegistrationHistory()
  })

  it('缺跟踪号时不创建，补录后登记同一笔，保持平台运单为空', () => {
    const { record, row } = demo('WAIT')
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '未创建', issues: ['缺少退货跟踪号'] })
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBeUndefined()
    expect(addVerifiedReturnTracking(record, row, { trackingNumber: 'DEMO-VERIFIED-TRACK', carrier: 'USPS', evidence: '买家面单' })).toBe('')
    const attempt = record.returnRegistration?.attempt
    expect(attempt?.request).toMatchObject({ trackingNumber: 'DEMO-VERIFIED-TRACK', goods: [{ quantity: 1 }] })
    expect(row.detail?.shipments).toEqual([])
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBe(attempt)
    expect(refreshReturnWarehouse(record)).toBe('')
    expect(record.returnRegistration?.attempt?.state).toBe(4)
  })

  it('退货地址不匹配时仍未创建', () => {
    const { record, row } = demo('ADDRESS')
    expect(returnRegistrationView(record, row).issues[0]).toMatch(/匹配|映射|未找到/)
    expect(record.returnRegistration?.attempt).toBeUndefined()
  })

  it('万邑通回执保存仓方 RMA 与原始状态，出口易在取得流水前已创建', () => {
    const winit = demo('WINIT').record
    expect(winit.returnRegistration?.attempt).toMatchObject({ phase: 'created', rma: expect.stringMatching(/^RMA-/), state: 'OD' })
    expect(refreshReturnWarehouse(winit)).toBe('')
    expect(winit.returnRegistration?.attempt?.state).toBe('RE')
    const ck1 = demo('CK1').record
    expect(ck1.returnRegistration?.attempt?.phase).toBe('created')
    expect(ck1.returnRegistration?.attempt?.number).toBeUndefined()
    expect(refreshReturnWarehouse(ck1)).toBe('')
    expect(ck1.returnRegistration?.attempt).toMatchObject({ number: expect.stringMatching(/^CK1-R-/), state: 'WaitReceiving' })
  })

  it('创建结果不明先查询，后续查询失败保留原状态', () => {
    const { record, row } = demo('CHECK')
    const attempt = record.returnRegistration?.attempt
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '未创建', issues: ['创建结果待核查'] })
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBe(attempt)
    expect(refreshReturnWarehouse(record)).toContain('尚未查到')
    expect(attempt?.phase).toBe('unknown')
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBe(attempt)
    expect(refreshReturnWarehouse(record)).toBe('')
    expect(attempt).toMatchObject({ phase: 'created', state: 1 })
    const lookupAt = attempt?.lookupAt
    expect(refreshReturnWarehouse(record)).toContain('同步失败')
    expect(attempt).toMatchObject({ state: 1, lookupAt, syncError: true })
  })

  it('仓后台已有登记时核实编号后关联，仓状态来源仍可查询', () => {
    const { record, row } = demo('MANUAL')
    expect(record.returnRegistration?.attempt).toBeUndefined()
    expect(linkExistingReturnWarehouse(record, row, 'WRONG')).not.toBe('')
    expect(linkExistingReturnWarehouse(record, row, 'RT-DEMO-RETURN-MANUAL-01')).toBe('')
    expect(record.returnRegistration?.attempt).toMatchObject({ phase: 'created', number: 'RT-DEMO-RETURN-MANUAL-01' })
    expect(refreshReturnWarehouse(record)).toBe('')
    expect(record.returnRegistration?.attempt?.state).toBe('OD')
  })

  it('仓库明确拒绝也不再发送，保留唯一推送记录和原始资料', () => {
    const { record, row } = demo('RETRY')
    const attempt = record.returnRegistration?.attempt
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '未创建', issueTypes: ['推送异常'], canValidate: false, canPause: false })
    expect(refreshReturnWarehouse(record)).toContain('没有可查询')
    row.detail!.shipments[0]!.trackingNumber = 'DEMO-REPLACED'
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBe(attempt)
    expect(attempt?.request.trackingNumber).toBe('DEMO-RT-RETRY-01')
    expect(record.logs?.filter(log => log.action === '退货登记')).toHaveLength(1)
  })

  const proof = { trackingNumber: 'DEMO-CURRENT', carrier: 'USPS', evidence: '买家面单' }
  it('同号跨申请待核查会拦截，补录预览不写入，更正后最多创建一笔', () => {
    const { record, row } = demo('WAIT')
    const conflict = demo('CHECK').record
    const duplicate = { ...proof, trackingNumber: 'demo-rt-check-01', carrier: ' usps ' }
    expect(previewVerifiedReturnTracking(record, row, duplicate)).toMatchObject({ willSubmit: false, issue: expect.stringContaining('其他售后单') })
    expect(record.returnRegistration).toBeUndefined()
    expect(addVerifiedReturnTracking(record, row, duplicate)).toBe('')
    expect(returnRegistrationView(record, row)).toMatchObject({ issueTypes: ['重复异常'], conflictNos: [conflict.no], status: '未创建' })
    expect(addVerifiedReturnTracking(record, row, proof)).toBe('')
    expect(addVerifiedReturnTracking(record, row, proof)).not.toBe('')
    syncReturnRegistration(record, row)
    expect(record.logs?.filter(log => log.action === '退货登记')).toHaveLength(1)
    expect(record.returnRegistration?.attempt?.request.trackingNumber).toBe(proof.trackingNumber)
  })

  it('暂停后补录只保存，同步也不提交，确认恢复才能首次发送', () => {
    const { record, row } = demo('WAIT')
    expect(pauseReturnRegistration(record, row)).toBe('')
    expect(previewVerifiedReturnTracking(record, row, proof).willSubmit).toBe(false)
    expect(addVerifiedReturnTracking(record, row, proof)).toBe('')
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBeUndefined()
    expect(returnRegistrationView(record, row)).toMatchObject({ paused: true, canResume: true, canLink: true, willSubmit: true })
    expect(resumeReturnRegistration(record, row)).toBe('')
    expect(resumeReturnRegistration(record, row)).not.toBe('')
    expect(returnRegistrationView(record, row)).toMatchObject({ method: '系统推送', status: '已创建', canPause: false })
  })

  it('手工已登记的送达单允许关联但核对原运单，不能恢复自动推送', () => {
    const { record, row } = demo('MANUAL')
    expect(resumeReturnRegistration(record, row)).not.toBe('')
    row.status = row.state = 'ITEM_DELIVERED'
    const shipment = row.detail!.shipments[0]!
    const original = shipment.trackingNumber
    shipment.trackingNumber = 'OTHER'
    expect(linkExistingReturnWarehouse(record, row, 'RT-DEMO-RETURN-MANUAL-01')).not.toBe('')
    shipment.trackingNumber = original
    row.status = row.state = 'CLOSED'
    expect(linkExistingReturnWarehouse(record, row, 'RT-DEMO-RETURN-MANUAL-01')).toBe('')
    expect(returnRegistrationView(record, row)).toMatchObject({ method: '人工关联', canRefresh: true, canResume: false })
    expect(record.logs?.filter(log => log.action === '退货登记')).toHaveLength(0)
  })

  it('无号目的地冲突或不确定包裹数时，不以补录号或唯一有号记录强推', () => {
    const { record, row } = demo('WAIT')
    const shipment = demo('CHECK').row.detail!.shipments[0]!
    row.detail!.shipments = [{ ...shipment, shipmentId: 'A', trackingNumber: '', destinationAddress: WINIT_RETURN_ADDRESS }]
    expect(previewVerifiedReturnTracking(record, row, proof)).toMatchObject({ willSubmit: false, issue: expect.stringContaining('地址冲突') })
    row.detail!.shipments.push({ ...shipment, shipmentId: 'B', trackingNumber: 'TRACK-B' })
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBeUndefined()
    expect(returnRegistrationView(record, row)).toMatchObject({ canSupplement: false, issueTypes: ['物流异常'] })
  })

  it('只有卖家默认地址的非样例不能匹配仓点，已作废运单和平台 RMA 都不能补录', () => {
    const { record, row } = demo('WAIT')
    expect(previewReturnRegistration({ ...row, id: 'ANOTHER' }).warehouseName).toBeUndefined()
    row.detail!.rmaNumber = proof.trackingNumber
    expect(addVerifiedReturnTracking(record, row, proof)).toContain('授权号')
    row.detail!.rmaNumber = null
    row.detail!.shipments = [{ ...demo('CHECK').row.detail!.shipments[0]!, active: false, trackingNumber: proof.trackingNumber }]
    expect(addVerifiedReturnTracking(record, row, proof)).toContain('失效')
    expect(record.returnRegistration?.attempt).toBeUndefined()
  })

  it('同一运单在两个 FULL 来源不一致或有效性未知时，整包阻断且不能补录绕过', () => {
    const { record, row } = demo('WAIT')
    const primary = { shipmentId: 'S1', carrierUsed: 'USPS', active: true, trackingNumber: 'ONE-TRACK' }
    for (const alternate of [{ active: false }, { destinationAddress: { name: '另一仓点' } }, { deliveryStatus: 'DELIVERED' }]) {
      const returnShipmentInfo = { allShipmentTrackings: [primary], shipmentTracking: { ...primary, ...alternate } }
      row.detail!.shipments = parseReturnFull({ detail: { returnShipmentInfo } }).shipments
      expect(row.detail!.shipments).toHaveLength(1)
      syncReturnRegistration(record, row)
      expect(record.returnRegistration?.attempt).toBeUndefined()
      expect(returnRegistrationView(record, row)).toMatchObject({ canSupplement: false, issueTypes: ['物流异常'] })
    }
    const shipment = { ...demo('CHECK').row.detail!.shipments[0]!, trackingNumber: 'ONE-TRACK' }
    row.detail!.shipments = [{ ...shipment, active: null }]
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBeUndefined()
    expect(returnRegistrationView(record, row).issues[0]).toContain('有效性待核实')
    row.detail!.shipments = [shipment, { ...shipment }]
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt?.phase).toBe('created')
  })

  it('有效运单与轨迹独立，轨迹读取失败本身不阻断，送达或已寄出必须查仓', () => {
    const { record, row } = demo('WAIT')
    row.detail!.shipments = [{ ...demo('CHECK').row.detail!.shipments[0]!, readStatus: 'failed', trackingNumber: 'TRACK-UNIQUE' }]
    expect(returnRegistrationView(record, row).willSubmit).toBe(true)
    row.detail!.shipments[0]!.deliveryStatus = 'DELIVERED'
    syncReturnRegistration(record, row)
    expect(returnRegistrationView(record, row).issueTypes).toContain('物流异常')
    row.detail!.shipments[0]!.deliveryStatus = ''
    row.state = row.status = 'ITEM_SHIPPED'
    syncReturnRegistration(record, row)
    expect(record.returnRegistration?.attempt).toBeUndefined()
  })

  it('本次批准量、原出库余量和商品归属必须全部核验', () => {
    const { record, row } = demo('WAIT')
    row.quantity = record.items[0]!.quantity = 2
    expect(previewVerifiedReturnTracking(record, row, proof).issue).toContain('批准数量')
    record.approvedReturnQty = 2
    expect(previewVerifiedReturnTracking(record, row, proof).issue).toContain('可登记数量')
    row.quantity = record.items[0]!.quantity = record.approvedReturnQty = 1
    record.items[0]!.lineId = 'UNKNOWN'
    expect(previewVerifiedReturnTracking(record, row, proof).issue).toContain('归属')
  })

  it('已推送后换号、多条活动运单及仓单作废均只核查原单', () => {
    const { record, row } = demo('CHANGE')
    const attempt = record.returnRegistration!.attempt!
    expect(returnRegistrationView(record, row)).toMatchObject({ registrationTracking: 'DEMO-RT-CHANGE-01', check: { trackingNumber: 'DEMO-RT-CHANGE-02' }, issueTypes: ['物流异常'] })
    row.detail!.shipments.push({ ...row.detail!.shipments[0]!, shipmentId: 'SECOND' })
    attempt.state = 6
    syncReturnRegistration(record, row)
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '已创建', issueTypes: ['物流异常', '结果异常'], canValidate: false })
    expect(record.returnRegistration!.attempt).toBe(attempt)
  })

  it('同包出口易回传两条流水，状态不推算实收，重复回执不再累加', () => {
    const { record, row } = demo('CK1')
    refreshReturnWarehouse(record)
    expect(returnRegistrationView(record, row).flows).toHaveLength(2)
    expect(returnRegistrationView(record, row).goods[0]?.difference).toBeUndefined()
    refreshReturnWarehouse(record)
    refreshReturnWarehouse(record)
    expect(returnRegistrationView(record, row).goods[0]).toMatchObject({ quantity: 2, receivedQty: 2, difference: 0 })
    expect(record.warehouseReceipts).toHaveLength(2)
  })

  it('已登记的实收凭证必须与推仓时的仓账号和仓点一致', () => {
    const { record, row } = demo('SHORT')
    const receipt = record.warehouseReceipts![0]!
    const original = receipt.accountId
    receipt.accountId = 'OTHER-ACCOUNT'
    expect(returnRegistrationView(record, row).goods[0]?.receivedQty).toBeUndefined()
    receipt.accountId = original
    receipt.warehouse = '另一仓点'
    expect(returnRegistrationView(record, row).goods[0]?.receivedQty).toBeUndefined()
    expect(returnRegistrationView(record, row).issueTypes).toContain('收货异常')
  })

  it('实收差异可见，临期待办不因仓库已完成消失，取得后续处置结果再清除', () => {
    const short = demo('SHORT')
    expect(returnRegistrationView(short.record, short.row)).toMatchObject({ issueTypes: ['收货异常'], goods: [{ receivedQty: 1, difference: -1 }] })
    const due = demo('DUE')
    const view = returnRegistrationView(due.record, due.row)
    expect(view).toMatchObject({ issueTypes: ['处置异常'], task: expect.stringContaining('即将到期'), attempt: { state: 'OC' } })
    expect(Date.parse(view.deadline!) - Date.parse(view.attempt!.storedAt!)).toBe(15 * 86_400_000)
    refreshReturnWarehouse(due.record)
    expect(returnRegistrationView(due.record, due.row)).toMatchObject({ task: '', dispositionResult: '仓方已确认后续上架', deadline: view.deadline })
  })

  it('失去店铺权限或来源受限后不回显旧商品及运单，也不能刷新原仓', () => {
    const { record, row } = demo('WINIT')
    row.detail!.itemOnHold = true
    expect(returnRegistrationView(record, row).goods[0]?.title).toContain('已隐藏')
    row.detail!.contentOnHold = true
    expect(returnRegistrationView(record, row)).toMatchObject({ goods: [], flows: [], registrationTracking: '', canRefresh: false })
    row.detail!.contentOnHold = false
    activeAfterSaleActor.value = { ...afterSaleActors[0]!, shopIds: [] }
    expect(refreshReturnWarehouse(record)).not.toBe('')
    expect(returnRegistrationView(record, row).attempt).toBeUndefined()
  })

  it('过期售后副本、替换后的申请快照均不可触发创建', () => {
    const { record, row } = demo('WAIT')
    const recordCopy = { ...record }, rowCopy = { ...row }
    expect(addVerifiedReturnTracking(recordCopy, row, proof)).not.toBe('')
    expect(addVerifiedReturnTracking(record, rowCopy, proof)).not.toBe('')
    expect(record.returnRegistration).toBeUndefined()
  })

  it('同一申请已确认作废的旧运单不参与当前包裹匹配，曾推送的草稿保持已创建', () => {
    const { record, row } = demo('WAIT')
    const source = demo('CHECK').row.detail!.shipments[0]!
    row.detail!.shipments = [{ ...source, active: false }, { ...source, shipmentId: 'NEW', trackingNumber: 'NEW-TRACK' }]
    syncReturnRegistration(record, row)
    const attempt = record.returnRegistration!.attempt!
    attempt.state = 0
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '已创建', canValidate: false, issueTypes: ['结果异常'], flows: [{ state: 0 }] })
  })
})
