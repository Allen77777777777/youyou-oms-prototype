import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

import { 获取全部页面菜单 } from '@/配置/菜单'
import 中台布局 from '@/布局/中台布局.vue'
import eBay订单页面 from '@/页面/eBay订单/eBay订单页面.vue'
import 全渠道订单详情路由页 from '@/页面/全渠道订单/全渠道订单详情路由页.vue'
import 全渠道订单页面 from '@/页面/全渠道订单/全渠道订单页面.vue'
import { returnDetailRoute } from '@/页面/eBay退换货申请/详情路由'
import { disputeDetailRoute, disputeLocation } from '@/页面/eBay纠纷/导航'
import { buyerDetailRoute } from '@/页面/eBay买家详情/导航'
import { retainBuyerSourcePage } from '@/布局/买家浏览保留'
import 占位页面 from '@/页面/占位页面.vue'

const 已实现页面: Record<string, RouteRecordRaw['component']> = {
  'oms-all-orders': 全渠道订单页面,
  'oms-ebay-orders': eBay订单页面,
  'oms-temu-authorization': () => import('@/页面/Temu店铺授权/Temu店铺授权页面.vue'),
  'oms-temu-products': () => import('@/页面/Temu在线商品/Temu在线商品页面.vue'),
  'oms-temu-price-review': () => import('@/页面/Temu半托管核价/Temu半托管核价页面.vue'),
  'oms-shipping-confirmation': () => import('@/页面/订单标发/订单标发页面.vue'),
  'oms-order-processing': () => import('@/页面/订单处理/订单处理页面.vue'),
  'oms-manual-orders': () => import('@/页面/手工订单/手工订单页面.vue'),
  'oms-outbound-orders': () => import('@/页面/仓配管理/三方仓出库单页面.vue'),
  'oms-logistics-orders': () => import('@/页面/仓配管理/物流下单页面.vue'),
  'oms-tracking': () => import('@/页面/物流轨迹/物流轨迹页面.vue'),
  'oms-order-rules': () => import('@/页面/订单规则/订单规则页面.vue'),
  'oms-business-settings': () => import('@/页面/业务配置/业务配置页面.vue'),
  'oms-logistics-channels': () => import('@/页面/仓配管理/物流渠道管理页面.vue'),
  'oms-warehouse-inventory': () => import('@/页面/三方仓库存/三方仓库存页面.vue'),
  'oms-inventory-aging': () => import('@/页面/三方仓库龄/三方仓库龄页面.vue'),
  'oms-ebay-messages': () => import('@/页面/eBay站内信/eBay站内信页面.vue'),
  'oms-tickets': () => import('@/页面/工单管理/工单管理页面.vue'),
  'oms-ebay-disputes': () => import('@/页面/eBay纠纷/eBay纠纷页面.vue'),
  'oms-message-templates': () => import('@/页面/消息模板管理/消息模板管理页面.vue'),
  'oms-ebay-reviews': () => import('@/页面/eBay评价/eBay评价页面.vue'),
  'oms-ebay-review-statistics': () => import('@/页面/eBay评价统计/eBay评价统计页面.vue'),
  'oms-service-kpi': () => import('@/页面/客服KPI统计/客服KPI统计页面.vue'),
  'oms-ebay-cancellations': () => import('@/页面/eBay取消订单申请/eBay取消订单申请页面.vue'),
  'oms-ebay-returns': () => import('@/页面/eBay退换货申请/eBay退换货申请页面.vue'),
  'oms-ebay-after-sale-orders': () => import('@/页面/售后单管理/售后单管理页面.vue'),
  'oms-ebay-return-address-mappings': () => import('@/页面/退货地址映射/退货地址映射页面.vue'),
  'oms-after-sale-statistics': () => import('@/页面/售后统计/售后统计页面.vue'),
  'oms-auto-service-rules': () => import('@/页面/自动客服规则/自动客服规则页面.vue'),
}

const 页面路由: RouteRecordRaw[] = 获取全部页面菜单().map((菜单) => ({
  path: 菜单.路径!,
  name: 菜单.id,
  component: 已实现页面[菜单.id] ?? 占位页面,
  meta: {
    title: 菜单.标题,
    source: 菜单.来源,
    rememberTabLocation: ['oms-ebay-disputes', 'oms-ebay-after-sale-orders', 'oms-ebay-return-address-mappings'].includes(菜单.id),
  },
}))

const eBay订单详情路由: RouteRecordRaw = {
  path: '/oms/orders/ebay/:sellerId/:orderId',
  name: 'oms-ebay-order-detail',
  component: eBay订单页面,
  meta: {
    title: 'eBay订单详情',
    source: '用户规划',
    activeMenu: '/oms/orders/ebay',
    tabTitlePrefix: 'eBay',
    tabTitleParam: 'orderId',
  },
}

const 全渠道订单详情路由: RouteRecordRaw = {
  path: '/oms/orders/all/:systemOrderNo',
  name: 'oms-all-order-detail',
  component: 全渠道订单详情路由页,
  meta: {
    title: '全渠道订单详情',
    source: '用户规划',
    activeMenu: '/oms/orders/all',
    tabTitlePrefix: '订单',
    tabTitleParam: 'systemOrderNo',
  },
}

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      component: 中台布局,
      redirect: '/index',
      children: [...页面路由, 全渠道订单详情路由, eBay订单详情路由,
        returnDetailRoute, disputeDetailRoute, buyerDetailRoute,
        { path: '/oms/ebay-service/negative-reviews', redirect: to => ({ path: '/oms/ebay-service/review-statistics', query: to.query }) },
        { path: '/oms/ebay-service/after-sales', redirect: '/oms/ebay-service/cancellations' },
        ...(['new', 'edit', 'copy'] as const).map(mode => ({
        path: `/oms/self-fulfillment/order-rules/${mode}/:sessionId`,
        name: `oms-order-rule-${mode}`,
        component: () => import('@/页面/订单规则/规则编辑页面.vue'),
        meta: { title: mode === 'new' ? '新增规则' : mode === 'edit' ? '编辑规则' : '复制规则', source: '用户规划', activeMenu: '/oms/self-fulfillment/order-rules', ruleEditorMode: mode },
      })),
        ...(['new', 'edit', 'copy'] as const).map(mode => ({
          path: `/oms/ebay-service/automation-rules/${mode}/:sessionId`,
          name: `oms-auto-service-rule-${mode}`,
          component: () => import('@/页面/自动客服规则/规则编辑页面.vue'),
          meta: { title: mode === 'new' ? '新增客服规则' : mode === 'edit' ? '编辑客服规则' : '复制客服规则', source: '用户规划', activeMenu: '/oms/ebay-service/automation-rules', serviceRuleEditorMode: mode },
        })),
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/index' },
  ],
})

router.beforeEach(async (to, from) => {
  if (to.name !== 'oms-ebay-buyer-detail') return
  const shopId = String(to.params.shopId || ''), buyerId = String(to.params.buyerId || '')
  const { getBuyerProfile } = await import('@/页面/eBay买家详情/聚合')
  const profile = getBuyerProfile(shopId, buyerId)
  if (profile.found && (profile.canonicalShopId !== shopId || profile.canonicalBuyerId !== buyerId)) {
    return { name: 'oms-ebay-buyer-detail', params: { shopId: profile.canonicalShopId, buyerId: profile.canonicalBuyerId }, replace: true }
  }
  retainBuyerSourcePage(from.path)
  retainBuyerSourcePage(to.path)
})

// 原有纠纷工单、书签使用 ?shopId=...&caseId=...。保留原身份并进入正式详情。
router.beforeEach(to => {
  if (to.name !== 'oms-ebay-disputes' || (to.query.shopId === undefined && to.query.caseId === undefined)) return
  const { shopId, caseId: id } = to.query
  if (typeof shopId !== 'string' || !shopId || typeof id !== 'string' || !id) return
  return { ...disputeLocation(shopId, 'EBAY_CASE', id), replace: true }
})
