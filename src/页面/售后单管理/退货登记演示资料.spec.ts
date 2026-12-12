import { beforeEach, describe, expect, it } from 'vitest'
import { resetReturnSession, returnSession } from '../eBay退换货申请/数据'
import { createReturnAddressMappings, returnAddressMappings } from '../退货地址映射/模型'
import { activeAfterSaleActor, afterSaleActors, afterSaleRecords } from './会话'
import { initializeReturnRegistrationHistory } from './演示数据'
import { returnRegistrationDemoFacts, returnRegistrationDemos } from './退货登记演示资料'

function sample(suffix: string) {
  const id = 'DEMO-RT-WH-' + suffix
  const row = returnSession.records.find(item => item.id === id)!
  const record = afterSaleRecords.value.find(item => item.returnId === id)!
  return { row, record, facts: returnRegistrationDemoFacts(id)! }
}

describe('退货登记历史样例', () => {
  beforeEach(() => {
    activeAfterSaleActor.value = afterSaleActors[0]!
    returnAddressMappings.value = createReturnAddressMappings()
    afterSaleRecords.value = []
    resetReturnSession()
    initializeReturnRegistrationHistory()
  })

  it('受理入口没有提前建单，历史单保持申请、批准和包裹商品数量一致', () => {
    expect(sample('GC').record).toBeUndefined()
    const historical = returnRegistrationDemos.filter(item => item.mode !== 'application')
    expect(afterSaleRecords.value).toHaveLength(historical.length)
    for (const { id } of historical) {
      const { row, record, facts } = sample(id.slice('DEMO-RT-WH-'.length))
      expect(record.items).toMatchObject([{ title: row.title, quantity: facts.quantity }])
      expect(record.approvedReturnQty).toBe(facts.quantity)
      expect(row.detail).toMatchObject({ itemTitle: row.title, summaryQuantity: facts.quantity, fullQuantity: facts.quantity })
      expect(row.detail!.shipments.filter(shipment => shipment.active)).toHaveLength(facts.tracking ? 1 : 0)
    }
  })

  it('改动地址配置不会改变原仓点和本次已核实寄回目的地', () => {
    const { facts } = sample('WAIT')
    const mapping = returnAddressMappings.value.find(item => item.targetKey === facts.warehouseKey)!
    mapping.targetKey = sample('WINIT').facts.warehouseKey
    mapping.address.addressLine1 = '900 Other Demo Road'
    expect(sample('WAIT').facts).toMatchObject({ warehouseKey: facts.warehouseKey, confirmedAddress: facts.confirmedAddress })
  })

  it('推仓后换号只改来源物流，重进售后页面不覆盖新号码或重新生成登记', () => {
    const { row, record } = sample('CHANGE')
    const attempt = record.returnRegistration?.attempt
    expect(attempt?.request.trackingNumber).toBe('DEMO-RT-CHANGE-01')
    expect(row.detail?.shipments[0]?.trackingNumber).toBe('DEMO-RT-CHANGE-02')
    const count = afterSaleRecords.value.length
    initializeReturnRegistrationHistory()
    expect(afterSaleRecords.value).toHaveLength(count)
    expect(sample('CHANGE').record.returnRegistration?.attempt).toBe(attempt)
    expect(row.history).toHaveLength(1)
    resetReturnSession()
    initializeReturnRegistrationHistory()
    expect(sample('CHANGE').row.tracking).toBe('DEMO-RT-CHANGE-02')
    expect(sample('CHANGE').record.returnRegistration?.attempt).toBe(attempt)
  })

  it('送达的人工仓单未提前认领，登记两件的商品仍各自只有一个退回包裹', () => {
    const manual = sample('MANUAL')
    expect(manual.row.status).toBe('ITEM_DELIVERED')
    expect(manual.row.detail?.shipments[0]?.actualDeliveryDate).toBeTruthy()
    expect(manual.record.returnRegistration?.attempt).toBeUndefined()
    expect(manual.record.warehouseReceipts).toBeUndefined()
    for (const id of ['SHORT', 'CK1']) {
      const { row, record } = sample(id)
      expect(row.detail?.shipments).toHaveLength(1)
      expect(record.returnRegistration?.attempt?.request.goods).toMatchObject([{ quantity: 2 }])
    }
  })
})
