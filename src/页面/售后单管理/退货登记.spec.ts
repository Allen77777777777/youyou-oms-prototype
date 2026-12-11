import { beforeEach, describe, expect, it } from 'vitest'
import { resetReturnSession, returnSession } from '../eBay退换货申请/数据'
import { createReturnAddressMappings, returnAddressMappings } from '../退货地址映射/模型'
import { afterSaleActors, activeAfterSaleActor, afterSaleRecords } from './会话'
import { initializeReturnRegistrationHistory } from './演示数据'
import { addVerifiedReturnTracking, linkExistingReturnWarehouse, refreshReturnWarehouse, retryReturnRegistration, returnRegistrationView, syncReturnRegistration } from './退货登记'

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

  it('仓库明确未创建时才可重试，保持原登记编号', () => {
    const { record, row } = demo('RETRY')
    const reference = record.returnRegistration?.reference
    expect(returnRegistrationView(record, row)).toMatchObject({ status: '未创建', issues: ['仓库明确未创建'] })
    expect(refreshReturnWarehouse(record)).toContain('没有可查询')
    expect(retryReturnRegistration(record, row)).toBe('')
    expect(record.returnRegistration).toMatchObject({ reference, attempt: { phase: 'created', state: 1 } })
    expect(retryReturnRegistration(record, row)).not.toBe('')
  })
})
