<script setup lang="ts">
import BuyerLink from '@/组件/买家/买家链接.vue'
import { useBuyerPageActive } from '@/组件/买家/页面活跃'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { routeLocationKey, routerKey } from 'vue-router'
import { ArrowLeft, ArrowRight, Document, Link, Lock, Message, MoreFilled, Star, StarFilled, User, FolderOpened, Promotion, EditPen, Warning, Hide, Bell, CollectionTag, Setting } from '@element-plus/icons-vue'
import { ElButton, ElCheckbox, ElDialog, ElDropdown, ElDropdownItem, ElDropdownMenu, ElEmpty, ElIcon, ElInput, ElMessage, ElMessageBox, ElOption, ElPopover, ElSelect, ElTag, ElTooltip, ElPagination } from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 校验字段搜索, type 搜索字段 } from '@/组件/筛选/筛选工具'
import { 解析来源时刻 } from '@/页面/订单处理/时间展示工具'
import RelatedPanel from './相关资料栏.vue'
import { getOrderAfterSalesContext } from './关联办理资料'
import ReplyEditor from './回复编辑器.vue'
import PanelToggle from './面板切换.vue'
import MailSettings from './站内信设置.vue'
import MailVerificationDialog from './发送核查弹窗.vue'
import SellerCancellationReview from './取消订单核对弹窗.vue'
import MailReshipDialog from './重发订单弹窗.vue'
import type { MailReshipTarget } from './重发办理'
import { registerMailAttempt, restartMailAttempt, ensureMailVerification, getMailBlockingReason, hasMailVerification } from './发送核查'
import { canViewMail, canOperateMail, mailOperationReason, canAdminMailTags, type MailAction } from './权限与协作'
import { getMessageOrderContext, getMessageOrders, getLastBusinessMessage } from './消息订单'
import { sellerCancellationBlockedReason } from './卖家取消资格'
import { createSellerCancellation, probeSellerCancellation } from '../eBay取消订单申请/会话'
import { cancellationDetailLocation } from '../eBay取消订单申请/关联导航'
import type { CancelRecord } from '../eBay取消订单申请/模型'
import TicketSourceActions from '@/页面/工单管理/来源工单操作.vue'
import CustomerServiceLogList from '@/组件/客服日志/日志列表.vue'
import { changeMailProperty, recordMailOperation } from './操作日志'
import type { TicketSource } from '@/页面/工单管理/会话'
import { tagStyle } from './设置模型'
import { mailSession as session, draftKey, businessMessages, findBusinessMessage, getMailDraft, draftVersion, clearSubmittedDraft, getPersonalMailStar, setPersonalMailStar } from './会话'
import { templateSession, renderReplyTemplate, type TemplateContext } from '../消息模板管理/模型'
import { richHtmlToSendText, sanitizeRichHtml } from '../消息模板管理/富文本'
import { filterConversations, formatMailTime, getContextCount, getPreview, getRelatedOrders, validateDraft, MAX_REPLY_BODY_LENGTH } from './模型'
import { mailboxFolders, mailboxEntries, matchesEntryTextSearch, getMessageBodyText, isEntryUnread, setConversationUnread, isEntryPending, mailStageOptions, tagOptions, type MailboxEntry } from './邮箱模型'
import { mailAnnotation as annotation } from './站内信标注'
import type { ContextTab, Conversation, MailFilters, MailMessage, MessageAttachment, RelatedOrder, ReplyDraft, WorkStatus } from './类型'
import './站内信样式.css'
import './邮箱工作台样式.css'

import { currentHandlerId, currentHandlerName, handlerNames, handlerOptions, handlerIdFromLegacy } from '@/组件/客服处理人/处理人'
import { getConversationHandlerIds, applyManualHandlers } from './会话处理人'
import { collectNextMail } from './收取来信'
const handlerText = (c: Conversation) => handlerNames(getConversationHandlerIds(c))
const logConversationId = ref('')
const logOpen = ref(false)
const logConversation = computed(() => session.conversations.find(item => item.id === logConversationId.value && canViewMail(item)))
function openOperationLogs(c: Conversation) { logConversationId.value = c.id; logOpen.value = true }
const route = inject(routeLocationKey, undefined)
const router = inject(routerKey, undefined)
const sourceError = ref('')
const settingsOpen = ref(false)
const replyTemplates = computed(() => templateSession.templates.filter(t => t.enabled && t.kind === 'message'))
const panelCount = computed(() => Number(session.listOpen) + Number(session.readerOpen) + Number(session.contextOpen))
function togglePanel(panel: 'listOpen' | 'readerOpen' | 'contextOpen') {
  if (session[panel] && panelCount.value === 1) return
  session[panel] = !session[panel]
}
function closeContext() { if (panelCount.value === 1) session.readerOpen = true; session.contextOpen = false }
const workspaceStyle = computed(() => {
  const columns: string[] = []
  if (session.listOpen) columns.push(session.foldersCollapsed ? '54px' : 'var(--mail-folder-width)', session.readerOpen ? 'var(--mail-list-width)' : 'minmax(0,1fr)')
  if (session.readerOpen) columns.push('minmax(360px,1fr)')
  if (session.contextOpen) columns.push(session.readerOpen ? 'var(--mail-context-width)' : 'minmax(0,1fr)')
  return { gridTemplateColumns: columns.join(' ') }
})
let interactionRevision = 0
const noteInteraction = () => { interactionRevision += 1 }
onMounted(() => { for (const event of ['click', 'input', 'keydown']) document.addEventListener(event, noteInteraction, true) })
onBeforeUnmount(() => { for (const event of ['click', 'input', 'keydown']) document.removeEventListener(event, noteInteraction, true) })
const defaults = (): MailFilters => ({ shopIds: [], assignees: [], field: 'buyerId', mode: 'contains', query: '', onlyUnread: false, onlyFlagged: false })
const filters = reactive(defaults()), applied = reactive(defaults())
const mineApplied = ref(false)
const fields: 搜索字段[] = [{ value: 'buyerId', label: '买家ID' }, { value: 'subject', label: '消息主题', kind: 'text' }, { value: 'body', label: '消息内容', kind: 'text' }, { value: 'orderNo', label: '关联订单号' }]
const shops = computed(() => [...new Map(session.conversations.filter(c => canViewMail(c)).map(c => [c.shopId, { value: c.shopId, label: c.shopName }])).values()])
const assignees = computed(() => handlerOptions.map(item => ({ value: item.value, label: item.value === currentHandlerId.value ? `${item.label}（我）` : item.label })).concat([{ value: '', label: '未分配' }]))
const queue = ref('all'), page = ref(1), selected = ref<string[]>([]), filterError = ref('')
const processingFilter = ref<'all' | 'pending' | 'processed'>('all')
const stages = ref<string[]>([]), appliedStages = ref<string[]>([]), tagsFilter = ref<string[]>([]), appliedTags = ref<string[]>([])
const activeEntryId = ref(''), targetMessageId = ref('')
const showReadQueues = computed(() => !['outbox', 'automated', 'failed'].includes(session.folder))
const showProcessingFilters = computed(() => !['ebay', 'ignored'].includes(session.folder))
const isNoticeScope = computed(() => session.folder === 'ebay')
function matchesAppliedClassification(c: Conversation) {
  return (!appliedStages.value.length || (c.stage !== undefined && appliedStages.value.includes(c.stage)))
    && (!appliedTags.value.length || c.tags?.some(tag => appliedTags.value.includes(tag)))
}
const baseResults = computed(() => (['buyer', 'ebay'] as const).flatMap(source => filterConversations(session.conversations.filter(c => canViewMail(c)), source, 'all', applied, session.orders)).filter(matchesAppliedClassification))
function entriesForFolder(folder: string) {
  return mailboxEntries(baseResults.value, folder, session.drafts).filter(entry => matchesEntryTextSearch(entry, applied, session.orders))
}
const results = computed(() => {
  const rows = entriesForFolder(session.folder)
    .filter(entry => !showReadQueues.value || queue.value === 'all' || (queue.value === 'unread' ? isEntryUnread(entry) : !isEntryUnread(entry)))
    .filter(entry => !showProcessingFilters.value || processingFilter.value === 'all' || (entry.conversation.source === 'buyer' && entry.conversation.status === processingFilter.value))
  return rows.sort((a, b) => (解析来源时刻(b.message?.at ?? b.conversation.updatedAt) ?? -Infinity) - (解析来源时刻(a.message?.at ?? a.conversation.updatedAt) ?? -Infinity) || a.id.localeCompare(b.id))
})
const pageRows = computed(() => results.value.slice((page.value - 1) * session.pageSize, page.value * session.pageSize))
const selectedEntries = computed(() => pageRows.value.filter(entry => selected.value.includes(entry.id)))
const currentSelected = computed(() => [...new Set(selectedEntries.value.map(entry => entry.conversation.id))])
const totalPages = computed(() => Math.max(1, Math.ceil(results.value.length / session.pageSize)))
const current = computed(() => session.conversations.find(c => c.id === session.activeId && canViewMail(c)))
const currentEntry = computed<MailboxEntry | undefined>(() => current.value ? { id: activeEntryId.value, conversation: current.value, message: current.value.messages.find(m => m.id === targetMessageId.value) } : undefined)
const readingMessage = computed(() => currentEntry.value?.message ?? (current.value ? getLastBusinessMessage(current.value) : undefined))
const messageContext = computed(() => current.value ? getMessageOrderContext(current.value, readingMessage.value, session.orders) : { state: 'pending' as const, orders: [] })
const orderSelections = reactive<Record<string, string>>({})
const selectionKey = computed(() => JSON.stringify([currentHandlerId.value, current.value?.shopId, current.value?.id, readingMessage.value?.id]))
function selectOrder(value: string) {
  session.selectedOrderId = value
  orderSelections[selectionKey.value] = value
}
function selectMessage(message: MailMessage) {
  if (!current.value || !canViewMail(current.value)) return
  targetMessageId.value = message.id
  session.selectedOrderId = orderSelections[selectionKey.value] ?? ''
}
const verificationOpen = ref(false), verificationMessage = ref<MailMessage>(), verificationConversation = ref<Conversation>()
function openVerification(c: Conversation, message: MailMessage) {
  if (!canViewMail(c)) return
  verificationConversation.value = c
  verificationMessage.value = message
  verificationOpen.value = true
}
const readingTitle = computed(() => currentEntry.value?.message?.subject?.trim() || current.value?.subject || '')
const currentNoticeMessage = computed(() => targetMessageId.value ? currentEntry.value?.message : current.value?.messages.filter(m => m.kind === 'incoming').slice(-1)[0])
const currentNotice = computed(() => currentNoticeMessage.value?.notice)
const ticketSources = computed(() => {
  const conversation = current.value
  const sources = new Map<string, TicketSource>()
  if (!conversation?.id?.trim() || !conversation.shopId?.trim() || session.conversations.filter(item => item.id === conversation.id).length !== 1) return sources
  for (const message of businessMessages(conversation).values()) {
    sources.set(message.id, { kind: 'message', id: message.id, contextId: conversation.id, shopId: conversation.shopId, shopName: conversation.shopName, summary: message.subject || conversation.subject })
  }
  return sources
})
function entrySubject(entry: MailboxEntry) { return entry.message?.subject?.trim() || entry.conversation.subject }
function automationLabel(message?: MailMessage) { return message?.sendSource === 'automation' ? `自动客服规则：${message.automationRuleName?.trim() || '规则名称未提供'}` : '' }
const related = computed(() => messageContext.value.orders)
const order = computed(() => related.value.find(o => o.id === session.selectedOrderId) ?? (related.value.length === 1 ? related.value[0] : undefined))
function templateContextFor(c: Conversation, allowSelected = false, sourceMessage?: MailMessage, selectedId?: string): TemplateContext {
  const message = sourceMessage ?? (allowSelected && c.id === current.value?.id ? readingMessage.value : batchMessage(c))
  const matches = getMessageOrders(c, message, session.orders)
  const selectedOrder = matches.find(o => o.id === (selectedId ?? (allowSelected ? session.selectedOrderId : '')))
  const linked = selectedOrder ?? (matches.length === 1 ? matches[0] : undefined)
  const packages = linked?.logistics.state === 'ready' ? linked.logistics.records : []
  const tracking = packages.length && packages.every(item => item.trackingNumber?.trim()) ? [...new Set(packages.map(item => item.trackingNumber!.trim()))] : []
  return { buyerId: c.buyerId || undefined, orderNo: linked?.orderNo, productName: linked?.product.title, trackingNumber: tracking.length ? tracking.join(' / ') : undefined, platformProductName: linked?.platformProduct?.title, platformSku: linked?.platformProduct?.sku }
}
const templateContext = computed(() => current.value ? templateContextFor(current.value, true) : {})
const associationLabel = computed(() => related.value.length > 1 ? '当前消息关联多笔订单，请选择' : messageContext.value.state === 'pending' ? '当前消息订单待确认' : messageContext.value.state === 'confirmed' ? '关联资料待核实' : '未关联订单')
const sellerCancellationTarget = ref<{
  key: string
  order: RelatedOrder
  buyer: string
  payment: NonNullable<RelatedOrder['sellerCancellation']>['payment'] | undefined
}>()
const sellerCancellationError = ref('')
const sellerCancellationScopeChanged = '来源来信、关联订单或处理权限已变化，请返回核对后重新操作。'
const sellerCancellationPaymentChanged = '订单付款状态已变化，请返回后重新核对。'

function getSellerCancellationTarget() {
  const conversation = current.value
  const messageId = currentEntry.value?.message?.id
  const permissionReason = mailOperationReason(conversation, 'process')
  if (permissionReason) return { ok: false as const, error: permissionReason }
  const source = conversation && messageId ? findBusinessMessage(conversation.shopId, conversation.id, messageId) : undefined
  if (!conversation || !source || conversation.source !== 'buyer' || source.message.kind !== 'incoming' || source.message.notice || notesOnly.value || session.folder === 'drafts') {
    return { ok: false as const, error: '请选择买家要求取消订单的原始来信。' }
  }
  const linkedOrder = order.value
  if (!linkedOrder || messageContext.value.state !== 'confirmed') {
    return { ok: false as const, error: related.value.length > 1 ? '当前来信关联多笔订单，请先选择要取消的订单。' : '当前来信对应的订单尚未确认，请先核实关联。' }
  }
  if (!linkedOrder.orderNo.trim() || !conversation.buyerId.trim()
    || session.orders.filter(item => item.shopId === conversation.shopId && item.orderNo === linkedOrder.orderNo).length !== 1) {
    return { ok: false as const, error: '无法唯一确认当前来信对应的店铺订单。' }
  }
  return {
    ok: true as const, conversation, message: source.message, order: linkedOrder,
    key: JSON.stringify([currentHandlerId.value, conversation.shopId, conversation.id, source.message.id, linkedOrder.id, linkedOrder.orderNo, conversation.buyerId]),
  }
}

const sellerCancellationReviewContext = computed(() => {
  const pending = sellerCancellationTarget.value
  if (!pending) return undefined
  const target = getSellerCancellationTarget()
  if (!target.ok || target.key !== pending.key) return undefined
  return target
})
const sellerCancellationReviewOrder = computed(() => {
  const pending = sellerCancellationTarget.value
  return sellerCancellationReviewContext.value?.order ?? (pending && canViewMail(pending.order) ? pending.order : undefined)
})
const sellerCancellationReviewBlock = computed(() => {
  const pending = sellerCancellationTarget.value
  if (!pending) return ''
  const target = sellerCancellationReviewContext.value
  if (!target) return sellerCancellationScopeChanged
  if (sellerCancellationError.value) return sellerCancellationError.value
  const probe = probeSellerCancellation({ shopId: target.conversation.shopId, orderId: target.order.orderNo, buyer: target.conversation.buyerId })
  if (probe.kind === 'blocked') return probe.message
  const blocked = sellerCancellationBlockedReason(target.order)
  if (blocked) return blocked
  return target.order.sellerCancellation?.payment === pending.payment ? '' : sellerCancellationPaymentChanged
})

function viewCancellationRecord(record: CancelRecord) {
  if (router) void router.push(cancellationDetailLocation(record))
}

function viewExistingCancellation(record: CancelRecord) {
  ElMessage.info(`当前订单已有取消记录 ${record.cancelId}`)
  viewCancellationRecord(record)
}

function openSellerCancellation() {
  const target = getSellerCancellationTarget()
  if (!target.ok) return void ElMessage.warning(target.error)
  const probe = probeSellerCancellation({ shopId: target.conversation.shopId, orderId: target.order.orderNo, buyer: target.conversation.buyerId })
  if (probe.kind === 'existing') return viewExistingCancellation(probe.record)
  sellerCancellationError.value = ''
  sellerCancellationTarget.value = {
    key: target.key, order: target.order, buyer: target.conversation.buyerId,
    payment: target.order.sellerCancellation?.payment,
  }
}

function submitSellerCancellation() {
  const pending = sellerCancellationTarget.value
  if (!pending || !buyerPageActive.value) return
  const target = getSellerCancellationTarget()
  if (!target.ok || target.key !== pending.key) {
    sellerCancellationError.value = sellerCancellationScopeChanged
    return
  }
  const probe = probeSellerCancellation({ shopId: target.conversation.shopId, orderId: target.order.orderNo, buyer: target.conversation.buyerId })
  if (probe.kind === 'existing') {
    sellerCancellationTarget.value = undefined
    return viewExistingCancellation(probe.record)
  }
  const evidence = target.order.sellerCancellation
  const blocked = probe.kind === 'blocked' ? probe.message : sellerCancellationBlockedReason(target.order)
  if (blocked || !evidence || evidence.payment === 'unknown' || evidence.payment !== pending.payment) {
    sellerCancellationError.value = blocked || sellerCancellationPaymentChanged
    return
  }
  const result = createSellerCancellation({
    order: target.order,
    source: { conversationId: target.conversation.id, messageId: target.message.id },
    operator: currentHandlerName.value,
    marketplaceId: evidence.marketplaceId,
    site: evidence.site,
    payment: evidence.payment,
  })
  if (result.kind === 'blocked') {
    sellerCancellationError.value = result.message
    return
  }
  sellerCancellationTarget.value = undefined
  if (result.kind === 'existing') return viewExistingCancellation(result.record)
  ElMessage.success(`已建立取消记录 ${result.record.cancelId}`)
  viewCancellationRecord(result.record)
}
const allSelected = computed(() => pageRows.value.length > 0 && pageRows.value.every(c => selected.value.includes(c.id)))
const partlySelected = computed(() => selected.value.length > 0 && !allSelected.value)
const outsideResults = computed(() => current.value && !results.value.some(entry => entry.id === activeEntryId.value))
const handlerSummary = computed(() => current.value?.lastHandledBy ? `${current.value.lastHandledBy} · ${current.value.lastHandledAction || '回复'} · ${current.value.lastHandledAt ? formatMailTime(current.value.lastHandledAt) : ''}` : '—')
const folderIcons: Record<string, typeof Message> = { inbox: Message, starred: Star, drafts: EditPen, outbox: Promotion, automated: Setting, failed: Warning, ebay: Bell, ignored: Hide }
const folderRows = computed(() => mailboxFolders.map(f => { const entries = entriesForFolder(f.id); return { ...f, count: entries.length, pending: entries.filter(isEntryPending).length } }).filter(f => !session.onlyPendingFolders || f.pending > 0 || f.id === session.folder))
const thread = ref<HTMLElement>(), translations = ref<string[]>([]), notesOnly = ref(false)
const reshipOpen = ref(false)
const relatedPanel = ref<InstanceType<typeof RelatedPanel>>()
const reshipTarget = computed<MailReshipTarget | undefined>(() => {
  const conversation = current.value
  const message = currentEntry.value?.message
  if (conversation?.source !== 'buyer' || message?.kind !== 'incoming' || message.notice || notesOnly.value || session.folder === 'drafts') return
  return { shopId: conversation.shopId, conversationId: conversation.id, messageId: message.id, orderId: order.value?.id ?? '' }
})
function showSubmittedReship(no: string) {
  reshipOpen.value = false
  relatedPanel.value?.returnToConversation()
  openContext('afterSales')
  ElMessage.success(`重发售后单 ${no} 已提交审核`)
}
const headerTicketMessages = computed(() => {
  if (!current.value || notesOnly.value || session.folder === 'drafts') return []
  const displayedId = targetMessageId.value || (currentNotice.value && currentNoticeMessage.value?.id)
  return current.value.messages.filter(message => (!displayedId || message.id === displayedId) && ticketSources.value.has(message.id))
})
const notes = computed(() => current.value?.messages.filter(m => m.kind === 'note') ?? [])
const latestNote = computed(() => notes.value[notes.value.length - 1])
const emptyDraft: ReplyDraft = { body: '', attachments: [] }
const composer = computed<ReplyDraft>(() => current.value ? getMailDraft(current.value, session.composeMode) ?? emptyDraft : emptyDraft)
const sending = computed(() => current.value?.messages.some(m => m.delivery === 'sending') ?? false)
const uncertain = computed(() => current.value?.messages.some(m => m.delivery === 'unknown') ?? false)
const now = () => new Date().toISOString()
const id = () => globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`
function copyDraft(d: ReplyDraft): ReplyDraft { return { body: d.body, bodyHtml: d.bodyHtml, attachments: d.attachments.map(a => ({ ...a })) } }
function signature(d: ReplyDraft) { return JSON.stringify([d.body, d.bodyHtml ?? '', d.attachments]) }
function draftPresent(c: Conversation) { return ['reply', 'note'].some(m => { const d = session.drafts[draftKey(c.id, m as 'reply' | 'note')]; return !!d && (!!d.body.trim() || d.attachments.length > 0) }) }
function stageLabel(c: Conversation) { return mailStageOptions.find(stage => stage.value === c.stage)?.label ?? '未设置' }
function tagLabel(t: string) { return tagOptions.find(o => o.value === t)?.label ?? t }
function selectEntry(entry: MailboxEntry, markRead = true) {
  const c = entry.conversation
  sourceError.value = ''
  session.activeId = c.id; session.activeSource = c.source; activeEntryId.value = entry.id; targetMessageId.value = entry.message?.id ?? ''
  if (markRead && canOperateMail(c, 'read')) setConversationUnread(c, false)
  session.selectedOrderId = orderSelections[selectionKey.value] ?? ''; translations.value = []; notesOnly.value = false
  if (session.folder === 'drafts') { const d = session.drafts[draftKey(c.id, 'reply')]; session.composeMode = d && (d.body.trim() || d.attachments.length) ? 'reply' : 'note' }
  scrollToTarget()
}
function ensureSelection() { const first = results.value[0]; if (!results.value.some(entry => entry.id === activeEntryId.value)) { if (first) selectEntry(first, false); else { session.activeId = ''; activeEntryId.value = ''; targetMessageId.value = '' } } }
function changeFolder(value: string) { session.folder = value; queue.value = 'all'; processingFilter.value = 'all'; page.value = 1; selected.value = []; ensureSelection() }
function changeQueue(value: string) { queue.value = value; page.value = 1; selected.value = []; ensureSelection() }
function changeProcessingFilter(value: 'all' | 'pending' | 'processed') { processingFilter.value = value; page.value = 1; selected.value = []; ensureSelection() }
function applyFilters() {
  filterError.value = 校验字段搜索(filters.query, filters.mode, fields.find(f => f.value === filters.field)?.kind) ?? (fields.some(f => f.value === filters.field) ? '' : '请选择搜索字段')
  if (filterError.value) return
  mineApplied.value = false
  Object.assign(applied, { ...filters, shopIds: [...filters.shopIds], assignees: [...filters.assignees] }); appliedStages.value = [...stages.value]; appliedTags.value = [...tagsFilter.value]; page.value = 1; selected.value = []; ensureSelection()
}
function resetFilters() { Object.assign(filters, defaults()); stages.value = []; tagsFilter.value = []; queue.value = 'all'; processingFilter.value = 'all'; applyFilters() }
function applyMyAssignee(id: string) {
  filters.assignees = [id]
  applied.assignees = [id]
  page.value = 1
  selected.value = []
  ensureSelection()
}
function showMine() {
  mineApplied.value = true
  applyMyAssignee(currentHandlerId.value)
}
watch(currentHandlerId, id => {
  if (mineApplied.value) applyMyAssignee(id)
})
function setSelected(entry: MailboxEntry, value: boolean) { selected.value = value ? [...new Set([...selected.value, entry.id])] : selected.value.filter(v => v !== entry.id) }
function selectPage(value: boolean) { selected.value = value ? pageRows.value.map(c => c.id) : [] }
function changePage(value: number) { page.value = Math.min(totalPages.value, Math.max(1, Number.isFinite(value) ? Math.floor(value) : 1)); selected.value = [] }
function changePageSize() { page.value = 1; selected.value = [] }
function openContext(tab: ContextTab = 'overview') { session.contextTab = tab; session.contextOpen = true }
function countLabel(value: ReturnType<typeof getContextCount>) { return value === null ? '待核实' : String(value) }
function scrollToTarget() { void nextTick(() => {
  const container = thread.value; if (!container) return
  const target = [...container.querySelectorAll<HTMLElement>('[data-message-id]')].find(element => element.dataset.messageId === targetMessageId.value)
  if (target) { const bounds = target.getBoundingClientRect(), area = container.getBoundingClientRect(); container.scrollTop = Math.max(0, container.scrollTop + bounds.top - area.top - Math.max(0, (container.clientHeight - bounds.height) / 2)) }
  else container.scrollTop = container.scrollHeight
}) }
watch(() => session.activeId, () => { notesOnly.value = false; scrollToTarget() })
watch(selectionKey, () => { session.selectedOrderId = orderSelections[selectionKey.value] ?? '' })
watch(currentHandlerId, () => { ensureSelection(); batchDialog.value = false; assignmentOpen.value = false; tagDialog.value = false; verificationOpen.value = false; logOpen.value = false; settingsOpen.value = false; sellerCancellationTarget.value = undefined })
watch(() => route?.fullPath, () => { sellerCancellationTarget.value = undefined })
watch([() => current.value?.messages.length, () => session.readerOpen, notesOnly], scrollToTarget)
watch(() => results.value.length, () => { page.value = Math.min(page.value, totalPages.value) })
watch(() => pageRows.value.map(c => c.id).join('|'), () => { selected.value = selected.value.filter(id => pageRows.value.some(entry => entry.id === id)) }, { flush: 'sync' })
watch(() => tagOptions.map(t => t.value).join('|'), () => {
  const valid = (id: string) => tagOptions.some(t => t.value === id)
  tagsFilter.value = tagsFilter.value.filter(valid); appliedTags.value = appliedTags.value.filter(valid); tagDraft.value = tagDraft.value.filter(valid)
})
const initialEntry = results.value.find(entry => entry.conversation.id === session.activeId) ?? results.value[0]
if (initialEntry) selectEntry(initialEntry, false)
function openSourceMessage(c: Conversation, message: MailMessage) {
  session.folder = c.status === 'ignored' ? 'ignored' : c.source === 'ebay' ? 'ebay' : message.kind === 'outgoing' ? 'outbox' : 'inbox'
  session.activeSource = c.source
  session.onlyPendingFolders = false; session.listOpen = true; session.readerOpen = true
  resetFilters()
  const index = results.value.findIndex(item => item.conversation.id === c.id && (!item.message || item.message.id === message.id))
  if (index < 0) return false
  page.value = Math.floor(index / session.pageSize) + 1
  selectEntry({ ...results.value[index]!, message }, message.kind === 'incoming')
  return true
}
watch(() => session.navigationTarget, target => {
  if (!target) return
  const source = findBusinessMessage(target.shopId, target.conversationId, target.messageId)
  if (!source || source.conversation.source !== 'buyer' || source.conversation.buyerId !== target.buyerId || source.message.kind !== 'incoming' || source.message.notice || !openSourceMessage(source.conversation, source.message)) {
    ElMessage.warning('来信关联已变化，请核对来源消息')
  }
  delete session.navigationTarget
}, { immediate: true })
if (route) {
  watch(() => [route.path, route.query.shopId, route.query.conversationId, route.query.messageId], () => {
    if (route.path !== '/oms/ebay-service/messages') return
    const { shopId, conversationId, messageId } = route.query
    if (shopId === undefined && conversationId === undefined && messageId === undefined) {
      if (sourceError.value) { sourceError.value = ''; ensureSelection() }
      return
    }
    const source = typeof shopId === 'string' && typeof conversationId === 'string' && typeof messageId === 'string' ? findBusinessMessage(shopId, conversationId, messageId) : undefined
    if (source && openSourceMessage(source.conversation, source.message)) return
    delete session.navigationTarget
    session.activeId = ''; activeEntryId.value = ''; targetMessageId.value = ''
    session.readerOpen = true
    sourceError.value = '该来源消息无法定位，请核对店铺和消息'
  }, { immediate: true })
}
function recordHandler(c: Conversation, action: string, operator = currentHandlerName.value) { c.lastHandledBy = operator; c.lastHandledAt = now(); c.lastHandledAction = action }
function authorized(c: Conversation | undefined, action: MailAction) {
  const reason = mailOperationReason(c, action)
  if (reason) ElMessage.warning(reason)
  return !reason
}
function statusActionLabel(status: WorkStatus) { return status === 'ignored' ? '忽略会话' : status === 'processed' ? '标注已处理' : '标注待处理' }
function setStatus(c: Conversation, status: WorkStatus) {
  if (!authorized(c, status === 'ignored' ? 'ignore' : 'process')) return false
  if (c.status === status || (status !== 'ignored' && (c.source !== 'buyer' || c.status === 'ignored'))) return false
  const previous = c.status
  c.status = status; c.statusRevision = (c.statusRevision ?? 0) + 1; recordHandler(c, statusActionLabel(status))
  recordMailOperation(c, currentHandlerName.value, statusActionLabel(status), `${statusActionLabel(previous)} → ${statusActionLabel(status)}`)
  return true
}
function markCurrentStatus() {
  const c = current.value; if (!c || c.source !== 'buyer' || c.status === 'ignored') return
  const status = c.status === 'processed' ? 'pending' : 'processed'
  if (setStatus(c, status)) ElMessage.success(`已完成“${statusActionLabel(status)}”`)
}
function restoreConversation(c: Conversation) { if (!authorized(c, 'ignore') || c.status !== 'ignored') return; c.status = c.source === 'ebay' ? 'processed' : 'pending'; c.statusRevision = (c.statusRevision ?? 0) + 1; recordHandler(c, '取消忽略'); recordMailOperation(c, currentHandlerName.value, '取消忽略', `已忽略 → ${c.status === 'pending' ? '待处理' : '已处理'}`) }
async function markBatch(action: string) {
  const entries = [...selectedEntries.value], ids = [...currentSelected.value]; if (!ids.length) return
  const labels: Record<string, string> = { read: '标记已读', unread: '标记未读', flag: '加星关注', unflag: '取消星标', processed: '标注已处理', pending: '标注待处理', ignored: '忽略会话', restore: '取消忽略' }
  const statusAction = ['processed', 'pending', 'ignored'].includes(action)
  const buyerOnlyAction = ['processed', 'pending'].includes(action)
  const chosen = session.conversations.filter(c => ids.includes(c.id))
  const permission: MailAction = ['read', 'unread'].includes(action) ? 'read' : ['flag', 'unflag'].includes(action) ? 'star' : ['ignored', 'restore'].includes(action) ? 'ignore' : 'process'
  const targets = chosen.filter(c => canOperateMail(c, permission) && (!buyerOnlyAction || (c.source === 'buyer' && c.status !== 'ignored' && c.status !== action)) && (action !== 'restore' || c.status === 'ignored'))
  const skipped = ids.length - targets.length
  const skipReasons = buyerOnlyAction ? [
    [chosen.filter(c => c.source !== 'buyer').length, '个 eBay 通知会话'],
    [chosen.filter(c => c.source === 'buyer' && c.status === 'ignored').length, '个已忽略会话'],
    [chosen.filter(c => c.source === 'buyer' && c.status === action).length, `个已处于“${action === 'pending' ? '待处理' : '已处理'}”状态的会话`],
  ].filter(([count]) => Number(count) > 0).map(([count, reason]) => `${count} ${reason}`).join('、') : skipped ? `${skipped} 个未忽略会话` : ''
  if (!targets.length) return void ElMessage.info(buyerOnlyAction ? `无需执行“${labels[action]}”：${skipReasons}。${chosen.some(c => c.source === 'buyer' && c.status === 'ignored') ? '已忽略会话需先取消忽略。' : ''}` : '所选记录没有可执行此操作的会话')
  const skippedText = skipped ? `仅更新 ${targets.length} 个${buyerOnlyAction ? '买家' : ''}会话，跳过 ${skipReasons}。` : ''
  try { await ElMessageBox.confirm(`对本页已勾选的 ${entries.length} 条记录（${ids.length} 个会话）执行“${labels[action]}”？${skippedText}${action === 'ignored' ? '忽略保留收发记录和草稿，不发送消息。' : ''}`, '批量操作', { confirmButtonText: '确定', cancelButtonText: '取消' }) } catch { return }
  if (action === 'read' || action === 'unread') targets.filter(c => canOperateMail(c, 'read')).forEach(c => setConversationUnread(c, action === 'unread'))
  let changed = 0
  for (const c of targets) { if (action === 'flag' || action === 'unflag') setFlag(c, action === 'flag'); if (statusAction && setStatus(c, action as WorkStatus)) changed += 1; if (action === 'restore') restoreConversation(c) }
  selected.value = []; ElMessage.success(action === 'read' || action === 'unread' ? `已更新 ${targets.length} 个会话的阅读状态` : buyerOnlyAction ? `已对 ${changed} 个会话执行“${labels[action]}”${skipped ? `，跳过 ${skipReasons}` : ''}` : `已更新 ${targets.length} 个会话${skipped ? `，跳过 ${skipReasons}` : ''}`)
}
async function ignoreCurrent() { if (!current.value || !authorized(current.value, 'ignore')) return; const c = current.value; if (c.status === 'ignored') return restoreConversation(c); try { await ElMessageBox.confirm('忽略后可在“已忽略”查看，收发记录与草稿保留，不发送消息，可取消忽略。', '忽略会话', { confirmButtonText: '忽略', cancelButtonText: '取消' }) } catch { return }; setStatus(c, 'ignored') }
async function allRead() {
  const conversations = filterConversations(session.conversations.filter(c => canOperateMail(c, 'read')), 'ebay', 'all', { ...applied, onlyUnread: false }, session.orders).filter(matchesAppliedClassification)
  const scope = mailboxEntries(conversations, 'ebay').filter(entry => isEntryUnread(entry) && matchesEntryTextSearch(entry, applied))
  if (!scope.length) return void ElMessage.info('当前查询范围没有未读的 eBay 来信')
  const targets = [...new Map(scope.map(entry => [entry.conversation.id, entry.conversation])).values()]
  try { await ElMessageBox.confirm(`将当前店铺、指派客服及搜索条件范围内的 ${targets.length} 个 eBay 通知会话全部标记已读？包含其他分页，同会话全部来信一并更新，不限当前文件夹和已读/未读页签。`, '所有标记为已读', { confirmButtonText: '全部标记已读', cancelButtonText: '取消' }) } catch { return }
  targets.filter(c => canOperateMail(c, 'read')).forEach(c => setConversationUnread(c, false)); ElMessage.success(`已将 ${targets.length} 个会话标记已读`)
}
const assignmentOpen = ref(false), assignmentIds = ref<string[]>([]), assignmentValue = ref<string[]>([])
const assignmentEdited = ref(false)
function openAssignment(ids: string[]) {
  assignmentIds.value = ids.filter(id => canOperateMail(session.conversations.find(c => c.id === id), 'assign'))
  if (!assignmentIds.value.length) return void ElMessage.warning('没有这些会话的指派权限')
  const single = ids.length === 1 ? session.conversations.find(c => c.id === ids[0]) : undefined
  assignmentValue.value = single ? [...getConversationHandlerIds(single)] : []
  assignmentEdited.value = false
  assignmentOpen.value = true
}
function changeAssignment(value: string[] | string) {
  assignmentValue.value = (Array.isArray(value) ? value : [value]).map(id => handlerIdFromLegacy(id) || id).filter(Boolean)
  assignmentEdited.value = true
}
function saveAssignment(restore = false) {
  if (!restore && assignmentIds.value.length > 1 && !assignmentEdited.value) {
    ElMessage.info('请先选择要指派的客服'); return
  }
  const targets = session.conversations.filter(c => assignmentIds.value.includes(c.id) && canOperateMail(c, 'assign'))
  if (targets.length !== assignmentIds.value.length || new Set(targets.map(c => c.id)).size !== targets.length) {
    ElMessage.warning('目标会话已变化，请关闭并重新选择'); return
  }
  if (restore || assignmentEdited.value) {
    for (const c of targets) applyManualHandlers(c, restore ? null : assignmentValue.value, currentHandlerName.value)
  }
  assignmentOpen.value = false
  selected.value = []
}
function assignMe() {
  if (current.value && authorized(current.value, getConversationHandlerIds(current.value).length ? 'assign' : 'claim')) applyManualHandlers(current.value, [currentHandlerId.value], currentHandlerName.value)
}
function collectMail() {
  const c = collectNextMail(session.conversations)
  if (!c) { ElMessage.info('暂无新来信'); return }
  changeFolder('inbox')
  resetFilters()
  const message = c.messages[c.messages.length - 1]!
  const entry = results.value.find(row => row.conversation.id === c.id && row.message?.id === message.id)
  if (entry) selectEntry(entry, false)
  ElMessage.success('已收取一封新来信')
}
function setFlag(c: Conversation, value: boolean) { if (setPersonalMailStar(c, value)) recordMailOperation(c, currentHandlerName.value, value ? '加星关注' : '取消星标', value ? '未星标 → 已星标' : '已星标 → 未星标') }
function setStage(c: Conversation, value: string) {
  const stage = mailStageOptions.find(option => option.value === value)
  if (!stage || !authorized(c, 'stage')) return false
  return changeMailProperty(c, 'stage', stage.value, currentHandlerName.value, '设置阶段', stageLabel(c) + ' → ' + stage.label)
}
const tagDialog = ref(false), tagIds = ref<string[]>([]), tagDraft = ref<string[]>([])
function editTags(ids: string[]) { tagIds.value = ids.filter(id => canOperateMail(session.conversations.find(c => c.id === id), 'tags')); if (!tagIds.value.length) return void ElMessage.warning('没有这些会话的标签权限'); tagDraft.value = tagIds.value.length === 1 ? [...(session.conversations.find(c => c.id === tagIds.value[0])?.tags ?? [])] : []; tagDialog.value = true }
function saveTags() { session.conversations.filter(c => tagIds.value.includes(c.id) && canOperateMail(c, 'tags')).forEach(c => { const tags = [...new Set(tagDraft.value.filter(id => tagOptions.some(t => t.value === id)))]; changeMailProperty(c, 'tags', tags, currentHandlerName.value, '设置业务标签', `${(c.tags ?? []).map(tagLabel).join('、') || '无标签'} → ${tags.map(tagLabel).join('、') || '无标签'}`) }); tagDialog.value = false; ElMessage.success('业务标签已更新') }
function setBatchStage(value: string) {
  const ids = currentSelected.value
  const targets = session.conversations.filter(c => ids.includes(c.id) && canOperateMail(c, 'stage'))
  if (!targets.length) return void ElMessage.warning('没有所选会话的阶段设置权限')
  const changed = targets.filter(c => setStage(c, value)).length
  if (changed) ElMessage.success('已更新 ' + changed + ' 个会话的阶段')
  else ElMessage.info('所选会话的阶段未变化')
}
function saveDraft() { if (!current.value) return; composer.value.savedAt = now(); ElMessage.success('草稿已保留在本次会话中') }
function attachmentInfo(a: MessageAttachment) { ElMessage.info(`${a.name} · ${a.source === 'url' ? '链接附件待获取' : `${(a.size / 1024).toFixed(0)} KB`}`) }
function toggleTranslation(m: MailMessage) { if (!m.translation) return void ElMessage.info('此条消息暂无译文'); translations.value = translations.value.includes(m.id) ? translations.value.filter(v => v !== m.id) : [...translations.value, m.id] }
function translateAll() { const ids = current.value?.messages.filter(m => m.kind === 'incoming' && m.translation).map(m => m.id) ?? []; translations.value = ids.every(x => translations.value.includes(x)) ? [] : ids }
interface SendSnapshot {
  draftKey: string
  draftVersion: number
  operatorId: string
  nextIds?: string[]
  viewKey?: string
  autoNext?: boolean
  interactionRevision?: number
}
function viewKey() { return JSON.stringify([session.folder, queue.value, processingFilter.value, applied, appliedStages.value, appliedTags.value]) }
function incomingCoveredByReply(c: Conversation, source?: MailMessage) {
  const index = source ? c.messages.findIndex(message => message.id === source.id) : -1
  return c.messages.slice(0, index + 1).filter(message => message.kind === 'incoming' && !message.historical).map(message => message.id)
}
function prepareSend() {
  const c = current.value
  if (!c) return
  if (!c.shopId.trim() || !c.buyerId.trim()) return void ElMessage.warning('店铺或买家资料缺失，无法发送')
  if (!authorized(c, session.composeMode === 'note' ? 'note' : 'send')) return
  const error = validateDraft(composer.value, session.composeMode)
  if (error) return void ElMessage.warning(error)
  if (session.composeMode === 'note') {
    const messageId = id()
    c.messages.push({ ...copyDraft(composer.value), id: messageId, kind: 'note', sender: currentHandlerName.value, body: composer.value.body.trim(), at: now() })
    recordHandler(c, '添加内部备注')
    recordMailOperation(c, currentHandlerName.value, '添加内部备注', `备注记录：${messageId}`)
    session.drafts[draftKey(c.id, 'note')] = { body: '', attachments: [] }
    ElMessage.success('内部备注已添加，不发送给买家')
    return
  }
  const reason = ineligible(c)
  if (reason) return void ElMessage.warning(reason)
  if (related.value.length > 1 && !order.value) return void ElMessage.warning('当前消息关联多笔订单，请先选择本次回复的订单')
  if (/{{|}}/.test(composer.value.body)) return void ElMessage.warning('正文还有未填写的变量，请补齐后再发送')
  const at = results.value.findIndex(entry => entry.id === activeEntryId.value)
  const nextIds = [...new Set([...results.value.slice(at + 1), ...results.value.slice(0, Math.max(at, 0))]
    .map(entry => entry.conversation.id).filter(id => id !== c.id))]
  const submittedDraftKey = draftKey(c.id, 'reply')
  const snapshot: SendSnapshot = {
    draftKey: submittedDraftKey, draftVersion: draftVersion(submittedDraftKey), operatorId: currentHandlerId.value,
    nextIds, viewKey: viewKey(), autoNext: session.autoNext, interactionRevision,
  }
  const messageId = id(), sourceOrder = order.value, sourceMessage = readingMessage.value
  const incomingMessageIds = incomingCoveredByReply(c, sourceMessage)
  c.messages.push({
    ...copyDraft(composer.value), id: messageId, kind: 'outgoing', sendSource: 'manual',
    markProcessedOnSuccess: session.markProcessedOnSend, sender: currentHandlerName.value, at: now(), delivery: 'sending',
    replyToMessageId: sourceMessage?.id, replyOrderId: sourceOrder?.id, incomingMessageIds,
    orderAssociation: sourceOrder ? { state: 'confirmed', orderIds: [sourceOrder.id], source: '本次回复选择' }
      : { state: messageContext.value.state === 'none' ? 'none' : 'pending', orderIds: [] },
  })
  c.updatedAt = now()
  registerMailAttempt(c, c.messages[c.messages.length - 1]!, { operatorId: snapshot.operatorId, statusRevision: c.statusRevision ?? 0, incomingMessageIds })
  recordMailOperation(c, currentHandlerName.value, '发送站内信', `消息记录：${messageId}`, '发送中')
  void finishDelivery(c, messageId, c.sendScenario, snapshot)
}
async function finishDelivery(c: Conversation, messageId: string, outcome: Conversation['sendScenario'], snapshot?: SendSnapshot) {
  const submittedMessage = c.messages.find(message => message.id === messageId)
  if (!submittedMessage) return
  const attempt = ensureMailVerification(c, submittedMessage)
  const operator = attempt.operator
  const markProcessedOnSuccess = submittedMessage.markProcessedOnSuccess ?? true
  const attemptId = attempt.attemptId
  const recipient = { shopId: c.shopId, buyerId: c.buyerId }
  await new Promise(resolve => setTimeout(resolve, 900))
  const stored = session.conversations.find(v => v.id === c.id), message = stored?.messages.find(m => m.id === messageId)
  if (!stored || !message || message.delivery !== 'sending') return
  if (ensureMailVerification(stored, message).attemptId !== attemptId) return
  if (stored.shopId !== recipient.shopId || stored.buyerId !== recipient.buyerId) {
    message.delivery = 'unknown'
    message.failureReason = '发送期间会话身份变化，请核查原发送结果。'
    return
  }
  message.delivery = outcome
  recordMailOperation(stored, operator, '站内信发送结果', `消息记录：${messageId}`, outcome === 'success' ? '发送成功' : outcome === 'unknown' ? '结果待核查' : '发送失败')
  if (outcome === 'success') {
    const canFinishHandling = attempt.hasReplyCoverage && (stored.statusRevision ?? 0) === attempt.statusRevision
      && !stored.messages.some(m => m.kind === 'incoming' && !m.historical && !attempt.incomingMessageIds.includes(m.id))
    if (canFinishHandling) {
      if (markProcessedOnSuccess && stored.status !== 'ignored' && stored.status !== 'processed') { stored.status = 'processed'; recordMailOperation(stored, '系统', '发送成功后标注已处理', `消息记录：${messageId}；依照本次发送选项更新`) }
      recordHandler(stored, '回复成功', operator)
    }
    if (snapshot?.draftKey && snapshot.draftVersion !== undefined) clearSubmittedDraft(snapshot.draftKey, snapshot.draftVersion)
    if (canFinishHandling && snapshot?.autoNext && snapshot.operatorId === currentHandlerId.value && session.autoNext && session.activeId === c.id && snapshot.viewKey === viewKey() && snapshot.interactionRevision === interactionRevision) {
      const next = snapshot.nextIds?.map(nextId => results.value.find(v => v.conversation.id === nextId)).find(entry => { const c = entry?.conversation; return c && c.source === 'buyer' && c.canReply && c.status === 'pending' && !c.messages.some(m => m.delivery === 'sending' || m.delivery === 'unknown') })
      if (next) { selectEntry(next, false); const index = results.value.findIndex(v => v.id === next.id); page.value = Math.floor(Math.max(0, index) / session.pageSize) + 1 } else ElMessage.info('当前范围没有下一封待处理信件')
    }
    ElMessage.success('发送成功')
  } else message.failureReason = outcome === 'unknown' ? '提交结果待核查，禁止重复发送；请先核对平台记录。' : '发送失败，内容未发送，可重试。'
}
async function retryMessage(c: Conversation, m: MailMessage) {
  if (m.kind !== 'outgoing' || m.delivery !== 'failed' || ineligible(c)) return
  const retryBody = m.bodyHtml ? richHtmlToSendText(m.bodyHtml) : m.body
  const error = validateDraft({ body: retryBody, attachments: m.attachments ?? [] }); if (error) return void ElMessage.warning(error)
  if (/{{|}}/.test(retryBody)) return void ElMessage.warning('正文还有未填写的变量，请补齐后再发送')
  const retryAttempt = restartMailAttempt(c, m, { operatorId: currentHandlerId.value, operator: currentHandlerName.value })
  if (!retryAttempt) return void ElMessage.warning('原发送尝试仍需核查，当前不可重试')
  m.body = retryBody; delete m.bodyHtml
  m.delivery = 'sending'; m.failureReason = undefined
  recordMailOperation(c, currentHandlerName.value, '重试站内信', `消息记录：${m.id}`, '发送中')
  const d = session.drafts[draftKey(c.id, 'reply')], same = d && signature({ ...d, body: d.body.trim() }) === signature({ body: m.body, bodyHtml: m.bodyHtml, attachments: m.attachments ?? [] })
  const retryKey = draftKey(c.id, 'reply')
  const snapshot = same ? { draftKey: retryKey, draftVersion: draftVersion(retryKey), operatorId: currentHandlerId.value } : undefined
  void finishDelivery(c, m.id, 'success', snapshot)
}
const deliveryText = { sending: '发送中', success: '已发送', failed: '发信失败', unknown: '发信失败 · 待核查' }

const batchDialog = ref(false), batchIds = ref<string[]>([]), batchBody = ref(''), batchTemplate = ref(''), batchStage = ref<'edit' | 'result'>('edit'), batchRunning = ref(false)
const batchMessageIds = ref<Record<string, string>>({}), batchOrderIds = ref<Record<string, string>>({}), batchSentMessageIds = ref<Record<string, string>>({})
function batchMessage(c: Conversation) { return c.messages.find(message => message.id === batchMessageIds.value[c.id]) }
function batchOrders(c: Conversation) { return getMessageOrders(c, batchMessage(c), session.orders) }
function batchMessageOptions(c: Conversation) { return [...businessMessages(c).values()] }
const batchAttachments = ref<MessageAttachment[]>([])
const batchRows = computed(() => batchIds.value.map(i => session.conversations.find(c => c.id === i)).filter((c): c is Conversation => Boolean(c && canViewMail(c))))
const batchResults = ref<Record<string, string>>({})
function batchResultFor(c: Conversation) {
  const message = c.messages.find(m => m.id === batchSentMessageIds.value[c.id])
  if (message?.delivery === 'success') return '已发送'
  if (message?.delivery === 'failed') return '发信失败，可单条重试'
  if (message?.delivery === 'unknown') return '发信失败 · 待核查'
  return batchResults.value[c.id] ?? ''
}
const batchEligibleCount = computed(() => batchRows.value.filter(c => !batchIssue(c)).length)
const batchResultCounts = computed(() => {
  const values = batchRows.value.map(batchResultFor)
  return {
    success: values.filter(value => value === '已发送').length,
    failed: values.filter(value => value === '发信失败，可单条重试').length,
    unknown: values.filter(value => value === '发信失败 · 待核查').length,
    skipped: values.filter(value => value.startsWith('未发送：')).length,
    sending: values.filter(value => value === '发送中').length,
  }
})
const batchSentDrafts = ref<Record<string, ReplyDraft>>({}), batchTemplateSnapshot = ref('')
const batchTemplateStale = computed(() => batchTemplate.value && !replyTemplates.value.some(t => t.id === batchTemplate.value && JSON.stringify(t) === batchTemplateSnapshot.value))
function renderBatch(c: Conversation) { return renderReplyTemplate({ kind: 'message', body: batchBody.value, attachments: batchAttachments.value }, templateContextFor(c, false, batchMessage(c), batchOrderIds.value[c.id])) }
function batchDraft(): ReplyDraft { return { body: batchBody.value, attachments: batchAttachments.value } }
function batchIssue(c: Conversation) {
  const permission = mailOperationReason(c, 'batchSend')
  if (permission) return permission
  if (ineligible(c)) return ineligible(c)
  if (!batchMessage(c)) return '请选择本次回复的来源消息'
  if (batchOrders(c).length > 1 && !batchOrders(c).some(order => order.id === batchOrderIds.value[c.id])) return '请选择本次回复的关联订单'
  if (batchTemplateStale.value) return '模板已变更或停用，请重新选择'
  const result = renderBatch(c)
  if (result.unknown.length) return `变量无效：${result.unknown.join('、')}`
  if (result.missing.length) return `待补齐关联资料：${result.missing.map(v => v.label).join('、')}`
  if (/{{|}}/.test(result.body)) return '变量值中含未解析占位符'
  return validateDraft(result) ?? ''
}
function ineligible(c: Conversation) {
  if (c.source !== 'buyer' || !c.canReply) return '不支持回复'
  if (!c.shopId?.trim() || !c.buyerId?.trim()) return '店铺或买家资料缺失，无法发送'
  const blocked = getMailBlockingReason({ conversation: c, shopId: c.shopId, buyerId: c.buyerId })
  if (blocked) return blocked
  return mailOperationReason(c, 'send') ?? (c.status === 'ignored' ? '已忽略，请先取消忽略' : '')
}
function openBatchReply() {
  batchIds.value = [...currentSelected.value]
  batchMessageIds.value = {}
  batchOrderIds.value = {}
  batchSentMessageIds.value = {}
  for (const c of batchRows.value) {
    const messages = selectedEntries.value.filter(entry => entry.conversation.id === c.id && entry.message).map(entry => entry.message!)
    if (messages.length === 1) batchMessageIds.value[c.id] = messages[0]!.id
  }
  batchBody.value = ''; batchAttachments.value = []; batchTemplate.value = ''; batchResults.value = {}; batchSentDrafts.value = {}; batchTemplateSnapshot.value = ''; batchStage.value = 'edit'; batchDialog.value = true
}
async function applyBatchTemplate(value: string) {
  const template = replyTemplates.value.find(t => t.id === value); if (!template) return
  const snapshot = JSON.stringify(template), before = signature(batchDraft())
  if (batchBody.value.trim() || batchAttachments.value.length) {
    try { await ElMessageBox.confirm('使用此模板将替换批量回复中已填写的正文，并合并附件。', '替换回复内容', { confirmButtonText: '替换正文', cancelButtonText: '保留原文' }) } catch { batchTemplate.value = ''; return }
  }
  if (!batchDialog.value || batchStage.value !== 'edit' || signature(batchDraft()) !== before || !replyTemplates.value.some(t => JSON.stringify(t) === snapshot)) { batchTemplate.value = ''; return }
  const merged = new Map<string, MessageAttachment>()
  for (const a of [...batchAttachments.value, ...(template.attachments ?? [])]) { const key = a.source === 'url' && a.url ? a.url : a.id ? `id:${a.id}` : JSON.stringify([a.name, a.size, a.type, a.source]); if (!merged.has(key)) merged.set(key, { ...a }) }
  const proposal: ReplyDraft = { body: template.bodyHtml ? richHtmlToSendText(template.bodyHtml) : template.body, attachments: [...merged.values()] }
  const error = validateDraft(proposal); if (error) { batchTemplate.value = ''; return void ElMessage.warning(`无法采用模板：${error}`) }
  batchBody.value = proposal.body; batchAttachments.value = proposal.attachments; batchTemplateSnapshot.value = snapshot
}
async function confirmBatch() {
  if (batchRunning.value || batchStage.value !== 'edit') return
  const error = validateDraft(batchDraft()); if (error) return void ElMessage.warning(error)
  if (batchTemplateStale.value) return void ElMessage.warning('模板已变更或停用，请重新选择')
  batchRunning.value = true; batchStage.value = 'result'
  batchSentDrafts.value = Object.fromEntries(batchRows.value.map(c => [c.id, { body: renderBatch(c).body, attachments: renderBatch(c).attachments.map(a => ({ ...a })) }]))
  const jobs = batchRows.value.map(async c => {
    const reason = batchIssue(c); if (reason) { batchResults.value[c.id] = `未发送：${reason}`; return }
    const draft = batchSentDrafts.value[c.id]; if (!draft?.body.trim()) { batchResults.value[c.id] = '未发送：请填写正文'; return }
    const source = batchMessage(c), orders = batchOrders(c)
    const selectedOrder = orders.find(order => order.id === batchOrderIds.value[c.id]) ?? (orders.length === 1 ? orders[0] : undefined)
    const incomingMessageIds = incomingCoveredByReply(c, source)
    const messageId = id(); c.messages.push({ ...draft, id: messageId, kind: 'outgoing', sendSource: 'manual', markProcessedOnSuccess: true, sender: currentHandlerName.value, body: draft.body, at: now(), delivery: 'sending', replyToMessageId: source?.id, replyOrderId: selectedOrder?.id, orderAssociation: selectedOrder ? { state: 'confirmed', orderIds: [selectedOrder.id], source: '批量回复选择' } : { state: 'pending', orderIds: [] }, incomingMessageIds }); c.updatedAt = now(); batchResults.value[c.id] = '发送中'
    batchSentMessageIds.value[c.id] = messageId
    registerMailAttempt(c, c.messages[c.messages.length - 1]!, { operatorId: currentHandlerId.value, statusRevision: c.statusRevision ?? 0, incomingMessageIds })
    recordMailOperation(c, currentHandlerName.value, '批量发送站内信', `消息记录：${messageId}`, '发送中')
    const outcome = c.sendScenario
    await finishDelivery(c, messageId, outcome)
    batchResults.value[c.id] = batchResultFor(c)
  })
  await Promise.all(jobs); batchRunning.value = false; selected.value = []
}
const buyerPageActive = useBuyerPageActive()
watch([selectionKey, () => route?.fullPath, buyerPageActive, () => reshipTarget.value?.messageId], () => { reshipOpen.value = false })
</script>

<template>
  <section class="ebay-mail mail-v2" v-prototype="annotation('overview', 'eBay站内信工作台')">
    <header class="mail-toolbar" aria-label="站内信筛选" v-prototype="annotation('filters', '站内信筛选')">
      <div class="mail-filter-controls">
        <MultiFilter v-model="filters.shopIds" :options="shops" placeholder="全部店铺" :width="132" />
        <MultiFilter v-model="filters.assignees" :options="assignees" placeholder="处理人" :width="136" />
        <ElButton :class="{ 'is-applied': applied.assignees.length === 1 && applied.assignees[0] === currentHandlerId }" @click="showMine">只看我的</ElButton>
        <MultiFilter v-model="stages" :options="mailStageOptions" placeholder="全部阶段" :width="132" />
        <MultiFilter v-model="tagsFilter" :options="tagOptions" placeholder="全部标签" :width="132" />
        <ElCheckbox v-model="filters.onlyFlagged">仅星标</ElCheckbox>
        <div class="mail-search-actions"><FieldSearch v-model="filters.query" v-model:field="filters.field" v-model:mode="filters.mode" :fields="fields" aria-prefix="站内信" :width="365" @search="applyFilters" /><ElButton type="primary" @click="applyFilters">查询</ElButton><ElButton @click="resetFilters">重置</ElButton></div>
      </div>
      <div class="mail-toolbar-actions">
        <ElButton class="mail-collect-trigger" v-prototype="annotation('collect', '收取来信')" @click="collectMail">收取来信</ElButton>
        <ElButton class="mail-settings-trigger" v-prototype="annotation('settings', '站内信设置')" @click="settingsOpen = true" :disabled="!canAdminMailTags()"><ElIcon><Setting /></ElIcon>站内信设置</ElButton>
        <div class="mail-panel-switches" role="group" aria-label="窗口布局" v-prototype="annotation('layout', '窗口组合布局')">
          <PanelToggle label="信件列表" side="left" :active="session.listOpen" :disabled="session.listOpen && panelCount === 1" @toggle="togglePanel('listOpen')" />
          <PanelToggle label="对话区" side="middle" :active="session.readerOpen" :disabled="session.readerOpen && panelCount === 1" @toggle="togglePanel('readerOpen')" />
          <PanelToggle label="资料栏" side="right" :active="session.contextOpen" :disabled="session.contextOpen && panelCount === 1" @toggle="togglePanel('contextOpen')" />
        </div>
      </div>
    </header>
    <p v-if="filterError" class="mail-error" role="alert">{{ filterError }}</p>
    <div class="mail-workspace" :style="workspaceStyle" :class="{ 'has-context': session.contextOpen, 'folders-collapsed': session.foldersCollapsed, 'list-hidden': !session.listOpen, 'reader-hidden': !session.readerOpen }">
      <nav v-if="session.listOpen" class="mail-folders" aria-label="邮箱文件夹" v-prototype="annotation('folders', '邮箱文件夹与待处理计数')">
        <div class="mail-folder-heading"><span>eBay站内信</span><ElTooltip :content="session.foldersCollapsed ? '展开文件夹' : '收起文件夹'" placement="right"><ElButton text :aria-label="session.foldersCollapsed ? '展开文件夹' : '收起文件夹'" :aria-expanded="!session.foldersCollapsed" @click="session.foldersCollapsed = !session.foldersCollapsed"><ElIcon><component :is="session.foldersCollapsed ? ArrowRight : ArrowLeft" /></ElIcon></ElButton></ElTooltip></div>
        <ElTooltip v-for="f in folderRows" :key="f.id" :content="`${f.label} · ${f.count} 条记录 · 待处理 ${f.pending}`" placement="right" :disabled="!session.foldersCollapsed"><button class="mail-folder" :class="{ active: session.folder === f.id }" :aria-label="`文件夹：${f.label}`" :aria-current="session.folder === f.id ? 'page' : undefined" @click="changeFolder(f.id)"><ElIcon><component :is="folderIcons[f.id] || FolderOpened" /></ElIcon><span>{{ f.label }}</span><b>{{ f.count }}</b></button></ElTooltip>
        <div class="mail-folder-options"><ElCheckbox v-model="session.onlyPendingFolders" aria-label="只显示有待处理的文件夹" title="买家按待处理状态，eBay通知按未读；只控制文件夹显示"><span>只显示有待处理<br />的文件夹</span></ElCheckbox><p v-if="session.onlyPendingFolders">当前文件夹始终保留</p></div>
        <div class="mail-folder-legend"><span>星标 · 个人关注</span><span>标签 · 业务分类</span><span>阶段 · 售前／售中／售后</span></div>
      </nav>
      <aside v-if="session.listOpen" class="mail-inbox" aria-label="信件列表" v-prototype="annotation('list', '信件与会话列表')">
        <div class="mail-list-filters" v-prototype="annotation('sources', '文件夹消息来源')">
          <div v-if="showReadQueues" class="mail-queues mail-reading-filters" role="group" aria-label="阅读状态筛选" v-prototype="annotation('queue', '阅读筛选与处理状态区别')"><span class="mail-filter-group-label">阅读</span><button v-for="q in [{ id: 'all', label: '全部' }, { id: 'unread', label: '未读' }, { id: 'read', label: '已读' }]" :key="q.id" :class="{ active: queue === q.id }" :aria-pressed="queue === q.id" @click="changeQueue(q.id)">{{ q.label }}</button></div>
          <div v-if="showProcessingFilters" class="mail-queues mail-processing-filters" role="group" aria-label="处理状态筛选" v-prototype="annotation('processing', '处理状态筛选与标注')"><span class="mail-filter-group-label">处理</span><button v-for="q in [{ id: 'all', label: '全部' }, { id: 'pending', label: '待处理' }, { id: 'processed', label: '已处理' }] as const" :key="q.id" :class="{ active: processingFilter === q.id }" :aria-pressed="processingFilter === q.id" @click="changeProcessingFilter(q.id)">{{ q.label }}</button></div>
        </div>
        <div class="mail-batch" v-prototype="annotation('assignment', '批量操作与指派')">
          <ElCheckbox :model-value="allSelected" :indeterminate="partlySelected" aria-label="勾选本页信件" @change="selectPage($event === true)" /><span v-if="selected.length" class="mail-selected-count">{{ selected.length }}</span>
          <ElButton link :disabled="!selected.length" @click="openAssignment(currentSelected)">指派</ElButton><ElButton v-if="!isNoticeScope" link :disabled="!selected.length" @click="openBatchReply">批量回复</ElButton>
          <ElButton link :disabled="!selected.length" @click="editTags(currentSelected)">标签</ElButton><ElDropdown :disabled="!selected.length" trigger="click" @command="setBatchStage"><ElButton link :disabled="!selected.length">阶段</ElButton><template #dropdown><ElDropdownMenu><ElDropdownItem v-for="p in mailStageOptions" :key="p.value" :command="p.value">{{ p.label }}</ElDropdownItem></ElDropdownMenu></template></ElDropdown>
          <ElButton v-if="isNoticeScope" class="mail-all-read" link v-prototype="annotation('allRead', '通知全部标已读的范围')" @click="allRead">所有标记已读</ElButton>
          <ElDropdown class="mail-batch-more" :disabled="!selected.length" trigger="click" @command="markBatch"><ElButton link :disabled="!selected.length" aria-label="批量更多操作">更多<ElIcon><MoreFilled /></ElIcon></ElButton><template #dropdown><ElDropdownMenu><ElDropdownItem v-if="showReadQueues" command="read">标记已读</ElDropdownItem><ElDropdownItem v-if="showReadQueues" command="unread">标记未读</ElDropdownItem><ElDropdownItem command="flag" divided>加星关注</ElDropdownItem><ElDropdownItem command="unflag">取消星标</ElDropdownItem><ElDropdownItem command="ignored" divided>批量忽略</ElDropdownItem><ElDropdownItem v-if="session.folder === 'ignored'" command="restore">取消忽略</ElDropdownItem><ElDropdownItem v-if="!isNoticeScope" command="pending">标注待处理</ElDropdownItem><ElDropdownItem v-if="!isNoticeScope" command="processed">标注已处理</ElDropdownItem></ElDropdownMenu></template></ElDropdown>
        </div>
        <div class="mail-list-scroll"><ElEmpty v-if="!pageRows.length" description="没有匹配的信件" :image-size="62"><ElButton text type="primary" @click="resetFilters">重置筛选</ElButton></ElEmpty>
          <article v-for="entry in pageRows" :key="entry.id" class="mail-list-row" :data-entry-id="entry.id" :data-message-id="entry.message?.id" :class="{ selected: activeEntryId === entry.id, unread: isEntryUnread(entry) }">
            <div class="mail-row-select"><ElCheckbox :model-value="selected.includes(entry.id)" :aria-label="`勾选${entrySubject(entry)} ${entry.conversation.buyerId || 'eBay'}`" @change="setSelected(entry, $event === true)" /><button class="mail-star" :disabled="!canOperateMail(entry.conversation, 'star')" :class="{ active: getPersonalMailStar(entry.conversation) }" :aria-label="`${getPersonalMailStar(entry.conversation) ? '取消星标' : '加星关注'} ${entry.conversation.buyerId || entry.conversation.subject}`" @click="setFlag(entry.conversation, !getPersonalMailStar(entry.conversation))"><ElIcon><component :is="getPersonalMailStar(entry.conversation) ? StarFilled : Star" /></ElIcon></button></div>
            <div class="mail-row-content" role="button" tabindex="0" @keydown.enter.self.prevent="selectEntry(entry)" @keydown.space.self.prevent="selectEntry(entry)" :aria-label="`打开${entrySubject(entry)} ${entry.conversation.buyerId || 'eBay'}`" :aria-pressed="activeEntryId === entry.id" @click="selectEntry(entry)">
              <span class="mail-row-top"><span class="mail-row-name"><i v-if="isEntryUnread(entry)" class="mail-unread-dot" /><template v-if="entry.conversation.source === 'ebay'">eBay</template><BuyerLink v-else :shop-id="entry.conversation.shopId" :buyer-id="entry.conversation.buyerId" /></span><time>{{ formatMailTime(entry.message?.at ?? entry.conversation.updatedAt) }}</time></span>
              <span class="mail-row-subject-line"><strong class="mail-row-subject" :title="entrySubject(entry)">{{ entrySubject(entry) }}</strong><span v-if="entry.conversation.source === 'buyer'" class="mail-row-status" :class="`status-${entry.conversation.status}`">{{ entry.conversation.status === 'processed' ? '已处理' : entry.conversation.status === 'ignored' ? '已忽略' : '待处理' }}</span></span><span class="mail-row-preview">{{ entry.message ? getMessageBodyText(entry.message) : getPreview(entry.conversation) }}</span>
              <span v-if="entry.message?.delivery || entry.conversation.stage || entry.conversation.tags?.length || entry.conversation.messages.some(m => m.kind === 'note')" class="mail-row-badges"><em v-if="entry.message?.delivery" :class="{ 'mail-failed-badge': ['failed', 'unknown'].includes(entry.message.delivery) }">{{ deliveryText[entry.message.delivery] }}</em><em v-if="entry.message?.sendSource === 'automation'" class="mail-automation-badge">自动发送</em><em v-if="entry.conversation.stage" class="mail-row-stage">{{ stageLabel(entry.conversation) }}</em><em v-for="t in entry.conversation.tags?.slice(0, 2)" :key="t" :style="tagStyle(t)">{{ tagLabel(t) }}</em><em v-if="entry.conversation.messages.some(m => m.kind === 'note')" class="mail-note-badge">备注 {{ entry.conversation.messages.filter(m => m.kind === 'note').length }}</em></span>
              <span v-if="automationLabel(entry.message)" class="mail-automation-rule" :title="automationLabel(entry.message)">{{ automationLabel(entry.message) }}</span>
              <span class="mail-row-bottom"><span>{{ entry.conversation.shopName }}</span><span v-if="draftPresent(entry.conversation)" class="mail-draft-tag">草稿</span><span v-if="entry.conversation.source === 'buyer'">{{ handlerText(entry.conversation) }}</span><button v-if="entry.message && hasMailVerification(entry.message)" class="mail-verification-link" @click.stop="openVerification(entry.conversation, entry.message)">查看核查</button></span>
            </div>
          </article>
        </div>
        <footer class="mail-list-footer" v-prototype="annotation('pagination', '分页与每页条数')"><div class="mail-page-size"><span>共 {{ results.length }} 条记录</span><label>每页 <select v-model.number="session.pageSize" aria-label="每页条数" @change="changePageSize"><option :value="20">20 条</option><option :value="50">50 条</option><option :value="100">100 条</option></select></label></div><div class="mail-page-navigation"><button :disabled="page === 1" aria-label="首页" @click="changePage(1)">«</button><button :disabled="page === 1" aria-label="上一页" @click="changePage(page - 1)">‹</button><span>第 <input :value="page" aria-label="跳转页码" inputmode="numeric" type="number" min="1" :max="totalPages" @change="changePage(Number(($event.target as HTMLInputElement).value) || 1)" @keydown.enter="changePage(Number(($event.target as HTMLInputElement).value) || 1)" /> / {{ totalPages }} 页</span><button :disabled="page >= totalPages" aria-label="下一页" @click="changePage(page + 1)">›</button><button :disabled="page >= totalPages" aria-label="末页" @click="changePage(totalPages)">»</button></div></footer>
      </aside>

      <main v-if="current && session.readerOpen" class="mail-reader" :class="{ 'is-notice': current.source === 'ebay' }">
        <header class="mail-reader-header mail-reader-heading" v-prototype="annotation('header', '信件标题与会话信息')">
          <h2 class="mail-reading-subject" :title="readingTitle">{{ readingTitle }}</h2>
          <div class="mail-header-primary">
            <div class="mail-reader-identity">
              <span class="mail-person-icon"><ElIcon><component :is="current.source === 'ebay' ? Message : User" /></ElIcon></span>
              <span class="mail-reader-party" :title="current.source === 'ebay' ? 'eBay' : current.buyerId"><template v-if="current.source === 'ebay'">eBay</template><BuyerLink v-else :shop-id="current.shopId" :buyer-id="current.buyerId" /></span>
              <ElTag v-if="current.source === 'buyer'" size="small" :type="current.status === 'processed' ? 'success' : current.status === 'ignored' ? 'info' : 'warning'" effect="plain">{{ current.status === 'processed' ? '已处理' : current.status === 'ignored' ? '已忽略' : '待处理' }}</ElTag>
              <ElTag v-else-if="current.status === 'ignored'" size="small" type="info" effect="plain">已忽略</ElTag>
              <span class="mail-header-context" :title="current.shopName">{{ current.shopName }}<template v-if="current.source === 'ebay'"> · {{ formatMailTime(current.updatedAt) }}</template></span>
            </div>
            <div class="mail-reader-actions">
              <TicketSourceActions v-if="headerTicketMessages.length === 1" :source="ticketSources.get(headerTicketMessages[0]!.id)!" :compact="current.source === 'buyer'" button-style="plain" />
              <ElPopover v-else-if="headerTicketMessages.length > 1" :key="current.id" trigger="click" placement="bottom-end" :width="360">
                <template #reference><ElButton size="small" plain type="primary">创建工单</ElButton></template>
                <strong class="mail-ticket-select-label">选择来源消息</strong>
                <ul class="mail-ticket-select-list">
                  <li v-for="message in headerTicketMessages" :key="message.id">
                    <div><b>{{ message.sender }} · {{ formatMailTime(message.at) }}</b><p>{{ getMessageBodyText(message) }}</p></div>
                    <TicketSourceActions :source="ticketSources.get(message.id)!" compact />
                  </li>
                </ul>
              </ElPopover>
              <ElButton v-if="current.source === 'buyer' && current.status !== 'ignored'" class="mail-process-action" :disabled="!canOperateMail(current, 'process')" v-prototype="annotation('queue', '本地待处理与已处理')" type="primary" plain size="small" @click="markCurrentStatus">{{ current.status === 'processed' ? '标注待处理' : '标注已处理' }}</ElButton>
              <ElButton class="mail-inline-action" :disabled="!canOperateMail(current, 'ignore')" link v-prototype="annotation('ignore', '忽略与恢复')" @click="ignoreCurrent">{{ current.status === 'ignored' ? '取消忽略' : '忽略' }}</ElButton>
              <ElTooltip :content="getPersonalMailStar(current) ? '取消星标' : '加星关注'"><ElButton text :disabled="!canOperateMail(current, 'star')" :aria-label="getPersonalMailStar(current) ? '取消当前星标' : '关注当前信件'" :class="{ 'is-flagged': getPersonalMailStar(current) }" @click="setFlag(current, !getPersonalMailStar(current))"><ElIcon><component :is="getPersonalMailStar(current) ? StarFilled : Star" /></ElIcon></ElButton></ElTooltip>
              <ElDropdown trigger="click">
                <ElButton text aria-label="当前信件更多操作"><ElIcon><MoreFilled /></ElIcon></ElButton>
                <template #dropdown>
                  <ElDropdownMenu>
                    <ElDropdownItem v-if="currentEntry" @click="canOperateMail(current, 'read') && setConversationUnread(current, !current.unread)" :disabled="!canOperateMail(current, 'read')"><span v-prototype="annotation('read', '整会话已读未读同步')">{{ current.unread ? '标记已读' : '标记未读' }}</span></ElDropdownItem>
                    <ElDropdownItem @click="openAssignment([current.id])">指派客服</ElDropdownItem>
                    <ElDropdownItem @click="openOperationLogs(current)"><span v-prototype="annotation('operationLogs', '会话操作日志')">操作日志</span></ElDropdownItem>
                    <ElDropdownItem @click="ignoreCurrent">{{ current.status === 'ignored' ? '取消忽略' : '忽略会话' }}</ElDropdownItem>
                    <ElDropdownItem v-if="current.source === 'buyer' && !notesOnly && session.folder !== 'drafts'" divided @click="openSellerCancellation">
                      <span v-prototype="annotation('sellerCancellation', '按买家来信取消订单')">取消订单</span>
                    </ElDropdownItem>
                    <ElDropdownItem v-if="reshipTarget" :disabled="!canOperateMail(current, 'process')" @click="reshipOpen = true">
                      <span v-prototype="annotation('reship', '从买家来信重发订单')">重发订单</span>
                    </ElDropdownItem>
                  </ElDropdownMenu>
                </template>
              </ElDropdown>
            </div>
          </div>
          <div class="mail-header-secondary">
            <div class="mail-classification" v-prototype="annotation('priority', '阶段与业务标签')"><label>阶段 <select :value="current.stage ?? ''" :disabled="!canOperateMail(current, 'stage')" aria-label="当前会话阶段" @change="setStage(current, ($event.target as HTMLSelectElement).value)"><option value="" disabled>未设置</option><option v-for="p in mailStageOptions" :key="p.value" :value="p.value">{{ p.label }}</option></select></label><button class="mail-tag-editor" v-prototype="annotation('tags', '个人星标与业务标签')" :title="current.tags?.length ? current.tags.map(tagLabel).join(' / ') : '添加标签'" @click="editTags([current.id])"><ElIcon><CollectionTag /></ElIcon><span class="mail-active-tags"><i v-for="t in current.tags" :key="t" :style="tagStyle(t)">{{ tagLabel(t) }}</i><span v-if="!current.tags?.length">添加标签</span></span></button></div>
            <div v-if="current.source === 'buyer'" class="mail-ownership" v-prototype="annotation('assignment', '指派客服与实际处理人')"><span class="mail-assignment-controls">处理人 <button @click="openAssignment([current.id])">{{ handlerText(current) }}</button><button v-if="!getConversationHandlerIds(current).includes(currentHandlerId)" class="mail-claim" @click="assignMe">指派给我</button></span><ElTooltip :content="`最近处理：${handlerSummary}`" placement="bottom"><span class="mail-last-handler" tabindex="0">最近处理：{{ handlerSummary }}</span></ElTooltip></div>
          </div>
        </header>
        <div v-if="outsideResults" class="mail-outside-note">当前信件已不在筛选结果中，内容保留供查看。</div>
        <div v-if="current.source === 'buyer'" class="mail-context-summary" v-prototype="annotation('association', '当前订单与关联记录')"><template v-if="order"><button @click="openContext('order')">当前订单 <b>{{ order.orderNo }}</b></button><span class="mail-summary-divider" /><button @click="openContext('afterSales')">售后 <b>{{ countLabel(getOrderAfterSalesContext(order).count) }}</b></button><button @click="openContext('disputes')">纠纷 <b>{{ countLabel(getContextCount(order.disputes)) }}</b></button><button @click="openContext('reviews')">评价 <b>{{ countLabel(getContextCount(order.reviews)) }}</b></button></template><template v-else><span>{{ associationLabel }}</span><button v-if="current.product || related.length" @click="openContext('order')">查看相关资料</button></template></div>
        <div v-if="current.source === 'buyer' && related.length > 1" class="mail-message-order-choice"><span>本次回复关联订单</span><ElSelect :model-value="session.selectedOrderId" aria-label="本次回复关联订单" placeholder="请选择订单" @update:model-value="selectOrder"><ElOption v-for="item in related" :key="item.id" :value="item.id" :label="item.orderNo" /></ElSelect></div><button v-if="latestNote" class="mail-note-summary" @click="notesOnly = !notesOnly" v-prototype="annotation('notes', '内部备注展示')"><ElIcon><Lock /></ElIcon><b>内部备注 {{ notes.length }}</b><span>{{ latestNote.body }}</span><em>{{ notesOnly ? '显示全部往来' : '查看备注' }}</em></button>
        <div v-if="current.source === 'ebay' && currentNotice && !notesOnly" ref="thread" class="mail-notice-scroll" v-prototype="annotation('notice', '平台通知原文阅读')"><article class="mail-notice-document" :data-message-id="currentNoticeMessage?.id"><div class="mail-notice-wordmark" aria-label="eBay"><span>e</span><span>b</span><span>a</span><span>y</span></div><div class="mail-notice-rule" /><h2>{{ currentNotice.heading }}</h2><p v-for="(p, n) in currentNotice.paragraphs" :key="n">{{ p }}</p><section v-for="(s, n) in currentNotice.sections" :key="n"><h3>{{ s.title }}</h3><p>{{ s.content }}</p></section><footer>{{ currentNotice.footer }}</footer></article></div>
        <template v-else><div v-if="current.source === 'buyer'" class="mail-thread-controls"><button v-prototype="annotation('translation', '翻译参考与原文')" @click="translateAll">{{ translations.length ? '收起中文' : '全文翻译为中文' }}</button><ElCheckbox v-model="session.autoNext" v-prototype="annotation('autoNext', '回复成功自动下一封')">自动下一封</ElCheckbox></div><div ref="thread" class="mail-thread" aria-label="消息往来" v-prototype="annotation('conversation', '消息往来与内部记录')"><div class="mail-thread-date"><span>{{ notesOnly ? '仅内部备注 · 买家不可见' : '消息往来 · 北京时间' }}</span></div><article v-for="m in current.messages.filter(m => !notesOnly || m.kind === 'note')" :key="m.id" class="mail-message" :data-message-id="m.id" :class="[`mail-message-${m.kind}`, { 'is-target-message': targetMessageId === m.id }]"><div class="mail-message-meta"><span><ElIcon v-if="m.kind === 'note'"><Lock /></ElIcon>{{ m.kind === 'note' ? '内部备注 · ' : '' }}<BuyerLink v-if="m.kind === 'incoming' && current.source === 'buyer'" :shop-id="current.shopId" :buyer-id="current.buyerId">{{ m.sender }}</BuyerLink><template v-else>{{ m.sender }}</template><em v-if="automationLabel(m)" class="mail-automation-origin" :title="automationLabel(m)">{{ automationLabel(m) }}</em></span><time>{{ formatMailTime(m.at) }}</time></div><button v-if="m.kind !== 'note' && current.source === 'buyer'" class="mail-message-context-link" :aria-label="'查看消息订单 ' + m.id" @click="selectMessage(m); openContext('overview')">查看关联订单</button><div class="mail-message-body"><strong v-if="m.subject" class="mail-message-subject">{{ m.subject }}</strong><div v-if="m.bodyHtml" class="mail-rich-body" v-html="sanitizeRichHtml(m.bodyHtml)" /><span v-else>{{ getMessageBodyText(m) }}</span><div v-if="translations.includes(m.id)" class="mail-translation">中文参考：{{ m.translation }}</div><button v-for="a in m.attachments" :key="a.id" class="mail-message-attachment" @click="attachmentInfo(a)"><ElIcon><Document /></ElIcon>{{ a.name }}</button></div>
          <div v-if="ticketSources.has(m.id)" class="mail-source-actions">
            <button v-if="m.kind === 'incoming' && m.translation" class="mail-translate-button" @click="toggleTranslation(m)">{{ translations.includes(m.id) ? '收起译文' : '翻译为中文' }}</button>
            <TicketSourceActions :source="ticketSources.get(m.id)!" />
          </div>
          <button v-else-if="m.kind === 'incoming' && m.translation" class="mail-translate-button" @click="toggleTranslation(m)">{{ translations.includes(m.id) ? '收起译文' : '翻译为中文' }}</button><div v-if="m.delivery" class="mail-delivery" :class="`delivery-${m.delivery}`"><span>{{ deliveryText[m.delivery] }}</span><button v-if="m.delivery === 'failed'" v-prototype="annotation('send', '失败重试与待核查')" :disabled="!!ineligible(current)" @click="retryMessage(current, m)">重试</button></div><button v-if="hasMailVerification(m)" class="mail-verification-link" @click="openVerification(current, m)">查看核查</button><p v-if="m.failureReason" class="mail-failure-reason">{{ m.failureReason }}</p></article></div></template>
        <ReplyEditor v-if="current.source === 'buyer' && (canOperateMail(current, 'send') || canOperateMail(current, 'note'))" :permission-reason="mailOperationReason(current, session.composeMode === 'note' ? 'note' : 'send')" :conversation="current" :draft="composer" v-model:mode="session.composeMode" v-model:mark-processed-on-send="session.markProcessedOnSend" :sending="sending" :uncertain="uncertain" :template-context="templateContext" :context-message="readingMessage" @send="prepareSend" @save="saveDraft" />
        <div v-else-if="current.source === 'buyer'" class="mail-reply-unavailable">{{ current.canReply ? '当前人员没有该会话的回复或备注权限，可查看往来及关联资料。' : '该消息暂不支持回复，可查看已有往来及关联资料。' }}</div>
      </main>
      <main v-else-if="session.readerOpen" class="mail-empty-reader"><ElEmpty :description="sourceError || '选择一封信件开始处理'" :image-size="90" /></main>
      <RelatedPanel v-if="session.contextOpen && current?.source === 'buyer'" ref="relatedPanel" :conversation="current" :message="readingMessage" :orders="session.orders.filter(o => canViewMail(o))" :show-identity="!session.readerOpen" v-model:active-tab="session.contextTab" :selected-order-id="session.selectedOrderId" @update:selected-order-id="selectOrder" @close="closeContext" />
      <aside v-else-if="session.contextOpen" class="mail-context-placeholder"><ElEmpty :description="current?.source === 'ebay' ? '平台通知没有关联买家资料' : '选择一封买家来信查看资料'" :image-size="70" /></aside>
    </div>
    <MailSettings v-model="settingsOpen" />
    <MailVerificationDialog v-if="verificationConversation && verificationMessage" v-model="verificationOpen" :conversation="verificationConversation" :message="verificationMessage" />
    <MailReshipDialog v-if="reshipOpen && buyerPageActive && reshipTarget && current"
      :target="reshipTarget" :buyer="current.buyerId" :shop="current.shopName"
      @close="reshipOpen = false" @submitted="showSubmittedReship" />
    <SellerCancellationReview v-if="sellerCancellationTarget && sellerCancellationReviewOrder"
      :model-value="buyerPageActive" :order="sellerCancellationReviewOrder" :buyer="sellerCancellationTarget.buyer"
      :block-reason="sellerCancellationReviewBlock"
      @update:model-value="value => { if (buyerPageActive && !value) sellerCancellationTarget = undefined }"
      @confirm="submitSellerCancellation" />
    <ElDialog :model-value="buyerPageActive && logOpen" @update:model-value="value => { if (buyerPageActive) logOpen = value }" title="操作日志" width="min(720px, 94vw)" :destroy-on-close="buyerPageActive"><div class="mail-operation-log-body"><p>{{ logConversation?.shopName }} · <BuyerLink v-if="logConversation?.source === 'buyer'" :shop-id="logConversation.shopId" :buyer-id="logConversation.buyerId" /><template v-else>eBay通知</template></p><CustomerServiceLogList :key="JSON.stringify([logConversation?.shopId, logConversationId])" :entries="logConversation?.operationLogs ?? []" :show-heading="false" :collapsed="false" :format-time="formatMailTime" /></div><template #footer><ElButton @click="logOpen = false">关闭</ElButton></template></ElDialog>
    <ElDialog :model-value="buyerPageActive && assignmentOpen" @update:model-value="value => { if (buyerPageActive) assignmentOpen = value }" title="指派客服" width="440px" :destroy-on-close="buyerPageActive"><p>将 {{ assignmentIds.length }} 条记录指派给：</p><ElSelect :model-value="assignmentValue" multiple clearable aria-label="指派客服选择" @update:model-value="changeAssignment"><ElOption v-for="a in handlerOptions" :key="a.value" :label="a.label" :value="a.value" /></ElSelect><p class="mail-help">选中的客服均可办理同一会话。</p><template #footer><ElButton @click="saveAssignment(true)">恢复自动分配</ElButton><ElButton @click="changeAssignment([currentHandlerId])">指派给我</ElButton><ElButton @click="assignmentOpen = false">取消</ElButton><ElButton type="primary" @click="saveAssignment()">确定指派</ElButton></template></ElDialog>
    <ElDialog :model-value="buyerPageActive && tagDialog" @update:model-value="value => { if (buyerPageActive) tagDialog = value }" title="业务标签" width="460px"><p>{{ tagIds.length > 1 ? `为 ${tagIds.length} 个会话统一设置以下标签，将替换原标签。` : '可选择多个业务标签，取消勾选即可移除。' }}</p><div class="mail-tag-options"><ElCheckbox v-for="t in tagOptions" :key="t.value" :model-value="tagDraft.includes(t.value)" @change="v => tagDraft = v ? [...tagDraft, t.value] : tagDraft.filter(x => x !== t.value)"><span class="mail-tag-choice" :style="tagStyle(t.value)">{{ t.label }}</span></ElCheckbox></div><template #footer><ElButton @click="tagDialog = false">取消</ElButton><ElButton type="primary" @click="saveTags">保存标签</ElButton></template></ElDialog>
    <ElDialog :model-value="buyerPageActive && batchDialog" @update:model-value="value => { if (buyerPageActive) batchDialog = value }" title="批量回复站内信" width="760px" :close-on-click-modal="false" :show-close="!batchRunning" :close-on-press-escape="!batchRunning"><div class="mail-batch-dialog-body" v-prototype="annotation('batchReply', '批量回复资格与逐条结果')">
      <p class="mail-help">正文中的变量分别按每位买家的资料替换，各会话原有草稿会保留。</p>
      <template v-if="batchStage === 'edit'">
        <label class="mail-form-label">使用模板</label><ElSelect v-model="batchTemplate" placeholder="选择站内信模板" aria-label="批量回复模板" @change="applyBatchTemplate"><ElOption v-for="t in replyTemplates" :key="t.id" :value="t.id" :label="t.title" /></ElSelect>
        <label class="mail-form-label">回复正文</label><ElInput v-model="batchBody" type="textarea" :rows="5" aria-label="批量回复正文" placeholder="填写发送给买家的正文" /><p class="mail-batch-count" :class="{ 'mail-error': batchBody.length > MAX_REPLY_BODY_LENGTH }">{{ batchBody.length }} / {{ MAX_REPLY_BODY_LENGTH }}</p><p v-for="a in batchAttachments" :key="a.id">附件：{{ a.name }} <ElButton text :aria-label="`移除批量附件 ${a.name}`" @click="batchAttachments = batchAttachments.filter(item => item !== a)">移除</ElButton></p>
      </template>
      <p v-if="batchStage === 'edit' && batchTemplateStale" class="mail-error">模板已变更或停用，请重新选择。<ElButton v-if="replyTemplates.some(t => t.id === batchTemplate)" link type="primary" @click="applyBatchTemplate(batchTemplate)">重新采用模板</ElButton></p>
      <h4>{{ batchStage === 'result' ? '发送结果' : '收件人' }} · {{ batchRows.length }} 个会话</h4>
      <p v-if="batchStage === 'edit'" class="mail-batch-summary" aria-label="批量回复资格统计">可发送 {{ batchEligibleCount }} · 排除 {{ batchRows.length - batchEligibleCount }}</p>
      <p v-else class="mail-batch-summary" aria-label="批量回复结果统计">成功 {{ batchResultCounts.success }} · 失败 {{ batchResultCounts.failed }} · 待核查 {{ batchResultCounts.unknown }} · 未发送 {{ batchResultCounts.skipped }} · 发送中 {{ batchResultCounts.sending }}</p>
      <div class="mail-batch-review"><div v-for="c in batchRows" :key="c.id">
        <span><b><BuyerLink v-if="c.source === 'buyer'" :shop-id="c.shopId" :buyer-id="c.buyerId" /><template v-else>eBay</template></b><small>{{ c.shopName }} · {{ handlerText(c) }}</small></span><div v-if="batchStage === 'edit'" class="mail-batch-context"><ElSelect v-model="batchMessageIds[c.id]" :aria-label="'批量来源消息 ' + c.id" placeholder="选择来源消息" @change="batchOrderIds[c.id] = ''"><ElOption v-for="message in batchMessageOptions(c)" :key="message.id" :value="message.id" :label="formatMailTime(message.at) + ' · ' + message.body.slice(0, 50)" /></ElSelect><ElSelect v-if="batchOrders(c).length > 1" v-model="batchOrderIds[c.id]" :aria-label="'批量关联订单 ' + c.id" placeholder="选择本次订单"><ElOption v-for="item in batchOrders(c)" :key="item.id" :value="item.id" :label="item.orderNo" /></ElSelect></div>
        <ElButton v-if="batchStage === 'result' && c.messages.some(m => m.id === batchSentMessageIds[c.id] && hasMailVerification(m))" link @click="openVerification(c, c.messages.find(m => m.id === batchSentMessageIds[c.id])!)">查看核查</ElButton><em :class="{ blocked: batchIssue(c) || batchResultFor(c).includes('失败') }">{{ batchStage === 'result' ? batchResultFor(c) : batchIssue(c) || '可回复' }}</em>
        <details v-if="batchBody.trim()" class="mail-batch-recipient-body"><summary>查看该买家的正文</summary><div class="mail-batch-body-preview">{{ batchStage === 'result' ? batchSentDrafts[c.id]?.body : renderBatch(c).body }}</div><p v-for="a in (batchStage === 'result' ? batchSentDrafts[c.id]?.attachments : batchAttachments)" :key="a.id">附件：{{ a.name }}</p></details>
      </div></div>
      </div><template #footer><ElButton :disabled="batchRunning" @click="batchDialog = false">{{ batchStage === 'result' ? '完成' : '取消' }}</ElButton><ElButton v-if="batchStage === 'edit'" type="primary" :disabled="!batchRows.some(c => !batchIssue(c))" @click="confirmBatch">批量发送</ElButton></template>
    </ElDialog>
  </section>
</template>





<style scoped>
.mail-operation-log-body{max-height:60vh;overflow:auto;min-width:0}.mail-operation-log-body>p{margin:0 0 16px;overflow-wrap:anywhere;color:#606d7f;font-size:12px;line-height:1.7}
.mail-message-subject{display:block;color:var(--yy-text-heading);margin-bottom:8px}.mail-rich-body{white-space:normal;overflow-wrap:anywhere}.mail-rich-body :deep(p){margin:0 0 8px}.mail-rich-body :deep(ul),.mail-rich-body :deep(ol){padding-left:24px}.mail-rich-body :deep(h1){font-size:24px}.mail-rich-body :deep(h2){font-size:20px}.mail-rich-body :deep(h3){font-size:18px}
.mail-message-context-link,.mail-verification-link{border:0;background:transparent;color:#409eff;cursor:pointer;font:inherit;font-size:12px;padding:4px 0;margin:0 0 6px}.mail-message-order-choice{display:flex;align-items:center;gap:10px;padding:8px 16px;border-bottom:1px solid #edf1f6;font-size:12px}.mail-message-order-choice .el-select{width:220px}.mail-batch-context{display:flex;flex-direction:column;gap:6px;max-width:320px;min-width:0}.mail-batch-context .el-select{width:100%}
</style>
