/**
 * dsh-knowledge-sqlite — browser half（2026-11-11）。
 *
 * Contributes one settings section (`settings.section` id `knowledge-sqlite`,
 * order 36)，三张卡片：
 *   VecCard   — 向量运行时状态：可用性、模型目录、一键安装（跑 install-vec-runtime.ps1/sh，
 *               下载 ~24MB bge 模型）、自检（512 维 / L2≈1.0）；
 *   ModelCard — 模型设置（2026-11-23）：知识库检索（L1 查询扩展）用哪个模型——
 *               跟随当前会话模型或专用 provider/model，真源 cordis.patch.yml 的
 *               queryExpansion 块（/api/knowledge-sqlite/model-config 读写）；
 *   HealthCard — 记忆与知识库体检（A 记忆库段在 session-kit 插件未启用时自动隐藏）。
 *
 * 会话标题生成模型的设置不在本插件（放 adapter-compat 的 exit 面板）——它不属于知识库。
 *
 * 背景（用户定案「UI 层面的下载解决方案」）：向量层缺失时本插件自动降级纯词法
 * 检索、功能不受影响，但此前降级是纯静默的——用户不知道语义检索没生效、更不知
 * 道怎么补。这块卡片把状态摆出来，缺就给一键安装。
 *
 * Data rides the plugin's own same-origin `/api/knowledge-sqlite/vec/*` routes
 * (host webServer),同 OFM 的做法。手写 ModuleLoader bundle：无构建步骤，
 * 仅依赖 shell 已提供的 react。文案走宿主 locale 服务（zh/en 双字典，
 * 2026-11-12：英文界面不再露中文；缺失键回落中文）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-knowledge-sqlite',
  factory: require => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    const { createElement: h, useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore, Fragment } = React
    /* SK 搬来的代码用小写 react.xxx，这里给个别名，避免逐处替换 */
    const react = React
    /* ── ModelSelect：仿 MemorySelect（分组下拉 + 可搜索 + 选中勾）────────────── */
    function ModelSelect({ value, options, disabled, placeholder, ariaLabel, onChange, searchable = false, searchPlaceholder }) {
      const [open, setOpen] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const rootRef = React.useRef(null)
      const searchInputRef = React.useRef(null)
      const normalizedOptions = (Array.isArray(options) ? options : []).map((option) => ({ ...option, id: String(option.value) }))
      const selected = normalizedOptions.find((option) => option.id === String(value))
      const label = selected?.composed || selected?.label || placeholder || ''
      const trimmedQuery = query.trim().toLowerCase()
      const visibleOptions = !searchable || trimmedQuery === ''
        ? normalizedOptions
        : normalizedOptions.filter((option) => String(option.label ?? '').toLowerCase().includes(trimmedQuery) || String(option.composed ?? '').toLowerCase().includes(trimmedQuery))
      React.useEffect(() => {
        if (!open) { setQuery(''); return undefined }
        const onPointerDown = (event) => {
          if (!(event.target instanceof Node)) return
          if (rootRef.current?.contains(event.target) === true) return
          setOpen(false)
        }
        const onKeyDown = (event) => { if (event.key === 'Escape') setOpen(false) }
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])
      React.useEffect(() => {
        if (!open || !searchable) return undefined
        const id = typeof window !== 'undefined' ? window.requestAnimationFrame(() => searchInputRef.current?.focus()) : 0
        return () => { if (typeof window !== 'undefined') window.cancelAnimationFrame(id) }
      }, [open, searchable])
      const selectOption = (option) => {
        if (option.disabled) return
        setOpen(false)
        onChange?.(option.value)
      }
      return h('span', { ref: rootRef, className: 'dsh-chain-select-root' },
        h(primitives.Button, {
          variant: 'outline', size: 'md', disabled,
          className: 'dsh-chain-select-button',
          onClick: () => { if (!disabled) setOpen((current) => !current) },
          'aria-haspopup': 'menu', 'aria-expanded': open,
          'aria-label': ariaLabel || placeholder || label,
        },
          h('span', { className: 'dsh-chain-select-label', title: label }, label),
          h('span', { className: `dsh-chain-select-chevron${open ? ' dsh-chain-select-chevron-open' : ''}`, 'aria-hidden': 'true' },
            h(primitives.IconChevronDownOutlineRegular, { size: 14 }))),
        open && h('div', { className: 'dsh-chain-select-panel', role: 'menu' },
          searchable && h('div', { className: 'dsh-chain-select-search' },
            h('span', { className: 'dsh-chain-select-search-icon', 'aria-hidden': 'true' }, h(primitives.IconSearchOutlineRegular, { size: 14 })),
            h('input', {
              ref: searchInputRef, type: 'text', className: 'dsh-chain-select-search-input',
              value: query, placeholder: searchPlaceholder || placeholder || '',
              'aria-label': searchPlaceholder || ariaLabel || placeholder || '',
              onChange: (event) => setQuery(event.currentTarget.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && visibleOptions.length > 0 && !visibleOptions[0].disabled) {
                  event.preventDefault()
                  selectOption(visibleOptions[0])
                }
              },
              onClick: (event) => event.stopPropagation(),
              onPointerDown: (event) => event.stopPropagation(),
            })),
          visibleOptions.length === 0
            ? h('div', { className: 'dsh-chain-select-empty' }, '—')
            : (() => {
              /* 分组渲染：连续同 group 的选项归为一节，节前插组头（provider 名）。 */
              const sections = []
              for (const option of visibleOptions) {
                const group = typeof option.group === 'string' && option.group !== '' ? option.group : ''
                const last = sections[sections.length - 1]
                if (last === undefined || last.group !== group) sections.push({ group, items: [option] })
                else last.items.push(option)
              }
              return sections.map((section) => h(React.Fragment, { key: section.group || '__ungrouped__' },
                section.group !== '' && h('div', { className: 'dsh-chain-select-group-label' }, section.group),
                section.items.map((option) => h('button', {
                  key: option.id, type: 'button', role: 'menuitem', disabled: option.disabled,
                  className: 'dsh-chain-select-option',
                  'data-selected': option.id === selected?.id || undefined,
                  onClick: () => selectOption(option),
                },
                  h('span', { className: 'dsh-chain-select-option-label', title: option.composed || option.label }, option.label),
                  option.id === selected?.id && h(primitives.IconCheckOutlineRegular, { size: 16 })))))
            })()
          ))
    }

    /* ── 模型目录 hook：与蒸馏同源（ctx.modelDirectories.directoryFor(当前会话)）─────
       目录不可用时返回 groups=[]、status='unavailable'，调用方降级为手输 provider/model。 */
    function useModelDirectory(ctx) {
      const emptyState = React.useMemo(() => ({ current: null, groups: [], status: 'idle', error: null }), [])
      const [state, setState] = React.useState(emptyState)
      React.useEffect(() => {
        let disposed = false
        let retryTimer = null
        let unsubscribe
        let attempts = 0
        const resolveSessionId = () => {
          let sessionId = ''
          const sessions = ctx?.sessions
          /* 与 session-kit 同一把尺子：list 快照中 retainedBy.mainView > 0 的主视图会话。
             兼容其他宿主形态；每一路径独立捕获，拿不到 id 时保持空串并由 directoryFor 外层捕获。 */
          for (const store of [sessions?.list, sessions?.store, sessions]) {
            if (!store || sessionId) continue
            try {
              const snapshot = typeof store?.getSnapshot === 'function' ? store.getSnapshot() : store
              const byId = snapshot?.byId ?? snapshot?.sessions ?? null
              if (byId && typeof byId === 'object') {
                const current = Object.values(byId).find((session) => (session?.retainedBy?.mainView ?? 0) > 0)
                if (current?.id) sessionId = String(current.id)
              }
              if (!sessionId) {
                const current = snapshot?.currentId ?? snapshot?.current
                const id = current && typeof current === 'object' ? current.id ?? current.sessionId : current
                if (id !== undefined && id !== null && String(id)) sessionId = String(id)
              }
            } catch { /* ignore */ }
          }
          for (const key of ['current', 'currentId', 'active', 'activeId', 'currentSessionId']) {
            if (sessionId) break
            try {
              const candidate = sessions?.[key]
              const value = typeof candidate === 'function' ? candidate.call(sessions) : candidate
              const id = value && typeof value === 'object' ? value.id ?? value.sessionId : value
              if (id !== undefined && id !== null && String(id)) sessionId = String(id)
            } catch { /* ignore */ }
          }
          return sessionId
        }
        const attempt = () => {
          if (disposed) return
          attempts += 1
          let directory
          try {
            directory = ctx?.modelDirectories?.directoryFor?.(resolveSessionId())
          } catch { directory = undefined }
          const store = directory?.store
          if (!store) {
            setState({ ...emptyState, status: 'unavailable' })
            if (attempts < 3) retryTimer = setTimeout(attempt, 1500)
            return
          }
          setState(store.getSnapshot?.() ?? emptyState)
          unsubscribe = store.subscribe?.(() => {
            if (!disposed) setState(store.getSnapshot?.() ?? emptyState)
          })
          try {
            const snap = store.getSnapshot?.()
            if (snap?.status === 'idle') void directory.load?.().catch(() => undefined)
          } catch { /* ignore */ }
        }
        attempt()
        return () => {
          disposed = true
          if (retryTimer !== null) clearTimeout(retryTimer)
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [ctx, emptyState])
      return state
    }

    /* ── ChainEditor：链条编辑器（与蒸馏链条卡逐项同构）──────────────────────────
       props: { chain, onChange(nextChain), directory:{groups,status}, t(key), busy,
                followLabel, addLabel, reasoningLabel, providerDefaultLabel } */
    function ChainEditor(props) {
      const { chain, onChange, directory, t, busy } = props
      const items = Array.isArray(chain) ? chain : []
      const safeGroups = Array.isArray(directory?.groups) ? directory.groups : []
      /* 可用判据 = 目录里有模型（groups 非空）。宿主目录快照的 status 字段值不稳定
         （实测 ready 之外还有别的形态），只看 status 会把已加载误判为不可用。 */
      const directoryReady = safeGroups.length > 0
      const setItem = (index, next) => {
        const copy = [...items]
        copy[index] = next
        onChange(copy)
      }
      const move = (index, delta) => {
        const target = index + delta
        if (target < 0 || target >= items.length) return
        const copy = [...items]
        ;[copy[target], copy[index]] = [copy[index], copy[target]]
        onChange(copy)
      }
      const remove = (index) => onChange(items.filter((_, i) => i !== index))
      const addFixed = () => onChange([...items, { type: 'fixed', provider: '', model: '', reasoningEffort: undefined }])
      const addSession = () => onChange([...items, { type: 'session' }])

      const rows = items.map((item, index) => {
        const isSession = item.type === 'session'
        const modelOptions = [
          { value: '__follow_session__', label: props.followLabel, composed: props.followLabel },
          ...safeGroups.flatMap((group) => (Array.isArray(group?.models) ? group.models : []).map((model) => ({
            value: `${group?.id ?? ''}\u001F${model?.id ?? ''}`,
            label: model?.name || model?.id,
            group: group?.name || group?.id,
            composed: `${group?.name || group?.id} / ${model?.name || model?.id}`,
          }))),
        ]
        const handleModelPick = (combined) => {
          if (combined === '__follow_session__') { setItem(index, { type: 'session' }); return }
          const sep = String(combined ?? '').indexOf('\u001F')
          if (sep < 0) return
          const provider = String(combined).slice(0, sep)
          const model = String(combined).slice(sep + 1)
          if (!provider || !model) return
          setItem(index, { ...items[index], type: 'fixed', provider, model })
        }
        /* 思考度选项：按目录里该模型的 reasoning.efforts 出（与蒸馏同款）；
           目录里没有该模型/无 reasoning 信息时不渲染此行。 */
        const selectedGroup = safeGroups.find((group) => group.id === item.provider)
        const selectedModel = (Array.isArray(selectedGroup?.models) ? selectedGroup.models : []).find((model) => model.id === item.model)
        const reasoningOptions = selectedModel?.reasoning ? [
          ...(selectedModel.reasoning.defaultEffort === undefined ? [{ value: '', label: props.providerDefaultLabel }] : []),
          ...(Array.isArray(selectedModel.reasoning.efforts) ? selectedModel.reasoning.efforts : []).map((effort) => ({ value: effort.id, label: effort.name || effort.id })),
        ] : []
        return h('div', { key: index, className: 'dsh-chain-item' },
          h('div', { className: 'dsh-chain-item-header' },
            h('span', { className: 'dsh-chain-item-index' }, `#${index + 1}`),
            h('span', { className: isSession ? 'dsh-chain-item-type-session' : 'dsh-chain-item-type-fixed' },
              isSession ? t('chainSession') : t('chainFixed')),
            h('div', { className: 'dsh-chain-item-actions' },
              index > 0 && h(primitives.Button, { variant: 'ghost', size: 'sm', icon: h(primitives.IconChevronUpOutlineRegular, { size: 14 }), onClick: () => move(index, -1), 'aria-label': t('chainMoveUp') }),
              index < items.length - 1 && h(primitives.Button, { variant: 'ghost', size: 'sm', icon: h(primitives.IconChevronDownOutlineRegular, { size: 14 }), onClick: () => move(index, 1), 'aria-label': t('chainMoveDown') }),
              h(primitives.Button, { variant: 'ghost', size: 'sm', icon: h(primitives.IconTrashOutlineRegular, { size: 14 }), onClick: () => remove(index), 'aria-label': t('chainDelete') }))),
          h('div', { className: 'dsh-chain-item-fields' },
            h('label', { className: 'dsh-chain-field' },
              h('span', null, t('chainModel')),
              h(ModelSelect, {
                value: isSession ? '__follow_session__' : (item.provider && item.model ? `${item.provider}\u001F${item.model}` : ''),
                options: modelOptions,
                disabled: busy || !directoryReady,
                placeholder: safeGroups.length === 0 && directory?.status !== 'unavailable' ? t('chainModelsLoading') : t('chainNoModels'),
                ariaLabel: t('chainModel'),
                searchable: true,
                searchPlaceholder: t('chainSearchModels'),
                onChange: handleModelPick,
              })),
            /* 目录不可用时的兜底：手输 provider/model，保证任何环境都能配置。 */
            !directoryReady && !isSession && h('div', { className: 'dsh-chain-manual' },
              h('input', {
                className: 'dsh-chain-manual-input', placeholder: 'provider',
                value: item.provider ?? '',
                onChange: (e) => setItem(index, { ...items[index], provider: e.target.value }),
              }),
              h('input', {
                className: 'dsh-chain-manual-input', placeholder: 'model',
                value: item.model ?? '',
                onChange: (e) => setItem(index, { ...items[index], model: e.target.value }),
              })),
            !isSession && reasoningOptions.length > 0 && h('label', { className: 'dsh-chain-field' },
              h('span', null, props.reasoningLabel),
              h(ModelSelect, {
                value: item.reasoningEffort || '',
                options: reasoningOptions,
                disabled: busy,
                placeholder: props.providerDefaultLabel,
                ariaLabel: props.reasoningLabel,
                onChange: (effort) => setItem(index, { ...items[index], reasoningEffort: effort || undefined }),
              }))))
      })

      return h('div', { className: 'dsh-chain-editor' },
        ...rows,
        h(primitives.Button, { variant: 'outline', className: 'dsh-chain-add', disabled: busy, onClick: addFixed }, props.addLabel),
        h(primitives.Button, { variant: 'outline', className: 'dsh-chain-add', disabled: busy, onClick: addSession }, props.addSessionLabel))
    }

    /* ── 样式：注入一次（与蒸馏链条卡同款外观，类名加 dsh-chain- 前缀避免撞宿主）── */
    const CHAIN_EDITOR_CSS = `
/* 折叠行（照抄 dsh-session-kit 的 dsk-fold 系列，2026-12-11）
   标题前 ▸/▾，右侧「展开/收起」outline 按钮；desc 展开时才显示。 */
.dsk-fold { display: flex; flex-direction: column; }
.dsk-fold-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-bottom: 0.5px solid var(--dsh-color-border, rgba(128,128,128,0.28)); flex-wrap: wrap; }
.dsk-fold-text { min-width: 0; flex: 1 1 auto; }
.dsk-fold-title { font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dsk-fold-hint { display: block; margin-top: 4px; font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary); opacity: 0.72; }
.dsk-fold-body { display: flex; flex-direction: column; gap: 10px; padding: 10px 0 14px; }

.dsh-chain-editor { display: flex; flex-direction: column; gap: 10px; }
.dsh-chain-item { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.dsh-chain-item-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dsh-chain-item-index { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 12px; font-weight: 600; }
.dsh-chain-item-type-session, .dsh-chain-item-type-fixed { flex: none; font-size: 11px; line-height: 16px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsh-chain-item-type-fixed { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 42%, var(--dsw-alias-border-l2)); color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 9%, transparent); }
.dsh-chain-item-actions { display: inline-flex; gap: 4px; }
.dsh-chain-item-fields { display: flex; flex-direction: column; gap: 8px; padding-top: 4px; border-top: 1px solid var(--dsw-alias-border-l2); }
.dsh-chain-field { display: grid; gap: 4px; font-size: 12px; }
.dsh-chain-add { align-self: flex-start; margin-top: 4px; font-weight: 600; }
.dsh-chain-manual { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-chain-manual-input { flex: 1 1 140px; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-strong, #888); background: transparent; color: inherit; font-size: 12px; }
.dsh-chain-select-root { position: relative; display: inline-block; max-width: 100%; }
.dsh-chain-select-label { display: inline-block; max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
.dsh-chain-select-chevron { display: inline-flex; margin-left: 6px; vertical-align: middle; transition: transform .15s ease; }
.dsh-chain-select-chevron-open { transform: rotate(180deg); }
.dsh-chain-select-panel { position: absolute; z-index: 1200; top: calc(100% + 4px); left: 0; min-width: 240px; max-width: 360px; max-height: 320px; overflow-y: auto; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); box-shadow: var(--dsw-shadow-lv3); }
.dsh-chain-select-search { display: flex; align-items: center; gap: 6px; padding: 4px 6px 8px; }
.dsh-chain-select-search-input { flex: 1; padding: 4px 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; color: inherit; font-size: 12px; }
.dsh-chain-select-group-label { padding: 6px 8px 2px; font-size: 11px; font-weight: 700; color: var(--dsw-alias-label-tertiary); }
.dsh-chain-select-option { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 6px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; text-align: left; cursor: pointer; }
.dsh-chain-select-option:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-chain-select-option[data-selected] { color: var(--dsw-alias-state-business-primary); }
.dsh-chain-select-empty { padding: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
`
    let cssInjected = false
    function ensureCss() {
      if (cssInjected || typeof document === 'undefined') return
      cssInjected = true
      const el = document.createElement('style')
      el.setAttribute('data-dsh-chain-editor', '')
      el.textContent = CHAIN_EDITOR_CSS
      document.head.appendChild(el)
    }
    const inject = ['slots', 'locale', 'modelDirectories', 'sessions']

    const NS = 'knowledge-sqlite:client'

    const zh = {
      label: '知识库',
      memSourcesTitle: '注入源开关（每轮自动注入）',
      memSourcesHint: '关掉「自动召回」就等于每轮不注入任何记忆，只能手动 memory_search。改完立即生效，无需重启。',
      memSrcRecall: '自动召回',
      memSrcGuide: '记忆使用指引',
      memSrcFirstTurn: '对话自动匹配项目',
      memSrcRequest: '「记住」提示行',
      memRecallTitle: '召回设置（每轮注入）',
      memRecallHint: '默认档=20 条、四段 5/5/5/5；排除临时档=不注入临时记忆。自定义受后端校验：总条数 8~20、第一段 3~5、第二三段各 0~5、第四段自动补足（≥3）。',
      memRecallDefault: '默认',
      memRecallExcludeTemp: '排除临时记忆',
      memRecallCustom: '自定义',
      memRecallMax: '总条数',
      memRecallSeg1: '段1 底色',
      memRecallSeg2: '段2 临时',
      memRecallSeg3: '段3 混合',
      memRecallSeg4: '段4 兜底（自动）',
      memRecallApply: '应用',
      memDirNamePlaceholder: '新记忆项目名称',
      memDirCreate: '新建项目',
      memTagsTitle: '标签管理',
      memTagNamePlaceholder: '新标签名称',
      memTagCreate: '新建标签',
      memAdvTitle: '高级设置',
      memAdvBehavior: '行为开关',
      memAdvAutoDistill: '自动蒸馏（每轮结束提炼记忆）',
      memAdvAllSessions: '全部会话默认启用 default 项目',
      memAdvFirstTurn: '首轮按对话内容自动匹配项目',
      memAdvWsBind: '工作区绑定',
      memAdvWsBindHint: '开启后：只有绑定到当前工作区的项目会被启用，「全部会话启用 default」特权停用。绑定关系随 dsh-sync 同步。',
      memAdvWsBindEnable: '启用工作区绑定（排他模式）',
      memAdvDistillModel: '蒸馏模型覆盖',
      memAdvDistillModelHint: '留空=跟随当前会话模型。填 provider 与 model 两项才生效；清空按钮可删除覆盖。',
      memAdvCurrent: '当前值',
      memAdvNotSet: '未设置（跟随会话模型）',
      memAdvClear: '清空覆盖',
      memDiagTitle: '运行状态（只读）',
      memDiagHint: '低频诊断，点按钮才发请求。',
      memDiagUsage: '用量统计',
      memDiagCleanup: '清理候选',
      memDiagActivity: '最近活动',
      memDiagRaw: '原始返回',
      memDirRemarkPlaceholder: '项目用途描述（会作为该项目的用途说明参与检索判断）',
      memAdvDistillPick: '选择模型',
      memAdvDistillPickProviderFirst: '先选 provider',
      memPagerPrev: '上一页',
      memPagerNext: '下一页',
      memPagerInfo: '第 {page} / {total} 页',
      memPagerSize: '每页',
      memPagerJump: '跳转',
      memDiagToday: '今日',
      memDiagWeek: '本周',
      memDiagMonth: '本月',
      memDiagRecent: '近 90 天',
      memDiagActive: '活跃记忆',
      memDiagNeverRecalled: '从未被召回',
      memDiagEmpty: '暂无活动记录。',
      memWsKeyPlaceholder: '工作区路径（如 …/.dsh/work/作文）',
      memWsPickDir: '选项目',
      memWsAdd: '添加绑定',
      memWsEmpty: '还没有绑定。开排他模式前建议先绑好，否则该工作区不会启用任何项目。',
      memWsNeedBoth: '要同时填工作区路径和选项目。',
      memWsDuplicate: '这个绑定已存在。',
      memSessionBindTitle: '会话目录绑定',
      memSessionBindHint: '把某个会话钉到指定记忆项目，覆盖首轮自动匹配的结果。',
      memSessionBindPlaceholder: '会话 id（session-…）',
      memBind: '绑定',
      memUnbind: '解除',
      memBindNeedBoth: '会话 id 和项目都要选。',
      memMergeTitle: '已选 {n} 条',
      memMergeToFirst: '合并到第一条（其余停用）',
      memMergeClear: '取消选择',
      memCardMemory: '第一层 · 长期记忆',
      memCardVec: '向量语义检索',
      memCardModel: '模型设置',
      memCardPrompt: '提示词',
      memCardHealth: '三层知识体检',
      memListTitle: '记忆列表',
      memListSummary: '共 {n} 条',
      memTitle: '第一层 · 长期记忆管理',
      memDesc: '直接管理记忆库（memory.sqlite）：按项目筛选、搜索、新建、编辑、固定、停用、删除。全程实时生效，不走模型。',
      memAllDirs: '全部项目',
      memSearchPlaceholder: '搜索正文或标签…',
      memShowInactive: '含已停用',
      memRefresh: '刷新',
      memNew: '新建记忆',
      memNewPlaceholder: '写一条要长期记住的结论（≥6 字）。结构化内容可写成 {位置,对象,内容,踩坑}。',
      memDirAuto: '项目（默认按当前筛选）',
      memTagsPlaceholder: '标签，逗号分隔',
      memCreate: '保存',
      memEmpty: '没有匹配的记忆。',
      memDir: '项目',
      memStatus: '状态',
      memActive: '启用',
      memInactive: '已停用',
      memPinned: '固定',
      memEdit: '编辑',
      memSave: '保存修改',
      memCancel: '取消',
      memPin: '固定',
      memUnpin: '取消固定',
      memStop: '停用',
      memResume: '启用',
      memDelete: '删除',
      memTooShort: '正文至少 6 个字。',
      disabledTitle: '知识库插件当前处于禁用状态（宿主网关拒绝，HTTP 401）。',
      disabledHint: '到 插件管理 → dsh-knowledge-sqlite 启用后刷新本页；若反复出现，检查 profiles/web/cordis.patch.yml 是否残留 disabled: true。',
      loadFailed: '加载失败：{err}',
      loading: '加载中…',
      retry: '重试',
      copied: '已复制',
      copyPath: '复制路径',
      alertTitle: '⚠ 向量语义检索调用失败',
      alertDesc: '已自动降级纯词法检索——检索结果仍可用，但缺语义排序。失败原因：',
      lastFail: '最近失败：{at}（本次运行第 {count} 次）',
      fixing: '修复中…（看下方日志）',
      fixBtn: '一键修复（清模型强制重装）',
      selftesting: '自检中…',
      selftestRerun: '重跑自检',
      refreshStatus: '刷新状态',
      fixNote: '修复会重新下载 ~24MB 模型（hf-mirror），网络不畅可设 HF_ENDPOINT；重装完成即刻生效，无需重启。',
      statusErr: '向量语义检索：调用异常（见上方警示框）',
      statusReady: '向量语义检索：已就绪',
      statusNeedBoth: '向量语义检索：运行时与模型均未安装——已自动降级纯词法检索，功能不受影响',
      statusNeedModel: '向量语义检索：模型缺失——已自动降级纯词法检索，功能不受影响',
      statusNeedRuntime: '向量语义检索：推理运行时缺失——已自动降级纯词法检索，功能不受影响',
      prevFail: '上次一键安装未成功（exit 非 0）。可按下方「手动放置」自行补齐，或设好 NPM_REGISTRY / HF_ENDPOINT 后重试；日志见下。',
      modelDirLabel: '模型目录（实际生效路径）：',
      dirFromEnv: '目录来自环境变量 DSH_HOME——改该变量会迁移模型位置。',
      dirDefault: '未设 DSH_HOME，按默认 %LOCALAPPDATA%\\DeepSeekHarness\\.dsh 解析；设置 DSH_HOME 可迁移。',
      manualTitle: '手动放置清单（二选一：跑一键安装，或按下表自行补齐后即刻生效，无需重启）：',
      modelCheck: ' 模型权重 model_quantized.onnx（≥20MB）→ 放到目录根：',
      hfLink: 'hf-mirror 直链下载',
      hfNote: '（源 Xenova/bge-small-zh-v1.5 q8，与索引嵌入口径一致，不可换模型）',
      runtimeCheck: ' 推理运行时 @huggingface/transformers → 目录下 node_modules：',
      scriptMissing: '一键安装脚本不在插件目录。npm 发布包应附带 install-vec-runtime.*；本机也可从 git 仓库取脚本放到插件目录后用「一键安装」。',
      installRunning: '安装中…（可看下方日志）',
      installBtn: '一键安装向量运行时（下载 ~24MB 模型）',
      selftestBtn: '跑自检（512 维 / L2≈1.0）',
      waitingLog: '（等待输出…）',
      healthTitle: '三层知识体检',
      healthTitleNoMem: '两层知识体检',
      healthDesc: '一次体检三层：第一层长期记忆（memory.sqlite，项目/排查/决策记忆，工具 memory_*）、第二层知识条目（items，浓缩结论 + 向量索引）、第三层对话档案（arch_*，原始对话切片）。全程只读，不修任何数据。',
      healthDescNoMem: '一次体检两层：第二层知识条目（items，浓缩结论 + 向量索引）、第三层对话档案（arch_*，原始对话切片）。全程只读，不修任何数据。',
      healthRun: '开始体检',
      healthRebuildFts: '修复词法索引',
      healthRebuilt: '已重建词法索引条目数',
      healthRunning: '体检中…',
      healthFailed: '体检请求失败',
      healthMemSection: '第一层 · 长期记忆（memory.sqlite）',
      healthKbSection: '第二层 · 知识条目（items）',
      healthArchSection: '第三层 · 对话档案（arch_*）',
      healthTable: '表',
      healthFts: 'FTS 索引',
      healthFtsSynced: '一致',
      healthFtsOutOfSync: '与主表行数不一致——重启 DSH 会触发自动重建',
      healthFtsDisabled: '未启用',
      healthOrphans: '孤儿引用',
      healthDir: '项目',
      healthEphemeral: '临时记忆池（第三层未转正条目）',
      healthSettings: '生效设置',
      healthItems: '条目',
      healthKbFts: 'FTS 行数',
      healthVec: '向量语义层',
      healthVecMissing: '条目缺向量索引（纯词法仍可用）——向量运行时就绪后可用 knowledge_vec 回填',
      healthVecUnavailable: '向量层不可用（缺模型/运行时），已降级纯词法检索',
      healthExpansionCache: '查询扩展缓存',
      healthArchEmpty: '档案层为空或未建（archives_search 首次使用后才有数据）',
      healthUnavailable: '服务未加载（插件改动需重启 DSH 生效）',
      healthSkOff: '第一层（长期记忆，memory_* 工具）的服务未就绪——该段体检已隐藏，相关检测请求也不再发送。',
      modelTitle: '模型设置',
      modelDesc: '知识库检索（knowledge_search）查库前会先调一次小模型，把查询改写成几个同义问法以提升召回（L1 查询扩展）；失败会自动降级纯词法检索，不影响结果可用性。向量嵌入模型不可换（与索引口径绑定）。',
      modelChainHint: '按顺序逐项尝试：某项失败（配额、超时等）自动换下一项，全部失败＝降级纯词法检索；空链条＝使用当前会话模型。',
      chainFollowSession: '跟随会话使用模型',
      chainAdd: '添加固定渠道',
      chainAddSession: '添加跟随会话',
      chainReasoning: '思考度',
      chainProviderDefault: '跟随提供商默认',
      chainSession: '跟随会话',
      chainFixed: '固定模型',
      chainModel: 'Model',
      chainMoveUp: '上移',
      chainMoveDown: '下移',
      chainDelete: '删除',
      chainModelsLoading: '模型目录加载中…',
      chainNoModels: '目录不可用，可手输 provider/model',
      chainSearchModels: '搜索模型',
      modelFollowLabel: '跟随当前会话模型',
      modelFollowDesc: '开：扩展请求走当前会话正在用的模型（会话走免费车道则扩展同样免费）。关：用下方专用模型。',
      modelProviderLabel: 'Provider',
      modelModelLabel: 'Model',
      modelSave: '保存',
      modelSaving: '保存中…',
      modelSaved: '已保存并即刻生效（扩展缓存已清）',
      promptTitle: '知识库说明（随知识库同步）',
      promptDesc: '这些说明会直接展示给 AI。保存在 knowledge.sqlite 的 knowledge_settings 表中，随 dsh-sync 的 knowledge 组同步；不修改插件源码。留空工具描述则使用通用默认。',
      promptEnabled: '在系统提示中附带自定义资料说明',
      promptSearch: '知识条目工具描述',
      promptMemory: '长期记忆工具描述',
      promptArchives: '对话档案工具描述',
      promptCustom: '自定义资料说明（可选）',
      promptSave: '保存说明',
      promptSaved: '说明已保存，将随知识库同步',
      promptSearchNote: '注：第二层「知识条目」工具（knowledge_search / knowledge_list / knowledge_tags / knowledge_write）由本插件自身提供，不依赖任何记忆插件，始终可用。',
      modelCurrent: '当前生效：',
      modelCurrentSession: '跟随会话模型',
      modelSaveFailed: '保存失败',
      modelTimeoutLabel: '扩展超时（秒）',
      modelTimeoutDesc: '1-60 秒，超时即降级词法，不阻塞检索。',
    
      /* ── SK 记忆 UI 文案（273 条，2026-12-11 搬入）── */
memory: '记忆',
memoryTitle: '记忆管理',
taskMemoryDirs: '记忆项目',
memoryDesc: '管理本地记忆项目、标签和记忆条目。临时记忆默认不持久化，点击存储后才会写入本地 SQLite。',
memoryStoreInfo: '本地库：{path} · 检索：{mode}',
memorySearchPlaceholder: '搜索记忆、标签或项目',
memoryAllDirectories: '全部项目',
memoryNoDirectory: '无项目',
memoryEphemeral: '临时',
memoryPersisted: '已存储',
memoryActive: '激活',
memoryInactive: '停用',
memoryActivated: '已激活',
memoryDeactivated: '已停用',
memoryManualOn: '当前会话已启用',
memoryManualOff: '当前会话未启用',
memoryDirectories: '项目',
memoryDirectoryListTitle: '记忆项目',
memoryEphemeralListTitle: '临时记忆（重启后丢失）',
memoryPersistedListTitle: '永久记忆',
memoryTags: '标签',
memoryTagListTitle: '记忆标签',
memoryItems: '记忆',
memoryEmpty: '暂无记忆。完成一轮对话后会自动生成临时记忆，也可以点击蒸馏当前会话最后一轮。',
memoryTemporaryEmpty: '暂无临时记忆。完成一轮对话后会自动生成，也可以点击蒸馏当前会话最后一轮。',
memoryPersistedEmpty: '暂无已存储记忆。',
memoryTagsEmpty: '暂无标签。',
memoryNoMatches: '没有匹配结果。',
memoryProjectHasMemories: '删除会连同项目内全部记忆一起删除，且不可恢复。',
memoryProjectActive: '已激活',
memoryProjectCountHelp: '激活记忆数 / 该项目全部记忆数',
memoryPagination: '第 {page} / {pages} 页，共 {total} 条',
memoryPrevPage: '上一页',
memoryNextPage: '下一页',
memoryActivationTitle: '激活占比',
memoryLoading: '正在加载记忆…',
memoryFailed: '记忆服务失败',
memoryAutoDistill: '自动蒸馏每次对话',
memoryAllSessionsDirectory: '全部会话启用default',
memoryFirstTurnAutoMatch: '对话自动匹配项目',
memoryDistillNow: '蒸馏当前会话最后一轮',
memoryDistillDone: '蒸馏完成',
memoryDistillDuplicate: '已存在相同记忆',
memoryDistillRetrySuccess: '已使用默认模型重试成功',
memoryDistillFailed: '蒸馏失败：{reason}',
memoryDistillSkipped: '蒸馏已跳过：{reason}',
memoryDistillReasonNoUserTranscript: '没有可用的用户对话内容',
memoryDistillReasonTranscriptTooShort: '对话内容太短',
memoryDistillReasonNoRoute: '没有可用的模型路由',
memoryDistillReasonNoUsableOutput: '模型没有生成可用记忆',
memoryProgress: '进行',
memoryLogs: '日志',
memoryNoActivities: '当前没有进行中的任务',
memoryActivityPendingSummary: '当前用户消息摘要暂不可用',
memoryActivityMemorySummary: '记忆内容摘要暂不可用',
memoryNoActivityLogs: '暂无日志',
memoryOverview: '总览',
memoryCleanup: '整理',
memoryCleanupDesc: '找出长期没用、从未召回和重复的记忆。默认只停用，不删除正文；停用的记忆可在永久记忆中重新激活。固定召回不会被批量停用。',
memoryCleanupNever: '从未召回',
memoryCleanupStale: '90 天未召回',
memoryCleanupDuplicates: '重复内容组',
memoryCleanupRun: '扫描整理候选',
memoryCleanupDisable: '停用这一组',
memoryCleanupEmpty: '这一类没有候选',
memoryCleanupDone: '已停用，正文仍保留',
memoryUsageTitle: 'Token 消耗（最近：只保留三个月数据）',
memoryUsageToday: '今天',
memoryUsageWeek: '本周',
memoryUsageMonth: '本月',
memoryUsageRecent: '最近',
memoryUsageModels: '模型占比',
memoryUsageEmpty: '暂无记忆消耗记录',
memoryUsageUnknownModel: '未知模型',
memoryUsageTokensUnit: 'tok',
memoryUsageKinds: '类型占比',
memoryUsageProjects: '项目占比',
memoryUsageKindAuto: '自动蒸馏',
memoryUsageKindManual: '手动蒸馏',
memoryUsageUnknownProject: '未知项目',
memoryUsageOther: '其他',
memoryLogsRetentionHint: '日志（仅保留7天）',
memoryLogsClear: '一键清空',
memoryLogsClearing: '清空中…',
memoryLogsCleared: '已清空 {n} 条日志',
memoryLogsClearConfirmTitle: '清空日志',
memoryLogsClearConfirmDesc: '将永久删除全部日志记录（进行中的任务不受影响）。\n此操作不可撤销。',
memoryUnknownSession: '未知会话',
memoryLoadMore: '加载更多',
memoryActivityErrorReason: '失败原因',
memoryLogCopy: '复制记忆内容',
memoryLogCopied: '已复制记忆内容',
memoryLogCopyEmpty: '这条日志没有可复制的内容。',
memoryActivityTime: '操作时间',
memoryActivityStartedAt: '开始时间',
memoryActivityElapsed: '已耗时',
memoryActivityDurationHours: '{h} 小时 {m} 分',
memoryActivityDurationMinutes: '{m} 分 {s} 秒',
memoryActivityDurationSeconds: '{s} 秒',
memoryActivityKind_distill: '蒸馏',
memoryActivityKind_distill_auto: '自动蒸馏',
memoryActivityKind_distill_manual: '手动蒸馏',
memoryActivityKind_directory_create: '新增项目',
memoryActivityKind_directory_update: '更新项目',
memoryActivityKind_directory_delete: '删除项目',
memoryActivityKind_tag_create: '新增标签',
memoryActivityKind_tag_update: '更新标签',
memoryActivityKind_tag_delete: '删除标签',
memoryActivitySourceTool: '工具操作',
memoryActivitySourceManual: '手动操作',
memoryActivityKind_memory_add: '新增记忆',
memoryActivityKind_memory_update: '更新记忆',
memoryActivityKind_memory_delete: '删除记忆',
memoryActivityStatus_running: '进行中',
memoryActivityStatus_success: '成功',
memoryActivityStatus_duplicate: '重复',
memoryActivityStatus_skipped: '已跳过',
memoryActivityStatus_failed: '失败',
memorySettings: '设置',
memoryDistillSettings: '蒸馏模型设置',
memorySettingsDesc: '配置记忆蒸馏用哪条模型链：按链条顺序逐项尝试，某项失败自动换下一项。',
memoryDistillTimeout: '蒸馏超时（秒）',
memoryDistillTimeoutDesc: '单次蒸馏模型调用的最长等待，30-300 秒；超时即本轮失败，链条里有下一项就换下一项。默认 300。',
memoryDistillChain: '蒸馏模型优先级链条',
memoryDistillChainDesc: '每一项都可选「跟随会话使用模型」或任意固定模型。某项失败（配额、超时等）自动换下一项，全部失败＝本轮不写记忆；空链条＝使用当前会话模型。',
memoryDistillChainAdd: '添加固定渠道',
memoryDistillChainFixed: '固定模型',
memoryDistillChainSession: '跟随会话',
memoryDistillChainProvider: 'Provider',
memoryDistillChainModel: 'Model',
memoryDistillChainReasoning: '思考度',
memoryDistillChainMoveUp: '上移',
memoryDistillChainMoveDown: '下移',
memoryDistillChainDelete: '删除',
memoryDistillChainMaxItems: '最多 3 项（含兜底）',
memoryDistillChainAdded: '✅ 已添加固定渠道，请选择模型后点保存',
memoryDistillChainFollowSession: '跟随会话使用模型',
memoryDistillCooldown: '失败冷却',
memoryDistillCooldownOff: '关闭（每次都试）',
memoryDistillCooldown30: '30 分钟',
memoryDistillCooldown60: '1 小时',
memoryDistillCooldown360: '6 小时',
memoryDistillChainHint: '按顺序逐项尝试：某项失败（配额、超时等）自动换下一项，全部失败＝本轮不写记忆；空链条＝使用当前会话模型。',
memoryRecallSettings: '记忆召回设置',
memoryRecallSettingsDesc: '配置每轮自动召回的总数量和四段配额。段4根据总数量和前3段动态计算。',
memoryWsBindingTitle: '选择项目注入工作区',
memoryWsBindingDesc: '给项目选择工作区后，该项目只在这些工作区生效；在其他工作区会被过滤。没选工作区的项目不受限制，仍按原规则召回。选择后立即生效，无需总开关。',
memoryWsBindingToggle: '项目按所选工作区生效',
memoryWsBindingProjects: '项目绑定（点亮=在该工作区注入）',
memoryWsBindingNoWorkspaces: '没有可用工作区，无法配置绑定。',
memoryWsBindingNoProjects: '暂无记忆项目，先在「记忆」页新建项目。',
memoryWsBindingAllSessionsOff: '有工作区归属的项目会在其他工作区被过滤；没有归属的项目仍按原规则运行。',
memoryWsBindingLoadFailed: '工作区绑定加载失败',
memoryWsBindingFailed: '工作区绑定保存失败',
memoryStorageTitle: '记忆保存目录设置',
memoryStorageDesc: '记忆与任务档案共用的本地 SQLite 库位置。切换后需重启 DSH 才生效。\n不会自动搬移已有数据，新目录从空库开始（原目录数据仍保留，切回即可恢复）。',
memoryStorageMode: '保存位置',
memoryStorageModeDefault: '默认',
memoryStorageModeCustom: '自定义',
memoryStorageDefaultHint: '使用 profile 下的 .dsh-session-kit 目录',
memoryStorageCustomPath: '自定义目录',
memoryStorageCustomPlaceholder: '绝对路径，例如 D:\\dsh-memory',
memoryStoragePick: '选择目录',
memoryStoragePicking: '选择中…',
memoryStorageCurrent: '当前生效',
memoryStorageRestart: '已保存，重启 DSH 后生效。',
memoryStorageNoRestart: '已保存，与当前生效目录一致。',
memoryStoragePathNotAbsolute: '请填写绝对路径（例如 D:\\dsh-memory）。',
memoryStoragePathIsDefault: '该路径就是默认目录，请直接使用「默认」模式。',
memoryStoragePathNotADirectory: '该路径已存在但不是文件夹（可能是个文件），请选择一个文件夹路径。',
memoryStoragePathUnusable: '该目录不可用：无法创建或没有写入权限，请换一个目录。',
memoryStorageInvalid: '目录设置无效，请检查后重试。',
memoryStorageFailed: '保存记忆数据目录失败',
memoryStorageNoPicker: '当前环境不支持目录选择器，请手动填写路径。',
memoryRecallDedupNote: '段间记忆去重：段1 选走后不再进入段3；段3 选走后不再进入段4。',
memoryRecallOrderNote: '按 段1 → 段2 → 段3 → 段4 顺序选拔记忆。',
memoryRecallPinnedNote: '固定召回的记忆（固定注入）不受这里的总数量限制。',
memoryRecallMode: '召回模式',
memoryRecallModeDefault: '默认 - 最多20条',
memoryRecallModeExcludeTemporary: '临时记忆不参与召回 - 最多15条',
memoryRecallModeCustom: '自定义配置 - 最多8~20条',
memoryRecallMax: '最多召回数量',
memoryRecallSegment1: '段1 底色',
memoryRecallSegment2: '段2 临时',
memoryRecallSegment3: '段3 混合',
memoryRecallSegment4: '段4 兜底（动态）',
memoryRecallSegmentDynamic: '总数 - 段1 - 段2 - 段3',
memoryRecallSegment2Forced: '最多15条时，段2自动为0',
memoryRecallSegment3Forced: '最多10条时，段3自动为0',
memoryRecallSegment1Hint: '底色池记忆，标签：用户偏好、用户画像、项目画像、项目架构、项目约束、模块路径',
memoryRecallSegment2Hint: '普通池的临时记忆',
memoryRecallSegment3Hint: '底色池剩余 + 普通池',
memoryRecallSegment4Hint: '普通池剩余的永久记忆',
memoryRecallInvalid: '召回配置无效：段4必须至少为3，且四段配额之和必须等于总数。',
memoryRecallRange6To20: '范围：8~20条',
memoryDistillModel: '蒸馏模型',
memoryReasoningEffort: '思考度',
memoryProviderDefault: '提供商默认',
memoryModelLoading: '正在加载模型列表…',
memorySearchModels: '搜索模型',
memoryNoModels: '没有可用模型',
memoryFollowSessionModel: '恢复跟随当前会话',
memoryFollowingSessionModel: '当前跟随会话输入框',
memoryNewMemory: '新建记忆',
memoryNewDirectory: '新建项目',
memoryDirectoryName: '项目名称',
memoryRemark: '项目用途描述（给 AI 看）',
memoryRemarkPlaceholder: '选填，最多 500 字。告诉 AI 这个项目装什么、哪些内容该写进来；留空则按项目名默认理解。',
memoryRemarkEmpty: '暂无备注',
memoryCreate: '创建',
memorySave: '保存',
memorySaveDistill: '保存蒸馏设置',
memorySaveRecall: '保存召回设置',
memorySaveStorage: '保存目录设置',
memorySaved: '已保存',
memorySaving: '保存中…',
memoryStored: '已存储',
memoryStore: '存储',
memoryEdit: '编辑',
memoryDelete: '删除',
memoryInject: '注入当前会话',
memoryInjectConfirm: '确定将这条记忆注入当前会话吗？\n手动注入的记忆不会显示在记忆小面板中，\n只是作为普通的上下文，不参与自动召回流程。',
memoryInjected: '已注入当前会话',
memoryAlreadyInjected: '该记忆已在当前会话上下文中',
memoryInjectNoSession: '请先打开一个会话',
memoryInjectFailed: '注入记忆失败',
memoryDeleted: '已删除',
memoryCopied: '已复制项目 ID',
memoryCopyProjectId: '复制项目 ID',
memoryEditProject: '编辑项目',
memoryProjectProtected: '默认项目不能删除',
memoryDirectoryId: '项目 ID',
memoryCancel: '取消',
memoryClose: '关闭',
memoryText: '记忆内容',
memoryInvalidText: '记忆内容太短，至少需要 6 个字符。',
memoryInvalidJson: '编辑记忆必须是有效的结构化 JSON 对象。',
memoryBeautifyFormat: '美化格式',
memoryBeautifyDone: '已转为结构化 JSON 格式',
memoryBeautifyAlready: '已是规范的结构化 JSON 格式',
memoryBeautifySkipped: '当前内容不需要转换为 JSON 格式。',
memoryBeautifyFailed: '无法安全修复 JSON：请手动补齐缺失的引号、逗号或闭合括号后再试。',
memorySelectDirectory: '选择项目',
memorySearchDirectories: '搜索项目',
memorySelectTags: '标签（可多选）',
memoryPinned: '固定注入',
memoryPinnedOn: '已固定',
memoryPinnedOff: '未固定',
memoryPinnedHelp: '打开后，只要该记忆所属项目在本会话启用，就保证被注入：与其他记忆一同参与相关性排序，排序未入选时在四段筛选之后额外补入，因此注入总量可能超过召回条数设置。',
memorySearchTags: '搜索标签',
memoryOnlySelectedTags: '只显示已选',
memoryMoreTagsHint: '还有 {rest} 个标签没显示，可搜索或勾选「只显示已选」',
memoryNewTag: '新建标签',
memoryTagName: '标签名称',
memorySource: '来源：{title} ({id})',
memoryCreatedAt: '创建：{time}',
memoryUpdatedAt: '更新：{time}',
memoryCreationMethod: '方式：{method}',
memoryCreationMethodUnknown: '-',
memoryCreationMethodManual: '手动创建',
memoryCreationMethodAutoDistill: '自动蒸馏',
memoryCreationMethodManualDistill: '手动蒸馏',
memoryCreationMethodMemoryAdd: 'memory_add',
memoryCreationMethodImport: '导入',
memoryLastRecalledAt: '最新召回：{time}',
memoryDistillUsage: '用量：{total} tok',
memoryDistillUsageEstimated: '用量：约 {total} tok',
memoryDistillUsageUnknown: '用量：-',
memoryConfirmDelete: '确定删除这条记忆吗？',
memoryConfirmDeleteTag: '确定删除标签「{name}」吗？',
memoryConfirmDeleteDirectory: '确定删除项目「{name}」及其下所有记忆吗？\n\n项目和记忆会一起永久删除，无法恢复。若只想保留记忆，请先移动到其他项目。',
memoryNoDirectories: '暂无项目，请先新建项目后再持久化记忆。',
memoryStoreRequiresActive: '存储前请先把该临时记忆设为激活。',

      memCardSk: '记忆管理（完整版）',

      foldExpand: '展开',
      foldCollapse: '收起',

      memCardVecDesc: '向量语义检索运行时与模型状态；缺失时自动降级纯词法，不影响使用。',
      memCardModelDesc: '查询扩展用的模型链：按顺序尝试，失败自动换下一个。',
      memCardPromptDesc: '三层工具的描述文案，决定模型什么时候想起该用哪一层。',
      memCardHealthDesc: '一次体检三层：记忆 / 条目 / 档案，全程只读。',
      memCardSkDesc: '完整版记忆管理（项目、标签、条目、注入源、蒸馏、梦境审批）。',}
    const en = {
      label: 'Knowledge base',
      memSourcesTitle: 'Injection sources (per turn)',
      memSourcesHint: 'Turning off auto-recall means no memory is injected each turn — only manual memory_search. Takes effect immediately.',
      memSrcRecall: 'Auto recall',
      memSrcGuide: 'Usage guide',
      memSrcFirstTurn: 'Auto-match project',
      memSrcRequest: '"Remember" hint',
      memRecallTitle: 'Recall settings (per turn)',
      memRecallHint: 'Default = 20 items, 5/5/5/5 across four segments; Exclude-temporary skips ephemeral memories. Custom is validated server-side: total 8-20, segment1 3-5, segment2/3 0-5, segment4 auto-filled (>=3).',
      memRecallDefault: 'Default',
      memRecallExcludeTemp: 'Exclude temporary',
      memRecallCustom: 'Custom',
      memRecallMax: 'Total',
      memRecallSeg1: 'Seg1 base',
      memRecallSeg2: 'Seg2 temp',
      memRecallSeg3: 'Seg3 mixed',
      memRecallSeg4: 'Seg4 fallback (auto)',
      memRecallApply: 'Apply',
      memDirNamePlaceholder: 'New project name',
      memDirCreate: 'Create project',
      memTagsTitle: 'Tags',
      memTagNamePlaceholder: 'New tag name',
      memTagCreate: 'Create tag',
      memAdvTitle: 'Advanced',
      memAdvBehavior: 'Behavior switches',
      memAdvAutoDistill: 'Auto-distill (extract memory at turn end)',
      memAdvAllSessions: 'All sessions enable the default project',
      memAdvFirstTurn: 'Auto-match project on first turn',
      memAdvWsBind: 'Workspace binding',
      memAdvWsBindHint: 'When on: only projects bound to the current workspace are enabled; the all-sessions-default privilege is disabled. Binding syncs with dsh-sync.',
      memAdvWsBindEnable: 'Enable workspace binding (exclusive mode)',
      memAdvDistillModel: 'Distill model override',
      memAdvDistillModelHint: 'Empty = follow the session model. Both provider and model are required. Clear removes the override.',
      memAdvCurrent: 'Current',
      memAdvNotSet: 'not set (follows session model)',
      memAdvClear: 'Clear override',
      memDiagTitle: 'Runtime diagnostics (read-only)',
      memDiagHint: 'Low-frequency diagnostics; requests are only sent when you click.',
      memDiagUsage: 'Token usage',
      memDiagCleanup: 'Cleanup candidates',
      memDiagActivity: 'Recent activity',
      memDiagRaw: 'Raw response',
      memDirRemarkPlaceholder: 'Project purpose (used as the project description during retrieval)',
      memAdvDistillPick: 'Pick model',
      memAdvDistillPickProviderFirst: 'Pick a provider first',
      memPagerPrev: 'Prev',
      memPagerNext: 'Next',
      memPagerInfo: 'Page {page} / {total}',
      memPagerSize: 'Per page',
      memPagerJump: 'Go to',
      memDiagToday: 'Today',
      memDiagWeek: 'This week',
      memDiagMonth: 'This month',
      memDiagRecent: 'Last 90d',
      memDiagActive: 'Active',
      memDiagNeverRecalled: 'never recalled',
      memDiagEmpty: 'No activity records.',
      memWsKeyPlaceholder: 'Workspace path (e.g. …/.dsh/work/作文)',
      memWsPickDir: 'Pick project',
      memWsAdd: 'Add binding',
      memWsEmpty: 'No bindings yet. Bind before enabling exclusive mode.',
      memWsNeedBoth: 'Both workspace path and project are required.',
      memWsDuplicate: 'This binding already exists.',
      memSessionBindTitle: 'Session → project binding',
      memSessionBindHint: 'Pin a session to a memory project, overriding first-turn auto-match.',
      memSessionBindPlaceholder: 'Session id (session-…)',
      memBind: 'Bind',
      memUnbind: 'Unbind',
      memBindNeedBoth: 'Session id and project are both required.',
      memMergeTitle: '{n} selected',
      memMergeToFirst: 'Merge into the first one (others stopped)',
      memMergeClear: 'Clear selection',
      memCardMemory: 'Layer 1 · Long-term memory',
      memCardVec: 'Vector search',
      memCardModel: 'Model settings',
      memCardPrompt: 'Prompts',
      memCardHealth: 'Three-layer health check',
      memListTitle: 'Memory list',
      memListSummary: '{n} items',
      memTitle: 'Layer 1 · Long-term memory',
      memDesc: 'Manage the memory store (memory.sqlite) directly: filter by project, search, create, edit, pin, stop, delete. Changes take effect immediately.',
      memAllDirs: 'All projects',
      memSearchPlaceholder: 'Search text or tags…',
      memShowInactive: 'Include stopped',
      memRefresh: 'Refresh',
      memNew: 'New memory',
      memNewPlaceholder: 'Write a conclusion worth remembering (≥6 chars). Structured content can use {位置,对象,内容,踩坑}.',
      memDirAuto: 'Project (defaults to current filter)',
      memTagsPlaceholder: 'Tags, comma separated',
      memCreate: 'Save',
      memEmpty: 'No matching memories.',
      memDir: 'Project',
      memStatus: 'Status',
      memActive: 'active',
      memInactive: 'stopped',
      memPinned: 'pinned',
      memEdit: 'Edit',
      memSave: 'Save',
      memCancel: 'Cancel',
      memPin: 'Pin',
      memUnpin: 'Unpin',
      memStop: 'Stop',
      memResume: 'Enable',
      memDelete: 'Delete',
      memTooShort: 'Text must be at least 6 characters.',
      disabledTitle: 'The knowledge plugin is currently disabled (host gateway rejected the call, HTTP 401).',
      disabledHint: 'Enable it under Plugin Manager → dsh-knowledge-sqlite, then refresh this page. If it keeps happening, check whether profiles/web/cordis.patch.yml still contains disabled: true.',
      loadFailed: 'Load failed: {err}',
      loading: 'Loading…',
      retry: 'Retry',
      copied: 'Copied',
      copyPath: 'Copy path',
      alertTitle: '⚠ Vector semantic search call failed',
      alertDesc: 'Automatically fell back to lexical-only search — results still work, but semantic ranking is missing. Reason:',
      lastFail: 'Last failure: {at} (attempt {count} in this run)',
      fixing: 'Repairing… (see log below)',
      fixBtn: 'One-click repair (wipe model, force reinstall)',
      selftesting: 'Self-testing…',
      selftestRerun: 'Re-run self-test',
      refreshStatus: 'Refresh status',
      fixNote: 'Repair re-downloads the ~24MB model (hf-mirror). On a flaky network set HF_ENDPOINT. Takes effect immediately after reinstall — no restart needed.',
      statusErr: 'Vector semantic search: call errors (see the alert above)',
      statusReady: 'Vector semantic search: ready',
      statusNeedBoth: 'Vector semantic search: runtime and model both missing — fell back to lexical-only search; features unaffected',
      statusNeedModel: 'Vector semantic search: model missing — fell back to lexical-only search; features unaffected',
      statusNeedRuntime: 'Vector semantic search: inference runtime missing — fell back to lexical-only search; features unaffected',
      prevFail: 'Last one-click install did not succeed (non-zero exit). Either follow the manual placement checklist below, or set NPM_REGISTRY / HF_ENDPOINT and retry; log below.',
      modelDirLabel: 'Model directory (effective path):',
      dirFromEnv: 'Directory comes from the DSH_HOME environment variable — changing it relocates the model.',
      dirDefault: 'DSH_HOME is not set; resolved from the default %LOCALAPPDATA%\\DeepSeekHarness\\.dsh. Set DSH_HOME to relocate.',
      manualTitle: 'Manual placement checklist (either run one-click install, or place the files yourself as below — effective immediately, no restart):',
      modelCheck: ' model weights model_quantized.onnx (≥20MB) → into the directory root:',
      hfLink: 'Direct download from hf-mirror',
      hfNote: '(source Xenova/bge-small-zh-v1.5 q8, same embedding as the index — do not swap the model)',
      runtimeCheck: ' inference runtime @huggingface/transformers → node_modules under that directory:',
      scriptMissing: 'The one-click install script is not in the plugin directory. npm packages should ship install-vec-runtime.*; you can also fetch it from the git repo into the plugin directory, then use one-click install.',
      installRunning: 'Installing… (see log below)',
      installBtn: 'One-click install vector runtime (~24MB model download)',
      selftestBtn: 'Run self-test (512 dims / L2≈1.0)',
      waitingLog: '(waiting for output…)',
      healthTitle: 'Three-layer knowledge checkup',
      healthTitleNoMem: 'Two-layer knowledge checkup',
      healthDesc: 'One checkup, three layers: Layer 1 long-term memory (memory.sqlite, project/debug/decision memories via memory_*), Layer 2 knowledge items (items, distilled conclusions + vector index), Layer 3 conversation archive (arch_*, raw dialog slices). Read-only — never modifies data.',
      healthDescNoMem: 'One checkup, two layers: Layer 2 knowledge items (items, distilled conclusions + vector index) and Layer 3 conversation archive (arch_*, raw dialog slices). Read-only — never modifies data.',
      healthRun: 'Run checkup',
      healthRebuildFts: 'Rebuild lexical indexes',
      healthRebuilt: 'Rebuilt lexical index entries',
      healthRunning: 'Checking…',
      healthFailed: 'Checkup request failed',
      healthMemSection: 'Layer 1 · Long-term memory (memory.sqlite)',
      healthKbSection: 'Layer 2 · Knowledge items (items)',
      healthArchSection: 'Layer 3 · Conversation archive (arch_*)',
      healthTable: 'Table',
      healthFts: 'FTS index',
      healthFtsSynced: 'in sync',
      healthFtsOutOfSync: 'row count differs from the main table — restarting DSH triggers an automatic rebuild',
      healthFtsDisabled: 'disabled',
      healthOrphans: 'Orphan references',
      healthDir: 'Project',
      healthEphemeral: 'Ephemeral memories (in-memory pool)',
      healthSettings: 'Active settings',
      healthItems: 'Entries',
      healthKbFts: 'FTS rows',
      healthVec: 'Vector semantic layer',
      healthVecMissing: 'entries lack vector index (lexical still works) — once the vector runtime is ready, backfill with knowledge_vec',
      healthVecUnavailable: 'vector layer unavailable (model/runtime missing), fell back to lexical-only search',
      healthExpansionCache: 'Query expansion cache',
      healthArchEmpty: 'Archive layer is empty or not created (data appears after first archives_search use)',
      healthUnavailable: 'Service not loaded (plugin changes need a DSH restart)',
      healthSkOff: 'Layer 1 (long-term memory, memory_* tools) is not ready — its checkup section is hidden and requests are not sent.',
      modelTitle: 'Model settings',
      modelDesc: 'Before querying the store, knowledge_search calls a small model once to rewrite the query into paraphrases for better recall (L1 query expansion); on failure it silently falls back to lexical-only search — results stay usable. The embedding model is not switchable (tied to the index).',
      modelChainHint: 'Tried in order: on failure (quota, timeout, ...) the next item is tried; if all fail it degrades to lexical search. An empty chain = use the current session model.',
      chainFollowSession: 'Follow the session model',
      chainAdd: 'Add fixed lane',
      chainAddSession: 'Add follow-session',
      chainReasoning: 'Reasoning',
      chainProviderDefault: 'Provider default',
      chainSession: 'Follow session',
      chainFixed: 'Fixed model',
      chainModel: 'Model',
      chainMoveUp: 'Move up',
      chainMoveDown: 'Move down',
      chainDelete: 'Delete',
      chainModelsLoading: 'Loading model directory…',
      chainNoModels: 'Directory unavailable; you can type provider/model manually',
      chainSearchModels: 'Search models',
      modelFollowLabel: 'Follow the current session model',
      modelFollowDesc: 'On: expansion requests use the model the current session is using (a free-lane session keeps expansion free). Off: use the dedicated model below.',
      modelProviderLabel: 'Provider',
      modelModelLabel: 'Model',
      modelSave: 'Save',
      modelSaving: 'Saving…',
      modelSaved: 'Saved and effective immediately (expansion cache cleared)',
      promptTitle: 'Knowledge guidance (synced with database)',
      promptDesc: 'Shown to AI. Stored in knowledge_settings inside knowledge.sqlite and synced by dsh-sync; never changes plugin source. Empty tool descriptions use generic defaults.',
      promptEnabled: 'Append custom collection guidance to the system prompt',
      promptSearch: 'Knowledge entry tool description',
      promptMemory: 'Long-term memory tool description',
      promptArchives: 'Conversation archive tool description',
      promptCustom: 'Custom collection guidance (optional)',
      promptSave: 'Save guidance',
      promptSaved: 'Guidance saved and ready to sync',
      promptSearchNote: 'Note: the Layer 2 "knowledge items" tools (knowledge_search / knowledge_list / knowledge_tags / knowledge_write) are provided by this plugin itself and are always available.',
      modelCurrent: 'Effective now: ',
      modelCurrentSession: 'follow session model',
      modelSaveFailed: 'Save failed',
      modelTimeoutLabel: 'Expansion timeout (seconds)',
      modelTimeoutDesc: '1-60 seconds; on timeout it degrades to lexical and never blocks retrieval.',
    
      /* ── SK 记忆 UI 文案（273 条，2026-12-11 搬入）── */
memory: 'Memory',
memoryTitle: 'Memory manager',
taskMemoryDirs: 'Memory projects',
memoryDesc: 'Manage local memory projects, tags, and memory items. Temporary memories are not persisted until you click Store.',
memoryStoreInfo: 'Local DB: {path} · Retrieval: {mode}',
memorySearchPlaceholder: 'Search memories, tags, or project names',
memoryAllDirectories: 'All project names',
memoryNoDirectory: 'No project name',
memoryEphemeral: 'Temporary',
memoryPersisted: 'Stored',
memoryActive: 'Active',
memoryInactive: 'Inactive',
memoryActivated: 'Activated',
memoryDeactivated: 'Deactivated',
memoryManualOn: 'Enabled for this session',
memoryManualOff: 'Disabled for this session',
memoryDirectories: 'Project names',
memoryDirectoryListTitle: 'Memory projects',
memoryEphemeralListTitle: 'Temporary memories (lost after restart)',
memoryPersistedListTitle: 'Permanent memories',
memoryTags: 'Tags',
memoryTagListTitle: 'Memory tags',
memoryItems: 'Memories',
memoryEmpty: 'No memories yet. Finish a turn to auto-distill one, or click Distill latest turn of current session.',
memoryTemporaryEmpty: 'No temporary memories yet. Finish a turn to auto-distill one, or click Distill latest turn of current session.',
memoryPersistedEmpty: 'No stored memories yet.',
memoryTagsEmpty: 'No tags yet.',
memoryNoMatches: 'No matches.',
memoryProjectHasMemories: 'Deleting this project also deletes every memory inside it. This cannot be undone.',
memoryProjectActive: 'Activated',
memoryProjectCountHelp: 'Active memories / all memories in this project',
memoryPagination: 'Page {page} / {pages}, {total} items',
memoryPrevPage: 'Previous page',
memoryNextPage: 'Next page',
memoryActivationTitle: 'Activation',
memoryLoading: 'Loading memories…',
memoryFailed: 'Memory service failed',
memoryAutoDistill: 'Auto-distill every turn',
memoryAllSessionsDirectory: 'Enable default for all chats',
memoryFirstTurnAutoMatch: 'Auto-match projects on each turn',
memoryDistillNow: 'Distill latest turn of current session',
memoryDistillDone: 'Distillation complete',
memoryDistillDuplicate: 'Duplicate memory already exists',
memoryDistillRetrySuccess: 'Retried successfully with the default model',
memoryDistillFailed: 'Distillation failed: {reason}',
memoryDistillSkipped: 'Distillation skipped: {reason}',
memoryDistillReasonNoUserTranscript: 'No usable user transcript',
memoryDistillReasonTranscriptTooShort: 'Transcript is too short',
memoryDistillReasonNoRoute: 'No usable model route',
memoryDistillReasonNoUsableOutput: 'The model produced no usable memory',
memoryProgress: 'In progress',
memoryLogs: 'Logs',
memoryNoActivities: 'No active tasks',
memoryActivityPendingSummary: 'Current user message summary unavailable',
memoryActivityMemorySummary: 'Memory content summary unavailable',
memoryNoActivityLogs: 'No activity logs',
memoryOverview: 'Overview',
memoryCleanup: 'Cleanup',
memoryCleanupDesc: 'Find unused, never-recalled and duplicate memories. Cleanup disables memories instead of deleting them; reactivate them anytime. Pinned memories are excluded.',
memoryCleanupNever: 'Never recalled',
memoryCleanupStale: 'Not recalled for 90 days',
memoryCleanupDuplicates: 'Duplicate groups',
memoryCleanupRun: 'Scan cleanup candidates',
memoryCleanupDisable: 'Disable this group',
memoryCleanupEmpty: 'No candidates in this group',
memoryCleanupDone: 'Disabled; content preserved',
memoryUsageTitle: 'Token usage (recent: only the last three months)',
memoryUsageToday: 'Today',
memoryUsageWeek: 'This week',
memoryUsageMonth: 'This month',
memoryUsageRecent: 'Recent',
memoryUsageModels: 'Model share',
memoryUsageEmpty: 'No memory usage recorded yet',
memoryUsageUnknownModel: 'Unknown model',
memoryUsageTokensUnit: 'tok',
memoryUsageKinds: 'Type share',
memoryUsageProjects: 'Project share',
memoryUsageKindAuto: 'Auto distill',
memoryUsageKindManual: 'Manual distill',
memoryUsageUnknownProject: 'Unknown project',
memoryUsageOther: 'Other',
memoryLogsRetentionHint: 'Logs (kept 7 days)',
memoryLogsClear: 'Clear all',
memoryLogsClearing: 'Clearing…',
memoryLogsCleared: 'Cleared {n} log entries',
memoryLogsClearConfirmTitle: 'Clear logs',
memoryLogsClearConfirmDesc: 'All log entries will be permanently deleted (running tasks are unaffected).\nThis cannot be undone.',
memoryUnknownSession: 'Unknown session',
memoryLoadMore: 'Load more',
memoryActivityErrorReason: 'Failure reason',
memoryLogCopy: 'Copy memory content',
memoryLogCopied: 'Memory content copied',
memoryLogCopyEmpty: 'This log entry has no copyable content.',
memoryActivityTime: 'Operation time',
memoryActivityStartedAt: 'Started at',
memoryActivityElapsed: 'Elapsed',
memoryActivityDurationHours: '{h}h {m}m',
memoryActivityDurationMinutes: '{m}m {s}s',
memoryActivityDurationSeconds: '{s}s',
memoryActivityKind_distill: 'Distillation',
memoryActivityKind_distill_auto: 'Auto distillation',
memoryActivityKind_distill_manual: 'Manual distillation',
memoryActivityKind_directory_create: 'Add project',
memoryActivityKind_directory_update: 'Update project',
memoryActivityKind_directory_delete: 'Delete project',
memoryActivityKind_tag_create: 'Add tag',
memoryActivityKind_tag_update: 'Update tag',
memoryActivityKind_tag_delete: 'Delete tag',
memoryActivitySourceTool: 'Tool',
memoryActivitySourceManual: 'Manual',
memoryActivityKind_memory_add: 'Add memory',
memoryActivityKind_memory_update: 'Update memory',
memoryActivityKind_memory_delete: 'Delete memory',
memoryActivityStatus_running: 'In progress',
memoryActivityStatus_success: 'Success',
memoryActivityStatus_duplicate: 'Duplicate',
memoryActivityStatus_skipped: 'Skipped',
memoryActivityStatus_failed: 'Failed',
memorySettings: 'Settings',
memoryDistillSettings: 'Model distillation',
memorySettingsDesc: 'Choose the model chain for memory distillation: items are tried in order, falling through to the next on failure.',
memoryDistillTimeout: 'Distill timeout (seconds)',
memoryDistillTimeoutDesc: 'Max wait for one distillation model call, 30-300 seconds; on timeout the attempt fails and the chain falls through to the next item. Default 300.',
memoryDistillChain: 'Distillation model priority chain',
memoryDistillChainDesc: 'Each item can be "Follow the session model" or any fixed model (grouped by provider). If an item fails (quota, timeout, ...) the next is tried; if all fail, nothing is written for that turn. An empty chain = use the current session model.',
memoryDistillChainAdd: 'Add fixed channel',
memoryDistillChainFixed: 'Fixed model',
memoryDistillChainSession: 'Follow session',
memoryDistillChainProvider: 'Provider',
memoryDistillChainModel: 'Model',
memoryDistillChainReasoning: 'Reasoning effort',
memoryDistillChainMoveUp: 'Move up',
memoryDistillChainMoveDown: 'Move down',
memoryDistillChainDelete: 'Delete',
memoryDistillChainMaxItems: 'Max 3 items (including fallback)',
memoryDistillChainAdded: '✅ Fixed channel added — pick a model, then save.',
memoryDistillChainFollowSession: 'Follow the session model',
memoryDistillCooldown: 'Failure cooldown',
memoryDistillCooldownOff: 'Off (always try)',
memoryDistillCooldown30: '30 minutes',
memoryDistillCooldown60: '1 hour',
memoryDistillCooldown360: '6 hours',
memoryDistillChainHint: 'Tried in order: on failure (quota, timeout, ...) the next item is tried; if all fail, nothing is written for that turn. An empty chain = use the current session model.',
memoryRecallSettings: 'Memory recall settings',
memoryRecallSettingsDesc: 'Configure the per-turn recall total and four segment quotas. Segment 4 is calculated from the total and segments 1-3.',
memoryWsBindingTitle: 'Choose projects for workspaces',
memoryWsBindingDesc: 'A project with selected workspaces is recalled only in those workspaces and filtered elsewhere. Projects without workspace selections remain unrestricted. Selections apply immediately; no master switch is needed.',
memoryWsBindingToggle: 'Projects follow their selected workspaces',
memoryWsBindingProjects: 'Project bindings (lit = injected in that workspace)',
memoryWsBindingNoWorkspaces: 'No workspaces available; nothing to bind.',
memoryWsBindingNoProjects: 'No memory projects yet; create one on the Memories page first.',
memoryWsBindingAllSessionsOff: 'Projects assigned to other workspaces are filtered here; unassigned projects keep their original behavior.',
memoryWsBindingLoadFailed: 'Failed to load workspace bindings',
memoryWsBindingFailed: 'Failed to save workspace bindings',
memoryStorageTitle: 'Memory save directory',
memoryStorageDesc: 'Location of the local SQLite database shared by memories and task archives. Changing it takes effect after restarting DSH.\nExisting data is not moved, the new directory starts empty (the old directory is kept, switch back to restore it).',
memoryStorageMode: 'Location',
memoryStorageModeDefault: 'Default',
memoryStorageModeCustom: 'Custom',
memoryStorageDefaultHint: 'Use the .dsh-session-kit directory under the profile',
memoryStorageCustomPath: 'Custom directory',
memoryStorageCustomPlaceholder: 'Absolute path, e.g. D:\\dsh-memory',
memoryStoragePick: 'Choose directory',
memoryStoragePicking: 'Choosing…',
memoryStorageCurrent: 'Currently active',
memoryStorageRestart: 'Saved. Takes effect after restarting DSH.',
memoryStorageNoRestart: 'Saved. Same as the currently active directory.',
memoryStoragePathNotAbsolute: 'Enter an absolute path (e.g. D:\\dsh-memory).',
memoryStoragePathIsDefault: 'That path is the default directory; use "Default" mode instead.',
memoryStoragePathNotADirectory: 'That path exists but is not a folder (it may be a file); choose a folder path.',
memoryStoragePathUnusable: 'That directory is unusable: it cannot be created or is not writable. Pick another one.',
memoryStorageInvalid: 'Invalid directory setting. Check it and try again.',
memoryStorageFailed: 'Failed to save the memory data directory',
memoryStorageNoPicker: 'No directory picker is available here; enter the path manually.',
memoryRecallDedupNote: 'Cross-segment dedup: a memory picked by segment 1 never enters segment 3, and one picked by segment 3 never enters segment 4.',
memoryRecallOrderNote: 'Memories are selected in the order segment 1 → segment 2 → segment 3 → segment 4.',
memoryRecallPinnedNote: 'Pinned memories (always injected) are not limited by the total count here.',
memoryRecallMode: 'Recall mode',
memoryRecallModeDefault: 'Default - up to 20',
memoryRecallModeExcludeTemporary: 'Exclude temporary memories - up to 15',
memoryRecallModeCustom: 'Custom - 8 to 20',
memoryRecallMax: 'Maximum recalled memories',
memoryRecallSegment1: 'Segment 1 Base',
memoryRecallSegment2: 'Segment 2 Temporary',
memoryRecallSegment3: 'Segment 3 Mixed',
memoryRecallSegment4: 'Segment 4 Fallback (dynamic)',
memoryRecallSegmentDynamic: 'Total - segment 1 - segment 2 - segment 3',
memoryRecallSegment2Forced: 'Segment 2 is automatically 0 at totals up to 15',
memoryRecallSegment3Forced: 'Segment 3 is automatically 0 at totals up to 10',
memoryRecallSegment1Hint: 'Base pool memories, tags: user preferences, user profile, project profile, project architecture, project constraints, module paths',
memoryRecallSegment2Hint: 'Temporary memories from the regular pool',
memoryRecallSegment3Hint: 'Base pool remainder + regular pool',
memoryRecallSegment4Hint: 'Remaining permanent memories from the regular pool',
memoryRecallInvalid: 'Invalid recall settings: segment 4 must be at least 3 and quotas must add up to the total.',
memoryRecallRange6To20: 'Range: 8-20',
memoryDistillModel: 'Distillation model',
memoryReasoningEffort: 'Reasoning effort',
memoryProviderDefault: 'Provider default',
memoryModelLoading: 'Loading models…',
memorySearchModels: 'Search models',
memoryNoModels: 'No models available',
memoryFollowSessionModel: 'Follow current session',
memoryFollowingSessionModel: 'Following the session input model',
memoryNewMemory: 'New memory',
memoryNewDirectory: 'New project name',
memoryDirectoryName: 'Project name',
memoryRemark: 'Project purpose (shown to AI)',
memoryRemarkPlaceholder: 'Optional, up to 500 chars. Tell AI what belongs in this project; empty means infer from the project name.',
memoryRemarkEmpty: 'No remark',
memoryCreate: 'Create',
memorySave: 'Save',
memorySaveDistill: 'Save distillation',
memorySaveRecall: 'Save recall',
memorySaveStorage: 'Save storage folder',
memorySaved: 'Saved',
memorySaving: 'Saving…',
memoryStored: 'Stored',
memoryStore: 'Store',
memoryEdit: 'Edit',
memoryDelete: 'Delete',
memoryInject: 'Inject into current session',
memoryInjectConfirm: 'Inject this memory into the current session?\nA manually injected memory will not appear in the memory panel;\nit is ordinary context and does not participate in automatic recall.',
memoryInjected: 'Injected into current session',
memoryAlreadyInjected: 'This memory is already in the current session context',
memoryInjectNoSession: 'Open a session first',
memoryInjectFailed: 'Failed to inject memory',
memoryDeleted: 'Deleted',
memoryCopied: 'Project ID copied',
memoryCopyProjectId: 'Copy project ID',
memoryEditProject: 'Edit project',
memoryProjectProtected: 'System fallback projects cannot be deleted',
memoryDirectoryId: 'Project ID',
memoryCancel: 'Cancel',
memoryClose: 'Close',
memoryText: 'Memory text',
memoryInvalidText: 'Memory text is too short (at least 6 characters).',
memoryInvalidJson: 'Edited memories must be a valid structured JSON object.',
memoryBeautifyFormat: 'Beautify format',
memoryBeautifyDone: 'Converted to structured JSON',
memoryBeautifyAlready: 'Already normalized structured JSON',
memoryBeautifySkipped: 'This content does not need JSON conversion.',
memoryBeautifyFailed: 'Cannot safely repair the JSON. Add the missing quotes, commas or closing brackets and try again.',
memorySelectDirectory: 'Select project name',
memorySearchDirectories: 'Search projects',
memorySelectTags: 'Tags (multi-select)',
memoryPinned: 'Always inject',
memoryPinnedOn: 'Pinned',
memoryPinnedOff: 'Not pinned',
memoryPinnedHelp: 'When on, this memory is always injected while its project is enabled in this session: it competes for relevance like any other memory, and if it is not selected it is added after the four segments are chosen, so the injected total may exceed the recall count setting.',
memorySearchTags: 'Search tags',
memoryOnlySelectedTags: 'Only selected',
memoryMoreTagsHint: '{rest} more tags — search or check "Only selected"',
memoryNewTag: 'New tag',
memoryTagName: 'Tag name',
memorySource: 'Source: {title} ({id})',
memoryCreatedAt: 'Created: {time}',
memoryUpdatedAt: 'Updated: {time}',
memoryCreationMethod: 'Method: {method}',
memoryCreationMethodUnknown: '-',
memoryCreationMethodManual: 'Manual creation',
memoryCreationMethodAutoDistill: 'Auto distill',
memoryCreationMethodManualDistill: 'Manual distill',
memoryCreationMethodMemoryAdd: 'memory_add',
memoryCreationMethodImport: 'Import',
memoryLastRecalledAt: 'Last recalled: {time}',
memoryDistillUsage: 'Usage: {total} tok',
memoryDistillUsageEstimated: 'Usage: ~{total} tok',
memoryDistillUsageUnknown: 'Usage: -',
memoryConfirmDelete: 'Delete this memory?',
memoryConfirmDeleteTag: 'Delete tag "{name}"?',
memoryConfirmDeleteDirectory: 'Delete project "{name}" and all its memories?\n\nThe project and every memory inside it will be permanently deleted. Move memories first if you want to keep them.',
memoryNoDirectories: 'No project names yet. Create one before persisting memories.',
memoryStoreRequiresActive: 'Activate this temporary memory before storing it.',

      memCardSk: 'Memory manager (full)',

      foldExpand: 'Expand',
      foldCollapse: 'Collapse',

      memCardVecDesc: 'Vector runtime and model status; falls back to lexical search if missing.',
      memCardModelDesc: 'Model chain for query expansion; tried in order on failure.',
      memCardPromptDesc: 'Tool descriptions for the three layers.',
      memCardHealthDesc: 'Read-only health check across all three layers.',
      memCardSkDesc: 'Full memory manager (projects, tags, items, injection sources, distill, dream).',}
    let t = (key, vars) => {
      let out = zh[key] ?? key
      if (vars) for (const [k, v] of Object.entries(vars)) out = out.split('{' + k + '}').join(String(v))
      return out
    }

    const apiBase = (() => {
      // 用页面 base 解析而不是 origin-absolute：DSH 可能挂在反向代理子路径下（OFM 同款）。
      try { return new URL('api/knowledge-sqlite', document.baseURI).pathname } catch { return '/api/knowledge-sqlite' }
    })()
    // session-kit 记忆库健康路由（统一体检 A 段，跨插件同源调用；子路径部署同款兼容）。
    const memoryHealthPath = (() => {
      /* 2026-12-11 拆库回归修复：SK 的 /memory/health 读的是它自己的库（拆库后 memories 表已空），
              体检第一层会显示 0 条。改指本插件 memory-layer 的 healthSnapshot（memory.sqlite 真身）。 */
      try { return new URL('api/knowledge-sqlite/memory-health', document.baseURI).pathname } catch { return '/api/knowledge-sqlite/memory-health' }
    })()
    const fetchJson = async (path, opts = {}) => {
      const res = await fetch(apiBase + path, { headers: { 'content-type': 'application/json' }, ...opts })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { const e = new Error(body?.error ?? `HTTP ${res.status}`); e.status = res.status; throw e }
      return body
    }

    const styles = {
      btn: { padding: '6px 14px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-strong, #888)', background: 'transparent', color: 'inherit', cursor: 'pointer' },
      log: { maxHeight: 220, overflow: 'auto', fontSize: 11, lineHeight: 1.5, background: 'color-mix(in srgb, currentColor 6%, transparent)', borderRadius: 8, padding: 10, whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 },
      note: { opacity: 0.72, fontSize: 12 },
      err: { color: 'var(--dsw-alias-state-error-primary, #d33)', fontSize: 12 },
      alert: { border: '1.5px solid var(--dsw-alias-state-error-primary, #d33)', background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #d33) 10%, transparent)', borderRadius: 8, padding: 10, display: 'grid', gap: 6 },
      alertTitle: { color: 'var(--dsw-alias-state-error-primary, #d33)', fontWeight: 700, fontSize: 13 },
      input: { padding: '5px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-strong, #888)', background: 'transparent', color: 'inherit', fontSize: 12 },
    }

    /* session-kit 启用状态共享 hook（2026-11-23 二次智能化）：
       HealthCard 用它驱动「记忆库体检段/标题/描述/记忆检测请求」的整体显隐。
       判据 = r.ok（HTTP 2xx）：实测关闭后路由回 404/空响应体（不是 401）。
       失败保守视为启用（网络抖动不该把正常 UI 藏掉）。 */
    function useSessionKitEnabled() {
      const [enabled, setEnabled] = useState(true)
      useEffect(() => {
        let alive = true
        fetch(memoryHealthPath, { method: 'GET' }).then((r) => { if (alive) setEnabled(r.ok === true) }).catch(() => { /* 保守显示 */ })
        return () => { alive = false }
      }, [])
      return enabled
    }

    function VecCard() {
      const [st, setSt] = useState(null)
      const [selftest, setSelftest] = useState(null)
      const [busy, setBusy] = useState('')
      const [err, setErr] = useState('')
      const [errStatus, setErrStatus] = useState(0)
      const [copied, setCopied] = useState(false)
      const load = useCallback(async () => {
        try { setSt(await fetchJson('/vec/status')); setErr(''); setErrStatus(0) }
        catch (e) { setErr(String(e?.message ?? e)); setErrStatus(e?.status ?? 0) }
      }, [])
      useEffect(() => { void load() }, [load])
      // 安装进行中：2s 轮询；后端 running=false（结束）后再拉一次拿最终日志。
      useEffect(() => {
        if (st?.install?.running !== true) return
        const timer = setInterval(() => { void load() }, 2000)
        return () => clearInterval(timer)
      }, [st?.install?.running, load])
      const install = async (force = false) => {
        setBusy('install'); setErr(''); setErrStatus(0); setSelftest(null)
        try {
          await fetchJson('/vec/install', { method: 'POST', body: JSON.stringify({ force }) })
          await load()
        } catch (e) { setErr(String(e?.message ?? e)); setErrStatus(e?.status ?? 0) } finally { setBusy('') }
      }
      const runSelftest = async () => {
        setBusy('selftest'); setErr(''); setErrStatus(0); setSelftest(null)
        try { setSelftest(await fetchJson('/vec/selftest', { method: 'POST' })) } catch (e) { setErr(String(e?.message ?? e)); setErrStatus(e?.status ?? 0) } finally { setBusy('') }
      }
      const copyDir = async () => {
        try { await navigator.clipboard.writeText(st?.dir ?? ''); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* 剪贴板不可用时静默 */ }
      }
      // 状态拉取失败：401=插件被禁（宿主网关统一拒），给启用指引；其余给原始错误 + 重试。
      if (st === null) {
        if (errStatus === 401) {
          return h('div', { style: styles.err },
            t('disabledTitle'),
            h('div', { style: styles.note }, t('disabledHint')))
        }
        return h('div', null,
          err !== '' ? h('div', { style: styles.err }, t('loadFailed', { err })) : t('loading'),
          err !== '' ? h('button', { onClick: () => void load(), style: { ...styles.btn, marginLeft: 8 } }, t('retry')) : null)
      }
      const running = st.install?.running === true
      const needModel = st.available !== true && st.modelPresent !== true
      const needRuntime = st.available !== true && st.runtimePresent !== true
      const dirStyle = { ...styles.log, maxHeight: 'none', userSelect: 'all', display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'space-between' }
      const copyBtn = h('button', { onClick: () => void copyDir(), style: { ...styles.btn, padding: '2px 10px', fontSize: 11 } }, copied ? t('copied') : t('copyPath'))
      // 醒目警示框：文件在但调用失败（最隐蔽的坏法）优先于一切状态显示——降级不许静默。
      const vecErr = st.lastError
      const alertBox = vecErr
        ? h('div', { style: styles.alert },
            h('div', { style: styles.alertTitle }, t('alertTitle')),
            h('div', { style: { fontSize: 12 } },
              t('alertDesc'),
              h('code', { style: { fontSize: 11, wordBreak: 'break-all' } }, vecErr.message)),
            h('div', { style: styles.note },
              t('lastFail', { at: new Date(vecErr.at).toLocaleString(), count: vecErr.count })),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              h('button', { onClick: () => void install(true), disabled: busy !== '' || running, style: styles.btn },
                running ? t('fixing') : t('fixBtn')),
              h('button', { onClick: () => void runSelftest(), disabled: busy !== '' }, busy === 'selftest' ? t('selftesting') : t('selftestRerun')),
              h('button', { onClick: () => void load(), disabled: busy !== '', style: styles.btn }, t('refreshStatus'))),
            h('div', { style: styles.note },
              t('fixNote')))
        : null
      return h('div', { style: { display: 'grid', gap: 8 } },
        alertBox,
        h('div', null,
          h('strong', null, vecErr
            ? t('statusErr')
            : st.available === true
            ? t('statusReady')
            : needModel && needRuntime ? t('statusNeedBoth')
            : needModel ? t('statusNeedModel')
            : t('statusNeedRuntime'))),
        // 上轮一键安装失败：红字总结 + 指向下方手动路径（对齐 OFM「失败有指示」标准）。
        st.install?.ok === false
          ? h('div', { style: styles.err },
              t('prevFail'))
          : null,
        // 快捷路径 + 环境路径来源（对齐 LDW「路径可见可指定」标准）。
        h('div', null,
          h('div', { style: styles.note }, t('modelDirLabel')),
          h('div', { style: dirStyle }, h('code', { style: { wordBreak: 'break-all' } }, st.dir), copyBtn),
          h('div', { style: styles.note }, st.dshHomeSource === 'DSH_HOME'
            ? t('dirFromEnv')
            : t('dirDefault'))),
        st.available !== true
          ? h('div', null,
              h('div', { style: styles.note }, t('manualTitle')),
              h('ul', { style: { margin: '4px 0 0 18px', padding: 0, fontSize: 12, display: 'grid', gap: 4 } },
                h('li', null,
                  needModel ? '✗' : '✓', t('modelCheck'),
                  h('div', null,
                    h('a', { href: 'https://hf-mirror.com/Xenova/bge-small-zh-v1.5/resolve/main/onnx/model_quantized.onnx', target: '_blank', rel: 'noreferrer', style: { fontSize: 12 } }, t('hfLink')),
                    t('hfNote'))),
                h('li', null,
                  needRuntime ? '✗' : '✓', t('runtimeCheck'),
                  h('code', { style: { fontSize: 11 } }, `npm install --prefix "${st.dir}" @huggingface/transformers --registry https://registry.npmmirror.com`))))
          : null,
        st.available !== true && st.scriptPresent !== true
          ? h('div', { style: styles.err },
              t('scriptMissing'))
          : null,
        st.available !== true && st.scriptPresent === true
          ? h('button', { onClick: () => void install(), disabled: busy !== '' || running, style: styles.btn },
              running ? t('installRunning') : t('installBtn'))
          : null,
        h('button', { onClick: () => void runSelftest(), disabled: busy !== '' },
          busy === 'selftest' ? t('selftesting') : t('selftestBtn')),
        running || (st.install?.log ?? '') !== ''
          ? h('pre', { style: styles.log }, (st.install?.log ?? '').slice(-3000) || t('waitingLog'))
          : null,
        selftest !== null
          ? h('pre', { style: styles.log }, `${selftest.ok === true ? '✅ PASS' : '❌ FAIL'}\n${selftest.output ?? ''}`)
          : null,
        err !== '' ? h('div', { style: styles.err }, err) : null)
    }

    function HealthCard() {
      const [report, setReport] = useState(null)
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')
      const [repairNote, setRepairNote] = useState('')
      /* 启用状态由分区顶层 hook 统一探测注入（useSessionKitEnabled，见上）；
         未启用 = 标题切「知识库体检」、记忆段隐藏、记忆库检测请求完全不发。 */
      const skEnabled = useSessionKitEnabled()
      const run = async () => {
        setBusy(true); setErr(''); setReport(null)
        try {
          /* session-kit 未启用（skEnabled=false）时不发记忆体检请求——A 段隐藏后 mem 数据无人消费，
             发过去只会吃到 401 还浪费一次调用。mem=null + memErr=null 即可。 */
          const [memRes, kbRes] = await Promise.all([
            /* 空响应/404 防御：禁用插件的路由回 404 空 body，直接 r.json() 会抛
               「Unexpected end of JSON input」——先判 ok 再解析，失败落 {ok:false} 让 A 段显示错误行而不是炸整卡。 */
            skEnabled
              ? fetch(memoryHealthPath).then(async (r) => {
                  if (r.ok !== true) return { ok: false, status: r.status }
                  return r.json().catch(() => ({ ok: false, status: r.status }))
                }).catch(() => ({ ok: false }))
              : Promise.resolve(null),
            fetchJson('/health')
          ])
          setReport({
            mem: memRes?.ok === true ? memRes.value : null,
            memErr: memRes?.ok === true ? null : String(memRes?.error ?? (memRes?.status !== undefined ? `HTTP ${memRes.status}` : '请求失败')),
            kb: kbRes?.ok === true ? kbRes.value : null,
            kbErr: kbRes?.ok === true ? null : String(kbRes?.error ?? `HTTP ${kbRes?.status ?? '?'}`)
          })
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy(false) }
      }
      const rebuildFts = async () => {
        setBusy(true); setErr(''); setRepairNote('')
        try {
          const result = await fetchJson('/health/rebuild-fts', { method: 'POST', body: '{}' })
          setRepairNote(`${t('healthRebuilt')}: ${result?.value?.rebuilt ?? 0}`)
          await run()
        } catch (e) { setErr(String(e?.message ?? e)); setBusy(false) }
      }
      const fmtBytes = (n) => (typeof n === 'number' && n >= 0 ? `${(n / 1048576).toFixed(1)} MB` : '—')
      const num = (v) => (v === null || v === undefined ? '缺失/损坏' : String(v))
      const toneStyle = (tone) => tone === 'bad' ? styles.err : tone === 'good'
        ? { color: 'var(--dsw-alias-state-success-primary, #12a150)', fontSize: 12 }
        : tone === 'warn' ? { color: 'var(--dsw-alias-state-warning-primary, #d89614)', fontSize: 12 } : { fontSize: 12 }
      const row = (label, value, tone) => h('div', { key: label + String(value), style: { display: 'flex', gap: 10, fontSize: 12, lineHeight: 1.6 } },
        h('span', { style: { minWidth: 200, opacity: 0.72 } }, label),
        h('span', { style: toneStyle(tone) }, String(value)))
      const section = (key, title, rows) => h('div', { key, style: { display: 'grid', gap: 2 } },
        h('strong', { style: { fontSize: 13 } }, title), ...rows)
      let sections = null
      if (report) {
        /* A 段：记忆库（session-kit） */
        const mem = report.mem
        const memRows = []
        if (mem?.error) memRows.push(row('error', mem.error, 'bad'))
        else if (mem) {
          memRows.push(row('db', `${mem.dbPath ?? '—'} · ${fmtBytes(mem.dbSizeBytes)}`))
          for (const [table, n] of Object.entries(mem.tables ?? {})) memRows.push(row(`${t('healthTable')} ${table}`, num(n), n === null ? 'bad' : undefined))
          memRows.push(mem.fts?.available === true
            ? row(t('healthFts'), mem.fts.inSync === true ? `${t('healthFtsSynced')}（${mem.fts.ftsRows}/${mem.fts.memoryRows}）` : t('healthFtsOutOfSync'), mem.fts.inSync === true ? 'good' : 'bad')
            : row(t('healthFts'), t('healthFtsDisabled')))
          const orphanTotal = (mem.orphans?.tagLinks ?? 0) + (mem.orphans?.sessionDirectories ?? 0)
          memRows.push(row(t('healthOrphans'), `tag_links=${num(mem.orphans?.tagLinks)} · session_directories=${num(mem.orphans?.sessionDirectories)}`, orphanTotal > 0 ? 'warn' : 'good'))
          for (const d of mem.directories ?? []) memRows.push(row(`${t('healthDir')} ${d.name}`, String(d.activeMemories)))
          memRows.push(row(t('healthEphemeral'), String(mem.ephemeralCount ?? 0)))
          memRows.push(row(t('healthSettings'), `autoDistill=${mem.settings?.autoDistill === true ? 'on' : 'off'} · allSessionsDefault=${mem.settings?.allSessionsDefault === true ? 'on' : 'off'} · autoMatch=${mem.settings?.autoMatch === true ? 'on' : 'off'} · workspaceBinding=${mem.settings?.workspaceBinding === true ? 'on' : 'off'}`))
        } else memRows.push(row('error', report.memErr ?? t('healthUnavailable'), 'bad'))
        /* B 段：知识库条目层 + C 段：档案层（同一路由返回） */
        const kb = report.kb
        const kbRows = []
        const archRows = []
        if (kb?.ready !== true) {
          kbRows.push(row('error', report.kbErr ?? t('healthUnavailable'), 'bad'))
          archRows.push(row('error', report.kbErr ?? t('healthUnavailable'), 'bad'))
        } else if (kb.error) {
          kbRows.push(row('error', kb.error, 'bad'))
          archRows.push(row('error', kb.error, 'bad'))
        } else {
          kbRows.push(row(t('healthItems'), `active=${num(kb.items?.active)} · deleted=${num(kb.items?.deleted)} · expired=${num(kb.items?.expired)}`))
          kbRows.push(row(t('healthKbFts'), `base=${num(kb.fts?.baseRows)} · rich=${num(kb.fts?.richRows)}`))
          const missing = kb.vector?.missingCount
          kbRows.push(row(t('healthVec'), kb.vector?.available === true
            ? ((missing ?? 0) > 0 ? `missing=${missing} — ${t('healthVecMissing')}` : `ready（missing=0）`)
            : t('healthVecUnavailable'), kb.vector?.available === true ? ((missing ?? 0) > 0 ? 'warn' : 'good') : 'warn'))
          kbRows.push(row(t('healthExpansionCache'), num(kb.expansionCache)))
          const arch = kb.archive
          if (arch?.chunks === null || arch?.chunks === undefined) archRows.push(row('arch_*', t('healthArchEmpty'), 'warn'))
          else {
            archRows.push(row('arch_chunks', num(arch.chunks), arch.chunks === 0 ? 'warn' : undefined))
            archRows.push(row('词法检索', arch.lexicalMode === 'fts' ? 'arch_fts' : 'arch_chunks.text（LIKE，正常实现）'))
            archRows.push(row('arch_vec', num(arch.vecRows)))
            archRows.push(row('arch_meta', num(arch.metaRows)))
            if (arch.chunks === 0) archRows.push(row('', t('healthArchEmpty'), 'warn'))
          }
        }
        /* 段落编号动态化：session-kit 未启用时记忆库段隐藏，后续段自动补位（A/B 重排）。 */
        let letter = 0
        const tag = () => `${String.fromCharCode(65 + letter++)} · `
        sections = h('div', { style: { display: 'grid', gap: 16 } },
          skEnabled ? section('mem', tag() + t('healthMemSection'), memRows) : null,
          section('kb', tag() + t('healthKbSection'), kbRows),
          section('arch', tag() + t('healthArchSection'), archRows))
      }
      return h('div', { style: { display: 'grid', gap: 8 } },
        h('strong', { style: { fontSize: 13 } }, skEnabled ? t('healthTitle') : t('healthTitleNoMem')),
        h('p', { style: styles.note }, skEnabled ? t('healthDesc') : t('healthDescNoMem')),
        h('div', { style: { display: 'flex', gap: 8 } },
          h('button', { onClick: () => void run(), disabled: busy, style: styles.btn }, busy ? t('healthRunning') : t('healthRun')),
          report?.kb?.ready === true && ((report.kb.items?.total ?? 0) > 0 && (report.kb.fts?.baseRows ?? 0) === 0)
            ? h('button', { onClick: () => void rebuildFts(), disabled: busy, style: styles.btn }, t('healthRebuildFts')) : null),
        repairNote !== '' ? h('div', { style: { color: 'var(--dsw-alias-state-success-primary, #12a150)', fontSize: 12 } }, repairNote) : null,
        err !== '' ? h('div', { style: styles.err }, `${t('healthFailed')}: ${err}`) : null,
        skEnabled ? null : h('div', { style: styles.note }, t('healthSkOff')),
        sections)
    }

    /* 链条编辑器需要的宿主上下文：从 apply 注入的 ctx 读取（modelDirectories/agents）。
       apply 里通过 ModelContextProvider 包一层。 */
    const ModelContext = React.createContext(null)
    function useModelContext() { return React.useContext(ModelContext) }

    /* 模型设置卡（2026-11-24 仿记忆蒸馏）：知识库检索（L1 查询扩展）模型链条。
       链条按顺序逐项尝试：每项 = 跟随会话使用模型 / 固定模型（provider 分组下拉，可指定思考度）。
       真源 = cordis.patch.yml knowledge-sqlite 条目的 queryExpansion.chain（/api/knowledge-sqlite/model-config 读写）。
       保存后就地热更运行中的 expander 并清扩展缓存，免重启即刻生效。 */
    function ModelCard() {
      const [chain, setChain] = useState(null)
      const [timeoutSec, setTimeoutSec] = useState(3)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [err, setErr] = useState('')
      const ctx = useModelContext()
      const directory = useModelDirectory(ctx)
      useEffect(() => { ensureCss() }, [])
      const load = useCallback(async () => {
        try {
          const data = await fetchJson('/model-config')
          setChain(Array.isArray(data.chain) ? data.chain : [])
          setTimeoutSec(Math.max(1, Math.min(60, Math.round((Number(data.timeoutMs) || 3000) / 1000))))
          setErr('')
        } catch (e) { setErr(String(e?.message ?? e)) }
      }, [])
      useEffect(() => { void load() }, [load])
      const save = async () => {
        setBusy(true); setNote(''); setErr('')
        try {
          const result = await fetchJson('/model-config', {
            method: 'POST',
            body: JSON.stringify({
              chain: chain ?? [],
              timeoutSeconds: Math.max(1, Math.min(60, Math.trunc(Number(timeoutSec) || 3))),
            }),
          })
          setNote(result?.note ?? t('modelSaved'))
          await load()
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy(false) }
      }
      return h('div', { style: { display: 'grid', gap: 8 } },
        h('strong', { style: { fontSize: 13 } }, t('modelTitle')),
        h('p', { style: styles.note }, t('modelDesc')),
        h('p', { style: styles.note }, t('modelChainHint')),
        chain === null
          ? h('div', { style: styles.note }, t('loading'))
          : h(ChainEditor, {
              chain, onChange: setChain, directory, t, busy,
              followLabel: t('chainFollowSession'),
              addLabel: t('chainAdd'),
              addSessionLabel: t('chainAddSession'),
              reasoningLabel: t('chainReasoning'),
              providerDefaultLabel: t('chainProviderDefault'),
            }),
        h('label', { style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, flexWrap: 'wrap' } },
          h('span', null, t('modelTimeoutLabel')),
          h('input', { type: 'number', min: 1, max: 60, step: 1, value: timeoutSec, onChange: (e) => setTimeoutSec(Math.max(1, Math.min(60, Math.trunc(Number(e.target.value) || 3)))), style: { ...styles.input, width: 70 } }),
          h('span', { style: styles.note }, t('modelTimeoutDesc'))),
        h('div', null,
          h('button', { onClick: () => void save(), disabled: busy || chain === null, style: styles.btn }, busy ? t('modelSaving') : t('modelSave'))),
        note !== '' ? h('div', { style: { color: 'var(--dsw-alias-state-success-primary, #12a150)', fontSize: 12 } }, note) : null,
        err !== '' ? h('div', { style: styles.err }, `${t('modelSaveFailed')}: ${err}`) : null)
    }

    function PromptCard() {
      const [value, setValue] = useState(null)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [err, setErr] = useState('')
      const load = useCallback(async () => {
        try { const data = await fetchJson('/prompt-config'); setValue(data.value ?? data); setErr('') }
        catch (e) { setErr(String(e?.message ?? e)) }
      }, [])
      useEffect(() => { void load() }, [load])
      const save = async () => {
        setBusy(true); setErr(''); setNote('')
        try {
          const data = await fetchJson('/prompt-config', { method: 'POST', body: JSON.stringify(value) })
          setValue(data.value ?? value); setNote(t('promptSaved'))
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy(false) }
      }
      const field = (key, label, rows = 3) => h('label', { style: { display: 'grid', gap: 4, fontSize: 12 } }, label,
        h('textarea', { value: value?.[key] ?? '', rows, onChange: (e) => setValue((old) => ({ ...old, [key]: e.target.value })), style: { ...styles.input, resize: 'vertical', fontFamily: 'inherit' } }))
      return h('div', { style: { display: 'grid', gap: 8 } },
        h('strong', { style: { fontSize: 13 } }, t('promptTitle')),
        h('p', { style: styles.note }, t('promptDesc')),
        h('label', { style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 } },
          h('input', { type: 'checkbox', checked: value?.enabled === true, onChange: (e) => setValue((old) => ({ ...old, enabled: e.target.checked })) }),
          t('promptEnabled')),
        /* 「知识条目」工具（knowledge_search）由本插件自身注册（lib/tools.js），不依赖 session-kit——
           因此不随 skEnabled 隐藏，只在字段下留一行说明，纠正「它属于记忆侧」的直觉误解。 */
        h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4 } }, '第一层 · 长期记忆（memory_*）'),
        field('memoryDescription', t('promptMemory'), 3),
        h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4 } }, '第二层 · 知识条目（knowledge_*）'),
        field('searchDescription', t('promptSearch'), 4),
        h('div', { style: styles.note }, t('promptSearchNote')),
        h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4 } }, '第三层 · 对话档案（archives_search）'),
        field('archivesDescription', t('promptArchives'), 4),
        field('customText', t('promptCustom'), 5),
        h('div', null, h('button', { onClick: () => void save(), disabled: busy || value === null, style: styles.btn }, t('promptSave'))),
        note !== '' ? h('div', { style: { color: 'var(--dsw-alias-state-success-primary, #12a150)', fontSize: 12 } }, note) : null,
        err !== '' ? h('div', { style: styles.err }, err) : null)
    }

    /* ── 记忆管理卡片（2026-12-11）─────────────────────────────────────────
       背景：记忆功能早已迁到本插件（服务端 + 工具 + 路由），但管理界面一直留在
       dsh-session-kit 的前端（14340 行文件里的 1152 处引用），职责边界不清。
       这里按用户要求「SK 与 knowledge 必须分开」在本插件内提供入口。
       取舍：不复制 SK 那套 5000 行 UI（那边与会话 UI 共用状态，硬搬会崩），
       重写一个覆盖高频操作的版本：项目筛选 / 搜索 / 新建 / 编辑 / 固定 / 停用。
       低频项（注入源开关、召回四段设置、蒸馏模型、dream 提案、提示词工坊）暂留 SK 设置页，
       待后续分批迁入——宁可分批也不要一次搬半个插件的前端。
       失败一律降级为「卡片内报错」，绝不抛到 React 之外（历史崩页教训）。 */
    const MEMORY_API = '/dsh-session-kit/memory'
    const memoryCall = async (body) => {
      const res = await fetch(MEMORY_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.ok === false) throw new Error(data?.error ?? `HTTP ${res.status}`)
      return data?.value ?? data
    }

    /* 折叠箭头（2026-12-11）：照抄 SK —— SVG chevron 右箭头，展开时 rotate(270deg) 变下箭头，
       transition .16s，颜色取 tertiary label。之前用文本三角 ▸ 观感和 SK 差很远。 */
    const CHEVRON_STYLE = { color: 'var(--dsw-alias-label-tertiary)', flex: 'none', transition: 'transform .16s' }
    function Chevron({ open, size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24',
        style: { ...CHEVRON_STYLE, transform: open ? 'rotate(270deg)' : 'none' },
        'aria-hidden': 'true',
      }, h('path', {
        d: 'M9 5l7 7-7 7', fill: 'none', stroke: 'currentColor',
        strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /** 折叠行（2026-12-11 照抄 dsh-session-kit 的 SettingInlineFold）：
     *  标题前缀 ▸/▾，右侧「展开/收起」outline 按钮，desc 展开时才显示。 */
    function Collapsible(props) {
      const { title, desc, defaultOpen, children } = props
      const [open, setOpen] = useState(defaultOpen === true)
      return h('div', { className: 'dsk-fold' },
        h('div', { className: 'dsk-fold-row' },
          h('div', { className: 'dsk-fold-text' },
            h('div', {
              className: 'dsk-fold-title',
              style: { cursor: 'pointer' },
              onClick: () => setOpen((v) => !v),
            }, `${open ? '▾' : '▸'} ${title}`),
            open && desc ? h('small', { className: 'dsk-fold-hint' }, desc) : null),
          h(primitives.Button, { variant: 'outline', onClick: () => setOpen((v) => !v) },
            open ? t('foldCollapse') : t('foldExpand'))),
        open ? h('div', { className: 'dsk-fold-body' }, children) : null)
    }

    function MemoryCard() {
      /* memCardV2：布局按 SK 弹窗的信息层次重排 —— 默认只显示「搜索 + 列表」，
         配置项（新建/项目/标签/注入源/召回设置）全部收进折叠面板。 */
      const [snap, setSnap] = useState(null)
      const [busy, setBusy] = useState('')
      const [err, setErr] = useState('')
      const [q, setQ] = useState('')
      const [dirFilter, setDirFilter] = useState('')
      const [showInactive, setShowInactive] = useState(false)
      const [sources, setSources] = useState(null)
      const [openPanel, setOpenPanel] = useState('list')
      const [draft, setDraft] = useState('')
      const [draftDir, setDraftDir] = useState('')
      const [draftTags, setDraftTags] = useState('')
      const [editing, setEditing] = useState('')
      const [editText, setEditText] = useState('')
      const [newDirName, setNewDirName] = useState('')
      const [dirEditing, setDirEditing] = useState('')
      const [dirEditName, setDirEditName] = useState('')
      const [newTagName, setNewTagName] = useState('')
      const [rsEdit, setRsEdit] = useState(null)
      const [distillProv, setDistillProv] = useState(null)
      const [distillModel, setDistillModel] = useState(null)
      const [wsBind, setWsBind] = useState(null)
      const [dirEditRemark, setDirEditRemark] = useState('')
      const [distillPick, setDistillPick] = useState(null)
      const mctx = React.useContext(ModelContext)
      const modelDir = useModelDirectory(mctx)
      const [diag, setDiag] = useState(null)
      const [diagKind, setDiagKind] = useState('')
      const [page, setPage] = useState(1)
      const [pageSize, setPageSize] = useState(10)
      const [pageInput, setPageInput] = useState('')
      const [expanded, setExpanded] = useState('')
      const [wsKeyInput, setWsKeyInput] = useState('')
      const [wsDirPick, setWsDirPick] = useState('')
      const [selected, setSelected] = useState([])
      const [bindSession, setBindSession] = useState('')
      const [bindDir, setBindDir] = useState('')

      const load = useCallback(async () => {
        try {
          setSnap(await memoryCall({ action: 'snapshot' }))
          const r = await fetch('/dsh-session-kit/injection-sources')
          const d = await r.json().catch(() => ({}))
          if (d?.ok) setSources(d.value)
          try {
            const wr = await fetch('/dsh-session-kit/memory-workspace-binding')
            const wd = await wr.json().catch(() => ({}))
            if (wd?.ok) setWsBind(wd.value)
          } catch { /* SK 路由不可用时用 snapshot 的值 */ }
          setErr('')
        } catch (e) { setErr(String(e?.message ?? e)) }
      }, [])
      useEffect(() => { void load() }, [load])

      const act = async (tag, body) => {
        setBusy(tag); setErr('')
        if (body?.action === '__wsbind') {
          /* 工作区绑定是 SK 的路由（GET/POST /dsh-session-kit/memory-workspace-binding），
             值仍存 memory.sqlite 的 memory_settings，两边读写同一处。 */
          try {
            const r = await fetch('/dsh-session-kit/memory-workspace-binding', {
              method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: body.enabled === true }),
            })
            const d = await r.json().catch(() => ({}))
            if (d?.ok) setWsBind(d.value); else setErr(d?.error ?? 'wsbind-failed')
            await load()
          } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy('') }
          return
        }
        try { await memoryCall(body); await load() }
        catch (e) { setErr(String(e?.message ?? e)) }
        finally { setBusy('') }
      }

      const dirs = Array.isArray(snap?.directories) ? snap.directories : []
      const all = Array.isArray(snap?.memories) ? snap.memories : []
      const tags = Array.isArray(snap?.tags) ? snap.tags : []
      const needle = q.trim().toLowerCase()
      const list = all.filter((m) => {
        if (!showInactive && m.status !== 'active') return false
        if (dirFilter !== '' && m.directoryId !== dirFilter) return false
        if (needle === '') return true
        const hay = (String(m.text ?? '') + ' ' + (Array.isArray(m.tags) ? m.tags.join(' ') : '')).toLowerCase()
        return hay.includes(needle)
      })

      const totalPages = Math.max(1, Math.ceil(list.length / pageSize))
      const curPage = Math.min(Math.max(1, page), totalPages)
      const pageList = list.slice((curPage - 1) * pageSize, curPage * pageSize)

      /* ── 视觉常量 ── */
      const chip = { fontSize: 10.5, lineHeight: '16px', padding: '0 6px', borderRadius: 999, border: '1px solid color-mix(in srgb, currentColor 18%, transparent)', opacity: 0.8, whiteSpace: 'nowrap' }
      const badgeActive = { ...chip, borderColor: 'var(--dsw-alias-state-success-primary, #12a150)', color: 'var(--dsw-alias-state-success-primary, #12a150)' }
      const badgeOff = { ...chip, opacity: 0.5 }
      const card = { border: '1px solid color-mix(in srgb, currentColor 11%, transparent)', borderRadius: 10, padding: '10px 12px', display: 'grid', gap: 7, background: 'color-mix(in srgb, currentColor 2.5%, transparent)' }
      const btnSm = { ...styles.btn, padding: '3px 10px', fontSize: 12 }
      const btnDanger = { ...btnSm, borderColor: 'var(--dsw-alias-state-error-primary, #d33)', color: 'var(--dsw-alias-state-error-primary, #d33)' }
      const panel = { border: '1px solid color-mix(in srgb, currentColor 16%, transparent)', borderRadius: 10, overflow: 'hidden' }
      const panelHead = { display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600, borderLeft: '3px solid color-mix(in srgb, currentColor 22%, transparent)' }
      const panelBody = { display: 'grid', gap: 8, padding: 12 }

      /** 分区折叠行（照抄 SK）：标题带 ▸/▾，右侧「展开/收起」按钮，收起时标题下显示摘要。 */
      const Panel = (key, title, children, summary) => {
        const isOpen = openPanel === key
        return h('div', { key, className: 'dsk-fold' },
          h('div', { className: 'dsk-fold-row' },
            h('div', { className: 'dsk-fold-text' },
              h('div', {
                className: 'dsk-fold-title',
                style: { cursor: 'pointer' },
                onClick: () => setOpenPanel(isOpen ? '' : key),
              }, `${isOpen ? '▾' : '▸'} ${title}`),
              !isOpen && summary ? h('small', { className: 'dsk-fold-hint' }, summary) : null),
            h(primitives.Button, { variant: 'outline', onClick: () => setOpenPanel(isOpen ? '' : key) },
              isOpen ? t('foldCollapse') : t('foldExpand'))),
          isOpen ? h('div', { className: 'dsk-fold-body' }, children) : null)
      }

      /* 记忆卡片 */
      const rowOf = (m) => {
        const itemTags = Array.isArray(m.tags) ? m.tags : []
        const isEditing = editing === m.id
        const text = String(m.text ?? '')
        const isOpen = expanded === m.id
        return h('div', { key: m.id, style: card },
          h('div', {
            style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', cursor: 'pointer' },
            onClick: () => { if (!isEditing) setExpanded(isOpen ? '' : m.id) },
          },
            h('input', {
              type: 'checkbox',
              checked: selected.includes(m.id),
              onClick: (e) => e.stopPropagation(),
              onChange: (e) => {
                const on = e.target.checked
                setSelected((prev) => on ? [...prev, m.id] : prev.filter((x) => x !== m.id))
              },
              style: { margin: 0, flex: 'none' },
            }),
            h(Chevron, { open: isOpen, size: 14 }),
            h('span', { style: m.status === 'active' ? badgeActive : badgeOff }, m.status === 'active' ? t('memActive') : t('memInactive')),
            m.pinned === true ? h('span', { style: badgeActive }, '★ ' + t('memPinned')) : null,
            h('span', { style: chip }, m.directoryName ?? '-'),
            itemTags.map((g, gi) => h('span', { key: gi, style: chip }, g))),
          isEditing
            ? h('div', { style: { display: 'grid', gap: 8 } },
                h('textarea', {
                  value: editText, onChange: (e) => setEditText(e.target.value), rows: 8,
                  style: { ...styles.input, width: '100%', fontFamily: 'inherit', resize: 'vertical', lineHeight: 1.55 },
                }),
                h('div', { style: { display: 'flex', gap: 8 } },
                  h('button', {
                    style: btnSm, disabled: busy !== '',
                    onClick: async () => {
                      if (editText.trim().length < 6) { setErr(t('memTooShort')); return }
                      await act('save', { action: 'update-memory', memoryId: m.id, text: editText.trim() })
                      setEditing('')
                    },
                  }, t('memSave')),
                  h('button', { style: btnSm, onClick: () => setEditing('') }, t('memCancel'))))
            : h('div', {
                style: { fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word', opacity: 0.92 },
              }, isOpen ? text : text.replace(/\s+/g, ' ').slice(0, 90) + (text.length > 90 ? ' …' : '')),
          (isOpen || isEditing) ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 2 } },
            h('button', { style: btnSm, disabled: busy !== '', onClick: () => { setEditing(m.id); setEditText(text) } }, t('memEdit')),
            h('button', { style: btnSm, disabled: busy !== '', onClick: () => act('pin', { action: 'update-memory', memoryId: m.id, pinned: m.pinned !== true }) }, m.pinned === true ? t('memUnpin') : t('memPin')),
            m.status === 'active'
              ? h('button', { style: btnSm, disabled: busy !== '', onClick: () => act('stop', { action: 'bulk-set-memory-status', ids: [m.id], status: 'inactive' }) }, t('memStop'))
              : h('button', { style: btnSm, disabled: busy !== '', onClick: () => act('resume', { action: 'bulk-set-memory-status', ids: [m.id], status: 'active' }) }, t('memResume')),
            h('button', { style: btnDanger, disabled: busy !== '', onClick: () => act('delete', { action: 'delete-memory', memoryId: m.id }) }, t('memDelete'))) : null)
      }

      /* 注入源 */
      /* ── 工作区绑定（2026-12-11）：map = { 工作区key: [项目名...] } ──
         定义必须早于 advPanel（面板构建时就会引用，晚定义会 TDZ 崩）。 */
      const wsMap = wsBind?.map ?? snap?.workspaceBindingMap ?? {}
      const saveWsMap = async (nextMap) => {
        setBusy('wsmap'); setErr('')
        try {
          const r = await fetch('/dsh-session-kit/memory-workspace-binding', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: wsBind?.enabled ?? snap?.workspaceBindingEnabled ?? false, map: nextMap }),
          })
          const d = await r.json().catch(() => ({}))
          if (d?.ok) setWsBind(d.value); else setErr(d?.error ?? 'wsbind-failed')
          await load()
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy('') }
      }
      const wsAddBinding = async () => {
        const key = wsKeyInput.trim()
        const dirName = wsDirPick || (dirs[0]?.name ?? '')
        if (key === '' || dirName === '') { setErr(t('memWsNeedBoth')); return }
        const cur = Array.isArray(wsMap[key]) ? wsMap[key] : []
        if (cur.includes(dirName)) { setErr(t('memWsDuplicate')); return }
        await saveWsMap({ ...wsMap, [key]: [...cur, dirName] })
        setWsKeyInput('')
      }
      const wsRemoveBinding = async (key, dirName) => {
        const rest = (Array.isArray(wsMap[key]) ? wsMap[key] : []).filter((x) => x !== dirName)
        const next = { ...wsMap }
        if (rest.length === 0) delete next[key]; else next[key] = rest
        await saveWsMap(next)
      }

      /* ── 会话目录绑定（2026-12-11）：手工把会话钉到某个记忆项目 ── */
      const bindSessionToDir = async (enabled) => {
        const sid = bindSession.trim()
        const dirId = bindDir || (dirs[0]?.id ?? '')
        if (sid === '' || dirId === '') { setErr(t('memBindNeedBoth')); return }
        await act('sessionBind', { action: 'set-session-directory', sessionId: sid, directoryId: dirId, enabled })
        if (enabled) setBindSession('')
      }

      const srcPanel = sources === null
        ? h('div', { style: styles.note }, t('memSourcesUnavailable'))
        : h('div', { style: { display: 'grid', gap: 8 } },
            h('div', { style: styles.note }, t('memSourcesHint')),
            h('div', { style: { display: 'flex', gap: 18, flexWrap: 'wrap' } },
              [['recall', 'memSrcRecall'], ['memoryGuide', 'memSrcGuide'], ['firstTurnMatch', 'memSrcFirstTurn'], ['memoryRequest', 'memSrcRequest']].map(([key, lk]) =>
                h('label', { key, style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, cursor: 'pointer' } },
                  h('input', {
                    type: 'checkbox', checked: sources[key] === true, disabled: busy !== '',
                    onChange: (e) => {
                      const v = e.target.checked
                      setBusy('src')
                      fetch('/dsh-session-kit/injection-sources', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ [key]: v }) })
                        .then((r) => r.json().catch(() => ({})))
                        .then((d) => { if (d?.ok) setSources(d.value); else setErr(d?.error ?? 'failed') })
                        .catch((e2) => setErr(String(e2?.message ?? e2)))
                        .finally(() => setBusy(''))
                    },
                  }), t(lk)))))

      /* 召回设置 */
      const rs = rsEdit ?? snap?.recallSettings ?? { mode: 'default' }
      const segs = rs.segments ?? {}
      const maxItems = Number(rs.maxItems) || 20
      const s1 = Number(segs.segment1) || 5
      const s2 = Number(segs.segment2) || 0
      const s3 = Number(segs.segment3) || 0
      const s4 = maxItems - s1 - s2 - s3
      const numField = (label, value, min, max, key) => h('label', { key, style: { display: 'flex', gap: 4, alignItems: 'center', fontSize: 12 } },
        label,
        h('input', {
          type: 'number', min, max, value: rsEdit === null ? value : (rsEdit[key] ?? value), disabled: busy !== '',
          style: { ...styles.input, width: 62 },
          onChange: (e) => setRsEdit({ ...(rsEdit ?? { mode: 'custom', maxItems, segments: { segment1: s1, segment2: s2, segment3: s3 } }), [key]: Number(e.target.value) }),
        }))
      const recallPanel = h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: styles.note }, t('memRecallHint')),
        h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' } },
          h('select', {
            value: rs.mode ?? 'default', disabled: busy !== '', style: styles.input,
            onChange: (e) => {
              const mode = e.target.value
              if (mode === 'custom') setRsEdit({ mode, maxItems, segments: { segment1: s1, segment2: s2, segment3: s3 } })
              else { setRsEdit(null); void act('recall', { action: 'set-recall-settings', recallSettings: { mode } }) }
            },
          },
            h('option', { value: 'default' }, t('memRecallDefault')),
            h('option', { value: 'exclude-temporary' }, t('memRecallExcludeTemp')),
            h('option', { value: 'custom' }, t('memRecallCustom'))),
          rs.mode === 'custom' || rsEdit !== null
            ? h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' } },
                numField(t('memRecallMax'), maxItems, 8, 20, 'maxItems'),
                numField(t('memRecallSeg1'), s1, 3, 5, 'seg1'),
                numField(t('memRecallSeg2'), s2, 0, 5, 'seg2'),
                numField(t('memRecallSeg3'), s3, 0, 5, 'seg3'),
                h('span', { style: styles.note }, t('memRecallSeg4') + ': ' + (Number.isFinite(s4) ? s4 : '-')),
                h('button', {
                  style: btnSm, disabled: busy !== '' || rsEdit === null,
                  onClick: () => {
                    const e2 = rsEdit ?? {}
                    void act('recall', {
                      action: 'set-recall-settings',
                      recallSettings: { mode: 'custom', maxItems: Number(e2.maxItems ?? maxItems), segments: { segment1: Number(e2.seg1 ?? s1), segment2: Number(e2.seg2 ?? s2), segment3: Number(e2.seg3 ?? s3) } },
                    })
                    setRsEdit(null)
                  },
                }, t('memRecallApply')))
            : h('span', { style: styles.note }, t('memRecallMax') + ': ' + maxItems)))

      /* 新建记忆 */
      const newPanel = h('div', { style: { display: 'grid', gap: 8 } },
        h('textarea', {
          value: draft, onChange: (e) => setDraft(e.target.value), rows: 4, placeholder: t('memNewPlaceholder'),
          style: { ...styles.input, width: '100%', fontFamily: 'inherit', resize: 'vertical', lineHeight: 1.55 },
        }),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
          h('select', { value: draftDir, onChange: (e) => setDraftDir(e.target.value), style: styles.input },
            h('option', { value: '' }, t('memDirAuto')),
            dirs.map((d) => h('option', { key: d.id, value: d.id }, d.name))),
          h('input', { value: draftTags, onChange: (e) => setDraftTags(e.target.value), placeholder: t('memTagsPlaceholder'), style: { ...styles.input, flex: '1 1 160px' } }),
          h('button', {
            style: btnSm, disabled: busy !== '' || draft.trim().length < 6,
            onClick: async () => {
              const tagsArr = draftTags.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean)
              const body = { action: 'create-memory', text: draft.trim(), tagNames: tagsArr }
              const dirId = draftDir !== '' ? draftDir : (dirs[0]?.id ?? '')
              if (dirId !== '') body.directoryId = dirId
              await act('create', body)
              setDraft(''); setDraftTags('')
            },
          }, t('memCreate'))))

      /* 项目 */
      const dirsPanel = h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('input', { value: newDirName, onChange: (e) => setNewDirName(e.target.value), placeholder: t('memDirNamePlaceholder'), style: { ...styles.input, flex: '1 1 140px' } }),
          h('button', {
            style: btnSm, disabled: busy !== '' || newDirName.trim() === '',
            onClick: async () => { await act('newdir', { action: 'create-directory', name: newDirName.trim() }); setNewDirName('') },
          }, t('memDirCreate')),
        h('div', { style: { display: 'grid', gap: 6 } },
          dirs.map((d) => h('div', { key: d.id, style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, flexWrap: 'wrap' } },
            dirEditing === d.id
              ? h('div', { style: { display: 'grid', gap: 6, flex: '1 1 260px' } },
                  h('input', {
                    value: dirEditName, onChange: (e) => setDirEditName(e.target.value),
                    placeholder: t('memDirNamePlaceholder'), style: { ...styles.input, width: '100%' },
                  }),
                  h('textarea', {
                    value: dirEditRemark, onChange: (e) => setDirEditRemark(e.target.value),
                    rows: 3, placeholder: t('memDirRemarkPlaceholder'),
                    style: { ...styles.input, width: '100%', fontFamily: 'inherit', resize: 'vertical', lineHeight: 1.5 },
                  }))
              : h('div', { style: { minWidth: 120, display: 'grid', gap: 2 } },
                  h('span', { style: { fontWeight: 600 } }, d.name),
                  d.remark ? h('span', { style: { ...styles.note, fontSize: 11 } }, String(d.remark).slice(0, 60) + (String(d.remark).length > 60 ? '…' : '')) : null),
            h('span', { style: styles.note }, String(Number(d.activeMemoryCount) || 0) + ' / ' + String(Number(d.memoryCount) || 0)),
            dirEditing === d.id
              ? h('button', {
                  style: btnSm, disabled: busy !== '',
                  onClick: async () => {
                    const name = dirEditName.trim()
                    if (name === '') return
                    await act('renamedir', { action: 'update-directory', directoryId: d.id, name, remark: dirEditRemark })
                    setDirEditing('')
                  },
                }, t('memSave'))
              : h('button', { style: btnSm, disabled: busy !== '', onClick: () => { setDirEditing(d.id); setDirEditName(d.name); setDirEditRemark(String(d.remark ?? '')) } }, t('memEdit')),
            dirEditing === d.id
              ? h('button', { style: btnSm, onClick: () => setDirEditing('') }, t('memCancel'))
              : h('button', { style: btnDanger, disabled: busy !== '', onClick: () => act('delDir', { action: 'delete-directory', directoryId: d.id }) }, t('memDelete'))))))

      /* 标签 */)
      const tagsPanel = h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('input', { value: newTagName, onChange: (e) => setNewTagName(e.target.value), placeholder: t('memTagNamePlaceholder'), style: { ...styles.input, flex: '1 1 140px' } }),
          h('button', {
            style: btnSm, disabled: busy !== '' || newTagName.trim() === '',
            onClick: async () => { await act('newtag', { action: 'create-tag', name: newTagName.trim() }); setNewTagName('') },
          }, t('memTagCreate'))),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
          tags.map((g) => h('span', {
            key: g.id,
            style: { ...chip, cursor: g.preset ? 'default' : 'pointer', opacity: g.status === 'active' ? 0.95 : 0.45, padding: '2px 9px' },
            title: g.preset ? t('memTagPreset') : (g.status === 'active' ? t('memStop') : t('memResume')),
            onClick: () => { if (!g.preset && busy === '') void act('tagstatus', { action: 'set-tag-status', tagId: g.id, status: g.status === 'active' ? 'inactive' : 'active' }) },
          }, g.name)))
)
      /* 高级设置（2026-12-11 补齐）：自动蒸馏 / 全库启用 / 首次自动匹配 /
         工作区绑定 / 蒸馏模型覆盖。全部直接对应 snapshot 里的字段，改完刷新可见。 */
      const bool = (value) => value === true
      const toggle = (tag, label, checked, body) => h('label', { key: tag, style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, cursor: 'pointer' } },
        h('input', {
          type: 'checkbox', checked, disabled: busy !== '',
          onChange: (e) => void act(tag, { ...body, enabled: e.target.checked }),
        }), label)
      const distillVal = distillProv !== null
        ? { provider: distillProv, model: distillModel ?? '' }
        : (snap?.distillModelOverride ?? null)
      const advPanel = h('div', { style: { display: 'grid', gap: 10 } },
        h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 600 } }, t('memAdvBehavior')),
          toggle('distill', t('memAdvAutoDistill'), bool(snap?.autoDistillEnabled), { action: 'set-auto-distill' }),
          toggle('allSessions', t('memAdvAllSessions'), bool(snap?.allSessionsDirectoryEnabled), { action: 'set-all-sessions-enabled' }),
          toggle('firstTurn', t('memAdvFirstTurn'), bool(snap?.firstTurnAutoMatchEnabled), { action: 'set-first-turn-auto-match' })),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 600 } }, t('memAdvWsBind')),
          h('div', { style: styles.note }, t('memAdvWsBindHint')),
          toggle('wsBind', t('memAdvWsBindEnable'), bool(wsBind?.enabled ?? snap?.workspaceBindingEnabled), { action: '__wsbind' }),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('input', {
              value: wsKeyInput, onChange: (e) => setWsKeyInput(e.target.value),
              placeholder: t('memWsKeyPlaceholder'), style: { ...styles.input, flex: '1 1 200px' },
            }),
            h('select', { value: wsDirPick, onChange: (e) => setWsDirPick(e.target.value), style: styles.input },
              h('option', { value: '' }, t('memWsPickDir')),
              dirs.map((d) => h('option', { key: d.id, value: d.name }, d.name))),
            h('button', { style: btnSm, disabled: busy !== '', onClick: () => void wsAddBinding() }, t('memWsAdd'))),
          Object.keys(wsMap).length > 0
            ? h('div', { style: { display: 'grid', gap: 4 } },
                Object.entries(wsMap).flatMap(([k, v]) =>
                  (Array.isArray(v) ? v : []).map((dirName) => h('div', {
                    key: k + '|' + dirName,
                    style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5 },
                  },
                    h('span', { style: { flex: '1 1 auto', opacity: 0.8 } }, k.split('/').slice(-2).join('/') + ' → ' + dirName),
                    h('button', { style: { ...btnSm, padding: '1px 8px', fontSize: 11 }, disabled: busy !== '', onClick: () => void wsRemoveBinding(k, dirName) }, t('memDelete'))))))
            : h('div', { style: styles.note }, t('memWsEmpty'))),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 600 } }, t('memAdvDistillModel')),
          h('div', { style: styles.note }, t('memAdvDistillModelHint')),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            (() => {
              /* 与查询扩展同一数据源：useModelDirectory(ctx) → groups[].models[]。
                 有目录就用联动下拉；目录不可用（手机端/宿主未就绪）退回手输，不阻塞。 */
              const groups = Array.isArray(modelDir?.groups) ? modelDir.groups : []
              const cur = distillPick ?? distillVal ?? { provider: '', model: '' }
              if (groups.length === 0) {
                return [h('input', {
                  key: 'p', value: distillProv ?? cur.provider ?? '', placeholder: 'provider', disabled: busy !== '',
                  onChange: (e) => { setDistillProv(e.target.value); if (distillModel === null) setDistillModel(cur.model ?? '') },
                  style: { ...styles.input, width: 150 },
                }),
                h('input', {
                  key: 'm', value: distillModel ?? cur.model ?? '', placeholder: 'model', disabled: busy !== '',
                  onChange: (e) => { setDistillModel(e.target.value); if (distillProv === null) setDistillProv(cur.provider ?? '') },
                  style: { ...styles.input, flex: '1 1 200px' },
                })]
              }
              const curGroup = groups.find((g) => g.id === cur.provider) ?? null
              const models = Array.isArray(curGroup?.models) ? curGroup.models : []
              return [
                h('span', { key: 'lb', style: styles.note }, t('memAdvDistillPick')),
                h('select', {
                  key: 'p', value: cur.provider ?? '', disabled: busy !== '', style: styles.input,
                  onChange: (e) => {
                    const p = e.target.value
                    const g = groups.find((x) => x.id === p)
                    const first = Array.isArray(g?.models) ? String(g.models[0]?.id ?? '') : ''
                    setDistillPick({ provider: p, model: first })
                  },
                },
                  h('option', { value: '' }, '— provider —'),
                  groups.map((g) => h('option', { key: g.id, value: g.id }, g.name || g.id))),
                h('select', {
                  key: 'm', value: cur.model ?? '', disabled: busy !== '' || models.length === 0, style: { ...styles.input, flex: '1 1 180px' },
                  onChange: (e) => setDistillPick({ provider: cur.provider ?? '', model: e.target.value }),
                },
                  models.length === 0 ? h('option', { value: '' }, t('memAdvDistillPickProviderFirst')) : null,
                  models.map((m) => h('option', { key: m.id, value: m.id }, m.name || m.id))),
              ]
            })(),
            h('button', {
              style: btnSm, disabled: busy !== '',
              onClick: async () => {
                const p = (distillPick?.provider ?? distillProv ?? distillVal?.provider ?? '').trim()
                const m = (distillPick?.model ?? distillModel ?? distillVal?.model ?? '').trim()
                await act('distillModel', { action: 'set-distill-model', modelSelection: p && m ? { provider: p, model: m } : null })
                setDistillProv(null); setDistillModel(null); setDistillPick(null)
              },
            }, t('memSave')),
            h('button', {
              style: btnSm, disabled: busy !== '',
              onClick: async () => {
                await act('distillModel', { action: 'set-distill-model', modelSelection: null })
                setDistillProv(null); setDistillModel(null); setDistillPick(null)
              },
            }, t('memAdvClear'))),
          h('div', { style: styles.note },
            t('memAdvCurrent') + ': ' + (distillVal ? distillVal.provider + ' / ' + distillVal.model : t('memAdvNotSet')))),
        h('div', { style: { display: 'grid', gap: 6, borderTop: '1px solid color-mix(in srgb, currentColor 12%, transparent)', paddingTop: 8 } },
          h('div', { style: { fontSize: 12, fontWeight: 600 } }, t('memSessionBindTitle')),
          h('div', { style: styles.note }, t('memSessionBindHint')),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('input', {
              value: bindSession, onChange: (e) => setBindSession(e.target.value),
              placeholder: t('memSessionBindPlaceholder'), style: { ...styles.input, flex: '1 1 240px' },
            }),
            h('select', { value: bindDir, onChange: (e) => setBindDir(e.target.value), style: styles.input },
              h('option', { value: '' }, t('memWsPickDir')),
              dirs.map((d) => h('option', { key: d.id, value: d.id }, d.name))),
            h('button', { style: btnSm, disabled: busy !== '', onClick: () => void bindSessionToDir(true) }, t('memBind')),
            h('button', { style: btnSm, disabled: busy !== '', onClick: () => void bindSessionToDir(false) }, t('memUnbind')))))

      /* 运行状态（2026-12-11）：三个只读诊断，点按钮才发请求。
         返回结构不固定，统一按「键值摘要 + 原始 JSON 折叠」展示，不猜字段。 */
      const runDiag = async (kind) => {
        setBusy('diag'); setErr(''); setDiag(null); setDiagKind(kind)
        try {
          if (kind === 'activity') {
            const r = await fetch('/dsh-session-kit/memory/activity?limit=20')
            const d = await r.json().catch(() => ({}))
            if (!r.ok) throw new Error(d?.error ?? ('HTTP ' + r.status))
            setDiag(d?.value ?? d)
          } else {
            const d = await memoryCall({ action: kind === 'usage' ? 'usage-overview' : 'cleanup-report' })
            setDiag(d)
          }
        } catch (e) { setErr(String(e?.message ?? e)) }
        finally { setBusy('') }
      }
      const diagText = diag === null ? '' : (() => {
        try { return JSON.stringify(diag, null, 2) } catch { return String(diag) }
      })()
      const diagPanel = h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: styles.note }, t('memDiagHint')),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('button', { style: btnSm, disabled: busy !== '', onClick: () => void runDiag('usage') }, t('memDiagUsage')),
          h('button', { style: btnSm, disabled: busy !== '', onClick: () => void runDiag('cleanup') }, t('memDiagCleanup')),
          h('button', { style: btnSm, disabled: busy !== '', onClick: () => void runDiag('activity') }, t('memDiagActivity'))),
        (() => {
          if (diag === null) return null
          const line = (k, v) => h('div', { key: k, style: { display: 'flex', gap: 8, fontSize: 12 } },
            h('span', { style: { minWidth: 90, opacity: 0.65 } }, k), h('span', null, v))
          let body = null
          if (diagKind === 'usage') {
            const win = ['today', 'week', 'month', 'recent']
            const label = { today: t('memDiagToday'), week: t('memDiagWeek'), month: t('memDiagMonth'), recent: t('memDiagRecent') }
            body = h('div', { style: { display: 'grid', gap: 4 } },
              win.map((k) => {
                const w = diag?.[k]
                if (!w) return null
                const models = Array.isArray(w.models) ? w.models : []
                const top = models.slice(0, 3).map((x) => (x.key || '?') + ' ' + Number(x.tokens || 0).toLocaleString()).join(' · ')
                return line(label[k], Number(w.total || 0).toLocaleString() + (top ? '   (' + top + ')' : ''))
              }))
          } else if (diagKind === 'cleanup') {
            const never = Array.isArray(diag?.neverRecalled) ? diag.neverRecalled : []
            body = h('div', { style: { display: 'grid', gap: 4 } },
              line(t('memDiagActive'), String(diag?.activeCount ?? '-')),
              line(t('memDiagNeverRecalled'), String(never.length)),
              never.slice(0, 6).map((x, i) => h('div', { key: i, style: { fontSize: 11, opacity: 0.75, paddingLeft: 12 } },
                (x.directoryName || '-') + ' · ' + String(x.text ?? x.id ?? '').replace(/\s+/g, ' ').slice(0, 70))))
          } else {
            const items = Array.isArray(diag?.items) ? diag.items : []
            body = items.length === 0
              ? h('div', { style: styles.note }, t('memDiagEmpty'))
              : h('div', { style: { display: 'grid', gap: 3 } },
                  items.slice(0, 10).map((x, i) => h('div', { key: i, style: { fontSize: 11, opacity: 0.8 } },
                    new Date(Number(x.createdAt ?? x.at ?? 0)).toLocaleString() + ' · ' + String(x.kind ?? x.summary ?? '').slice(0, 70))))
          }
          return h('div', { style: { display: 'grid', gap: 8, padding: 8, borderRadius: 8, background: 'color-mix(in srgb, currentColor 5%, transparent)' } },
            body,
            h('details', { style: { fontSize: 11 } },
              h('summary', { style: { cursor: 'pointer', opacity: 0.6 } }, t('memDiagRaw') + ' (' + diagKind + ')'),
              h('pre', { style: { ...styles.log, maxHeight: 240, marginTop: 6 } }, diagText.slice(0, 20000))))
        })())

      return h('div', { style: { display: 'grid', gap: 10 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', paddingBottom: 8, borderBottom: '1px solid color-mix(in srgb, currentColor 10%, transparent)' } },
          h('div', { style: { fontWeight: 700, fontSize: 14 } }, t('memTitle')),
          h('span', { style: styles.note }, t('memStat')
            .replace('{n}', String(list.length))
            .replace('{total}', String(all.length))
            .replace('{dirs}', String(dirs.length)))),
        err !== '' ? h('div', { style: styles.err }, err) : null,
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
          h('input', { value: q, onChange: (e) => setQ(e.target.value), placeholder: t('memSearchPlaceholder'), style: { ...styles.input, flex: '1 1 200px' } }),
          h('select', { value: dirFilter, onChange: (e) => setDirFilter(e.target.value), style: styles.input },
            h('option', { value: '' }, t('memAllDirs')),
            dirs.map((d) => h('option', { key: d.id, value: d.id }, d.name + ' (' + String(Number(d.activeMemoryCount) || 0) + ')'))),
          h('label', { style: { ...styles.note, display: 'flex', gap: 4, alignItems: 'center', cursor: 'pointer' } },
            h('input', { type: 'checkbox', checked: showInactive, onChange: (e) => setShowInactive(e.target.checked) }),
            t('memShowInactive')),
          h('button', { style: btnSm, disabled: busy !== '', onClick: () => void load() }, t('memRefresh'))),
        Panel('list', t('memListTitle'), h('div', { style: { display: 'grid', gap: 8 } },
          list.length === 0
            ? h('div', { style: { ...styles.note, padding: '18px 0', textAlign: 'center' } }, t('memEmpty'))
            : pageList.map(rowOf)), t('memListSummary').replace('{n}', String(list.length))),
        selected.length > 0
          ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, padding: 8, borderRadius: 8, background: 'color-mix(in srgb, currentColor 6%, transparent)' } },
              h('span', null, t('memMergeTitle').replace('{n}', String(selected.length))),
              h('button', {
                style: btnSm, disabled: busy !== '' || selected.length < 2,
                onClick: async () => {
                  await act('merge', { action: 'supersede-memories', keepId: selected[0], ids: selected })
                  setSelected([])
                },
              }, t('memMergeToFirst')),
              h('button', { style: btnSm, onClick: () => setSelected([]) }, t('memMergeClear')))
          : null,
        list.length > 0
          ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, paddingTop: 2 } },
              h('button', { style: btnSm, disabled: curPage <= 1, onClick: () => setPage(curPage - 1) }, t('memPagerPrev')),
              h('span', { style: styles.note }, t('memPagerInfo').replace('{page}', String(curPage)).replace('{total}', String(totalPages))),
              h('button', { style: btnSm, disabled: curPage >= totalPages, onClick: () => setPage(curPage + 1) }, t('memPagerNext')),
              h('span', { style: { flex: 1 } }),
              h('span', { style: styles.note }, t('memPagerSize')),
              h('select', {
                value: String(pageSize), style: styles.input,
                onChange: (e) => { setPageSize(Number(e.target.value)); setPage(1) },
              },
                [10, 20, 50].map((n) => h('option', { key: n, value: String(n) }, String(n)))),
              h('input', {
                value: pageInput, placeholder: t('memPagerJump'), style: { ...styles.input, width: 64 },
                onChange: (e) => setPageInput(e.target.value),
                onKeyDown: (e) => {
                  if (e.key !== 'Enter') return
                  const n = Number(pageInput)
                  if (Number.isFinite(n)) setPage(Math.min(Math.max(1, Math.trunc(n)), totalPages))
                  setPageInput('')
                },
              }))
          : null,
        h('div', { style: { display: 'grid', gap: 8 } },
          Panel('new', t('memNew'), newPanel, null),
          Panel('dirs', t('memDirsTitle'), dirsPanel, String(dirs.length) + ' 个'),
          Panel('tags', t('memTagsTitle'), tagsPanel, String(tags.length) + ' 个'),
          Panel('sources', t('memSourcesTitle'), srcPanel),
          Panel('recall', t('memRecallTitle'), recallPanel),
          Panel('adv', t('memAdvTitle'), advPanel),
          Panel('diag', t('memDiagTitle'), diagPanel)))
    }

    /* ══════════════════════════════════════════════════════════════════
       SK 记忆 UI 整体搬入（2026-12-11）
       来源：dsh-session-kit/lib/client.js（MemoryManagementDialog 2157 行 +
       54 个辅助函数 + 16 个常量 + 273×2 条 i18n）。用户要求保留原交互。
       依赖处理：
         · dshDebugLog / DEBUG_LOG_ROUTE → 桩成 no-op（那是 SK 的诊断通道）
         · useSidebarEntries → 本地最小实现（组件内部读侧边栏入口显隐）
         · FileDoneOutlined → 内联 SVG 图标
       ══════════════════════════════════════════════════════════════════ */

    /* ── SK 诊断通道桩（no-op）── */
    const DEBUG_LOG_ROUTE = '/dsh-knowledge-sqlite/debug-log'
    function dshDebugLog() { /* 诊断通道不迁移：knowledge 不需要，保持静默 */ }

    /* ── 侧边栏入口 store（组件内部只读，用于决定是否显示某些块）── */
    const DEFAULT_SIDEBAR_ENTRIES = Object.freeze({ memoryVisible: true, archiveVisible: true, taskVisible: true })
    const sidebarEntriesSubscribers = new Set()
    let sidebarEntriesValue = DEFAULT_SIDEBAR_ENTRIES
    function useSidebarEntries() {
      return useSyncExternalStore(
        (subscriber) => { sidebarEntriesSubscribers.add(subscriber); return () => sidebarEntriesSubscribers.delete(subscriber) },
        () => sidebarEntriesValue,
        () => DEFAULT_SIDEBAR_ENTRIES,
      )
    }

    /* ── FileDoneOutlined 图标（SK 从 primitives 取，这里内联）── */
    function FileDoneOutlined({ size = 16, className } = {}) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', className, 'aria-hidden': 'true', style: { display: 'block' } },
        h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinejoin: 'round' }),
        h('path', { d: 'M14 2v6h6M9 15l2 2 4-4', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    /* ── SK 常量（16 个）── */
/* MEMORY_ROUTE (SK:6404) */
    const MEMORY_ROUTE = '/dsh-session-kit/memory';

/* MEMORY_STORAGE_ROUTE (SK:6405) */
    const MEMORY_STORAGE_ROUTE = '/dsh-session-kit/memory-storage';

/* DISTILL_SETTINGS_ROUTE (SK:6406) */
    const DISTILL_SETTINGS_ROUTE = '/dsh-session-kit/distill-settings';

/* MEMORY_WS_BINDING_ROUTE (SK:6407) */
    const MEMORY_WS_BINDING_ROUTE = '/dsh-session-kit/memory-workspace-binding';

/* WORKSPACES_ROUTE (SK:6413) */
    const WORKSPACES_ROUTE = '/dsh-session-kit/workspaces';

/* MEMORY_PAGE_SIZE (SK:6531) */
    const MEMORY_PAGE_SIZE = 30;
    /* 「标签」tab 自定义标签的分页大小。默认（预设）标签恒为置顶的固定 16 个，
       不参与分页计数——分页只切「非默认标签」那一段。 */

/* MEMORY_TAG_PAGE_SIZE (SK:6534) */
    const MEMORY_TAG_PAGE_SIZE = 50;

/* MEMORY_MIN_TEXT_LENGTH (SK:6535) */
    const MEMORY_MIN_TEXT_LENGTH = 6;

/* USAGE_PIE_COLORS (SK:8589) */
    const USAGE_PIE_COLORS = ['#4e7cff', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#e879f9', '#94a3b8'];

    /* 记忆用量环形图：SVG stroke-dasharray 分段，无第三方图表依赖 */

/* MEMORY_PRESET_TAG_ORDER (SK:8761) */
    const MEMORY_PRESET_TAG_ORDER = new Map([
      '日常生活',
      '用户画像',
      '用户偏好',
      '工作项目',
      '项目画像',
      '项目场景',
      '项目架构',
      '项目约束',
      '模块路径',
      '模块约束',
      '项目摘要',
      '模块摘要',
      '接口摘要',
      '接口约束',
      '排查记录',
      '决策记录'
    ].map((tag, index) => [tag, index]));

/* PINNED_SEARCH_ALIASES (SK:8829) */
    const PINNED_SEARCH_ALIASES = new Set(['固定召回', '固定记忆', '固定', 'pinned']);

/* MEMORY_STRUCTURED_FIELD_ALIASES (SK:8871) */
    const MEMORY_STRUCTURED_FIELD_ALIASES = Object.freeze({
      paths: ['位置', 'paths'],
      symbols: ['对象', 'symbols'],
      content: ['内容', 'content'],
      pitfall: ['踩坑', 'pitfall']
    });

/* MEMORY_STRUCTURED_KNOWN_KEYS (SK:8877) */
    const MEMORY_STRUCTURED_KNOWN_KEYS = new Set(Object.values(MEMORY_STRUCTURED_FIELD_ALIASES).flat());

/* MEMORY_STRUCTURED_BLOCKED_KEYS (SK:8878) */
    const MEMORY_STRUCTURED_BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/* MEMORY_STRUCTURED_META_FIELD_VALUES (SK:8879) */
    const MEMORY_STRUCTURED_META_FIELD_VALUES = new Set(['位置', '对象', '内容', '踩坑']);

/* MEMORY_LEGACY_FIELD_PATTERN (SK:8880) */
    const MEMORY_LEGACY_FIELD_PATTERN = /^(位置|对象|内容|踩坑)\s*[：:]\s?/;

    /* ── SK 记忆 UI 函数（55 个，含 MemoryManagementDialog）── */
/* MemoryIcon (SK:8268~8270) */
    function MemoryIcon({ size = 16, className } = {}) {
      return react.createElement(FileDoneOutlined, { size, className });
    }

/* memoryActivityElapsedText (SK:8401~8413) */
    function memoryActivityElapsedText(t, startedAt, nowTick) {
      void nowTick;
      const start = Number(startedAt);
      if (!Number.isFinite(start) || start <= 0) return '-';
      const totalSeconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      if (hours > 0) return t('memoryActivityDurationHours').replace('{h}', String(hours)).replace('{m}', String(minutes));
      if (minutes > 0) return t('memoryActivityDurationMinutes').replace('{m}', String(minutes)).replace('{s}', String(seconds));
      return t('memoryActivityDurationSeconds').replace('{s}', String(seconds));
    }

/* memoryArrays (SK:8469~8472) */
    function memoryArrays(value) {
      return Array.isArray(value) ? value : [];
    }

/* memoryStringArray (SK:8473~8476) */
    function memoryStringArray(value) {
      return memoryArrays(value).map((item) => String(item || '').trim()).filter(Boolean);
    }

/* memoryUrl (SK:8477~8480) */
    function memoryUrl(sessionId) {
      return sessionId ? `${MEMORY_ROUTE}?sessionId=${encodeURIComponent(String(sessionId))}` : MEMORY_ROUTE;
    }

/* memoryFetchSnapshot (SK:8481~8487) */
    async function memoryFetchSnapshot(sessionId) {
      const response = await fetch(memoryUrl(sessionId));
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
      return data.value || {};
    }

/* memoryActivityFetch (SK:8488~8496) */
    async function memoryActivityFetch(view, limit = 50, before) {
      const params = new URLSearchParams({ view, limit: String(limit) });
      if (before !== undefined && before !== null) params.set('before', String(before));
      const response = await fetch(`/dsh-session-kit/memory/activity?${params.toString()}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
      return data.value || { items: [], hasMore: false, nextBefore: null };
    }

/* memoryUsageOverviewFetch (SK:8497~8501) */
    async function memoryUsageOverviewFetch(sessionId) {
      const value = await memoryPostAction(sessionId, { action: 'usage-overview' });
      return value && typeof value === 'object' ? value : null;
    }

/* memoryActivityBadgeClass (SK:8502~8511) */
    function memoryActivityBadgeClass(status) {
      if (status === 'running') return ' dsh-session-kit-memory-activity-badge-running';
      if (status === 'success') return ' dsh-session-kit-memory-activity-badge-success';
      if (status === 'failed') return ' dsh-session-kit-memory-activity-badge-failed';
      return '';
    }

    /* 日志摘要：列表按两行省略，悬浮显示完整内容。
       原生 title 无法承载长文本与换行，故用自定义浮层；浮层位置按视口钳制，避免贴边溢出。
       收起带 140ms 延迟：指针从摘要移向浮层会经过间隙，若无延迟会立刻隐藏而无法阅读长文。 */

/* MemoryActivitySummary (SK:8512~8588) */
    function MemoryActivitySummary({ text, className }) {
      const [hover, setHover] = react.useState(false);
      const [truncated, setTruncated] = react.useState(false);
      const [position, setPosition] = react.useState(null);
      const anchorRef = react.useRef(null);
      const hideTimer = react.useRef(0);
      react.useLayoutEffect(() => {
        const anchor = anchorRef.current;
        if (!(anchor instanceof HTMLElement)) return undefined;
        const measure = () => {
          const next = anchor.scrollHeight > anchor.clientHeight + 1 || anchor.scrollWidth > anchor.clientWidth + 1;
          setTruncated(next);
          if (!next) {
            window.clearTimeout(hideTimer.current);
            setHover(false);
            setPosition(null);
          }
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
      }, [text]);
      const show = () => {
        if (!truncated) return;
        window.clearTimeout(hideTimer.current);
        setHover(true);
      };
      const scheduleHide = () => {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = window.setTimeout(() => { setHover(false); setPosition(null); }, 140);
      };
      react.useEffect(() => () => window.clearTimeout(hideTimer.current), []);
      react.useEffect(() => {
        if (!hover) return undefined;
        const place = () => {
          const anchor = anchorRef.current;
          if (!(anchor instanceof HTMLElement)) return;
          const rect = anchor.getBoundingClientRect();
          const width = Math.min(window.innerWidth * 0.5, Math.max(0, window.innerWidth - 24));
          const left = Math.max(12, (window.innerWidth - width) / 2);
          const below = rect.bottom + 8;
          setPosition({ left, top: below, width, maxHeight: Math.max(120, window.innerHeight - below - 12) });
        };
        place();
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        return () => {
          window.removeEventListener('scroll', place, true);
          window.removeEventListener('resize', place);
        };
      }, [hover]);
      /* 键盘聚焦给出与悬浮一致的提示，保持可访问性。 */
      return react.createElement('div', { className: `${className ?? ''} dsh-session-kit-memory-activity-summary-wrap`.trim() },
        react.createElement('div', {
          ref: anchorRef,
          className: 'dsh-session-kit-memory-activity-summary dsh-session-kit-memory-activity-summary-clamp',
          tabIndex: 0,
          onPointerEnter: show,
          onPointerLeave: scheduleHide,
          onFocus: show,
          onBlur: scheduleHide,
          'aria-describedby': truncated ? 'dsh-session-kit-memory-activity-summary-tooltip' : undefined,
          style: truncated ? undefined : { cursor: 'default' }
        }, text),
        hover && truncated && position !== null
          ? reactDom.createPortal(react.createElement('div', {
            className: 'dsh-session-kit-memory-activity-summary-popup',
            id: 'dsh-session-kit-memory-activity-summary-tooltip',
            role: 'tooltip',
            onPointerEnter: show,
            onPointerLeave: scheduleHide,
            style: { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px`, maxHeight: `${position.maxHeight}px` }
          }, text), document.body)
          : null
      );
    }

/* UsageDonut (SK:8592~8616) */
    function UsageDonut({ entries }) {
      const total = entries.reduce((sum, entry) => sum + entry.value, 0);
      if (!(total > 0)) return null;
      const segments = [];
      let accumulated = 0;
      for (const entry of entries) {
        const share = entry.value / total * 100;
        segments.push({ color: entry.color, dash: `${share} ${100 - share}`, offset: 25 - accumulated });
        accumulated += share;
      }
      return react.createElement('svg', { viewBox: '0 0 42 42', className: 'dsh-session-kit-memory-usage-donut', role: 'img' },
        react.createElement('circle', { cx: 21, cy: 21, r: 15.9155, fill: 'none', stroke: 'var(--dsw-alias-interactive-bg-hover)', strokeWidth: 7 }),
        segments.map((segment, index) => react.createElement('circle', {
          key: index,
          cx: 21,
          cy: 21,
          r: 15.9155,
          fill: 'none',
          stroke: segment.color,
          strokeWidth: 7,
          strokeDasharray: segment.dash,
          strokeDashoffset: segment.offset
        }))
      );
    }

/* memoryActivityKindLabel (SK:8617~8629) */
    function memoryActivityKindLabel(t, item) {
      const kind = String(item?.kind || '');
      const isMemoryKind = kind === 'memory_add' || kind === 'memory_update' || kind === 'memory_delete' || kind === 'directory_create' || kind === 'directory_update' || kind === 'directory_delete' || kind === 'tag_create' || kind === 'tag_update' || kind === 'tag_delete';
      const manualName = isMemoryKind ? t(`memoryActivityKind_${kind}`) || '' : '';
      if (item?.triggerKind === 'tool') return `${kind}${manualName ? ` ${manualName}` : ''}`;
      if (manualName) return manualName;
      if (kind === 'distill') {
        const trigger = item?.triggerKind === 'auto' ? '_auto' : '_manual';
        return t(`memoryActivityKind_${kind}${trigger}`) || t('memoryActivityKind_distill') || kind || '-';
      }
      return kind || '-';
    }

/* memoryPostAction (SK:8630~8642) */
    async function memoryPostAction(sessionId, payload) {
      const response = await fetch(MEMORY_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, ...payload })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error?.message || data.error || `HTTP ${response.status}`);
      return data.value || {};
    }

    /* ── 任务档案 HTTP 客户端 ── */

/* memoryErrorMessage (SK:8695~8715) */
    function memoryErrorMessage(t, reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      if (message === 'HTTP 404') return '记忆服务未加载，请重启 dsh web 后刷新页面。';
      if (message === 'directory-has-memories') return t('memoryProjectHasMemories');
      if (message === 'preset-tag-readonly') return '默认标签不能删除。';
      if (message === 'default-directory-readonly') return '默认项目不能改名或删除。';
      if (message === 'duplicate-memory') return '已存在相同内容的记忆。';
      if (message === 'invalid-memory-text') return t('memoryInvalidText');
       if (message === 'invalid-memory-json') return t('memoryInvalidJson');
      return message;
    }

    /* 目录选择：按可用性依次尝试，返回绝对路径或 null（用户取消）。
       1) 桌面壳原生选择器：Windows 下由 dsh-plugin-desktop 安装
          window.__DSH_DESKTOP_PICK_DIRECTORY__（走 /_dsh/desktop/pick-directory）；
          macOS 下 preload 暴露 __DSH_DIRECTORY_PICKER__.pick()。
       2) 官方 seam ctx.uiWorkspace.pickDirectory()：仅在组合挂载了 native
          后端时可用；当前组合是 browse 后端，调用会抛
          "needs the native capability"。因此它只能作为兜底，且失败不能
          覆盖前面更可靠通道的结果。
       全部不可用时抛错，由调用方提示用户手动填写路径。 */

/* pickAnyDirectory (SK:8716~8724) */
    async function pickAnyDirectory(seamPick) {
      const desktopPick = globalThis.__DSH_DESKTOP_PICK_DIRECTORY__;
      if (typeof desktopPick === 'function') return await desktopPick();
      const nativePicker = globalThis.__DSH_DIRECTORY_PICKER__;
      if (nativePicker !== undefined && typeof nativePicker.pick === 'function') return await nativePicker.pick();
      if (typeof seamPick === 'function') return await seamPick();
      throw new Error('NO_DIRECTORY_PICKER');
    }

/* memoryFormatTime (SK:8725~8731) */
    function memoryFormatTime(value) {
      const time = Number(value);
      if (!Number.isFinite(time) || time <= 0) return '';
      const date = new Date(time);
      return Number.isFinite(date.getTime()) ? date.toLocaleString() : '';
    }

/* memoryStatusLabel (SK:8732~8735) */
    function memoryStatusLabel(t, status) {
      return status === 'active' ? t('memoryActivated') : t('memoryDeactivated');
    }

/* memoryCreationMethodLabel (SK:8736~8746) */
    function memoryCreationMethodLabel(t, method) {
      switch (method) {
        case 'manual': return t('memoryCreationMethodManual');
        case 'auto-distill': return t('memoryCreationMethodAutoDistill');
        case 'manual-distill': return t('memoryCreationMethodManualDistill');
        case 'memory_add': return t('memoryCreationMethodMemoryAdd');
        case 'import': return t('memoryCreationMethodImport');
        default: return t('memoryCreationMethodUnknown');
      }
    }

/* memoryUsageText (SK:8747~8752) */
    function memoryUsageText(t, usage) {
      const total = Number(usage?.totalTokens ?? 0);
      if (!Number.isFinite(total) || total <= 0) return t('memoryDistillUsageUnknown');
      return t(usage?.estimated === true ? 'memoryDistillUsageEstimated' : 'memoryDistillUsage').replace('{total}', String(total));
    }

/* fillTemplate (SK:8753~8756) */
    function fillTemplate(template, values) {
      return Object.entries(values || {}).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value ?? '')), String(template || ''));
    }

/* memorySafeArray (SK:8757~8760) */
    function memorySafeArray(value) {
      return Array.isArray(value) ? value : [];
    }

/* memoryTagStatus (SK:8780~8783) */
    function memoryTagStatus(tag) {
      return tag?.status === 'inactive' ? 'inactive' : 'active';
    }

/* memoryOrderedTags (SK:8784~8796) */
    function memoryOrderedTags(value) {
      return [...memorySafeArray(value)].sort((left, right) => {
        const leftPreset = left?.preset === true;
        const rightPreset = right?.preset === true;
        if (leftPreset !== rightPreset) return leftPreset ? -1 : 1;
        if (leftPreset && rightPreset) return (MEMORY_PRESET_TAG_ORDER.get(left?.name) ?? 999) - (MEMORY_PRESET_TAG_ORDER.get(right?.name) ?? 999);
        const leftStatus = memoryTagStatus(left);
        const rightStatus = memoryTagStatus(right);
        if (leftStatus !== rightStatus) return leftStatus === 'active' ? -1 : 1;
        return String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' });
      });
    }

/* memoryTime (SK:8797~8802) */
    function memoryTime(value) {
      return memoryFormatTime(value) || '-';
    }

    /* 记忆卡片标签 chips：完整显示每个标签（不截断），容器 flex-wrap 自动换行；
       无标签时返回占位符文本。 */

/* memoryTagChips (SK:8803~8808) */
    function memoryTagChips(memory, t, createElement) {
      const tags = memoryStringArray(memory?.tags);
      if (tags.length === 0) return createElement('span', { className: 'dsh-session-kit-memory-meta-tags-empty' }, '-');
      return tags.map((tag) => createElement('span', { key: tag, className: 'dsh-session-kit-memory-meta-tag-chip', title: tag }, tag));
    }

/* memoryCompactTokens (SK:8809~8817) */
    function memoryCompactTokens(value) {
      const number = Math.round(Number(value));
      if (!Number.isSafeInteger(number) || number < 0) return undefined;
      const scaled = (candidate) => candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10);
      if (number < 1000) return String(number);
      if (number < 1000000) return `${scaled(number / 1000)}K`;
      return `${scaled(number / 1000000)}M`;
    }

/* memoryItemUsageText (SK:8818~8828) */
    function memoryItemUsageText(memory, t) {
      const usage = memory?.distillUsage;
      if (usage === undefined || usage === null || typeof usage !== 'object') return t('memoryDistillUsageUnknown');
      const total = memoryCompactTokens(usage.totalTokens);
      if (total === undefined) return t('memoryDistillUsageUnknown');
      return fillTemplate(t(usage.estimated === true ? 'memoryDistillUsageEstimated' : 'memoryDistillUsage'), { total });
    }

    /* 固定召回的搜索别名：搜索"固定召回"/"固定记忆"时只返回固定记忆。
       放在 substring 匹配之前：这两个词几乎不会出现在正文里，作为筛选语义更自然；
       其他关键词仍走正文/目录/标签的常规匹配。 */

/* memoryMatches (SK:8830~8842) */
    function memoryMatches(memory, search) {
      const needle = String(search || '').trim().toLocaleLowerCase();
      if (!needle) return true;
      if (PINNED_SEARCH_ALIASES.has(needle)) return memory?.pinned === true;
      return [
        memory?.text,
        memory?.directoryName,
        memory?.sourceSessionId,
        memory?.sourceSessionTitle,
        ...memoryStringArray(memory?.tags)
      ].filter(Boolean).join('\n').toLocaleLowerCase().includes(needle);
    }

/* memoryEditorNeedsJson (SK:8843~8847) */
    function memoryEditorNeedsJson(text) {
      const raw = String(text ?? '').trim();
      return /^[{[]/.test(raw) || /代码|插件|仓库|文件|路径|函数|方法|组件|class|css|接口|API|action|route|endpoint|slot|hook|事件|参数|返回|实现|修改|修复|优化|新增|调整|重构|排查|位置：|对象：|内容：|踩坑：|[A-Za-z]:\\|\.[cm]?[jt]sx?\b/i.test(raw);
    }

/* memoryEditorJsonValid (SK:8848~8870) */
    function memoryEditorJsonValid(text) {
      const raw = String(text ?? '').trim();
      if (raw === '') return false;
      try {
        const value = JSON.parse(raw);
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
        const field = (...keys) => keys.find((key) => Object.prototype.hasOwnProperty.call(value, key));
        const pathsKey = field('位置', 'paths');
        const symbolsKey = field('对象', 'symbols');
        const contentKey = field('内容', 'content');
        const pitfallKey = field('踩坑', 'pitfall');
        if (pathsKey === undefined || symbolsKey === undefined || contentKey === undefined) return false;
        if (!Array.isArray(value[pathsKey]) || !value[pathsKey].every((item) => typeof item === 'string')) return false;
        if (!Array.isArray(value[symbolsKey]) || !value[symbolsKey].every((item) => typeof item === 'string')) return false;
        if (typeof value[contentKey] !== 'string') return false;
        return pitfallKey === undefined || typeof value[pitfallKey] === 'string';
      } catch {
        return false;
      }
    }

    /* 结构化记忆字段别名与旧的“位置/对象/内容/踩坑”行前缀格式共用同一套键名，
       美化格式只做确定性转换：字段边界必须来自 JSON 结构本身或行前缀，不做猜测。 */

/* memoryPlainText (SK:8882~8885) */
    function memoryPlainText(value) {
      return typeof value === 'string' ? value.replace(/\u0000/g, '').trim() : '';
    }

/* memoryUniqTextList (SK:8886~8895) */
    function memoryUniqTextList(items) {
      const list = [];
      for (const item of Array.isArray(items) ? items : []) {
        const text = memoryPlainText(item).replace(/\s+/g, ' ').trim();
        if (text === '' || MEMORY_STRUCTURED_META_FIELD_VALUES.has(text) || list.includes(text)) continue;
        list.push(text);
      }
      return list;
    }

/* memoryUniqPathList (SK:8896~8905) */
    function memoryUniqPathList(items) {
      const list = [];
      for (const item of Array.isArray(items) ? items : []) {
        const text = memoryPlainText(item).replace(/[，。；;、,]+$/u, '').replace(/[\\/]+$/, '').trim();
        if (text === '' || MEMORY_STRUCTURED_META_FIELD_VALUES.has(text) || list.includes(text)) continue;
        list.push(text);
      }
      return list;
    }

/* memoryStructuredFieldValue (SK:8906~8913) */
    function memoryStructuredFieldValue(value, field) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      for (const key of MEMORY_STRUCTURED_FIELD_ALIASES[field] ?? []) {
        if (Object.prototype.hasOwnProperty.call(value, key)) return value[key];
      }
      return undefined;
    }

/* memoryStructuredExtras (SK:8914~8919) */
    function memoryStructuredExtras(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
      return Object.fromEntries(Object.entries(value).filter(([key]) => !MEMORY_STRUCTURED_KNOWN_KEYS.has(key) && !MEMORY_STRUCTURED_BLOCKED_KEYS.has(key)));
    }

    /* 字段校验与服务端 structuredMemoryFields 同规则：位置/对象为字符串数组，内容为字符串，踩坑可选字符串。 */

/* memoryStructuredFields (SK:8920~8938) */
    function memoryStructuredFields(value) {
      const pathsValue = memoryStructuredFieldValue(value, 'paths');
      const symbolsValue = memoryStructuredFieldValue(value, 'symbols');
      const contentValue = memoryStructuredFieldValue(value, 'content');
      const pitfallValue = memoryStructuredFieldValue(value, 'pitfall');
      if (!Array.isArray(pathsValue) || !pathsValue.every((item) => typeof item === 'string')) return undefined;
      if (!Array.isArray(symbolsValue) || !symbolsValue.every((item) => typeof item === 'string')) return undefined;
      if (typeof contentValue !== 'string') return undefined;
      if (pitfallValue !== undefined && typeof pitfallValue !== 'string') return undefined;
      return {
        paths: memoryUniqPathList(pathsValue),
        symbols: memoryUniqTextList(symbolsValue),
        content: memoryPlainText(contentValue),
        pitfall: pitfallValue === undefined ? '' : memoryPlainText(pitfallValue),
        extra: memoryStructuredExtras(value)
      };
    }

    /* 规范正文：固定中文 key 顺序，2 空格缩进，保留未知字段（剔除原型污染键）。 */

/* memoryStructuredBody (SK:8939~8954) */
    function memoryStructuredBody(fields) {
      const body = {
        '位置': fields.paths,
        '对象': fields.symbols,
        '内容': fields.content,
        '踩坑': fields.pitfall
      };
      for (const [key, value] of Object.entries(fields.extra ?? {})) {
        if (MEMORY_STRUCTURED_KNOWN_KEYS.has(key) || MEMORY_STRUCTURED_BLOCKED_KEYS.has(key)) continue;
        body[key] = value;
      }
      return JSON.stringify(body, null, 2);
    }

    /* 旧行前缀正文：三行体（位置/对象/内容）与历史四行体（踩坑在内容前或后），内容可多行。
       字段名只在首次出现时开新字段，因此正文里再次出现的“位置：”等按字面文本留在当前字段内。 */

/* memoryLegacyFields (SK:8955~8995) */
    function memoryLegacyFields(text) {
      const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
      const values = {};
      const order = [];
      let current = null;
      for (const line of lines) {
        const match = line.match(MEMORY_LEGACY_FIELD_PATTERN);
        /* 字段名只在首次出现时开新字段：正文里再次出现的“位置：”等按字面文本续行。 */
        if (match !== null && values[match[1]] === undefined) {
          current = match[1];
          order.push(current);
          values[current] = line.slice(match[0].length);
          continue;
        }
        if (current === null) {
          if (line.trim() !== '') return undefined;
          continue;
        }
        values[current] = `${values[current]}\n${line}`;
      }
      /* 只接受 位置 → 对象 → 内容 的历史顺序，踩坑可缺席、可位于内容前或后。 */
      if (values['位置'] === undefined || values['对象'] === undefined || values['内容'] === undefined) return undefined;
      if (order.indexOf('位置') > order.indexOf('对象') || order.indexOf('对象') > order.indexOf('内容')) return undefined;
      const listValue = (raw) => {
        const value = memoryPlainText(raw);
        if (value === '' || /^[-—－]+$/.test(value)) return [];
        return memoryUniqTextList(value.split(/[，,、;；|]+/u));
      };
      const textValue = (raw) => {
        const value = memoryPlainText(raw);
        return /^[-—－]+$/.test(value) ? '' : value;
      };
      return {
        paths: listValue(values['位置']),
        symbols: listValue(values['对象']),
        content: textValue(values['内容']),
        pitfall: values['踩坑'] === undefined ? '' : textValue(values['踩坑']),
        extra: {}
      };
    }

/* memoryStripCodeFence (SK:8996~9001) */
    function memoryStripCodeFence(text) {
      const value = memoryPlainText(text);
      const fenced = value.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
      return fenced ? fenced[1].trim() : value;
    }

/* memoryJsonObjectSlice (SK:9002~9008) */
    function memoryJsonObjectSlice(text) {
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      return start >= 0 && end > start ? text.slice(start, end + 1) : undefined;
    }

    /* 以下四个修复步骤只处理“不改变字段边界”的语法损坏，任何一步失败即放弃该候选。 */

/* memoryStripTrailingCommas (SK:9009~9012) */
    function memoryStripTrailingCommas(text) {
      return text.replace(/,(\s*[}\]])/g, '$1');
    }

/* memoryEscapeJsonNewlines (SK:9013~9032) */
    function memoryEscapeJsonNewlines(text) {
      let out = '';
      let inDouble = false;
      for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (inDouble) {
          if (char === '\\') { out += char + (text[index + 1] ?? ''); index += 1; continue; }
          if (char === '"') { inDouble = false; out += char; continue; }
          if (char === '\n') { out += '\\n'; continue; }
          if (char === '\r') continue;
          if (char === '\t') { out += '\\t'; continue; }
          out += char;
          continue;
        }
        if (char === '"') inDouble = true;
        out += char;
      }
      return inDouble ? undefined : out;
    }

/* memoryNormalizeJsonQuotes (SK:9033~9059) */
    function memoryNormalizeJsonQuotes(text) {
      const source = text.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
      let out = '';
      let inDouble = false;
      let inSingle = false;
      for (let index = 0; index < source.length; index += 1) {
        const char = source[index];
        if (inDouble) {
          if (char === '\\') { out += char + (source[index + 1] ?? ''); index += 1; continue; }
          if (char === '"') inDouble = false;
          out += char;
          continue;
        }
        if (inSingle) {
          if (char === '\\') { out += char + (source[index + 1] ?? ''); index += 1; continue; }
          if (char === "'") { inSingle = false; out += '"'; continue; }
          out += char === '"' ? '\\"' : char;
          continue;
        }
        if (char === '"') { inDouble = true; out += char; continue; }
        if (char === "'") { inSingle = true; out += '"'; continue; }
        out += char;
      }
      return inSingle ? undefined : out;
    }

    /* 仅对结构化字段名的裸 key 补引号，且只在字符串外部生效。 */

/* memoryQuoteBareJsonKeys (SK:9060~9085) */
    function memoryQuoteBareJsonKeys(text) {
      let out = '';
      let inDouble = false;
      for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (inDouble) {
          if (char === '\\') { out += char + (text[index + 1] ?? ''); index += 1; continue; }
          if (char === '"') inDouble = false;
          out += char;
          continue;
        }
        if (char === '"') { inDouble = true; out += char; continue; }
        if (char === '{' || char === ',') {
          out += char;
          const match = text.slice(index + 1).match(/^(\s*)([^\s:,"'{}[\]]+)(\s*):/);
          if (match !== null && MEMORY_STRUCTURED_KNOWN_KEYS.has(match[2])) {
            out += `${match[1]}"${match[2]}"${match[3]}:`;
            index += match[0].length;
          }
          continue;
        }
        out += char;
      }
      return out;
    }

/* memoryParseStructuredFields (SK:9086~9092) */
    function memoryParseStructuredFields(text) {
      const value = JSON.parse(text);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      return memoryStructuredFields(value);
    }

    /* 严格 JSON → 去 code fence/外围说明 → 有限修复组合，逐级尝试，全部失败即认为不可安全修复。 */

/* memoryStructuredFieldsFromJsonText (SK:9093~9129) */
    function memoryStructuredFieldsFromJsonText(text) {
      const source = memoryPlainText(text);
      if (source === '') return undefined;
      const fenced = memoryStripCodeFence(source);
      const bases = [fenced];
      const sliced = memoryJsonObjectSlice(fenced);
      if (sliced !== undefined && sliced !== fenced) bases.push(sliced);
      for (const base of bases) {
        try {
          const fields = memoryParseStructuredFields(base);
          if (fields !== undefined) return fields;
        } catch {}
      }
      const repairs = [memoryStripTrailingCommas, memoryNormalizeJsonQuotes, memoryEscapeJsonNewlines, memoryQuoteBareJsonKeys];
      for (const base of bases) {
        for (let mask = 1; mask < (1 << repairs.length); mask += 1) {
          let value = base;
          for (let bit = 0; bit < repairs.length; bit += 1) {
            if ((mask & (1 << bit)) === 0) continue;
            const transformed = repairs[bit](value);
            if (transformed === undefined) { value = undefined; break; }
            value = transformed;
          }
          if (value === undefined) continue;
          try {
            const fields = memoryParseStructuredFields(value);
            if (fields !== undefined) return fields;
          } catch {}
        }
      }
      return undefined;
    }

    /* 美化格式主入口：返回 status = formatted | already | not-applicable | failed。
       formatted 才携带新正文；failed 表示看起来是 JSON 但无法安全修复，调用方保留原文。
       只做两类确定性转换：旧“位置/对象/内容”行前缀 → JSON；损坏 JSON → 修复。
       普通文本（含代码/项目类裸文本）不改写，避免靠猜测补出位置/对象字段。 */

/* memoryBeautifyBody (SK:9130~9143) */
    function memoryBeautifyBody(text) {
      const trimmed = memoryPlainText(text);
      if (trimmed === '') return { status: 'not-applicable' };
      const structured = memoryStructuredFieldsFromJsonText(trimmed);
      if (structured !== undefined) {
        const body = memoryStructuredBody(structured);
        return body === trimmed ? { status: 'already' } : { status: 'formatted', text: body };
      }
      const legacy = memoryLegacyFields(trimmed);
      if (legacy !== undefined) return { status: 'formatted', text: memoryStructuredBody(legacy) };
      if (/^[{[]/.test(trimmed)) return { status: 'failed' };
      return { status: 'not-applicable' };
    }

/* memoryPagination (SK:9144~9156) */
    function memoryPagination(items, page, pageSize = MEMORY_PAGE_SIZE) {
      const list = memorySafeArray(items);
      const pageCount = Math.max(1, Math.ceil(list.length / pageSize));
      const safePage = Math.min(Math.max(1, Number(page) || 1), pageCount);
      const start = (safePage - 1) * pageSize;
      return {
        items: list.slice(start, start + pageSize),
        page: safePage,
        pageCount,
        total: list.length
      };
    }

/* MemorySelect (SK:9157~9272) */
    function MemorySelect({ value, options, disabled, placeholder, ariaLabel, onChange, searchable = false, searchPlaceholder }) {
      const [open, setOpen] = react.useState(false);
      const [query, setQuery] = react.useState('');
      const rootRef = react.useRef(null);
      const searchInputRef = react.useRef(null);
      const normalizedOptions = memorySafeArray(options).map((option) => ({
        ...option,
        id: String(option.value)
      }));
      const selected = normalizedOptions.find((option) => option.id === String(value));
      /* composed =「provider / model」完整展示；未提供时退回 label。 */
      const label = selected?.composed || selected?.label || placeholder || '';
      const trimmedQuery = query.trim().toLowerCase();
      const visibleOptions = !searchable || trimmedQuery === ''
        ? normalizedOptions
        : normalizedOptions.filter((option) => String(option.label ?? '').toLowerCase().includes(trimmedQuery));
      react.useEffect(() => {
        if (!open) {
          setQuery('');
          return;
        }
        const onPointerDown = (event) => {
          if (!(event.target instanceof Node)) return;
          if (rootRef.current?.contains(event.target) === true) return;
          setOpen(false);
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open]);
      react.useEffect(() => {
        if (!open || !searchable) return;
        const id = typeof window !== 'undefined' ? window.requestAnimationFrame(() => searchInputRef.current?.focus()) : 0;
        return () => {
          if (typeof window !== 'undefined') window.cancelAnimationFrame(id);
        };
      }, [open, searchable]);
      const selectOption = (option) => {
        if (option.disabled) return;
        setOpen(false);
        onChange?.(option.value);
      };
      return react.createElement('span', { ref: rootRef, className: 'dsh-session-kit-memory-select-root' },
        react.createElement(primitives.Button, {
          variant: 'outline',
          size: 'md',
          disabled,
          className: 'dsh-session-kit-memory-select-button',
          onClick: () => {
            if (!disabled) setOpen((current) => !current);
          },
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-label': ariaLabel || placeholder || label
        },
          react.createElement('span', { className: 'dsh-session-kit-memory-select-label', title: label }, label),
          react.createElement('span', { className: `dsh-session-kit-memory-select-chevron${open ? ' dsh-session-kit-memory-select-chevron-open' : ''}`, 'aria-hidden': 'true' }, react.createElement(primitives.IconChevronDownOutlineRegular, { size: 14 }))
        ),
        open && react.createElement('div', { className: 'dsh-session-kit-memory-select-panel', role: 'menu' },
          searchable && react.createElement('div', { className: 'dsh-session-kit-memory-select-search' },
            react.createElement('span', { className: 'dsh-session-kit-memory-select-search-icon', 'aria-hidden': 'true' }, react.createElement(primitives.IconSearchOutlineRegular, { size: 14 })),
            react.createElement('input', {
              ref: searchInputRef,
              type: 'text',
              className: 'dsh-session-kit-memory-select-search-input',
              value: query,
              placeholder: searchPlaceholder || placeholder || '',
              'aria-label': searchPlaceholder || ariaLabel || placeholder || '',
              onChange: (event) => setQuery(event.currentTarget.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && visibleOptions.length > 0 && !visibleOptions[0].disabled) {
                  event.preventDefault();
                  selectOption(visibleOptions[0]);
                }
              },
              onClick: (event) => event.stopPropagation(),
              onPointerDown: (event) => event.stopPropagation()
            })
          ),
          visibleOptions.length === 0
            ? react.createElement('div', { className: 'dsh-session-kit-memory-select-empty' }, '—')
            : (() => {
              /* 分组渲染：连续同 group 的选项归为一节，节前插组头（provider 名）。 */
              const sections = [];
              for (const option of visibleOptions) {
                const group = typeof option.group === 'string' && option.group !== '' ? option.group : '';
                const last = sections[sections.length - 1];
                if (last === undefined || last.group !== group) sections.push({ group, items: [option] });
                else last.items.push(option);
              }
              return sections.map((section) => react.createElement(react.Fragment, { key: section.group || '__ungrouped__' },
                section.group !== '' && react.createElement('div', { className: 'dsh-session-kit-memory-select-group-label' }, section.group),
                section.items.map((option) => react.createElement('button', {
                  key: option.id,
                  type: 'button',
                  role: 'menuitem',
                  disabled: option.disabled,
                  className: 'dsh-session-kit-memory-select-option',
                  'data-selected': option.id === selected?.id || undefined,
                  onClick: () => selectOption(option)
                },
                  react.createElement('span', { className: 'dsh-session-kit-memory-select-option-label', title: option.composed || option.label }, option.label),
                  option.id === selected?.id && react.createElement(primitives.IconCheckOutlineRegular, { size: 16 })
                ))
              ));
            })()
        )
      );
    }

/* renderToggleSwitch (SK:9286~9291) */
    function renderToggleSwitch(enabled) {
      return react.createElement('span', { className: `dsh-session-kit-toggle-switch${enabled ? ' dsh-session-kit-toggle-switch-on' : ''}`, 'aria-hidden': 'true' },
        react.createElement('span', { className: 'dsh-session-kit-toggle-switch-knob' })
      );
    }

/* ModalTitleWithEntryToggle (SK:9292~9340) */
    function ModalTitleWithEntryToggle({ title, visible, onToggleVisible, label, hint }) {
      if (typeof onToggleVisible !== 'function') return title;
      const enabled = visible !== false;
      return react.createElement('span', { className: 'dsh-session-kit-modal-title' },
        react.createElement('span', { className: 'dsh-session-kit-modal-title-label' }, title),
        react.createElement(primitives.Tooltip, { label, side: 'bottom', delayMs: 500 },
          react.createElement(primitives.Button, {
            variant: 'outline',
            size: 'sm',
            className: 'dsh-session-kit-entry-visibility-toggle',
            'aria-pressed': enabled,
            'aria-label': label,
            title: label,
            onClick: () => { void Promise.resolve(onToggleVisible(!enabled)).catch(() => undefined); }
          }, renderToggleSwitch(enabled), react.createElement('span', null, label))
        ),
        /* 可选说明文字：仅任务弹窗传入，用于解释该开关之外的相关规则。 */
        typeof hint === 'string' && hint !== ''
          ? react.createElement('span', { className: 'dsh-session-kit-modal-title-hint' }, hint)
          : null
      );
    }

    /* 【临时诊断】面板级错误边界：孩子组件渲染/提交抛错时接住并落盘，
       防止宿主 SlotErrorBoundary 把整个 slot 条目废黜（abdicate）＝弹窗+侧边栏入口一起消失。
       与 index.js 的 DEBUG_LOG_ROUTE 一并清理。 */
    class DialogCrashBoundary extends react.Component {
      constructor(props) { super(props); this.state = { error: null }; }
      static getDerivedStateFromError(error) { return { error }; }
      componentDidCatch(error, info) {
        dshDebugLog('dialog-crash', {
          message: error instanceof Error ? error.message : String(error),
          stack: String(error?.stack ?? '').slice(0, 2000),
          componentStack: String(info?.componentStack ?? '').slice(0, 1500)
        });
      }
      render() {
        if (this.state.error) {
          const message = this.state.error instanceof Error ? this.state.error.message : String(this.state.error);
          return react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' },
            `记忆面板渲染出错（已捕获，入口保留）：${message}`);
        }
        return this.props.children;
      }
    }

    /* ── 提案审阅独立弹窗（2026-12-05 用户要求：像提示词修改那样单独弹出来，别堆在 tab 里）──
       左列：按动作分组的提案清单（名字 + 勾选）；右列：选中项全文/新旧对比/理由证据。
       底部：接受选中 / 拒绝选中 / 全部接受（低风险摘要类）。 */

/* DreamReviewDialog (SK:9341~9468) */
    function DreamReviewDialog({ open, onClose, api }) {
      const [detail, setDetail] = react.useState(null);
      const [selected, setSelected] = react.useState(() => new Set());
      const [activeId, setActiveId] = react.useState(null);
      const [busy, setBusy] = react.useState(false);
      const [notice, setNotice] = react.useState('');
      const [page, setPage] = react.useState(1);
      const [collapsed, setCollapsed] = react.useState(() => new Set());
      const PAGE_SIZE = 8;
      const load = react.useCallback(async () => {
        if (!api?.dreamId) return;
        setBusy(true);
        try {
          const value = await api.post('/detail', { id: api.dreamId });
          setDetail(value);
          const pending = (value.proposals ?? []).filter((p) => p.status === 'pending');
          setSelected(new Set(pending.map((p) => p.id)));
          setActiveId((pending[0] ?? value.proposals?.[0])?.id ?? null);
        } catch (reason) { setNotice(`加载失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setBusy(false); }
      }, [api?.dreamId]);
      react.useEffect(() => { if (open) void load(); }, [open, load]);
      const proposals = detail?.proposals ?? [];
      const pending = proposals.filter((p) => p.status === 'pending');
      const active = proposals.find((p) => p.id === activeId) ?? null;
      const groups = {
        '摘要头（低风险，只写索引）': pending.filter((p) => p.action === 'summarize'),
        '地图/知识库（派生产物）': pending.filter((p) => p.action !== 'summarize' && ((p.tags ?? []).includes('项目地图') || (p.tags ?? []).includes('知识库体检'))),
        '改动与新建（逐条过目）': pending.filter((p) => p.action !== 'summarize' && !(p.tags ?? []).includes('项目地图') && !(p.tags ?? []).includes('知识库体检'))
      };
      const toggle = (id) => setSelected((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
      const run = async (kind) => {
        if (!api?.dreamId) return;
        const ids = [...selected];
        setBusy(true);
        try {
          await api.post(kind === 'accept' ? '/apply' : '/reject', { id: api.dreamId, ids });
          await load();
          setNotice(kind === 'accept' ? `已接受 ${ids.length} 条` : `已拒绝 ${ids.length} 条`);
        } catch (reason) { setNotice(`操作失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setBusy(false); }
      };
      const acceptSummaries = async () => {
        const ids = pending.filter((p) => p.action === 'summarize').map((p) => p.id);
        if (ids.length === 0) return;
        setBusy(true);
        try { await api.post('/apply', { id: api.dreamId, ids }); await load(); setNotice(`已接受 ${ids.length} 条摘要头`); }
        catch (reason) { setNotice(`操作失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setBusy(false); }
      };
      const rowOf = (p) => react.createElement('div', {
        key: p.id,
        className: 'dsh-session-kit-archive-row dsh-session-kit-archive-row-selectable' + (p.id === activeId ? ' dsh-session-kit-archive-row-selected' : ''),
        style: { cursor: 'pointer', padding: '8px 10px' },
        onClick: () => setActiveId(p.id)
      },
        react.createElement('input', { type: 'checkbox', className: 'dsh-session-kit-archive-select', checked: selected.has(p.id), disabled: p.status !== 'pending', onClick: (event) => event.stopPropagation(), onChange: () => toggle(p.id) }),
        react.createElement('div', { className: 'dsh-session-kit-archive-main' },
          react.createElement('div', { className: 'dsh-session-kit-archive-title' }, p.name || p.summary_head || p.target_memory_id || '（无名）'),
          react.createElement('div', { className: 'dsh-session-kit-archive-meta' },
            react.createElement('span', { className: 'dsh-session-kit-archive-meta-item' }, p.action),
            p.target_memory_id && react.createElement('span', { className: 'dsh-session-kit-archive-meta-item' }, p.target_memory_id.slice(0, 14)),
            p.status !== 'pending' && react.createElement('span', { className: 'dsh-session-kit-archive-meta-item' }, p.status)
          )
        ),
        p.status !== 'pending' && react.createElement('span', { className: `dsh-session-kit-memory-badge${p.status === 'accepted' ? ' ok' : ' bad'}` }, p.status === 'accepted' ? '已接受' : '已拒绝')
      );
      if (!open) return null;
      return react.createElement(primitives.Modal, {
        open,
        onClose,
        title: '整理提案审阅',
        closeLabel: '关闭',
        className: 'dsh-session-kit-memory-modal',
        children: react.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, height: 'min(72vh, 720px)' } },
          react.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            react.createElement('span', { style: { fontSize: 12, opacity: 0.75 } }, `待决 ${pending.length} 条 · 已选 ${selected.size}`),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || pending.length === 0, onClick: () => void acceptSummaries() }, '接受全部摘要头'),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || selected.size === 0, onClick: () => void run('accept') }, '接受选中'),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || selected.size === 0, onClick: () => void run('reject') }, '拒绝选中'),
            notice && react.createElement('span', { style: { fontSize: 12, color: 'var(--dsw-alias-state-business-primary)' } }, notice)
          ),
          react.createElement('div', { style: { flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr)', gap: 12 } },
            react.createElement('div', { style: { minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 6 } },
              Object.entries(groups).map(([title, rows]) => {
                if (rows.length === 0) return null;
                const isCollapsed = collapsed.has(title);
                const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
                const current = Math.min(page, pages);
                const slice = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
                return react.createElement('div', { key: title },
                  react.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', margin: '2px 0' }, onClick: () => setCollapsed((cur) => { const next = new Set(cur); if (next.has(title)) next.delete(title); else next.add(title); return next; }) },
                    react.createElement('span', { style: { fontSize: 12, fontWeight: 600, opacity: 0.85 } }, `${isCollapsed ? '▸' : '▾'} ${title}（${rows.length}）`)
                  ),
                  !isCollapsed && slice.map(rowOf),
                  !isCollapsed && pages > 1 && react.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '2px 0' } },
                    react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', disabled: current <= 1, onClick: () => setPage(current - 1) }, '‹'),
                    react.createElement('span', { style: { fontSize: 12, opacity: 0.7, minWidth: 60, textAlign: 'center' } }, `${current} / ${pages}`),
                    react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', disabled: current >= pages, onClick: () => setPage(current + 1) }, '›')
                  )
                );
              }),
              pending.length === 0 && react.createElement('div', { style: { opacity: 0.6, fontSize: 13 } }, '本场没有待决提案。')
            ),
            react.createElement('div', { style: { minHeight: 0, overflowY: 'auto', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 } },
              !active && react.createElement('div', { style: { opacity: 0.6, fontSize: 13 } }, '左侧选一条提案查看详情'),
              active && react.createElement(react.Fragment, null,
                react.createElement('div', { style: { fontWeight: 650, fontSize: 14 } }, active.name || active.summary_head || active.target_memory_id || '（无名）'),
                react.createElement('div', { style: { fontSize: 12, opacity: 0.7 } }, `动作：${active.action} · 状态：${active.status}${active.target_memory_id ? ` · 目标：${active.target_memory_id}` : ''}`),
                active.summary_head && react.createElement('div', { style: { fontSize: 12 } }, `摘要头：${active.summary_head}`),
                active.body && react.createElement('div', null,
                  react.createElement('div', { style: { fontSize: 12, opacity: 0.7, marginTop: 6 } }, '新内容'),
                  react.createElement('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', lineHeight: 1.6 } }, active.body)
                ),
                active.targetBody && react.createElement('div', null,
                  react.createElement('div', { style: { fontSize: 12, opacity: 0.7, marginTop: 6 } }, '旧内容（将被替换）'),
                  react.createElement('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', lineHeight: 1.6, textDecoration: 'line-through', opacity: 0.55 } }, active.targetBody)
                ),
                active.reason && react.createElement('div', { style: { fontSize: 12, opacity: 0.85, marginTop: 6 } }, `理由：${active.reason}`),
                active.evidence && react.createElement('div', { style: { fontSize: 12, opacity: 0.7 } }, `证据：${active.evidence}`),
                active.applied_error && react.createElement('div', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, `结果：${active.applied_error}`)
              )
            )
          )
        )
      });
    }

/* MemoryManagementDialog (SK:9469~11625) */
    function MemoryManagementDialog({ open, t, sessionId, onClose, getSessionTitle, getCurrentUserMessage, getModelSelection, getModelDirectory, updateSidebarEntries, pickDirectory }) {
      const sidebarEntries = useSidebarEntries();
      /* 【临时诊断】面板挂载/卸载 + open 变化探针：定位「添加固定渠道」后弹窗消失是谁卸载了谁。与 index.js 的 DEBUG_LOG_ROUTE 一并清理。 */
      react.useEffect(() => {
        dshDebugLog('mmd-mounted', {});
        return () => dshDebugLog('mmd-unmounted', { stack: String(new Error().stack ?? '').split('\n').slice(1, 6).join(' | ') });
      }, []);
      react.useEffect(() => {
        dshDebugLog('mmd-open', { open });
      }, [open]);
      const loadedOnceRef = react.useRef(false);
      const [snapshot, setSnapshot] = react.useState(null);
      /* snapshot 请求序号：避免弹窗打开时的旧 GET 晚于蒸馏 POST 返回，覆盖新快照。 */
      const snapshotRequestRef = react.useRef(0);
      const [loading, setLoading] = react.useState(false);
      const [busy, setBusy] = react.useState(false);
      const [busyAction, setBusyAction] = react.useState(null);
      const [error, setError] = react.useState(null);
      const [notice, setNotice] = react.useState(null);
      const [search, setSearch] = react.useState('');
      const [memoryTab, setMemoryTab] = react.useState('overview');
      const [usageOverview, setUsageOverview] = react.useState(null);
      const [usageLoading, setUsageLoading] = react.useState(false);
      const [usagePeriod, setUsagePeriod] = react.useState('today');
      /* 总览数值默认紧凑格式（K/M）：点击已选中的统计卡片在紧凑/原始间切换 */
      const [usageCompact, setUsageCompact] = react.useState(true);
      const formatUsageNumber = (value) => {
        const number = Math.round(Number(value) || 0);
        if (!usageCompact) return number.toLocaleString();
        if (number < 1000) return String(number);
        const scaled = number < 1000000 ? number / 1000 : number / 1000000;
        const suffix = number < 1000000 ? 'K' : 'M';
        const formatted = scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
        return `${formatted}${suffix}`;
      };
      const loadUsageOverview = react.useCallback(async () => {
        setUsageLoading(true);
        try {
          const value = await memoryUsageOverviewFetch(sessionId);
          setUsageOverview(value && typeof value === 'object' ? value : null);
        } catch {
          setUsageOverview(null);
        } finally {
          setUsageLoading(false);
        }
      }, [sessionId]);
      react.useEffect(() => {
        if (!open || memoryTab !== 'overview') return undefined;
        void loadUsageOverview();
        return undefined;
      }, [open, memoryTab, loadUsageOverview]);
      const [progressItems, setProgressItems] = react.useState([]);
      /* 本地秒级 tick：仅驱动"进行"卡片已耗时的重算走动，不发起任何网络请求；
         弹窗打开且"进行"页有活动时才启动。 */
      const [progressTick, setProgressTick] = react.useState(0);
      react.useEffect(() => {
        if (!open || memoryTab !== 'progress' || progressItems.length === 0) return undefined;
        const timer = window.setInterval(() => setProgressTick((value) => value + 1), 1000);
        return () => window.clearInterval(timer);
      }, [open, memoryTab, progressItems.length]);
      const [logItems, setLogItems] = react.useState([]);
      const [logBefore, setLogBefore] = react.useState(null);
      const [logHasMore, setLogHasMore] = react.useState(false);
      const [clearLogsOpen, setClearLogsOpen] = react.useState(false);
      const [memoryPages, setMemoryPages] = react.useState({ projects: 1, temporary: 1, memories: 1, tags: 1 });
      const [directoryFilter, setDirectoryFilter] = react.useState('all');
      const [newMemoryOpen, setNewMemoryOpen] = react.useState(false);
      const [newMemoryText, setNewMemoryText] = react.useState('');
      const [newMemoryNotice, setNewMemoryNotice] = react.useState(null);
      const [newMemoryDirectoryId, setNewMemoryDirectoryId] = react.useState('');
      const [newMemoryStatus, setNewMemoryStatus] = react.useState('active');
      const [newMemoryTagNames, setNewMemoryTagNames] = react.useState([]);
      /* 标签勾选区的过滤条件：新建/编辑各持一份，避免两边串味。 */
      const [newMemoryTagQuery, setNewMemoryTagQuery] = react.useState('');
      const [newMemoryTagOnlySelected, setNewMemoryTagOnlySelected] = react.useState(false);
      const [newDirectoryOpen, setNewDirectoryOpen] = react.useState(false);
      const [newDirectoryName, setNewDirectoryName] = react.useState('');
      const [newDirectoryRemark, setNewDirectoryRemark] = react.useState('');
      const [newTagOpen, setNewTagOpen] = react.useState(false);
      const [newTagName, setNewTagName] = react.useState('');
      const [projectEditor, setProjectEditor] = react.useState(null);
      const [editor, setEditor] = react.useState(null);
      const [editorTagQuery, setEditorTagQuery] = react.useState('');
      const [editorTagOnlySelected, setEditorTagOnlySelected] = react.useState(false);
      /* 编辑弹窗内的“美化格式”结果提示：只在本表单显示，不复用全局 notice/error 层。 */
      const [editorNotice, setEditorNotice] = react.useState(null);
      const [deleteTarget, setDeleteTarget] = react.useState(null);
      const [memoryInjectTarget, setMemoryInjectTarget] = react.useState(null);
      const [copiedDirectoryId, setCopiedDirectoryId] = react.useState(null);
      const directoryCopyTimer = react.useRef(0);
      /* 日志“删除记忆”条目旁的复制按钮：记录刚复制的日志 id 以显示勾选反馈。 */
      const [copiedLogId, setCopiedLogId] = react.useState(null);
      const logCopyTimer = react.useRef(0);
      const currentSessionId = String(sessionId || snapshot?.sessionId || '');
      const autoDistillEnabled = snapshot?.autoDistillEnabled === true;
      const allSessionsDirectoryEnabled = snapshot?.allSessionsDirectoryEnabled === true;
      const firstTurnAutoMatchEnabled = snapshot?.firstTurnAutoMatchEnabled === true;
      const memoryDirectoryPriority = (name) => name === 'default' ? 0 : 1;
      const directories = [...memorySafeArray(snapshot?.directories)].sort((left, right) => {
        const priorityDiff = memoryDirectoryPriority(left?.name) - memoryDirectoryPriority(right?.name);
        if (priorityDiff !== 0) return priorityDiff;
        return Number(right?.updatedAt || 0) - Number(left?.updatedAt || 0) || String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' });
      });
      const tags = memoryOrderedTags(snapshot?.tags);
      const activeTags = tags.filter((tag) => memoryTagStatus(tag) === 'active');
      const memories = memorySafeArray(snapshot?.memories);
      const directoryById = react.useMemo(() => new Map(directories.map((directory) => [directory.id, directory])), [directories]);
      const directoryOptions = directories.map((directory) => ({ value: directory.id, label: directory.name }));
      const tabItems = [
        { id: 'overview', label: t('memoryOverview') },
        { id: 'dream', label: '记忆整理' },
        { id: 'projects', label: t('memoryDirectories'), count: directories.length },
        { id: 'temporary', label: t('memoryEphemeral'), count: memories.filter((memory) => memory.persisted !== true).length },
        { id: 'memories', label: t('memoryItems'), count: memories.filter((memory) => memory.persisted === true).length },
        { id: 'tags', label: t('memoryTags'), count: tags.length },
        { id: 'progress', label: t('memoryProgress'), count: progressItems.length },
        { id: 'logs', label: t('memoryLogs') },
        { id: 'settings', label: t('memorySettings') }
      ];
      const [cleanupReport, setCleanupReport] = react.useState(null);
      const [cleanupBusy, setCleanupBusy] = react.useState(false);
      const loadCleanupReport = async () => {
        setCleanupBusy(true);
        try {
          const response = await fetch('/dsh-session-kit/memory/cleanup-report');
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error || `HTTP ${response.status}`);
          setCleanupReport(data.value ?? null);
        } catch (reason) { setError(`整理扫描失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setCleanupBusy(false); }
      };
      react.useEffect(() => {
        if (open && memoryTab === 'dream' && cleanupReport === null) void loadCleanupReport();
      }, [open, memoryTab]);
      const disableCleanupIds = async (ids) => {
        if (!Array.isArray(ids) || ids.length === 0 || cleanupBusy) return;
        if (!window.confirm(`确定停用选中的 ${ids.length} 条记忆吗？\n\n只退出自动召回，不删除正文；可以重新激活。`)) return;
        setCleanupBusy(true);
        try {
          await runAction({ action: 'bulk-set-memory-status', ids, status: 'inactive' }, t('memoryCleanupDone'));
          await loadCleanupReport();
        } finally { setCleanupBusy(false); }
      };
      const supersedeCleanupGroup = async (keepId, ids) => {
        if (cleanupBusy || !keepId || ids.length === 0) return;
        if (!window.confirm(`保留选中的新记忆，并停用其余 ${ids.length} 条旧记忆？\n\n旧记忆正文保留，并记录被哪条新记忆取代。`)) return;
        setCleanupBusy(true);
        try {
          await runAction({ action: 'supersede-memories', keepId, ids }, '已保留新记忆并停用旧记忆');
          await loadCleanupReport();
        } finally { setCleanupBusy(false); }
      };
      /* ── 记忆整理（dreaming）审阅卡：提案制离线整合。dry-run 不动库，逐条接受/拒绝才落库。── */
      const [dreamList, setDreamList] = react.useState(null);
      const [dreamDetail, setDreamDetail] = react.useState(null);
      const [dreamBusy, setDreamBusy] = react.useState(false);
      const [dreamInstructions, setDreamInstructions] = react.useState('');
      const [dreamSinceDays, setDreamSinceDays] = react.useState(3);
      const [dreamExpanded, setDreamExpanded] = react.useState(() => new Set());
      const [dreamSettingsDraft, setDreamSettingsDraft] = react.useState(null);
      const [dreamStats, setDreamStats] = react.useState(null);
      const [dreamSettingsOpen, setDreamSettingsOpen] = react.useState(false);
      /* 独立审阅弹窗（2026-12-05 用户要求：像提示词修改那样单独一页） */
      const [dreamReviewId, setDreamReviewId] = react.useState(null);
      const dreamPost = async (suffix, body) => {
        const response = await fetch(`/dsh-session-kit/memory/dreams${suffix}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok !== true) throw new Error(data.error?.message || data.error || `HTTP ${response.status}`);
        return data.value ?? null;
      };
      const dreamFetchList = async () => {
        setDreamBusy(true);
        try {
          const response = await fetch('/dsh-session-kit/memory/dreams');
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.message || data.error || `HTTP ${response.status}`);
          setDreamList(data.value ?? null);
          if (data.value?.settings) setDreamSettingsDraft(JSON.parse(JSON.stringify(data.value.settings)));
        } catch (reason) { setError(`记忆整理加载失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamFetchDetail = async (id) => {
        setDreamBusy(true);
        try { setDreamDetail(await dreamPost('/detail', { id })); }
        catch (reason) { setError(`提案加载失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamStart = async () => {
        setDreamBusy(true);
        try {
          await dreamPost('/', { instructions: dreamInstructions, sinceDays: dreamSinceDays });
          setDreamDetail(null);
          await dreamFetchList();
        } catch (reason) { setError(`发起整理失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      /* 对指定场次直接全部接受（独立于当前 dreamDetail）。 */
      const dreamApplyIdsFor = async (dreamId, ids) => {
        setDreamBusy(true);
        try {
          await dreamPost('/apply', { id: dreamId, ids });
          await dreamFetchList();
          if (dreamDetail?.dream?.id === dreamId) await dreamFetchDetail(dreamId);
        } catch (reason) { setError(`应用提案失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamApplyIds = async (ids) => {
        if (!dreamDetail) return;
        setDreamBusy(true);
        try {
          await dreamPost('/apply', { id: dreamDetail.dream.id, ids });
          await dreamFetchList();
          await dreamFetchDetail(dreamDetail.dream.id);
        } catch (reason) { setError(`应用提案失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamRejectIds = async (ids) => {
        if (!dreamDetail) return;
        setDreamBusy(true);
        try {
          await dreamPost('/reject', { id: dreamDetail.dream.id, ids });
          await dreamFetchList();
          await dreamFetchDetail(dreamDetail.dream.id);
        } catch (reason) { setError(`拒绝提案失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamDiscard = async (id) => {
        if (!window.confirm('放弃整场提案？提案留档可查，但不再应用。')) return;
        setDreamBusy(true);
        try {
          await dreamPost('/discard', { id });
          setDreamDetail(null);
          await dreamFetchList();
        } catch (reason) { setError(`放弃失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      const dreamSaveSettings = async () => {
        setDreamBusy(true);
        try {
          await dreamPost('/settings', dreamSettingsDraft);
          await dreamFetchList();
        } catch (reason) { setError(`保存设置失败：${reason instanceof Error ? reason.message : String(reason)}`); }
        finally { setDreamBusy(false); }
      };
      react.useEffect(() => {
        if (!open || memoryTab !== 'dream') return undefined;
        if (dreamList === null) void dreamFetchList();
        if (dreamStats === null) void dreamPost('/stats', {}).then((value) => setDreamStats(value ?? null)).catch(() => setDreamStats(false));
        const hasRunning = (dreamList?.running?.length ?? 0) > 0 || (dreamList?.dreams ?? []).some((item) => item.status === 'running' || item.status === 'pending');
        if (!hasRunning) return undefined;
        const timer = setInterval(() => { void dreamFetchList(); }, 3000);
        return () => clearInterval(timer);
      }, [open, memoryTab, dreamList]);
      const modelDirectory = react.useMemo(() => {
        try { return getModelDirectory?.(currentSessionId); } catch { return undefined; }
      }, [getModelDirectory, currentSessionId]);
      const modelDirectoryStore = modelDirectory?.store;
      const emptyDirectoryState = react.useMemo(() => ({ current: null, groups: [], status: 'idle', error: null }), []);
      const [modelDirectoryState, setModelDirectoryState] = react.useState(() => modelDirectoryStore?.getSnapshot?.() ?? emptyDirectoryState);
      const [distillModelDraft, setDistillModelDraft] = react.useState(undefined);
      react.useEffect(() => {
        const store = modelDirectory?.store;
        if (!store) { setModelDirectoryState(emptyDirectoryState); return undefined; }
        setModelDirectoryState(store.getSnapshot?.() ?? emptyDirectoryState);
        const unsubscribe = store.subscribe?.(() => setModelDirectoryState(store.getSnapshot?.() ?? emptyDirectoryState));
        if (modelDirectoryState.status === 'idle' && currentSessionId) void modelDirectory.load?.().catch(() => undefined);
        return typeof unsubscribe === 'function' ? unsubscribe : undefined;
      }, [modelDirectory, currentSessionId, emptyDirectoryState]);
      react.useEffect(() => {
        if (distillModelDraft !== undefined || snapshot === null) return;
        setDistillModelDraft(snapshot.distillModelOverride ?? modelDirectoryState.current ?? null);
      }, [snapshot, modelDirectoryState.current, distillModelDraft]);
      const [recallSettingsDraft, setRecallSettingsDraft] = react.useState(undefined);
      const recallSettingsDirtyRef = react.useRef(false);
      /* 记忆数据保存目录：与记忆库解耦的独立设置路由（存在 storageDomain，
         不在 memory.sqlite 内），因此单独加载，不随记忆快照走。 */
      const [storageDir, setStorageDir] = react.useState(null);
      const [storageDirDraft, setStorageDirDraft] = react.useState({ mode: 'default', customPath: '' });
      const [storageDirNotice, setStorageDirNotice] = react.useState(null);
      const [storageDirError, setStorageDirError] = react.useState(null);
      const [storagePicking, setStoragePicking] = react.useState(false);
      const [storageSaving, setStorageSaving] = react.useState(false);
      const loadStorageDir = react.useCallback(async () => {
        try {
          const response = await fetch(MEMORY_STORAGE_ROUTE);
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
          const value = data.value ?? {};
          setStorageDir(value);
          setStorageDirDraft({ mode: value.mode === 'custom' ? 'custom' : 'default', customPath: String(value.customPath || '') });
          setStorageDirError(null);
        } catch (reason) {
          setStorageDirError(`${t('memoryStorageFailed')}: ${memoryErrorMessage(t, reason)}`);
        }
      }, [t]);
      react.useEffect(() => {
        if (!open || memoryTab !== 'settings') return undefined;
        void loadStorageDir();
        return undefined;
      }, [open, memoryTab, loadStorageDir]);
      /* 工作区绑定（排他模式）：独立路由，不随记忆快照走。
         map 键=工作区路径（client 端先归一化再提交，与服务端同一把尺子），值=项目名[]。 */
      const [wsBinding, setWsBinding] = react.useState(null);
      const [wsWorkspaces, setWsWorkspaces] = react.useState([]);
      const [wsBindingBusy, setWsBindingBusy] = react.useState(false);
      const [wsBindingError, setWsBindingError] = react.useState(null);
      const wsKeyOf = (value) => String(value ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      const loadWsBinding = react.useCallback(async () => {
        try {
          const [bindingRes, workspacesRes] = await Promise.all([
            fetch(MEMORY_WS_BINDING_ROUTE),
            fetch(WORKSPACES_ROUTE)
          ]);
          const bindingData = await bindingRes.json().catch(() => ({}));
          if (!bindingRes.ok || bindingData.ok !== true) throw new Error(bindingData.error || `HTTP ${bindingRes.status}`);
          const workspacesData = await workspacesRes.json().catch(() => ({}));
          setWsBinding(bindingData.value ?? { enabled: false, map: {} });
          setWsWorkspaces(Array.isArray(workspacesData?.value?.workspaces) ? workspacesData.value.workspaces : []);
          setWsBindingError(null);
        } catch (reason) {
          setWsBindingError(`${t('memoryWsBindingLoadFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
        }
      }, [t]);
      react.useEffect(() => {
        if (!open || (memoryTab !== 'settings' && memoryTab !== 'projects')) return undefined;
        void loadWsBinding();
        return undefined;
      }, [open, memoryTab, loadWsBinding]);
      const saveWsBinding = react.useCallback(async (partial) => {
        setWsBindingBusy(true);
        setWsBindingError(null);
        try {
          const response = await fetch(MEMORY_WS_BINDING_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(partial)
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error || `HTTP ${response.status}`);
          setWsBinding(data.value ?? { enabled: false, map: {} });
        } catch (reason) {
          setWsBindingError(`${t('memoryWsBindingFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
        } finally {
          setWsBindingBusy(false);
        }
      }, [t]);
      /* 切换「项目 × 工作区」绑定：以归一化键重建整表（服务端归一化幂等，无漂移），
         本地先行 setState 再 POST（失败时错误提示，下次加载会对齐）。 */
      const toggleWsBinding = (projectName, rawWsKey) => {
        if (wsBindingBusy) return;
        const targetKey = wsKeyOf(rawWsKey);
        if (!targetKey || !projectName) return;
        const normalized = {};
        for (const [key, names] of Object.entries(wsBinding?.map ?? {})) {
          if (!Array.isArray(names)) continue;
          normalized[wsKeyOf(key)] = [...names];
        }
        const current = normalized[targetKey] ?? [];
        const nextNames = current.includes(projectName)
          ? current.filter((entry) => entry !== projectName)
          : [...current, projectName];
        if (nextNames.length > 0) normalized[targetKey] = nextNames;
        else delete normalized[targetKey];
        setWsBinding((prev) => ({ ...(prev ?? { enabled: false }), map: normalized }));
        void saveWsBinding({ map: normalized });
      };
      /* 蒸馏设置链条：独立路由，不随记忆快照走。 */
      const [distillSettings, setDistillSettings] = react.useState(null);
      const [distillSettingsDraft, setDistillSettingsDraft] = react.useState(null);
      const loadDistillSettings = react.useCallback(async () => {
        try {
          const response = await fetch(DISTILL_SETTINGS_ROUTE);
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
          const value = data.value ?? { chain: [{ type: 'session' }] };
          setDistillSettings(value);
          setDistillSettingsDraft(value);
        } catch (reason) {
          console.warn('[dsh-session-kit] loadDistillSettings failed:', reason);
        }
      }, []);
      const saveDistillSettings = async () => {
        if (!distillSettingsDraft) return;
        setBusy(true);
        setBusyAction('save-distill-settings');
        setError(null);
        setNotice(null);
        try {
          const response = await fetch(DISTILL_SETTINGS_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(distillSettingsDraft)
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error?.message || data.error || `HTTP ${response.status}`);
          setDistillSettings(data.value);
          setDistillSettingsDraft(data.value);
          setNotice(t('memorySaved'));
        } catch (reason) {
          setError(`${t('memoryFailed')}: ${memoryErrorMessage(t, reason)}`);
        } finally {
          setBusy(false);
          setBusyAction(null);
        }
      };
      /* [2026-11-27] 只在「本次弹窗打开后第一次进入设置 tab」时拉一次蒸馏设置。
         原来依赖 [open, memoryTab] 每次都拉：用户在设置里改完蒸馏链条、切去「日志」tab
         再切回来，loadDistillSettings 会立刻用服务端值覆盖 draft —— 改动无声丢失，
         点保存存回去的等于原值，表现就是「改了没用 / 事实上不可更改」。 */
      const distillLoadedRef = react.useRef(false);
      react.useEffect(() => {
        if (!open) {
          distillLoadedRef.current = false;
          return undefined;
        }
        if (memoryTab !== 'settings') return undefined;
        if (distillLoadedRef.current) return undefined;
        distillLoadedRef.current = true;
        void loadDistillSettings();
        return undefined;
      }, [open, memoryTab, loadDistillSettings]);
      react.useEffect(() => {
        if (snapshot?.recallSettings !== undefined && !recallSettingsDirtyRef.current) setRecallSettingsDraft(snapshot.recallSettings);
      }, [snapshot?.recallSettings]);
      const recallSettings = recallSettingsDraft ?? snapshot?.recallSettings ?? { mode: 'default', maxItems: 20, segments: { segment1: 5, segment2: 5, segment3: 5, segment4: 5 } };
      const recallCustomValid = recallSettings.mode !== 'custom' || (recallSettings.maxItems >= 8 && recallSettings.maxItems <= 20 && recallSettings.segments.segment1 >= 3 && recallSettings.segments.segment1 <= 5 && recallSettings.segments.segment2 >= 0 && recallSettings.segments.segment2 <= 5 && recallSettings.segments.segment3 >= 0 && recallSettings.segments.segment3 <= 5 && recallSettings.segments.segment4 >= 3);
      const setRecallMode = (mode) => {
        recallSettingsDirtyRef.current = true;
        if (mode === 'default') setRecallSettingsDraft({ mode, maxItems: 20, segments: { segment1: 5, segment2: 5, segment3: 5, segment4: 5 } });
        else if (mode === 'exclude-temporary') setRecallSettingsDraft({ mode, maxItems: 15, segments: { segment1: 5, segment2: 0, segment3: 5, segment4: 5 } });
        else setRecallSettingsDraft({ ...recallSettings, mode: 'custom' });
      };
      const setRecallNumber = (key, value) => {
        recallSettingsDirtyRef.current = true;
        const segments = { ...recallSettings.segments, [key]: Math.max(key === 'segment1' ? 3 : 0, Math.min(5, Math.trunc(Number(value) || 0))) };
        const segment4 = Math.max(0, recallSettings.maxItems - segments.segment1 - segments.segment2 - segments.segment3);
        setRecallSettingsDraft({ ...recallSettings, mode: 'custom', segments: { ...segments, segment4 } });
      };
      const setRecallMax = (value) => {
        recallSettingsDirtyRef.current = true;
        const previousMax = recallSettings.maxItems;
        const maxItems = Math.max(8, Math.min(20, Math.trunc(Number(value) || 8)));
        let segment2 = recallSettings.segments.segment2;
        let segment3 = recallSettings.segments.segment3;
        if (maxItems < previousMax) {
          /* 缩减总量时，20→15 优先从临时段2减，15→10 再从混合段3减。 */
          let reduction = previousMax - maxItems;
          const fromSegment2 = Math.min(reduction, segment2);
          segment2 -= fromSegment2;
          reduction -= fromSegment2;
          segment3 = Math.max(0, segment3 - Math.min(reduction, segment3));
        } else if (maxItems > previousMax) {
          /* 增加总量时按相反方向恢复：先补段3，再补段2。 */
          let addition = maxItems - previousMax;
          const toSegment3 = Math.min(addition, 5 - segment3);
          segment3 += toSegment3;
          addition -= toSegment3;
          segment2 += Math.min(addition, 5 - segment2);
        }
        if (maxItems <= 15) segment2 = 0;
        if (maxItems <= 10) segment3 = 0;
        const segments = { ...recallSettings.segments, segment2, segment3 };
        const segment4 = Math.max(0, maxItems - segments.segment1 - segment2 - segment3);
        setRecallSettingsDraft({ ...recallSettings, mode: 'custom', maxItems, segments: { ...segments, segment4 } });
      };
      const renderRecallSlider = (min, max, value, disabled, onChange, ariaLabel) => {
        const numericValue = Math.max(min, Math.min(max, Number(value) || min));
        return react.createElement('div', { className: `dsh-session-kit-memory-recall-slider${disabled ? ' dsh-session-kit-memory-recall-slider-disabled' : ''}` },
          react.createElement('input', {
            className: 'dsh-session-kit-memory-recall-slider-input',
            type: 'range',
            min,
            max,
            step: 1,
            value: numericValue,
            disabled,
            'aria-label': ariaLabel,
            'aria-valuemin': min,
            'aria-valuemax': max,
            'aria-valuenow': numericValue,
            onChange
          }),
          react.createElement('div', { className: 'dsh-session-kit-memory-recall-slider-track', 'aria-hidden': 'true' },
            Array.from({ length: max - min + 1 }, (_, index) => {
              const tick = min + index;
              const tickPercent = max === min ? 0 : (index / (max - min)) * 100;
              const state = tick === numericValue ? 'current' : 'upcoming';
              return react.createElement('span', { key: tick, className: `dsh-session-kit-memory-recall-slider-dot dsh-session-kit-memory-recall-slider-dot-${state}`, style: { left: `${tickPercent}%` } },
                state === 'current' ? react.createElement('span', { className: 'dsh-session-kit-memory-recall-slider-dot-inner' }) : null
              );
            })
          )
        );
      };
      const modelOptions = [
        { value: '', label: t('memoryFollowSessionModel') },
        ...memorySafeArray(modelDirectoryState.groups).flatMap((group) => memorySafeArray(group?.models).map((model) => ({
          value: JSON.stringify({ provider: group.id, model: model.id }),
          label: `${group.name || group.id} / ${model.name || model.id}`
        })))
      ];
      const draftModelValue = distillModelDraft?.provider && distillModelDraft?.model ? JSON.stringify({ provider: distillModelDraft.provider, model: distillModelDraft.model }) : '';
      const selectedModelGroup = memorySafeArray(modelDirectoryState.groups).find((group) => group.id === distillModelDraft?.provider);
      const selectedModel = memorySafeArray(selectedModelGroup?.models).find((model) => model.id === distillModelDraft?.model);
      const reasoningOptions = selectedModel?.reasoning ? [
        ...(selectedModel.reasoning.defaultEffort === undefined ? [{ value: '', label: t('memoryProviderDefault') }] : []),
        ...memorySafeArray(selectedModel.reasoning.efforts).map((effort) => ({ value: effort.id, label: effort.name || effort.id }))
      ] : [];
      const loadActivity = react.useCallback(async (view, before = null, append = false) => {
        try {
          const value = await memoryActivityFetch(view, 50, before);
          if (view === 'progress') {
            setProgressItems(memorySafeArray(value.items));
          } else {
            setLogItems((current) => append ? [...current, ...memorySafeArray(value.items)] : memorySafeArray(value.items));
            setLogBefore(value.nextBefore ?? null);
            setLogHasMore(value.hasMore === true);
          }
        } catch (reason) {
          setError(`${t('memoryFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
        }
      }, [t]);
      const load = react.useCallback(async () => {
        if (!open) return;
        const requestId = snapshotRequestRef.current + 1;
        snapshotRequestRef.current = requestId;
        setLoading(!loadedOnceRef.current);
        setError(null);
        try {
          const value = await memoryFetchSnapshot(sessionId);
          if (snapshotRequestRef.current !== requestId || !open) return;
          setSnapshot(value);
          loadedOnceRef.current = true;
        } catch (reason) {
          if (snapshotRequestRef.current !== requestId || !open) return;
          setError(`${t('memoryFailed')}: ${memoryErrorMessage(t, reason)}`);
        } finally {
          if (snapshotRequestRef.current === requestId) setLoading(false);
        }
      }, [open, sessionId, t]);
      const tokenCleanupStartedRef = react.useRef(false);
      react.useEffect(() => {
        if (!open) {
          tokenCleanupStartedRef.current = false;
          snapshotRequestRef.current += 1;
          return undefined;
        }
        if (tokenCleanupStartedRef.current) return undefined;
        tokenCleanupStartedRef.current = true;
        void memoryPostAction(sessionId, { action: 'cleanup-token-usage' })
          .then(() => Promise.all([
            load(),
            loadActivity('progress'),
            memoryTab === 'overview' ? loadUsageOverview() : Promise.resolve()
          ]))
          .catch(() => undefined);
        return undefined;
      }, [open, sessionId, load, loadActivity, loadUsageOverview, memoryTab]);
      react.useEffect(() => {
        void load();
      }, [load]);
      react.useEffect(() => {
        if (!open) return undefined;
        void loadActivity('progress');
      }, [open, loadActivity]);
      /* 切换 tab：collection 页签刷新共享 snapshot；progress 仍拉 activity 以触发
         服务端卡住活动清理；logs 由自己的 effect 拉取；settings 不额外请求。 */
      const firstMemoryTabRef = react.useRef(memoryTab);
      react.useEffect(() => {
        if (!open) {
          firstMemoryTabRef.current = memoryTab;
          return undefined;
        }
        if (firstMemoryTabRef.current === memoryTab) return undefined;
        firstMemoryTabRef.current = memoryTab;
        if (memoryTab === 'projects' || memoryTab === 'temporary' || memoryTab === 'memories' || memoryTab === 'tags' || memoryTab === 'overview') {
          void load();
        }
        void loadActivity('progress');
      }, [open, memoryTab, load, loadActivity]);
      /* 过期刷新：任一条目已耗时超过 ACTIVITY_STUCK_REFRESH_MS（与服务端兜底线同为
         6 分钟）时拉一次 progress 视图。拉取动作本身触发服务端 activitySnapshot 前置的
         reapStuckActivities，且服务端处理时刻必然不早于前端判定时刻，该条目必已过兜底
         线、随本次响应消失——一次请求解决。inFlight 防重入（秒级 tick 在请求返回前会
         反复满足条件）；多超时条目共享同一次拉取，服务端逐条清理、互不影响。 */
      const staleRefreshInFlightRef = react.useRef(false);
      const hasStuckActivity = react.useMemo(() => {
        const threshold = Date.now() - ACTIVITY_STUCK_REFRESH_MS;
        return progressItems.some((item) => Number(item?.startedAt ?? 0) > 0 && Number(item.startedAt) <= threshold);
      }, [progressItems, progressTick]);
      react.useEffect(() => {
        if (!open || !hasStuckActivity || staleRefreshInFlightRef.current) return undefined;
        staleRefreshInFlightRef.current = true;
        void loadActivity('progress').finally(() => { staleRefreshInFlightRef.current = false; });
        return undefined;
      }, [open, hasStuckActivity, loadActivity]);
      react.useEffect(() => {
        if (!open || memoryTab !== 'logs') return undefined;
        void loadActivity('logs');
      }, [open, memoryTab, loadActivity]);
      react.useEffect(() => {
        if (!open) return;
        setNotice(null);
        setError(null);
      }, [open]);
      react.useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 2600);
        return () => window.clearTimeout(timer);
      }, [notice]);
      react.useEffect(() => {
        if (!error) return;
        const timer = window.setTimeout(() => setError(null), 3000);
        return () => window.clearTimeout(timer);
      }, [error]);
      react.useEffect(() => () => window.clearTimeout(directoryCopyTimer.current), []);
      react.useEffect(() => () => window.clearTimeout(logCopyTimer.current), []);
      react.useEffect(() => {
        setMemoryPages({ projects: 1, temporary: 1, memories: 1, tags: 1 });
      }, [search]);
      const distillStatusText = (value) => {
        const status = value?.distill?.status;
        if (status === 'created') return value?.distill?.retry?.outcome === 'success' ? t('memoryDistillRetrySuccess') : t('memoryDistillDone');
        if (status === 'duplicate') return t('memoryDistillDuplicate');
        if (status === 'skipped' || status === 'failed') {
          const reasonKey = `memoryDistillReason${String(value.distill.reason || '').split('-').map((part) => part ? part[0].toUpperCase() + part.slice(1) : '').join('')}`;
          const reason = t(reasonKey) === reasonKey ? String(value.distill.reason || '') : t(reasonKey);
          return t(status === 'failed' ? 'memoryDistillFailed' : 'memoryDistillSkipped').replace('{reason}', reason);
        }
        return null;
      };
      /* 记忆数据目录：选目录 → 写入草稿；保存 → POST 设置。
         不改动记忆快照，只刷新本区块状态并给出重启提示。 */
      const chooseStorageDir = async () => {
        if (storagePicking || storageSaving || busy) return;
        setStoragePicking(true);
        setStorageDirError(null);
        setStorageDirNotice(null);
        try {
          const picked = await pickAnyDirectory(pickDirectory);
          if (typeof picked === 'string' && picked.length > 0) {
            setStorageDirDraft({ mode: 'custom', customPath: picked });
          }
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : String(reason);
          /* 无可用选择器：包括全部通道缺失，以及官方 seam 在当前组合
             （browse 后端）下抛出的 native capability 拒绝。这两种情况
             都不是"保存失败"，而是"本环境不支持弹窗选目录"，应引导手填。 */
          const noPicker = message === 'NO_DIRECTORY_PICKER' || message.includes('native capability');
          setStorageDirError(noPicker
            ? t('memoryStorageNoPicker')
            : `${t('memoryStorageFailed')}: ${memoryErrorMessage(t, reason)}`);
        } finally {
          setStoragePicking(false);
        }
      };
      const saveStorageDir = async () => {
        if (storageSaving || storagePicking || busy) return;
        const customPath = String(storageDirDraft.customPath || '').trim();
        if (storageDirDraft.mode === 'custom' && customPath.length === 0) {
          setStorageDirError(t('memoryStoragePathNotAbsolute'));
          return;
        }
        setStorageSaving(true);
        setStorageDirError(null);
        setStorageDirNotice(null);
        try {
          const response = await fetch(MEMORY_STORAGE_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ mode: storageDirDraft.mode, customPath })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) {
            const code = data.error?.code || data.error;
            if (code === 'memory-storage-path-not-absolute') throw new Error(t('memoryStoragePathNotAbsolute'));
            if (code === 'memory-storage-path-is-default') throw new Error(t('memoryStoragePathIsDefault'));
            if (code === 'memory-storage-path-not-a-directory') throw new Error(t('memoryStoragePathNotADirectory'));
            if (code === 'memory-storage-path-unusable') throw new Error(t('memoryStoragePathUnusable'));
            if (code === 'invalid-memory-storage-path' || code === 'invalid-memory-storage-mode') throw new Error(t('memoryStorageInvalid'));
            throw new Error(code || `HTTP ${response.status}`);
          }
          const value = data.value ?? {};
          setStorageDir(value);
          setStorageDirDraft({ mode: value.mode === 'custom' ? 'custom' : 'default', customPath: String(value.customPath || '') });
          setStorageDirNotice(value.restartRequired === true ? t('memoryStorageRestart') : t('memoryStorageNoRestart'));
        } catch (reason) {
          setStorageDirError(`${t('memoryStorageFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
        } finally {
          setStorageSaving(false);
        }
      };
      const runAction = async (payload, successText) => {
        if (busy) return null;
        const isDistillNow = payload?.action === 'distill-now';
        const optimisticActivityId = isDistillNow ? `local-activity-${Date.now()}-${Math.random().toString(36).slice(2)}` : null;
        if (optimisticActivityId !== null) {
          setProgressItems((current) => [...current, {
            id: optimisticActivityId,
            kind: 'distill',
            triggerKind: 'manual',
            status: 'running',
            sessionId: String(sessionId || ''),
            sessionTitle: getSessionTitle?.(sessionId) || '',
            summary: getCurrentUserMessage?.(sessionId) || '',
            startedAt: Date.now()
          }]);
        }
        setBusy(true);
        setBusyAction(payload?.action || 'action');
        setError(null);
        setNotice(null);
        try {
          const value = await memoryPostAction(sessionId, payload);
          setSnapshot(value);
          /* POST 返回快照先立即更新；再用受保护的 GET 确认服务端当前 ephemeral 状态，
             防止并发/后台蒸馏导致本地快照落后。 */
          void load();
          void loadActivity('progress');
          const distillNotice = isDistillNow ? distillStatusText(value) : null;
          const distillFailed = value?.distill?.status === 'failed' || value?.distill?.status === 'skipped';
          if (distillNotice && distillFailed) setError(distillNotice);
          else if (distillNotice) setNotice(distillNotice);
          else if (successText && !isDistillNow) setNotice(successText);
          return value;
        } catch (reason) {
          setError(`${t('memoryFailed')}: ${memoryErrorMessage(t, reason)}`);
          return null;
        } finally {
          if (optimisticActivityId !== null) setProgressItems((current) => current.filter((item) => item.id !== optimisticActivityId));
          setBusy(false);
          setBusyAction(null);
        }
      };
      const confirmClearLogs = async () => {
        setClearLogsOpen(false);
        const removed = await runAction({ action: 'clear-activity-logs' }, null);
        if (removed === null) return; /* 失败时 runAction 已置错误文案，保留现有列表 */
        setLogItems([]);
        setLogBefore(null);
        setLogHasMore(false);
        setNotice(fillTemplate(t('memoryLogsCleared'), { n: String(removed?.removed ?? 0) }));
      };
      const normalizedMemorySearch = String(search || '').trim().toLocaleLowerCase();
      const selectedDirectory = directoryById.get(directoryFilter);
      const visibleDirectories = directories.filter((directory) => {
        if (!normalizedMemorySearch) return true;
        return [directory.name, directory.id, typeof directory.remark === 'string' ? directory.remark : ''].filter(Boolean).join('\n').toLocaleLowerCase().includes(normalizedMemorySearch);
      });
      const memoryDirectoryMatchesFilter = (memory) => {
        if (directoryFilter === 'all') return true;
        if (directoryFilter === 'ephemeral') return memory.persisted !== true;
        return memory.directoryId === directoryFilter || memory.directoryName === selectedDirectory?.name;
      };
      const visibleTemporaryMemories = memories.filter((memory) => memory.persisted !== true && memoryDirectoryMatchesFilter(memory) && memoryMatches(memory, search));
      const visiblePersistedMemories = memories.filter((memory) => memory.persisted === true && memoryDirectoryMatchesFilter(memory) && memoryMatches(memory, search));
      const visibleTags = tags.filter((tag) => !normalizedMemorySearch || String(tag?.name || '').toLocaleLowerCase().includes(normalizedMemorySearch));
      /* 标签区分两段：默认（预设）标签恒为置顶的固定 16 个、不参与分页；
         自定义标签才是会被分页切分的那一段。 */
      const visiblePresetTags = visibleTags.filter((tag) => tag?.preset === true);
      const visibleCustomTags = visibleTags.filter((tag) => tag?.preset !== true);
      const projectPage = memoryPagination(visibleDirectories, memoryPages.projects);
      const temporaryPage = memoryPagination(visibleTemporaryMemories, memoryPages.temporary);
      const persistedPage = memoryPagination(visiblePersistedMemories, memoryPages.memories);
      const tagPage = memoryPagination(visibleCustomTags, memoryPages.tags, MEMORY_TAG_PAGE_SIZE);
      const setMemoryPage = (id, page) => setMemoryPages((current) => ({ ...current, [id]: page }));
      const toggleNewMemoryTag = (tagName) => {
        setNewMemoryTagNames((value) => {
          const tags = new Set(memoryStringArray(value));
          if (tags.has(tagName)) tags.delete(tagName);
          else tags.add(tagName);
          return [...tags];
        });
      };
      const createDirectory = async () => {
        if (newDirectoryName.trim() === '') {
          setError(t('renameEmpty'));
          return;
        }
        const value = await runAction({ action: 'create-directory', name: newDirectoryName, remark: newDirectoryRemark }, t('memorySaved'));
        if (value !== null) {
          setNewDirectoryName('');
          setNewDirectoryRemark('');
          setNewDirectoryOpen(false);
        }
      };
      const createTag = async () => {
        if (newTagName.trim() === '') {
          setError(t('renameEmpty'));
          return;
        }
        const value = await runAction({ action: 'create-tag', name: newTagName }, t('memorySaved'));
        if (value !== null) {
          setNewTagName('');
          setNewTagOpen(false);
        }
      };
      const beautifyNewMemoryText = () => {
        const result = memoryBeautifyBody(newMemoryText);
        if (result.status === 'failed') {
          setError(t('memoryBeautifyFailed'));
          setNewMemoryNotice(null);
          return;
        }
        setError(null);
        if (result.status === 'not-applicable') {
          setNewMemoryNotice(t('memoryBeautifySkipped'));
          return;
        }
        if (result.status === 'already') {
          setNewMemoryNotice(t('memoryBeautifyAlready'));
          return;
        }
        setNewMemoryText(result.text);
        setNewMemoryNotice(t('memoryBeautifyDone'));
      };
      const createMemory = async () => {
        if (newMemoryText.trim().length < MEMORY_MIN_TEXT_LENGTH) {
          setError(t('memoryInvalidText'));
          return;
        }
        if (!newMemoryDirectoryId) {
          setError(t('memoryNoDirectories'));
          return;
        }
        const value = await runAction({ action: 'create-memory', text: newMemoryText, directoryId: newMemoryDirectoryId, status: newMemoryStatus, tagNames: newMemoryTagNames }, t('memorySaved'));
        if (value !== null) {
          setNewMemoryText('');
          setNewMemoryNotice(null);
          setNewMemoryDirectoryId('');
          setNewMemoryStatus('active');
          setNewMemoryTagNames([]);
          setNewMemoryOpen(false);
        }
      };
      const openProjectEditor = (directory) => {
        setProjectEditor({
          directoryId: directory.id,
          name: directory.name || '',
          remark: typeof directory.remark === 'string' ? directory.remark : '',
          manualEnabled: directory.manualEnabled === true,
          protected: directory.protected === true,
          allSessionsForSession: directory.allSessionsForSession === true
        });
      };
      const saveProjectEditor = async () => {
        if (projectEditor === null) return;
        if (projectEditor.name.trim() === '') {
          setError(t('renameEmpty'));
          return;
        }
        const original = directoryById.get(projectEditor.directoryId);
        const value = await runAction({
          action: 'update-directory',
          directoryId: projectEditor.directoryId,
          name: projectEditor.protected ? original?.name || projectEditor.name : projectEditor.name,
          remark: projectEditor.remark
        }, t('memorySaved'));
        if (value === null) return;
        if (currentSessionId && original !== undefined && projectEditor.allSessionsForSession !== true && projectEditor.manualEnabled !== original.manualEnabled) {
          const enabledValue = await runAction({ action: 'set-session-directory', directoryId: projectEditor.directoryId, enabled: projectEditor.manualEnabled }, t('memorySaved'));
          if (enabledValue === null) return;
        }
        setProjectEditor(null);
      };
      const beginEdit = (memory) => {
        setEditorNotice(null);
        setEditor({
          memoryId: memory.id,
          persisted: memory.persisted === true,
          text: memory.text || '',
          status: memory.status === 'active' ? 'active' : 'inactive',
          directoryId: memory.directoryId || directories[0]?.id || '',
          tagNames: memoryStringArray(memory.tags),
          pinned: memory.pinned === true
        });
      };
      /* 美化格式：只改写编辑框文本，不触发保存；无法安全修复时保留原文并给出提示。 */
      const beautifyEditorText = () => {
        if (editor === null) return;
        const result = memoryBeautifyBody(editor.text);
        if (result.status === 'failed') {
          setError(t('memoryBeautifyFailed'));
          setEditorNotice(null);
          return;
        }
        setError(null);
        if (result.status === 'not-applicable') {
          setEditorNotice(t('memoryBeautifySkipped'));
          return;
        }
        if (result.status === 'already') {
          setEditorNotice(t('memoryBeautifyAlready'));
          return;
        }
        setEditor((current) => current && { ...current, text: result.text });
        setEditorNotice(t('memoryBeautifyDone'));
      };
      const toggleEditorTag = (tagName) => {
        setEditor((value) => {
          if (value === null) return value;
          const tags = new Set(memoryStringArray(value.tagNames));
          if (tags.has(tagName)) tags.delete(tagName);
          else tags.add(tagName);
          return { ...value, tagNames: [...tags] };
        });
      };
      const saveEditor = async () => {
        if (editor === null) return;
        if (memoryEditorNeedsJson(editor.text) && !memoryEditorJsonValid(editor.text)) {
          setError(t('memoryInvalidJson'));
          return;
        }
        if (editor.text.trim().length < MEMORY_MIN_TEXT_LENGTH) {
          setError(t('memoryInvalidText'));
          return;
        }
        const payload = editor.persisted
          ? { action: 'update-memory', memoryId: editor.memoryId, text: editor.text, status: editor.status, directoryId: editor.directoryId, tagNames: editor.tagNames, pinned: editor.pinned === true }
          : { action: 'update-memory', memoryId: editor.memoryId, text: editor.text, status: editor.status, tagNames: editor.tagNames };
        const value = await runAction(payload, t('memorySaved'));
        if (value !== null) {
          setEditor(null);
          setEditorNotice(null);
        }
      };
      const storeMemory = async (memory) => {
        const directoryId = memory.directoryId || (directoryFilter !== 'all' && directoryFilter !== 'ephemeral' ? directoryFilter : '') || directories[0]?.id || '';
        if (!directoryId) {
          setError(t('memoryNoDirectories'));
          return;
        }
        await runAction({ action: 'persist-memory', memoryId: memory.id, directoryId, status: memory.status === 'active' ? 'active' : 'inactive', tagNames: memoryStringArray(memory.tags) }, t('memoryStored'));
      };
      const toggleMemoryStatus = (memory) => {
        void runAction({ action: 'update-memory', memoryId: memory.id, status: memory.status === 'active' ? 'inactive' : 'active' }, t('memorySaved'));
      };
      /* 卡片上的固定注入开关：切换只改 pinned，不动正文/标签/目录。
         只认布尔取反，避免 undefined（老快照缺字段）被当成「已开启」而误关。 */
      const toggleMemoryPinned = (memory) => {
        void runAction({ action: 'update-memory', memoryId: memory.id, pinned: memory.pinned !== true }, t('memorySaved'));
      };
      const toggleTagStatus = (tag) => {
        if (tag?.preset === true) return;
        const nextStatus = memoryTagStatus(tag) === 'active' ? 'inactive' : 'active';
        void runAction({ action: 'set-tag-status', tagId: tag.id, status: nextStatus }, t('memorySaved'));
      };
      const copyDirectoryId = async (directory) => {
        try {
          await navigator.clipboard?.writeText?.(directory.id);
          setCopiedDirectoryId(directory.id);
          setNotice(t('memoryCopied'));
          window.clearTimeout(directoryCopyTimer.current);
          directoryCopyTimer.current = window.setTimeout(() => setCopiedDirectoryId(null), 1600);
        } catch {
          setError(`${t('memoryFailed')}: ${directory.id}`);
        }
      };
      const renderSwitch = renderToggleSwitch;
      /* 复制“删除记忆”日志的正文（完整内容已写入日志，这里复制的就是完整摘要）。 */
      const copyLogSummary = async (item) => {
        const text = String(item?.summary ?? '');
        if (text === '') {
          setError(t('memoryLogCopyEmpty'));
          return;
        }
        try {
          await navigator.clipboard?.writeText?.(text);
          setCopiedLogId(item.id);
          setNotice(t('memoryLogCopied'));
          window.clearTimeout(logCopyTimer.current);
          logCopyTimer.current = window.setTimeout(() => setCopiedLogId(null), 1600);
        } catch {
          setError(`${t('memoryFailed')}: ${t('memoryLogCopy')}`);
        }
      };
      const renderDirectory = (directory) => {
        const copied = copiedDirectoryId === directory.id;
        return react.createElement('article', { key: directory.id, className: 'dsh-session-kit-memory-directory-card' },
          react.createElement('div', { className: 'dsh-session-kit-memory-row-head' },
            react.createElement('button', { type: 'button', className: 'dsh-session-kit-memory-link-title', title: directory.name, disabled: busy, onClick: () => openProjectEditor(directory) }, directory.name),
            react.createElement('span', { className: 'dsh-session-kit-memory-count', title: t('memoryProjectCountHelp') }, `${directory.activeMemoryCount || 0}/${directory.memoryCount || 0}`),
            react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', className: `dsh-session-kit-memory-directory-copy${copied ? ' dsh-session-kit-memory-directory-copy-copied' : ''}`, icon: copied ? react.createElement(primitives.IconCheckOutlineRegular, { size: 14 }) : react.createElement(primitives.IconCopyOutlineRegular, { size: 14 }), disabled: busy, onClick: () => void copyDirectoryId(directory), title: copied ? t('memoryCopied') : t('memoryCopyProjectId'), 'aria-label': copied ? t('memoryCopied') : t('memoryCopyProjectId') })
          ),
          /* 项目备注：仅非空时渲染（老数据/未填写不占位）；两行省略，悬浮 title 显示全文。 */
          typeof directory.remark === 'string' && directory.remark !== '' && react.createElement('div', {
            className: 'dsh-session-kit-memory-directory-remark',
            title: directory.remark
          }, directory.remark),
          wsBinding !== null && wsWorkspaces.length > 0 && react.createElement('div', { className: 'dsh-session-kit-memory-directory-workspaces', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '8px 0' } },
            react.createElement('span', { className: 'dsh-session-kit-memory-muted', style: { fontSize: 12 } }, '注入到工作区：'),
            wsWorkspaces.map((ws) => {
              const projectName = String(directory.name ?? '');
              const bound = Object.entries(wsBinding?.map ?? {}).some(([key, names]) => wsKeyOf(key) === wsKeyOf(ws?.key) && Array.isArray(names) && names.includes(projectName));
              return react.createElement(primitives.Button, {
                key: String(ws?.key ?? ws?.title ?? ''),
                variant: 'outline', size: 'sm', disabled: wsBindingBusy,
                style: bound ? { background: 'color-mix(in srgb, currentColor 18%, transparent)' } : undefined,
                title: bound ? '已选择：在此工作区注入；点击取消' : '未选择：点击在此工作区注入',
                onClick: () => toggleWsBinding(projectName, ws?.key)
              }, String(ws?.title ?? ws?.key ?? ''));
            })
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-card-actions' },
            react.createElement('span', { className: 'dsh-session-kit-memory-directory-statuses' },
              directory.enabledForSession && react.createElement('span', { className: 'dsh-session-kit-memory-badge dsh-session-kit-memory-badge-active' }, t('memoryProjectActive')),
              directory.protected && react.createElement('span', { className: 'dsh-session-kit-memory-badge' }, t('memoryProjectProtected'))
            ),
            react.createElement(primitives.Button, {
              variant: 'outline',
              size: 'sm',
              className: 'dsh-session-kit-memory-manual-toggle-button',
              disabled: busy || !currentSessionId || directory.allSessionsForSession === true,
              'aria-pressed': directory.manualEnabled === true,
              'aria-label': directory.manualEnabled ? t('memoryManualOn') : t('memoryManualOff'),
              onClick: () => void runAction({ action: 'set-session-directory', directoryId: directory.id, enabled: !directory.manualEnabled }, t('memorySaved'))
            }, renderSwitch(directory.manualEnabled === true), react.createElement('span', null, directory.manualEnabled ? t('memoryManualOn') : t('memoryManualOff'))),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy, onClick: () => openProjectEditor(directory) }, t('memoryEdit')),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', className: 'dsh-session-kit-memory-danger-button', disabled: busy, title: Number(directory.memoryCount || 0) > 0 ? t('memoryProjectHasMemories') : undefined, onClick: () => setDeleteTarget({ type: 'directory', id: directory.id, title: directory.name }) }, t('memoryDelete'))
          )
        );
      };
      const renderTag = (tag) => {
        const active = memoryTagStatus(tag) === 'active';
        return react.createElement('span', { key: tag.id, className: `dsh-session-kit-memory-tag-chip${active ? '' : ' dsh-session-kit-memory-tag-chip-inactive'}` },
          react.createElement(primitives.Button, {
            variant: 'outline',
            className: 'dsh-session-kit-memory-auto-distill-button dsh-session-kit-memory-tag-toggle-button',
            disabled: busy || tag.preset === true,
            'aria-pressed': active,
            'aria-label': active ? t('memoryActivated') : t('memoryDeactivated'),
            title: active ? t('memoryActivated') : t('memoryDeactivated'),
            onClick: () => toggleTagStatus(tag)
          }, renderSwitch(active), react.createElement('span', { className: 'dsh-session-kit-memory-tag-chip-label', title: tag.name }, tag.name)),
          !tag.preset && react.createElement(primitives.Button, {
            variant: 'outline',
            className: 'dsh-session-kit-memory-tag-delete-button',
            icon: react.createElement(primitives.IconCloseOutlineRegular, { size: 14 }),
            disabled: busy,
            onClick: () => setDeleteTarget({ type: 'tag', id: tag.id, title: tag.name }),
            title: `${t('memoryDelete')} ${tag.name}`,
            'aria-label': `${t('memoryDelete')} ${tag.name}`
          })
        );
      };
      /* 标签勾选区的默认可见上限：超出后只显示提示，靠搜索/仅显示已选收敛。
         不改成滚动容器，避免弹窗内出现第二条独立滚动条。 */
      const TAG_CHECK_VISIBLE_LIMIT = 30;
      /* 标签勾选区（新建/编辑共用）：标题行是「标签（可多选）」+ 搜索框 + 仅显示已选。
         返回值拆成 { head, list }，由调用方放进各自的 label 里；这样标签多时
         头部行仍贴着标题，不会把搜索框推到几十行标签下面。 */
      const renderTagChecks = (selectedNames, toggle, query, setQuery, onlySelected, setOnlySelected) => {
        const selected = memoryStringArray(selectedNames);
        const normalizedQuery = String(query || '').trim().toLocaleLowerCase();
        const matched = activeTags.filter((tag) => {
          if (onlySelected && !selected.includes(tag.name)) return false;
          if (normalizedQuery !== '' && !String(tag?.name || '').toLocaleLowerCase().includes(normalizedQuery)) return false;
          return true;
        });
        const visible = matched.slice(0, TAG_CHECK_VISIBLE_LIMIT);
        const head = react.createElement('div', { className: 'dsh-session-kit-memory-tag-picker-head' },
          react.createElement('span', { className: 'dsh-session-kit-memory-tag-picker-label' }, t('memorySelectTags')),
          react.createElement('input', {
            type: 'search',
            className: 'dsh-session-kit-memory-tag-picker-search',
            value: query,
            disabled: busy || activeTags.length === 0,
            placeholder: t('memorySearchTags'),
            onChange: (event) => setQuery(event.currentTarget.value),
            'aria-label': t('memorySearchTags')
          }),
          react.createElement('label', { className: 'dsh-session-kit-memory-tag-picker-only' },
            react.createElement('input', {
              type: 'checkbox',
              checked: onlySelected,
              disabled: busy || activeTags.length === 0,
              onChange: () => setOnlySelected(!onlySelected)
            }),
            react.createElement('span', null, t('memoryOnlySelectedTags'))
          )
        );
        let list;
        if (activeTags.length === 0) list = react.createElement('div', { className: 'dsh-session-kit-memory-muted' }, t('memoryTagsEmpty'));
        else if (matched.length === 0) list = react.createElement('div', { className: 'dsh-session-kit-memory-muted' }, t('memoryNoMatches'));
        else list = react.createElement('div', { className: 'dsh-session-kit-memory-checks' },
          visible.map((tag) => react.createElement('label', { key: tag.id, className: 'dsh-session-kit-memory-check' },
            react.createElement('input', { type: 'checkbox', checked: selected.includes(tag.name), disabled: busy, onChange: () => toggle(tag.name) }),
            react.createElement('span', null, tag.name)
          )),
          /* 截断提示按剩余条数显示（而非总数-30），这样搜索收敛后提示会同步变小。 */
          matched.length > visible.length && react.createElement('div', { className: 'dsh-session-kit-memory-checks-more' },
            fillTemplate(t('memoryMoreTagsHint'), { rest: String(matched.length - visible.length) }))
        );
        return { head, list };
      };
      const renderMemory = (memory) => {
        const isPersisted = memory.persisted === true;
        return react.createElement('article', { key: `${isPersisted ? 'stored' : 'tmp'}:${memory.id}`, className: `dsh-session-kit-memory-card${isPersisted ? '' : ' dsh-session-kit-memory-card-ephemeral'}` },
          react.createElement('div', { className: 'dsh-session-kit-memory-card-top' },
            react.createElement('div', { className: 'dsh-session-kit-memory-badges' },
              /* 状态开关：就地切换 active/inactive，省掉卡片右侧那个「激活/停用」按钮的动作。
                 文案与编辑弹窗内的状态开关保持同构（已激活/已停用）。 */
              react.createElement(primitives.Button, {
                variant: 'outline',
                size: 'sm',
                className: `dsh-session-kit-memory-status-toggle${memory.status === 'active' ? ' dsh-session-kit-memory-status-toggle-on' : ''}`,
                disabled: busy,
                'aria-pressed': memory.status === 'active',
                'aria-label': t('memoryActive'),
                onClick: () => toggleMemoryStatus(memory)
              }, renderSwitch(memory.status === 'active'), react.createElement('span', null, memoryStatusLabel(t, memory.status))),
              react.createElement('span', { className: 'dsh-session-kit-memory-badge dsh-session-kit-memory-badge-project', title: memory.directoryName || '' }, memory.directoryName || t('memoryNoDirectory')),
              /* 固定注入开关：紧跟在项目名右侧，可直接在卡片上切换。
                 只对已存储记忆呈现——临时记忆没有 pinned 语义。 */
              isPersisted && react.createElement(primitives.Button, {
                variant: 'outline',
                size: 'sm',
                className: `dsh-session-kit-memory-pin-toggle${memory.pinned === true ? ' dsh-session-kit-memory-pin-toggle-on' : ''}`,
                disabled: busy,
                title: t('memoryPinnedHelp'),
                'aria-pressed': memory.pinned === true,
                'aria-label': t('memoryPinned'),
                onClick: () => void toggleMemoryPinned(memory)
              }, renderSwitch(memory.pinned === true), react.createElement('span', null, t('memoryPinned')))
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-card-actions' },
              react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || !currentSessionId, onClick: () => setMemoryInjectTarget(memory) }, t('memoryInject')),
              react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy, onClick: () => beginEdit(memory) }, t('memoryEdit')),
              react.createElement(primitives.Button, { variant: 'outline', size: 'sm', className: 'dsh-session-kit-memory-danger-button', disabled: busy, onClick: () => setDeleteTarget({ type: 'memory', id: memory.id, title: memory.text?.slice(0, 32) || memory.id }) }, t('memoryDelete'))
            )
          ),
          react.createElement('pre', { className: 'dsh-session-kit-memory-text' }, memory.text || ''),
          react.createElement('div', { className: 'dsh-session-kit-memory-meta' },
            react.createElement('div', { className: 'dsh-session-kit-memory-meta-row dsh-session-kit-memory-meta-tags-row' },
              react.createElement('span', { className: 'dsh-session-kit-memory-meta-tags' },
                memoryTagChips(memory, t, react.createElement)
              )
            ),
            memory.sourceSessionId && react.createElement('div', { className: 'dsh-session-kit-memory-meta-row' }, react.createElement('span', null, fillTemplate(t('memorySource'), { title: memory.sourceSessionTitle || '-', id: memory.sourceSessionId }))),
            react.createElement('div', { className: 'dsh-session-kit-memory-meta-row dsh-session-kit-memory-meta-time-row' },
              react.createElement('span', null, fillTemplate(t('memoryCreatedAt'), { time: memoryTime(memory.createdAt) })),
              react.createElement('span', null, fillTemplate(t('memoryUpdatedAt'), { time: memoryTime(memory.updatedAt) })),
               isPersisted && react.createElement('span', { className: 'dsh-session-kit-memory-meta-creation-method' }, fillTemplate(t('memoryCreationMethod'), { method: memoryCreationMethodLabel(t, memory.creationMethod) })),
              !isPersisted && react.createElement('span', { className: 'dsh-session-kit-memory-usage' }, memoryItemUsageText(memory, t)),
              isPersisted && react.createElement('span', { className: 'dsh-session-kit-memory-usage dsh-session-kit-memory-meta-lastrecalled' }, fillTemplate(t('memoryLastRecalledAt'), { time: memory.lastRecalledAt > 0 ? memoryTime(memory.lastRecalledAt) : '-' }))
            )
          ),
          !isPersisted && react.createElement('div', { className: 'dsh-session-kit-memory-card-store-row' },
            react.createElement('span', { className: 'dsh-session-kit-memory-usage' }, fillTemplate(t('memoryLastRecalledAt'), { time: memory.lastRecalledAt > 0 ? memoryTime(memory.lastRecalledAt) : '-' })),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || directories.length === 0, title: memory.directoryName || undefined, onClick: () => void storeMemory(memory) }, t('memoryStore'))
          )
        );
      };
      const renderPagination = (id, pageInfo) => pageInfo.pageCount <= 1 ? null : react.createElement('div', { className: 'dsh-session-kit-memory-pagination' },
        react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || pageInfo.page <= 1, onClick: () => setMemoryPage(id, pageInfo.page - 1) }, t('memoryPrevPage')),
        react.createElement('span', { className: 'dsh-session-kit-memory-pagination-text' }, fillTemplate(t('memoryPagination'), { page: pageInfo.page, pages: pageInfo.pageCount, total: pageInfo.total })),
        react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: busy || pageInfo.page >= pageInfo.pageCount, onClick: () => setMemoryPage(id, pageInfo.page + 1) }, t('memoryNextPage'))
      );
      const memoryStatusCounts = (items, isActive) => {
        const active = items.filter((item) => isActive(item) === true).length;
        return { active, inactive: items.length - active };
      };
      /* 持久化记忆激活占比：按项目精确计数求和（不受 1200 条快照截断影响） */
      let activationTotal = 0;
      let activationActive = 0;
      for (const directory of directories) {
        activationTotal += Number(directory.memoryCount) || 0;
        activationActive += Number(directory.activeMemoryCount) || 0;
      }
      const activationInactive = activationTotal - activationActive;
      const activationPercent = activationTotal > 0 ? Math.round((activationActive / activationTotal) * 100) : null;
      const renderActivationDonut = () => {
        const radius = 30;
        const circumference = 2 * Math.PI * radius;
        const activeLength = activationPercent === null ? 0 : (activationPercent / 100) * circumference;
        const centerLabel = activationPercent === null ? '—' : `${activationPercent}%`;
        const ariaLabel = activationPercent === null
          ? t('memoryActivationTitle')
          : `${t('memoryActivationTitle')} ${activationPercent}% · ${t('memoryActivated')} ${activationActive} / ${activationTotal}`;
        return react.createElement('div', { className: 'dsh-session-kit-memory-tabs-footer' },
          react.createElement('div', { className: 'dsh-session-kit-memory-donut-title' }, t('memoryPersistedListTitle')),
          react.createElement('div', { className: 'dsh-session-kit-memory-donut-title' }, t('memoryActivationTitle')),
          react.createElement('div', { className: 'dsh-session-kit-memory-donut-wrap' },
            react.createElement('svg', { className: 'dsh-session-kit-memory-donut', viewBox: '0 0 72 72', role: 'img', 'aria-label': ariaLabel },
              react.createElement('circle', { cx: 36, cy: 36, r: radius, fill: 'none', strokeWidth: 8, className: 'dsh-session-kit-memory-donut-track' }),
              activeLength > 0 && react.createElement('circle', {
                cx: 36,
                cy: 36,
                r: radius,
                fill: 'none',
                strokeWidth: 8,
                strokeLinecap: 'round',
                className: 'dsh-session-kit-memory-donut-active',
                strokeDasharray: `${activeLength} ${circumference - activeLength}`,
                transform: 'rotate(-90 36 36)'
              })
            ),
            react.createElement('span', { className: 'dsh-session-kit-memory-donut-center' }, centerLabel)
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-donut-legend' },
            react.createElement('span', { className: 'dsh-session-kit-memory-donut-legend-active' }, `${t('memoryActivated')} ${activationActive}`),
            react.createElement('span', { className: 'dsh-session-kit-memory-donut-legend-inactive' }, `${t('memoryDeactivated')} ${activationInactive}`)
          )
        );
      };
      const renderSectionHeader = (title, counts) => react.createElement('div', { className: 'dsh-session-kit-memory-section-title' },
        react.createElement('span', { className: 'dsh-session-kit-memory-section-name' }, title),
        react.createElement('span', { className: 'dsh-session-kit-memory-section-counts' },
          react.createElement('span', { className: 'dsh-session-kit-memory-section-count dsh-session-kit-memory-section-count-active' }, `${t('memoryActivated')} ${counts.active}`),
          react.createElement('span', { className: 'dsh-session-kit-memory-section-count dsh-session-kit-memory-section-count-inactive' }, `${t('memoryDeactivated')} ${counts.inactive}`)
        ),
        react.createElement('span', { 'aria-hidden': 'true' })
      );
      const renderMemoryCollection = (id, title, pageInfo, emptyText, totalCount, counts) => react.createElement(react.Fragment, null,
        renderSectionHeader(title, counts),
        pageInfo.total === 0
          ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, normalizedMemorySearch && totalCount > 0 ? t('memoryNoMatches') : emptyText)
          : react.createElement(react.Fragment, null,
            react.createElement('div', { className: 'dsh-session-kit-memory-list' }, pageInfo.items.map(renderMemory)),
            renderPagination(id, pageInfo)
          )
      );
      const usageWindowItems = [
        { id: 'today', label: t('memoryUsageToday') },
        { id: 'week', label: t('memoryUsageWeek') },
        { id: 'month', label: t('memoryUsageMonth') },
        { id: 'recent', label: t('memoryUsageRecent') }
      ];
      const usageChart = (title, entries, total) => react.createElement('div', { className: 'dsh-session-kit-memory-usage-chart' },
        react.createElement(UsageDonut, { entries }),
        react.createElement('div', { className: 'dsh-session-kit-memory-usage-legend' },
          react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, title),
          react.createElement('div', { className: 'dsh-session-kit-memory-usage-legend-grid' }, entries.map((entry) => {
            const percent = Math.round(entry.value / Math.max(1, total) * 100);
            return react.createElement('div', { key: entry.label, className: 'dsh-session-kit-memory-usage-legend-row' },
              react.createElement('span', { className: 'dsh-session-kit-memory-usage-dot', style: { background: entry.color } }),
              react.createElement('span', { className: 'dsh-session-kit-memory-usage-legend-label', title: entry.label }, entry.label),
              react.createElement('span', { className: 'dsh-session-kit-memory-usage-legend-value' }, `${formatUsageNumber(entry.value)} · ${percent}%`)
            );
          }))
        )
      );
      const usageEntries = (items, toLabel) => {
        const entries = (Array.isArray(items) ? items : [])
          .map((entry) => ({ label: toLabel(entry), value: Number(entry.tokens) || 0 }))
          .filter((entry) => entry.value > 0);
        if (entries.length <= 5) return entries.map((entry, index) => ({ ...entry, color: USAGE_PIE_COLORS[index % USAGE_PIE_COLORS.length] }));
        const visible = entries.slice(0, 5);
        const otherValue = entries.slice(5).reduce((sum, entry) => sum + entry.value, 0);
        return [...visible, { label: t('memoryUsageOther'), value: otherValue }]
          .map((entry, index) => ({ ...entry, color: USAGE_PIE_COLORS[index % USAGE_PIE_COLORS.length] }));
      };
      const renderUsageOverview = () => {
        const activeWindow = usageOverview?.[usagePeriod] ?? { total: 0, models: [], kinds: [], projects: [] };
        const total = Number(activeWindow.total) || 0;
        const modelEntries = usageEntries(activeWindow.models, (entry) => entry.key || t('memoryUsageUnknownModel'));
        const kindEntries = usageEntries(activeWindow.kinds, (entry) => entry.key === 'auto-distill' ? t('memoryUsageKindAuto') : entry.key === 'manual-distill' ? t('memoryUsageKindManual') : entry.key === 'memory_add' ? 'memory_add' : entry.key || t('memoryUsageUnknownModel'));
        const projectEntries = usageEntries(activeWindow.projects, (entry) => entry.name || t('memoryUsageUnknownProject'));
        const hasData = modelEntries.length > 0 || kindEntries.length > 0 || projectEntries.length > 0;
        return react.createElement('div', { className: 'dsh-session-kit-memory-usage' },
          react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryUsageTitle')),
          !usageLoading && !hasData && react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('memoryUsageEmpty')),
          (usageLoading || usageOverview !== null) && react.createElement('div', { className: 'dsh-session-kit-memory-usage-cards' },
            usageWindowItems.map((item) => react.createElement('button', {
              key: item.id,
              type: 'button',
              className: `dsh-session-kit-memory-usage-card${usagePeriod === item.id ? ' dsh-session-kit-memory-usage-card-active' : ''}`,
              onClick: () => {
                if (usagePeriod === item.id) setUsageCompact((value) => !value);
                else setUsagePeriod(item.id);
              },
            },
              react.createElement('span', { className: 'dsh-session-kit-memory-usage-card-label' }, item.label),
              react.createElement('span', { className: 'dsh-session-kit-memory-usage-card-value' }, formatUsageNumber(usageOverview?.[item.id]?.total ?? 0))
            ))
          ),
          !usageLoading && hasData && modelEntries.length > 0 && usageChart(t('memoryUsageModels'), modelEntries, total),
          !usageLoading && hasData && kindEntries.length > 0 && usageChart(t('memoryUsageKinds'), kindEntries, total),
          !usageLoading && hasData && projectEntries.length > 0 && usageChart(t('memoryUsageProjects'), projectEntries, total)
        );
      };
      const renderTabPanel = () => {
        if (memoryTab === 'overview') return renderUsageOverview();
        /* 旧「整理」tab 已并入「记忆整理」tab 尾部区块（2026-12-03 用户拍板去重）。 */
        const renderCleanupPanel = () => {
          const renderCleanupItems = (title, items) => react.createElement('section', { className: 'dsh-session-kit-memory-recall' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, `${title}（${items.length}）`),
            items.length === 0 ? react.createElement('p', { className: 'dsh-session-kit-memory-muted' }, t('memoryCleanupEmpty')) : react.createElement(react.Fragment, null,
              react.createElement(primitives.Button, { variant: 'outline', disabled: cleanupBusy, onClick: () => void disableCleanupIds(items.map((item) => item.id)) }, t('memoryCleanupDisable')),
              react.createElement('div', { style: { display: 'grid', gap: 8, marginTop: 8 } }, items.slice(0, 100).map((item) => react.createElement('article', { key: item.id, className: 'dsh-session-kit-memory-card' },
                react.createElement('div', { className: 'dsh-session-kit-memory-muted' }, `${item.directoryName} · 召回 ${item.recallCount} 次 · ${item.lastRecalledAt ? new Date(item.lastRecalledAt).toLocaleDateString() : '从未召回'}`),
                react.createElement('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap' } }, item.preview)
              )))
            )
          );
          return react.createElement('div', { className: 'dsh-session-kit-memory-settings dsh-session-kit-memory-panel' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryCleanup')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryCleanupDesc')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: cleanupBusy, onClick: () => void loadCleanupReport() }, t('memoryCleanupRun')),
            cleanupReport === null ? null : react.createElement(react.Fragment, null,
              (cleanupReport.duplicates ?? []).length > 0 && react.createElement('section', { className: 'dsh-session-kit-memory-recall' },
                react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, '重复内容：保留最新并停用旧记忆'),
                (cleanupReport.duplicates ?? []).map((group) => react.createElement('div', { key: group.keepId, style: { marginBottom: 12 } },
                  react.createElement(primitives.Button, { variant: 'outline', disabled: cleanupBusy, onClick: () => void supersedeCleanupGroup(group.keepId, group.items.filter((item) => item.id !== group.keepId).map((item) => item.id)) }, `保留 ${group.keepId}，取代其余 ${group.items.length - 1} 条`),
                  group.items.map((item) => react.createElement('div', { key: item.id, className: 'dsh-session-kit-memory-muted', style: { marginTop: 6 } }, `${item.id === group.keepId ? '保留' : '停用'} · ${item.directoryName} · ${item.preview}`))
                ))
              ),
              renderCleanupItems(t('memoryCleanupNever'), cleanupReport.neverRecalled ?? []),
              renderCleanupItems(t('memoryCleanupStale'), cleanupReport.stale ?? []),
            )
          );
        };
        if (memoryTab === 'dream') {
          const dreams = Array.isArray(dreamList?.dreams) ? dreamList.dreams : [];
          const running = Array.isArray(dreamList?.running) ? dreamList.running : [];
          /* 项目地图入口：地图就是带「项目地图」标签的记忆，集中在这里直接读全文。 */
          const mapMemories = (Array.isArray(memories) ? memories : []).filter((m) => m?.status === 'active' && Array.isArray(m?.tags) && m.tags.includes('项目地图'));
          const actionLabel = { create: '新建', update: '更新', supersede: '取代', expire: '过期', merge: '合并', pin: '固定', unpin: '解固', summarize: '摘要' };
          const countsText = (counts) => {
            if (!counts) return '';
            return Object.entries(counts).filter(([key, n]) => key !== 'dropped' && Number(n) > 0).map(([key, n]) => `${actionLabel[key] ?? key} ${n}`).join(' · ');
          };
          return react.createElement('div', { className: 'dsh-session-kit-memory-settings dsh-session-kit-memory-panel' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, '记忆整理（dreaming）'),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, '离线审库：模型只产「提案」，不直接改记忆库。你逐条审阅，接受才落库；应用前自动备份，整场可放弃。'),
            react.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 } },
              react.createElement('input', { value: dreamInstructions, onChange: (event) => setDreamInstructions(event.target.value), placeholder: '导向语（可选）：如「聚焦决策记录」', style: { flex: '1 1 240px', minWidth: 0 } }),
              react.createElement('select', { value: dreamSinceDays, onChange: (event) => setDreamSinceDays(Number(event.target.value)) },
                [3, 7, 14, 30].map((days) => react.createElement('option', { key: days, value: days }, `近 ${days} 天`))),
              react.createElement(primitives.Button, { variant: 'outline', disabled: dreamBusy || running.length > 0, onClick: () => void dreamStart() }, running.length > 0 ? '整理运行中…' : '跑一场整理')
            ),
            dreamStats && react.createElement('p', { className: 'dsh-session-kit-memory-muted', style: { margin: '0 0 8px' } },
              `活性仪表：${dreamStats.memories.total} 条（30 天召回 ${dreamStats.memories.recalled30d} · 从未 ${dreamStats.memories.neverRecalled}）· 深读 ${dreamStats.reads.deepReads30d} · 地图 ${dreamStats.memories.maps} · 提案接受 ${dreamStats.dreams.proposalsAccepted} / 拒 ${dreamStats.dreams.proposalsRejected}`
            ),
            react.createElement('details', { open: true, style: { marginBottom: 8 } },
              react.createElement('summary', { className: 'dsh-session-kit-memory-section-title', style: { cursor: 'pointer' } }, '整理设置（模型链 / 节流 / 自动调度）'),
              dreamSettingsDraft && react.createElement('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
                react.createElement('div', null,
                  react.createElement('div', { className: 'dsh-session-kit-memory-muted' }, '模型链（按顺序 fallback：第一个故障自动切下一个；UI 与蒸馏模型选择器一致）'),
                  (dreamSettingsDraft.modelChain ?? []).map((row, idx) => react.createElement('div', { key: idx, className: 'dsh-session-kit-distill-chain-item', style: { marginTop: 6 } },
                    react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-index' }, `#${idx + 1}`),
                    react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-fields' },
                      react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
                        react.createElement('span', null, '模型'),
                        react.createElement(MemorySelect, {
                          value: row.provider && row.model ? `${row.provider}\u001F${row.model}` : '',
                          options: memorySafeArray(modelDirectoryState.groups).flatMap((group) => memorySafeArray(group.models).map((model) => ({
                            value: `${group?.id ?? ''}\u001F${model?.id ?? ''}`,
                            label: model?.name || model?.id,
                            group: group?.name || group?.id,
                            composed: `${group?.name || group?.id} / ${model?.name || model?.id}`
                          }))),
                          disabled: dreamBusy || modelDirectoryState.status !== 'ready',
                          placeholder: modelDirectoryState.status === 'loading' ? t('memoryModelLoading') : t('memoryNoModels'),
                          ariaLabel: '整理模型',
                          searchable: true,
                          searchPlaceholder: t('memorySearchModels'),
                          onChange: (value) => {
                            const [provider, model] = String(value || '').split('\u001F');
                            setDreamSettingsDraft((cur) => ({ ...cur, modelChain: cur.modelChain.map((r, i) => i === idx ? { ...r, provider, model } : r) }));
                          }
                        })
                      )
                    ),
                    react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-actions' },
                      react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', icon: react.createElement(primitives.IconTrashOutlineRegular, { size: 14 }), onClick: () => setDreamSettingsDraft((cur) => ({ ...cur, modelChain: cur.modelChain.filter((_, i) => i !== idx) })), 'aria-label': '移除该模型' })
                    )
                  )),
                  react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-distill-chain-add', disabled: dreamBusy, onClick: () => setDreamSettingsDraft((cur) => ({ ...cur, modelChain: [...(cur.modelChain ?? []), { provider: '', model: '' }] })) }, '+ 添加模型')
                ),
                react.createElement('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap' } },
                  react.createElement('label', { className: 'dsh-session-kit-memory-muted' }, '批间隔（秒）：', react.createElement('input', { type: 'number', min: 0, max: 300, value: Math.round((dreamSettingsDraft.callGapMs ?? 30000) / 1000), onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, callGapMs: Math.max(0, Number(event.target.value) || 0) * 1000 })), style: { width: 70 } })),
                  react.createElement('label', { className: 'dsh-session-kit-memory-muted' }, '每批条数：', react.createElement('input', { type: 'number', min: 5, max: 60, value: dreamSettingsDraft.batchMemories ?? 30, onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, batchMemories: Number(event.target.value) || 30 })), style: { width: 70 } }))
                ),
                react.createElement('div', { style: { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' } },
                  react.createElement('label', null, react.createElement('input', { type: 'checkbox', checked: dreamSettingsDraft.schedule?.enabled === true, onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, schedule: { ...cur.schedule, enabled: event.target.checked } })) }), ' 自动整理'),
                  dreamSettingsDraft.schedule?.enabled === true && react.createElement('label', { className: 'dsh-session-kit-memory-muted' }, '间隔（小时）：', react.createElement('input', { type: 'number', min: 1, max: 168, value: dreamSettingsDraft.schedule?.intervalHours ?? 24, onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, schedule: { ...cur.schedule, intervalHours: Number(event.target.value) || 24 } })), style: { width: 60 } }))
                ),
                react.createElement('div', { style: { display: 'flex', gap: 16, flexWrap: 'wrap' } },
                  react.createElement('label', null, react.createElement('input', { type: 'checkbox', checked: dreamSettingsDraft.mapsEnabled !== false, onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, mapsEnabled: event.target.checked })) }), ' 项目地图'),
                  react.createElement('label', null, react.createElement('input', { type: 'checkbox', checked: dreamSettingsDraft.knowledgeAuditEnabled !== false, onChange: (event) => setDreamSettingsDraft((cur) => ({ ...cur, knowledgeAuditEnabled: event.target.checked })) }), ' 知识库体检')
                ),
                react.createElement('div', null,
                  react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: dreamBusy, onClick: () => void dreamSaveSettings() }, dreamBusy ? '保存中…' : '保存设置')
                )
              )
            ),
            running.length > 0 && react.createElement('p', { className: 'dsh-session-kit-memory-muted' }, '正在整理（异步，通常 10-20 分钟），本页每 3 秒自动刷新。'),
            dreams.length === 0 && running.length === 0 && react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, '还没有整理记录——点上面的「跑一场整理」开始。'),
            dreams.map((dream) => react.createElement('article', { key: dream.id, className: 'dsh-session-kit-memory-card' },
              react.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                react.createElement('strong', null, dream.id),
                react.createElement('span', { className: `dsh-session-kit-memory-badge${dream.status === 'failed' ? ' bad' : dream.status === 'applied' ? ' ok' : ''}` }, dream.status),
                Number(dream.usage_tokens) > 0 && react.createElement('span', { className: 'dsh-session-kit-memory-muted' }, `${dream.usage_tokens} tokens`),
                dream.error_code && react.createElement('span', { className: 'dsh-session-kit-memory-muted' }, `（${dream.error_code}）`)
              ),
              react.createElement('div', { className: 'dsh-session-kit-memory-muted', style: { marginTop: 4 } }, `${new Date(dream.created_at).toLocaleString()}${countsText(dream.proposal_counts) ? ` · ${countsText(dream.proposal_counts)}` : ''}`),
              /* 场次行直出提案名字（2026-12-05）：不用点开就知道这场的产出是什么。 */
              Array.isArray(dream.pending_preview) && dream.pending_preview.length > 0 && react.createElement('ul', { style: { margin: '6px 0 0', paddingLeft: 18, fontSize: 12, lineHeight: 1.7 } },
                dream.pending_preview.map((p, i) => react.createElement('li', { key: i, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                  `${p.action} · ${p.name}`)),
                Number(dream.pending_count) > dream.pending_preview.length && react.createElement('li', { style: { opacity: 0.6, listStyle: 'none', marginLeft: -12 } }, `…等共 ${dream.pending_count} 条待决`)
              ),
              dream.status === 'completed' && react.createElement('div', { style: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' } },
                react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: dreamBusy, onClick: () => setDreamReviewId(dream.id) }, '审阅提案（独立窗口）'),
                react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: dreamBusy, onClick: () => void dreamApplyIdsFor(dream.id, null) }, '全部接受'),
                react.createElement(primitives.Button, { variant: 'outline', size: 'sm', disabled: dreamBusy, onClick: () => void dreamDiscard(dream.id) }, '放弃整场')
              )
            )),
            react.createElement(DreamReviewDialog, {
              open: dreamReviewId !== null,
              onClose: () => setDreamReviewId(null),
              api: { dreamId: dreamReviewId, post: dreamPost }
            }),
            /* 项目地图常驻区块（2026-12-05 用户两次说找不到 → 不做折叠，直接平铺，每页可展开读全文） */
            mapMemories.length > 0 && react.createElement('section', { style: { margin: '0 0 12px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 12, padding: 10 } },
              react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, `项目地图 · ${mapMemories.length} 页`),
              mapMemories.map((m) => react.createElement('details', { key: m.id, style: { marginTop: 6 } },
                react.createElement('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13 } },
                  `${m.directoryName || '未命名'} 地图 · ${new Date(m.updatedAt).toLocaleDateString()}`),
                react.createElement('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', marginTop: 6, lineHeight: 1.7 } }, String(m.text || '').slice(0, 4000))
              ))
            ),
            dreamDetail && react.createElement('p', { className: 'dsh-session-kit-memory-muted' }, '点上方场次行的「审阅提案（独立窗口）」查看详情与逐条审阅。'),
            /* 旧「整理」面板并入本 tab 尾部：SQL 冷记忆体检（重复/从未召回/长期未用）。 */
            renderCleanupPanel()
          );
        }
        if (memoryTab === 'projects') return react.createElement(react.Fragment, null,
          react.createElement('div', { className: 'dsh-session-kit-memory-recall', style: { marginBottom: 12 } },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, '项目的工作区归属'),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, '在项目卡片上选择工作区：该项目只在这些工作区生效；没选工作区的项目不受限制。选择后立即生效，无需总开关。'),
            wsBindingError && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, wsBindingError)
          ),
          renderSectionHeader(t('memoryDirectoryListTitle'), memoryStatusCounts(visibleDirectories, (directory) => directory.enabledForSession === true)),
          projectPage.total === 0
            ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, directories.length === 0 ? t('memoryNoDirectories') : t('memoryNoMatches'))
            : react.createElement(react.Fragment, null,
              react.createElement('div', { className: 'dsh-session-kit-memory-directory-list' }, projectPage.items.map(renderDirectory)),
              renderPagination('projects', projectPage)
            )
        );
        if (memoryTab === 'temporary') return renderMemoryCollection('temporary', t('memoryEphemeralListTitle'), temporaryPage, t('memoryTemporaryEmpty'), memories.filter((memory) => memory.persisted !== true).length, memoryStatusCounts(visibleTemporaryMemories, (memory) => memory.status === 'active'));
        if (memoryTab === 'memories') return renderMemoryCollection('memories', t('memoryPersistedListTitle'), persistedPage, t('memoryPersistedEmpty'), memories.filter((memory) => memory.persisted === true).length, memoryStatusCounts(visiblePersistedMemories, (memory) => memory.status === 'active'));
        if (memoryTab === 'progress') return react.createElement('div', { className: 'dsh-session-kit-memory-activity-list' },
          progressItems.length === 0 ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('memoryNoActivities')) : progressItems.map((item) => react.createElement('article', { key: item.id, className: 'dsh-session-kit-memory-activity-card' },
            react.createElement('div', { className: 'dsh-session-kit-memory-activity-head' }, react.createElement('strong', null, memoryActivityKindLabel(t, item)), react.createElement('span', { className: `dsh-session-kit-memory-badge${memoryActivityBadgeClass(item.status)}` }, t(`memoryActivityStatus_${item.status}`) || item.status)),
            (item.sessionTitle || item.sessionId) && react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-summary' }, `${item.sessionTitle || t('memoryUnknownSession')} · ${item.sessionId || '-'}`),
            react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-summary' }, item.summary || (item.kind === 'distill' || item.kind === 'memory_add' || item.kind === 'directory_create' || item.kind === 'directory_update' || item.kind === 'directory_delete' || item.kind === 'tag_create' || item.kind === 'tag_update' || item.kind === 'tag_delete' ? t('memoryActivityPendingSummary') : item.kind === 'memory_update' || item.kind === 'memory_delete' ? t('memoryActivityMemorySummary') : '-')),
            react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-time' }, `${t('memoryActivityStartedAt')}：${formatActivityClockTime(item.startedAt) || '-'} · ${t('memoryActivityElapsed')}：${memoryActivityElapsedText(t, item.startedAt, progressTick)}`)
          ))
        );
        if (memoryTab === 'logs') return react.createElement('div', { className: 'dsh-session-kit-memory-logs' },
          react.createElement('div', { className: 'dsh-session-kit-memory-logs-bar' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title dsh-session-kit-memory-logs-title' }, t('memoryLogsRetentionHint')),
            react.createElement(primitives.Button, { variant: 'outline', size: 'sm', className: 'dsh-session-kit-memory-logs-clear', disabled: busy || loading || logItems.length === 0, onClick: () => setClearLogsOpen(true) }, busyAction === 'clear-activity-logs' ? t('memoryLogsClearing') : t('memoryLogsClear'))
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-activity-list' },
            logItems.length === 0 ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('memoryNoActivityLogs')) : logItems.map((item) => react.createElement('article', { key: item.id, className: 'dsh-session-kit-memory-activity-card' },
              react.createElement('div', { className: 'dsh-session-kit-memory-activity-head' },
                react.createElement('span', { className: 'dsh-session-kit-memory-activity-head-main' },
                  react.createElement('strong', null, memoryActivityKindLabel(t, item)),
                  /* 删除记忆：标题右侧复制按钮，复制该条日志的完整正文。 */
                  item.kind === 'memory_delete' && react.createElement(primitives.Button, {
                    variant: 'ghost',
                    size: 'sm',
                    className: `dsh-session-kit-memory-activity-copy${copiedLogId === item.id ? ' dsh-session-kit-memory-activity-copy-copied' : ''}`,
                    icon: copiedLogId === item.id ? react.createElement(primitives.IconCheckOutlineRegular, { size: 14 }) : react.createElement(primitives.IconCopyOutlineRegular, { size: 14 }),
                    disabled: busy,
                    onClick: () => void copyLogSummary(item),
                    title: copiedLogId === item.id ? t('memoryLogCopied') : t('memoryLogCopy'),
                    'aria-label': copiedLogId === item.id ? t('memoryLogCopied') : t('memoryLogCopy')
                  })
                ),
                react.createElement('span', { className: `dsh-session-kit-memory-badge${memoryActivityBadgeClass(item.outcome)}` }, t(`memoryActivityStatus_${item.outcome}`) || item.outcome)
              ),
              (item.sessionTitle || item.sessionId) && react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-summary' }, `${item.sessionTitle || t('memoryUnknownSession')} · ${item.sessionId || '-'}`),
              item.summary ? react.createElement(MemoryActivitySummary, { text: item.summary, className: 'dsh-session-kit-memory-muted' }) : react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-summary' }, '-'),
              (item.errorMessage || item.errorCode) && react.createElement('div', { className: 'dsh-session-kit-memory-activity-error' }, `${t('memoryActivityErrorReason')}：${[item.errorCode, item.errorMessage].filter(Boolean).join(' · ') || '-'}`),
              react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-activity-time' }, `${t('memoryActivityTime')}：${formatArchiveTime(item.createdAt) || '-'}`),
              logHasMore && item === logItems[logItems.length - 1] && react.createElement(primitives.Button, { variant: 'outline', size: 'sm', onClick: () => void loadActivity('logs', logBefore, true) }, t('memoryLoadMore'))
            ))
          )
        );
        console.log('[dsh-session-kit] SETTINGS 面板渲染', { distillSettingsDraft, distillSettings, chain: distillSettingsDraft?.chain, memoryTab });
        if (memoryTab === 'settings') return react.createElement('div', { className: 'dsh-session-kit-memory-settings dsh-session-kit-memory-panel' },
          react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memorySettings')),
          /* 记忆蒸馏使用模型：链条模式 —— 按顺序尝试，最后一项必须是 session（兜底） */
          react.createElement('div', { className: 'dsh-session-kit-memory-distill' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryDistillSettings')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memorySettingsDesc')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryDistillChainDesc')),
            (distillSettingsDraft?.chain ?? []).map((item, index) => {
              const isSession = item.type === 'session';
              const canMoveUp = index > 0;
              const canMoveDown = index < (distillSettingsDraft?.chain?.length ?? 1) - 1;
              /* 2026-11-09 用户定案：取消「最后一项必须 session」强制兜底——任何项（含 session）都可删、可移，链条允许删空（空链=用当前会话模型）。 */
              const canDelete = true;
              const chain = distillSettingsDraft?.chain ?? [];
              const moveUp = () => {
                if (index === 0) return;
                const newChain = [...chain];
                [newChain[index - 1], newChain[index]] = [newChain[index], newChain[index - 1]];
                setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
              };
              const moveDown = () => {
                if (index >= chain.length - 1) return;
                const newChain = [...chain];
                [newChain[index], newChain[index + 1]] = [newChain[index + 1], newChain[index]];
                setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
              };
              const deleteItem = () => {
                const newChain = chain.filter((_, i) => i !== index);
                setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
              };
              /* 单选择器定 provider+model：value 编码 `provider\u001Fmodel`，存储结构不变。
                 特殊值 '__follow_session__' = 该项改为「跟随会话使用模型」（type: session）。 */
              const handleModelPick = (combined) => {
                const newChain = [...chain];
                if (combined === '__follow_session__') {
                  newChain[index] = { type: 'session' };
                  setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
                  return;
                }
                const sep = String(combined ?? '').indexOf('\u001F');
                if (sep < 0) return;
                const provider = String(combined).slice(0, sep);
                const model = String(combined).slice(sep + 1);
                if (!provider || !model) return;
                newChain[index] = { ...newChain[index], provider, model };
                setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
              };
              const handleReasoningChange = (reasoningEffort) => {
                const newChain = [...chain];
                newChain[index] = { ...newChain[index], reasoningEffort: reasoningEffort || undefined };
                setDistillSettingsDraft({ ...distillSettingsDraft, chain: newChain });
              };
              /* 诊断：首次渲染 fixed 项时记录一次 store 形状，用于确认裸 .map 是否会崩。 */
              if (!isSession) {
                try {
                  if (typeof window !== 'undefined' && window.__dshDistillShapeLogged !== true) {
                    window.__dshDistillShapeLogged = true;
                    dshDebugLog('distill-shape', {
                      groupsIsArray: Array.isArray(modelDirectoryState?.groups),
                      groupsType: typeof modelDirectoryState?.groups,
                      groupsLen: Array.isArray(modelDirectoryState?.groups) ? modelDirectoryState.groups.length : null,
                      snapshotKeys: modelDirectoryState && typeof modelDirectoryState === 'object' ? Object.keys(modelDirectoryState) : null,
                      nestedModelsAllArrays: Array.isArray(modelDirectoryState?.groups) ? modelDirectoryState.groups.every((g) => Array.isArray(g?.models)) : null
                    });
                  }
                } catch {}
              }
              const safeGroups = memorySafeArray(modelDirectoryState?.groups);
              return react.createElement('div', { key: index, className: 'dsh-session-kit-distill-chain-item' },
                react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-header' },
                  react.createElement('span', { className: 'dsh-session-kit-distill-chain-item-index' }, `#${index + 1}`),
                  react.createElement('span', { className: isSession ? 'dsh-session-kit-distill-chain-item-type-session' : 'dsh-session-kit-distill-chain-item-type-fixed' },
                    isSession ? t('memoryDistillChainSession') : t('memoryDistillChainFixed')
                  ),
                  react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-actions' },
                    canMoveUp && react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', icon: react.createElement(primitives.IconChevronUpOutlineRegular, { size: 14 }), onClick: moveUp, 'aria-label': t('memoryDistillChainMoveUp') }),
                    canMoveDown && react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', icon: react.createElement(primitives.IconChevronDownOutlineRegular, { size: 14 }), onClick: moveDown, 'aria-label': t('memoryDistillChainMoveDown') }),
                    canDelete && react.createElement(primitives.Button, { variant: 'ghost', size: 'sm', icon: react.createElement(primitives.IconTrashOutlineRegular, { size: 14 }), onClick: deleteItem, 'aria-label': t('memoryDistillChainDelete') })
                  )
                ),
                react.createElement('div', { className: 'dsh-session-kit-distill-chain-item-fields' },
                  react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
                    react.createElement('span', null, t('memoryDistillChainModel')),
                    react.createElement(MemorySelect, {
                      value: isSession ? '__follow_session__' : (item.provider && item.model ? `${item.provider}\u001F${item.model}` : ''),
                      options: [
                        { value: '__follow_session__', label: t('memoryDistillChainFollowSession'), composed: t('memoryDistillChainFollowSession') },
                        ...safeGroups.flatMap((group) => memorySafeArray(group?.models).map((model) => ({
                          value: `${group?.id ?? ''}\u001F${model?.id ?? ''}`,
                          label: model?.name || model?.id,
                          group: group?.name || group?.id,
                          composed: `${group?.name || group?.id} / ${model?.name || model?.id}`
                        })))
                      ],
                      disabled: busy || loading || modelDirectoryState.status !== 'ready' || safeGroups.length === 0,
                      placeholder: modelDirectoryState.status === 'loading' ? t('memoryModelLoading') : t('memoryNoModels'),
                      ariaLabel: t('memoryDistillChainModel'),
                      searchable: true,
                      searchPlaceholder: t('memorySearchModels'),
                      onChange: handleModelPick
                    })
                  ),
                  !isSession && reasoningOptions.length > 0 && react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
                    react.createElement('span', null, t('memoryDistillChainReasoning')),
                    react.createElement(MemorySelect, {
                      value: item.reasoningEffort || '',
                      options: reasoningOptions,
                      disabled: busy || loading,
                      placeholder: t('memoryProviderDefault'),
                      ariaLabel: t('memoryDistillChainReasoning'),
                      onChange: handleReasoningChange
                    })
                  )
                )
              );
            }),
            notice && react.createElement('div', { role: 'status', className: 'dsh-session-kit-compaction-success', style: { marginTop: 8 } }, notice),
            react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-distill-chain-add', disabled: busy, onClick: () => {
              const newChain = [...(distillSettingsDraft?.chain ?? [])];
              newChain.push({ type: 'fixed', provider: '', model: '', reasoningEffort: undefined });
              setDistillSettingsDraft(prev => ({ ...prev, chain: newChain }));
              setNotice(t('memoryDistillChainAdded'));
              window.setTimeout(() => setNotice(null), 3000);
            } }, t('memoryDistillChainAdd')),
            react.createElement('p', { className: 'dsh-session-kit-memory-muted' }, t('memoryDistillChainHint')),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryDistillCooldown')),
              react.createElement(MemorySelect, {
                value: String(Number.isFinite(Number(distillSettingsDraft?.failureCooldownMinutes)) ? Math.max(0, Math.floor(Number(distillSettingsDraft.failureCooldownMinutes))) : 60),
                options: [
                  { value: '0', label: t('memoryDistillCooldownOff') },
                  { value: '30', label: t('memoryDistillCooldown30') },
                  { value: '60', label: t('memoryDistillCooldown60') },
                  { value: '360', label: t('memoryDistillCooldown360') }
                ],
                disabled: busy || loading,
                ariaLabel: t('memoryDistillCooldown'),
                searchable: false,
                onChange: (minutes) => setDistillSettingsDraft((prev) => ({ ...prev, failureCooldownMinutes: Math.max(0, Math.floor(Number(minutes) || 0)) }))
              })
            ),
            /* 蒸馏超时（2026-11-23 可设置，单位秒）：单次蒸馏 LLM 调用的总超时，30-300 秒。 */
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryDistillTimeout')),
              react.createElement('input', {
                className: 'dsh-session-kit-memory-recall-number',
                type: 'number', min: 30, max: 300, step: 10,
                value: String(Math.max(30, Math.min(300, Math.trunc(Number(distillSettingsDraft?.distillTimeoutSec) || 300)))),
                disabled: busy || loading,
                onChange: (e) => setDistillSettingsDraft((prev) => ({ ...prev, distillTimeoutSec: Math.max(30, Math.min(300, Math.trunc(Number(e.target.value) || 300))) }))
              })
            ),
            react.createElement('small', null, t('memoryDistillTimeoutDesc')),
            react.createElement(primitives.Button, { variant: 'primary', className: 'dsh-session-kit-memory-settings-save', disabled: busy || loading || !distillSettingsDraft, onClick: () => void saveDistillSettings() }, t('memorySaveDistill'))
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-recall' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryRecallSettings')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryRecallSettingsDesc')),
            react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryRecallDedupNote')),
            react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryRecallOrderNote')),
            react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryRecallPinnedNote')),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryRecallMode')),
              react.createElement(MemorySelect, {
                value: recallSettings.mode,
                options: [
                  { value: 'default', label: t('memoryRecallModeDefault') },
                  { value: 'exclude-temporary', label: t('memoryRecallModeExcludeTemporary') },
                  { value: 'custom', label: t('memoryRecallModeCustom') }
                ],
                disabled: busy || loading,
                ariaLabel: t('memoryRecallMode'),
                searchable: false,
                onChange: setRecallMode
              })
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-recall-field' },
              react.createElement('div', { className: 'dsh-session-kit-memory-recall-field-head' }, react.createElement('span', null, t('memoryRecallMax')), react.createElement('strong', { className: recallSettings.mode === 'custom' ? 'dsh-session-kit-memory-recall-custom-value' : undefined }, recallSettings.maxItems)),
              recallSettings.mode === 'custom' && renderRecallSlider(8, 20, recallSettings.maxItems, busy || loading, (event) => setRecallMax(event.currentTarget.value), t('memoryRecallMax')),
              recallSettings.mode === 'custom' && react.createElement('input', { className: 'dsh-session-kit-memory-recall-number', type: 'number', min: 8, max: 20, step: 1, value: recallSettings.maxItems, disabled: busy || loading, onChange: (event) => setRecallMax(event.currentTarget.value) })
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-recall-segments' },
              [['segment1', 'memoryRecallSegment1', 3], ['segment2', 'memoryRecallSegment2', 0], ['segment3', 'memoryRecallSegment3', 0], ['segment4', 'memoryRecallSegment4', 0]].map(([key, labelKey, min]) => {
                const value = recallSettings.segments[key];
                const editable = recallSettings.mode === 'custom' && key !== 'segment4';
                return react.createElement('div', { className: 'dsh-session-kit-memory-recall-field dsh-session-kit-memory-recall-segment-field', key },
                  react.createElement('div', { className: 'dsh-session-kit-memory-recall-field-head' },
                    react.createElement('span', { className: 'dsh-session-kit-memory-recall-label' },
                      react.createElement('span', null, t(labelKey)),
                      react.createElement(primitives.Tooltip, { label: t(`${labelKey}Hint`), side: 'top', delayMs: 300 },
                        react.createElement('span', { className: 'dsh-session-kit-memory-recall-hint-icon', role: 'img', 'aria-label': t(`${labelKey}Hint`), tabIndex: 0 },
                          react.createElement(primitives.IconWarningOutlineRegular, { size: 14 })
                        )
                      )
                    ),
                    react.createElement('strong', { className: recallSettings.mode === 'custom' ? 'dsh-session-kit-memory-recall-custom-value' : undefined }, value)),
                  editable && renderRecallSlider(min, 5, value, busy || loading || (key === 'segment2' && recallSettings.maxItems <= 15) || (key === 'segment3' && recallSettings.maxItems <= 10), (event) => setRecallNumber(key, event.currentTarget.value), t(labelKey)),
                  key === 'segment2' && recallSettings.mode === 'custom' && recallSettings.maxItems <= 15 && react.createElement('small', null, t('memoryRecallSegment2Forced')),
                  key === 'segment3' && recallSettings.mode === 'custom' && recallSettings.maxItems <= 10 && react.createElement('small', null, t('memoryRecallSegment3Forced')),
                  key === 'segment4' && react.createElement('small', null, t('memoryRecallSegmentDynamic'))
                );
              })
            ),
            !recallCustomValid && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, t('memoryRecallInvalid')),
            react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-memory-settings-save', disabled: busy || loading || !recallCustomValid, onClick: () => { recallSettingsDirtyRef.current = false; void runAction({ action: 'set-recall-settings', recallSettings }, t('memorySaved')); } }, t('memorySaveRecall'))
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-recall' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryWsBindingTitle')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryWsBindingDesc')),
            wsBinding?.enabled === true && react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryWsBindingAllSessionsOff')),
            wsBindingError && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, wsBindingError),
            wsBinding !== null && react.createElement('div', { className: 'dsh-session-kit-memory-recall-field' },
              react.createElement('div', { className: 'dsh-session-kit-memory-recall-field-head' }, react.createElement('span', null, t('memoryWsBindingProjects'))),
              wsWorkspaces.length === 0
                ? react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryWsBindingNoWorkspaces'))
                : (snapshot?.directories ?? []).length === 0
                  ? react.createElement('p', { className: 'dsh-session-kit-memory-recall-note' }, t('memoryWsBindingNoProjects'))
                  : (snapshot?.directories ?? []).map((directory) => {
                      const projectName = String(directory?.name ?? '');
                      if (!projectName) return null;
                      /* 项目视角反查：绑定表里哪些工作区包含该项目（键归一化后匹配）。 */
                      const boundKeys = new Set(Object.entries(wsBinding?.map ?? {})
                        .filter(([, names]) => Array.isArray(names) && names.includes(projectName))
                        .map(([key]) => wsKeyOf(key)));
                      return react.createElement('div', { key: projectName, className: 'dsh-session-kit-memory-recall-segment-field' },
                        react.createElement('div', { className: 'dsh-session-kit-memory-recall-field-head' },
                          react.createElement('span', { className: 'dsh-session-kit-memory-recall-label' }, projectName)),
                        react.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 } },
                          wsWorkspaces.map((ws) => {
                            const bound = boundKeys.has(wsKeyOf(ws?.key));
                            return react.createElement(primitives.Button, {
                              key: String(ws?.key ?? ws?.title ?? ''),
                              variant: 'outline',
                              disabled: wsBindingBusy,
                              style: bound
                                ? { padding: '2px 10px', fontSize: 12, background: 'color-mix(in srgb, currentColor 18%, transparent)' }
                                : { padding: '2px 10px', fontSize: 12 },
                              onClick: () => toggleWsBinding(projectName, ws?.key)
                            }, String(ws?.title ?? ws?.key ?? ''));
                          })));
                    })
            )
          ),
          react.createElement('div', { className: 'dsh-session-kit-memory-storage' },
            react.createElement('div', { className: 'dsh-session-kit-memory-section-title' }, t('memoryStorageTitle')),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryStorageDesc')),
            react.createElement('div', { className: 'dsh-session-kit-memory-storage-field' },
              react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
                react.createElement('span', null, t('memoryStorageMode')),
                react.createElement(MemorySelect, {
                  value: storageDirDraft.mode,
                  options: [
                    { value: 'default', label: t('memoryStorageModeDefault') },
                    { value: 'custom', label: t('memoryStorageModeCustom') }
                  ],
                  disabled: busy || loading || storageSaving || storagePicking,
                  ariaLabel: t('memoryStorageMode'),
                  searchable: false,
                  onChange: (value) => {
                    setStorageDirNotice(null);
                    setStorageDirError(null);
                    setStorageDirDraft((current) => ({ ...current, mode: value === 'custom' ? 'custom' : 'default' }));
                  }
                })
              )
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-storage-field' },
              storageDirDraft.mode === 'default'
                ? react.createElement('div', { className: 'dsh-session-kit-memory-settings-current' }, `${t('memoryStorageDefaultHint')}${storageDir?.defaultPath ? ` · ${storageDir.defaultPath}` : ''}`)
                : react.createElement('div', { className: 'dsh-session-kit-memory-storage-path' },
                    react.createElement('input', {
                      className: 'dsh-session-kit-rename-input dsh-session-kit-memory-storage-input',
                      value: storageDirDraft.customPath,
                      disabled: busy || loading || storageSaving || storagePicking,
                      placeholder: t('memoryStorageCustomPlaceholder'),
                      'aria-label': t('memoryStorageCustomPath'),
                      onChange: (event) => {
                        const value = event.currentTarget.value;
                        setStorageDirNotice(null);
                        setStorageDirError(null);
                        setStorageDirDraft((current) => ({ ...current, customPath: value }));
                      }
                    }),
                    react.createElement(primitives.Button, {
                      variant: 'outline',
                      className: 'dsh-session-kit-memory-storage-pick',
                      disabled: busy || loading || storageSaving || storagePicking,
                      onClick: () => void chooseStorageDir()
                    }, t(storagePicking ? 'memoryStoragePicking' : 'memoryStoragePick'))
                  ),
              storageDir?.activePath && react.createElement('div', { className: 'dsh-session-kit-memory-muted dsh-session-kit-memory-storage-active' }, `${t('memoryStorageCurrent')}：${storageDir.activePath}`)
            ),
            storageDirNotice && react.createElement('div', { role: 'status', className: 'dsh-session-kit-compaction-success' }, storageDirNotice),
            storageDirError && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, storageDirError),
            react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-memory-settings-save', disabled: busy || loading || storageSaving || storagePicking, onClick: () => void saveStorageDir() }, t('memorySaveStorage'))
          )
        );
        return react.createElement(react.Fragment, null,
          renderSectionHeader(t('memoryTagListTitle'), memoryStatusCounts(visibleTags, (tag) => memoryTagStatus(tag) === 'active')),
          /* 默认标签区：固定置顶，不参与分页，也不被分页控件改动。 */
          visiblePresetTags.length > 0 && react.createElement('div', { className: 'dsh-session-kit-memory-tag-list dsh-session-kit-memory-tag-list-panel' }, visiblePresetTags.map(renderTag)),
          /* 分隔线：把「默认标签」与「自定义标签」两段视觉上分开。
             标签搜索已由弹窗顶部的全局搜索框覆盖，此处不再重复提供。 */
          react.createElement('div', { className: 'dsh-session-kit-memory-tag-separator' }),
          visibleCustomTags.length === 0
            ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, tags.length === 0 ? t('memoryTagsEmpty') : t('memoryNoMatches'))
            : tagPage.items.length === 0
              ? react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('memoryNoMatches'))
              : react.createElement(react.Fragment, null,
                react.createElement('div', { className: 'dsh-session-kit-memory-tag-list dsh-session-kit-memory-tag-list-panel' }, tagPage.items.map(renderTag)),
                renderPagination('tags', tagPage)
              )
        );
      };
      const confirmMemoryInject = async () => {
        if (memoryInjectTarget === null || busy) return;
        const target = memoryInjectTarget;
        setMemoryInjectTarget(null);
        if (!currentSessionId) {
          setNotice(t('memoryInjectNoSession'));
          return;
        }
        setBusy(true);
        setBusyAction('inject-memory');
        setError(null);
        setNotice(null);
        try {
          const value = await memoryPostAction(currentSessionId, { action: 'inject-memory', memoryId: target.id });
          if (value?.injection?.duplicate) setNotice(t('memoryAlreadyInjected'));
          else if (value?.injection?.injected) setNotice(t('memoryInjected'));
          else setNotice(t('memoryInjectFailed'));
          if (value && Array.isArray(value.memories)) setSnapshot(value);
        } catch (reason) {
          setError(`${t('memoryInjectFailed')}: ${reason instanceof Error ? reason.message : String(reason)}`);
        } finally {
          setBusy(false);
          setBusyAction(null);
        }
      };

      const confirmDelete = async () => {
        if (deleteTarget === null) return;
        const target = deleteTarget;
        setDeleteTarget(null);
        if (target.type === 'directory') await runAction({ action: 'delete-directory', directoryId: target.id }, t('memoryDeleted'));
        else if (target.type === 'tag') await runAction({ action: 'delete-tag', tagId: target.id }, t('memoryDeleted'));
        else await runAction({ action: 'delete-memory', memoryId: target.id }, t('memoryDeleted'));
        if (target.type === 'directory' && directoryFilter === target.id) setDirectoryFilter('all');
      };
      const editorDirectory = editor?.directoryId ? directoryById.get(editor.directoryId) : undefined;
      const activeErrorLayer = newMemoryOpen ? 'newMemory' : newDirectoryOpen ? 'newDirectory' : newTagOpen ? 'newTag' : projectEditor !== null ? 'projectEditor' : editor !== null ? 'editor' : null;
      const renderFormError = (layer) => react.createElement('div', { className: 'dsh-session-kit-memory-form-error-slot' },
        error !== null && activeErrorLayer === layer ? react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, error) : null
      );
      /* 编辑记忆的错误与“美化格式”提示共用一个反馈槽；只有同时存在时才叠加两条高度。 */
      const renderEditorFeedback = () => react.createElement('div', { className: 'dsh-session-kit-memory-form-error-slot dsh-session-kit-memory-form-feedback-slot' },
        error !== null && activeErrorLayer === 'editor' ? react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, error) : null,
        editorNotice !== null && react.createElement('div', { role: 'status', className: 'dsh-session-kit-memory-form-notice' }, editorNotice)
      );
      return react.createElement(react.Fragment, null,
        react.createElement(primitives.Modal, {
          open,
          onClose: () => {
            dshDebugLog('memory-modal-close', { stack: String(new Error().stack ?? '').split('\n').slice(0, 8).join(' | ') });
            onClose();
          },
          /* 标题不挂「隐藏侧边栏入口」开关（点标题区会误触把「记忆」入口隐藏掉，此前多次发生）。
             入口显隐的设置卡片已于 2026-11-09 整体砍除（用户定案：侧边栏管理移交 adapter 侧做折叠设计）；
             显隐值仍读 dsh_session_kit_sidebar_entries 存储，POST /dsh-session-kit/sidebar-entries 可改。 */
          title: t('memoryTitle'),
          closeLabel: t('memoryClose'),
          className: 'dsh-session-kit-memory-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory' },
            notice && react.createElement('div', { role: 'status', className: 'dsh-session-kit-compaction-success dsh-session-kit-modal-title-notice' }, notice),
            activeErrorLayer === null && error && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-compaction-error dsh-session-kit-modal-title-notice' }, error),
            react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('memoryDesc')),
            snapshot && react.createElement('p', { className: 'dsh-session-kit-memory-store-info' }, fillTemplate(t('memoryStoreInfo'), { path: snapshot.dbPath || '-', mode: snapshot.ftsMode || (snapshot.ftsEnabled ? 'FTS5 + BM25' : 'LIKE') })),
            loading && !loadedOnceRef.current && react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('memoryLoading')),
            (!loading || loadedOnceRef.current) && react.createElement(react.Fragment, null,
              react.createElement('div', { className: 'dsh-session-kit-memory-toolbar' },
                react.createElement('div', { className: 'dsh-session-kit-archive-search' },
                  react.createElement('input', {
                    className: 'dsh-session-kit-archive-search-input',
                    value: search,
                    placeholder: t('memorySearchPlaceholder'),
                    onChange: (event) => setSearch(event.currentTarget.value),
                    'aria-label': t('memorySearchPlaceholder')
                  }),
                  search !== '' && react.createElement('button', { type: 'button', className: 'dsh-session-kit-archive-search-clear', onClick: () => setSearch(''), 'aria-label': t('archiveSearchClear'), title: t('archiveSearchClear') }, react.createElement(primitives.IconCloseOutlineRegular, { size: 14 }))
                ),
                react.createElement('div', { className: 'dsh-session-kit-memory-top-actions' },
                  react.createElement(primitives.Button, { variant: 'outline', size: 'md', disabled: busy, onClick: () => setNewDirectoryOpen(true) }, t('memoryNewDirectory')),
                  react.createElement(primitives.Button, { variant: 'outline', size: 'md', disabled: busy, onClick: () => setNewTagOpen(true) }, t('memoryNewTag')),
                  react.createElement(primitives.Button, { variant: 'outline', size: 'md', disabled: busy || directories.length === 0, onClick: () => { setNewMemoryNotice(null); setNewMemoryDirectoryId(directoryFilter !== 'all' && directoryFilter !== 'ephemeral' ? directoryFilter : directories[0]?.id || ''); setNewMemoryOpen(true); } }, t('memoryNewMemory'))
                )
              ),
              react.createElement('div', { className: 'dsh-session-kit-memory-grid' },
                react.createElement('nav', { className: 'dsh-session-kit-memory-tabs', 'aria-label': t('memoryTitle') },
                  tabItems.map((item) => react.createElement('button', {
                    key: item.id,
                    type: 'button',
                    className: `dsh-session-kit-memory-tab${memoryTab === item.id ? ' dsh-session-kit-memory-tab-active' : ''}`,
                    'aria-current': memoryTab === item.id ? 'page' : undefined,
                    onClick: () => setMemoryTab(item.id)
                  },
                    react.createElement('span', { className: 'dsh-session-kit-memory-tab-label' }, item.label),
                    item.count !== undefined && react.createElement('span', { className: 'dsh-session-kit-memory-tab-count' }, item.count)
                  )),
                  renderActivationDonut()
                ),
                react.createElement('main', { className: 'dsh-session-kit-memory-main' }, (() => {
                  /* 诊断 + 兜底：renderTabPanel 在组件体内**同步构树**，
                     任何裸属性访问（如 modelDirectoryState.groups.map）抛错都会
                     冒泡出组件 → React 卸载整棵树 → 弹窗/窗口消失。
                     这里就地接住：落盘错误现场，并渲染一条可见错误而不是让界面蒸发。 */
                  try {
                    return renderTabPanel();
                  } catch (crash) {
                    dshDebugLog('render-crash', {
                      where: 'renderTabPanel',
                      message: String(crash?.message ?? crash),
                      stack: String(crash?.stack ?? '')
                    });
                    return react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' },
                      `渲染出错（已捕获，界面不再消失）：${String(crash?.message ?? crash)}`);
                  }
                })())
              )
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement('span', { className: 'dsh-session-kit-memory-footer-left' },
              react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-memory-auto-distill-button', disabled: busy || loading, 'aria-pressed': autoDistillEnabled, onClick: () => void runAction({ action: 'set-auto-distill', enabled: !autoDistillEnabled }, t('memorySaved')) }, renderSwitch(autoDistillEnabled), react.createElement('span', null, t('memoryAutoDistill'))),
              react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-memory-all-sessions-button', disabled: busy || loading, 'aria-pressed': allSessionsDirectoryEnabled, onClick: () => void runAction({ action: 'set-all-sessions-enabled', enabled: !allSessionsDirectoryEnabled }, t('memorySaved')) }, renderSwitch(allSessionsDirectoryEnabled), react.createElement('span', null, t('memoryAllSessionsDirectory'))),
              react.createElement(primitives.Button, { variant: 'outline', className: 'dsh-session-kit-memory-first-match-button', disabled: busy || loading, 'aria-pressed': firstTurnAutoMatchEnabled, onClick: () => void runAction({ action: 'set-first-turn-auto-match', enabled: !firstTurnAutoMatchEnabled }, t('memorySaved')) }, renderSwitch(firstTurnAutoMatchEnabled), react.createElement('span', null, t('memoryFirstTurnAutoMatch')))
            ),
            react.createElement(primitives.Button, {
              variant: 'outline',
              disabled: busy || loading || !currentSessionId,
              icon: busyAction === 'distill-now' ? react.createElement(DistillHourglassIcon, { size: 16 }) : react.createElement(primitives.IconSparkleRegular, { size: 16 }),
              onClick: () => {
                const selection = getModelSelection?.(currentSessionId);
                void runAction({ action: 'distill-now', ...(selection ? { modelSelection: selection } : {}) }, t('memoryDistillDone'));
              }
            }, t('memoryDistillNow')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: onClose }, t('memoryClose'))
          )
        }),
        react.createElement(primitives.Modal, {
          open: open && newMemoryOpen,
          onClose: () => { if (!busy) { setNewMemoryOpen(false); setNewMemoryNotice(null); } },
          title: t('memoryNewMemory'),
          closeLabel: t('memoryCancel'),
          className: 'dsh-session-kit-memory-form-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory-form' },
            react.createElement('div', { className: 'dsh-session-kit-memory-form-error-slot dsh-session-kit-memory-form-feedback-slot' },
              error !== null && activeErrorLayer === 'newMemory' ? react.createElement('div', { role: 'alert', className: 'dsh-session-kit-memory-form-error' }, error) : null,
              newMemoryNotice !== null && react.createElement('div', { role: 'status', className: 'dsh-session-kit-memory-form-notice' }, newMemoryNotice)
            ),
            react.createElement('div', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('div', { className: 'dsh-session-kit-memory-editor-head' },
                react.createElement('label', { htmlFor: 'dsh-session-kit-new-memory-text' }, t('memoryText')),
                react.createElement(primitives.Button, {
                  variant: 'outline',
                  size: 'sm',
                  className: 'dsh-session-kit-memory-beautify-button',
                  disabled: busy || newMemoryText.trim() === '',
                  title: t('memoryBeautifyFormat'),
                  onClick: beautifyNewMemoryText
                }, t('memoryBeautifyFormat'))
              ),
              react.createElement('textarea', { id: 'dsh-session-kit-new-memory-text', className: 'dsh-session-kit-global-prompt-textarea dsh-session-kit-memory-editor-textarea', value: newMemoryText, disabled: busy, rows: 5, onChange: (event) => { setNewMemoryText(event.currentTarget.value); setNewMemoryNotice(null); }, 'aria-label': t('memoryText') })
            ),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memorySelectDirectory')),
              react.createElement(MemorySelect, { value: newMemoryDirectoryId, options: directories.length === 0 ? [{ value: '', label: t('memoryNoDirectories'), disabled: true }] : directoryOptions, disabled: busy || directories.length === 0, placeholder: t('memorySelectDirectory'), ariaLabel: t('memorySelectDirectory'), searchable: true, searchPlaceholder: t('memorySearchDirectories'), onChange: setNewMemoryDirectoryId })
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-form-status' },
              react.createElement(primitives.Button, {
                variant: 'outline',
                size: 'sm',
                className: 'dsh-session-kit-memory-manual-toggle-button',
                disabled: busy,
                'aria-pressed': newMemoryStatus === 'active',
                'aria-label': t('memoryActive'),
                onClick: () => setNewMemoryStatus(newMemoryStatus === 'active' ? 'inactive' : 'active')
              }, renderSwitch(newMemoryStatus === 'active'), react.createElement('span', null, newMemoryStatus === 'active' ? t('memoryActivated') : t('memoryDeactivated')))
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-tag-picker-field' },
              (() => { const picker = renderTagChecks(newMemoryTagNames, toggleNewMemoryTag, newMemoryTagQuery, setNewMemoryTagQuery, newMemoryTagOnlySelected, setNewMemoryTagOnlySelected); return [picker.head, picker.list]; })()
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: () => { setNewMemoryOpen(false); setNewMemoryNotice(null); } }, t('memoryCancel')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy || newMemoryText.trim() === '' || !newMemoryDirectoryId, onClick: () => void createMemory() }, busy ? t('memorySaving') : t('memorySave'))
          )
        }),
        react.createElement(primitives.Modal, {
          open: open && newDirectoryOpen,
          onClose: () => { if (!busy) setNewDirectoryOpen(false); },
          title: t('memoryNewDirectory'),
          closeLabel: t('memoryCancel'),
          className: 'dsh-session-kit-memory-form-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory-form' },
            renderFormError('newDirectory'),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryDirectoryName')),
              react.createElement('input', { className: 'dsh-session-kit-rename-input', value: newDirectoryName, disabled: busy, onChange: (event) => setNewDirectoryName(event.currentTarget.value), 'aria-label': t('memoryDirectoryName') })
            ),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryRemark')),
              react.createElement('textarea', { className: 'dsh-session-kit-memory-mini-textarea', value: newDirectoryRemark, disabled: busy, rows: 2, maxLength: 500, placeholder: t('memoryRemarkPlaceholder'), onChange: (event) => setNewDirectoryRemark(event.currentTarget.value), 'aria-label': t('memoryRemark') })
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: () => setNewDirectoryOpen(false) }, t('memoryCancel')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy || newDirectoryName.trim() === '', onClick: () => void createDirectory() }, busy ? t('memorySaving') : t('memoryCreate'))
          )
        }),
        react.createElement(primitives.Modal, {
          open: open && newTagOpen,
          onClose: () => { if (!busy) setNewTagOpen(false); },
          title: t('memoryNewTag'),
          closeLabel: t('memoryCancel'),
          className: 'dsh-session-kit-memory-form-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory-form' },
            renderFormError('newTag'),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryTagName')),
              react.createElement('input', { className: 'dsh-session-kit-rename-input', value: newTagName, disabled: busy, onChange: (event) => setNewTagName(event.currentTarget.value), 'aria-label': t('memoryTagName') })
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: () => setNewTagOpen(false) }, t('memoryCancel')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy || newTagName.trim() === '', onClick: () => void createTag() }, busy ? t('memorySaving') : t('memoryCreate'))
          )
        }),
        projectEditor && react.createElement(primitives.Modal, {
          open: open && projectEditor !== null,
          onClose: () => { if (!busy) setProjectEditor(null); },
          title: t('memoryEditProject'),
          closeLabel: t('memoryCancel'),
          className: 'dsh-session-kit-memory-form-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory-form' },
            renderFormError('projectEditor'),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryDirectoryName')),
              react.createElement('input', { className: 'dsh-session-kit-rename-input', value: projectEditor.name, disabled: busy || projectEditor.protected, onChange: (event) => { const value = event.currentTarget.value; setProjectEditor((current) => current && { ...current, name: value }); }, 'aria-label': t('memoryDirectoryName') })
            ),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memoryRemark')),
              react.createElement('textarea', { className: 'dsh-session-kit-memory-mini-textarea', value: projectEditor.remark, disabled: busy, rows: 2, maxLength: 500, placeholder: t('memoryRemarkPlaceholder'), onChange: (event) => { const value = event.currentTarget.value; setProjectEditor((current) => current && { ...current, remark: value }); }, 'aria-label': t('memoryRemark') })
            ),
            react.createElement(primitives.Button, {
              variant: 'outline',
              size: 'sm',
              className: 'dsh-session-kit-memory-manual-toggle-button',
              disabled: busy || !currentSessionId || projectEditor.allSessionsForSession === true,
              'aria-pressed': projectEditor.manualEnabled === true,
              onClick: () => setProjectEditor((current) => current && { ...current, manualEnabled: !current.manualEnabled })
            },
              renderSwitch(projectEditor.manualEnabled === true),
              react.createElement('span', null, projectEditor.manualEnabled === true ? t('memoryManualOn') : t('memoryManualOff'))
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: () => setProjectEditor(null) }, t('memoryCancel')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy || projectEditor.name.trim() === '', onClick: () => void saveProjectEditor() }, busy ? t('memorySaving') : t('memorySave'))
          )
        }),
        editor && react.createElement(primitives.Modal, {
          open: open && editor !== null,
          onClose: () => { if (!busy) { setEditor(null); setEditorNotice(null); } },
          title: t('memoryEdit'),
          closeLabel: t('memoryCancel'),
          className: 'dsh-session-kit-memory-form-modal',
          children: react.createElement('div', { className: 'dsh-session-kit-memory-form' },
            renderEditorFeedback(),
            react.createElement('div', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('div', { className: 'dsh-session-kit-memory-editor-head' },
                react.createElement('label', { htmlFor: `dsh-session-kit-memory-editor-text-${editor.memoryId}` }, t('memoryText')),
                editor !== null && react.createElement(primitives.Button, {
                  variant: 'outline',
                  size: 'sm',
                  className: 'dsh-session-kit-memory-beautify-button',
                  disabled: busy || editor.text.trim() === '',
                  title: t('memoryBeautifyFormat'),
                  onClick: beautifyEditorText
                }, t('memoryBeautifyFormat'))
              ),
              react.createElement('textarea', { id: `dsh-session-kit-memory-editor-text-${editor.memoryId}`, className: 'dsh-session-kit-global-prompt-textarea dsh-session-kit-memory-editor-textarea', value: editor.text, disabled: busy, rows: 6, onChange: (event) => { const value = event.currentTarget.value; setEditor((current) => current && { ...current, text: value }); setEditorNotice(null); }, 'aria-label': t('memoryText') })
            ),
            react.createElement('label', { className: 'dsh-session-kit-global-prompt-field' },
              react.createElement('span', null, t('memorySelectDirectory')),
              react.createElement(MemorySelect, { value: editor.directoryId, options: directoryOptions, disabled: busy || directories.length === 0, placeholder: editorDirectory?.name || t('memorySelectDirectory'), ariaLabel: t('memorySelectDirectory'), searchable: true, searchPlaceholder: t('memorySearchDirectories'), onChange: (value) => setEditor((current) => current && { ...current, directoryId: value }) })
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-form-status' },
              react.createElement(primitives.Button, {
                variant: 'outline',
                size: 'sm',
                className: 'dsh-session-kit-memory-manual-toggle-button',
                disabled: busy,
                'aria-pressed': editor.status === 'active',
                'aria-label': t('memoryActive'),
                onClick: () => setEditor((current) => current && { ...current, status: current.status === 'active' ? 'inactive' : 'active' })
              }, renderSwitch(editor.status === 'active'), react.createElement('span', null, editor.status === 'active' ? t('memoryActivated') : t('memoryDeactivated')))
            ),
            /* 固定注入开关：与卡片顶部那个是同一个字段的两处入口，编辑时无需关掉弹窗去卡片上切。
               文案用「已固定/未固定」表达当前状态（与上方状态开关的「已激活/已停用」同构）；
               卡片顶部那个是操作入口，仍用「固定注入」动作名。
               只对已存储记忆呈现——临时记忆没有 pinned 语义。 */
            editor.persisted && react.createElement('div', { className: 'dsh-session-kit-memory-form-status' },
              react.createElement(primitives.Button, {
                variant: 'outline',
                size: 'sm',
                className: 'dsh-session-kit-memory-manual-toggle-button',
                disabled: busy,
                title: t('memoryPinnedHelp'),
                'aria-pressed': editor.pinned === true,
                'aria-label': t('memoryPinned'),
                onClick: () => setEditor((current) => current && { ...current, pinned: current.pinned !== true })
              }, renderSwitch(editor.pinned === true), react.createElement('span', null, editor.pinned === true ? t('memoryPinnedOn') : t('memoryPinnedOff')))
            ),
            react.createElement('div', { className: 'dsh-session-kit-memory-tag-picker-field' },
              (() => { const picker = renderTagChecks(editor.tagNames, toggleEditorTag, editorTagQuery, setEditorTagQuery, editorTagOnlySelected, setEditorTagOnlySelected); return [picker.head, picker.list]; })()
            )
          ),
          footer: react.createElement(react.Fragment, null,
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy, onClick: () => { setEditor(null); setEditorNotice(null); } }, t('memoryCancel')),
            react.createElement(primitives.Button, { variant: 'outline', disabled: busy || editor.text.trim() === '', onClick: () => void saveEditor() }, busy ? t('memorySaving') : t('memorySave'))
          )
        }),
        react.createElement(DeleteConfirmDialog, {
          open: open && memoryInjectTarget !== null,
          t,
          title: t('memoryInject'),
          message: t('memoryInjectConfirm'),
          confirmLabel: t('memoryInject'),
          onCancel: () => setMemoryInjectTarget(null),
          onConfirm: () => void confirmMemoryInject(),
          busy
        }),
        react.createElement(DeleteConfirmDialog, {
          open: open && deleteTarget !== null,
          t,
          title: t('memoryDelete'),
          message: deleteTarget?.type === 'directory'
            ? fillTemplate(t('memoryConfirmDeleteDirectory'), { name: deleteTarget?.title || '' })
            : deleteTarget?.type === 'tag'
              ? fillTemplate(t('memoryConfirmDeleteTag'), { name: deleteTarget?.title || '' })
              : t('memoryConfirmDelete'),
          confirmLabel: t('memoryDelete'),
          onCancel: () => setDeleteTarget(null),
          onConfirm: () => void confirmDelete(),
          busy
        }),
        react.createElement(DeleteConfirmDialog, {
          open: open && clearLogsOpen,
          t,
          title: t('memoryLogsClearConfirmTitle'),
          message: t('memoryLogsClearConfirmDesc'),
          confirmLabel: t('memoryLogsClear'),
          onCancel: () => setClearLogsOpen(false),
          onConfirm: () => void confirmClearLogs(),
          busy
        })
      );
    }

    /* 标题栏右侧的“复制会话ID”。Modal 的 header 是固定结构（h2 + 关闭按钮），
       没有插槽，故把 title 传成 flex 节点：标题文字与按钮并排，CSS 让 h2 撑满，
       按钮即呈现在标题右边。复制结果的提示按用户要求放在底部、与“关闭”同一行。 */

/* withRestartHint (SK:11881~11887) */
    function withRestartHint(t, message) {
      const text = String(message ?? '');
      return /40[45]/u.test(text) ? `${text} · ${t('needRestart')}` : text;
    }

    /* 注入源开关：一处集中展示「什么会往模型上下文塞文字」，默认全关。
       勾选即存（单键 POST）；失败回滚并报错。 */

/* InjectionSourcesDialog (SK:11888~11981) */
    function InjectionSourcesDialog({ open, t, onClose }) {
      const DEFAULTS = { memoryGuide: false, recall: false, firstTurnMatch: false, memoryRequest: false, taskHint: false, globalPrompt: false };
      const loadedRef = react.useRef(false);
      const [values, setValues] = react.useState(DEFAULTS);
      const [loading, setLoading] = react.useState(true);
      const [busyKey, setBusyKey] = react.useState('');
      const [error, setError] = react.useState(null);
      const [notice, setNotice] = react.useState('');
      const rows = [
        { id: 'memoryGuide', label: t('injectGuide'), hint: t('injectGuideHint') },
        { id: 'recall', label: t('injectRecall'), hint: t('injectRecallHint') },
        { id: 'firstTurnMatch', label: t('injectMatch'), hint: t('injectMatchHint') },
        { id: 'memoryRequest', label: t('injectRequest'), hint: t('injectRequestHint') },
        { id: 'taskHint', label: t('injectTask'), hint: t('injectTaskHint') },
        { id: 'globalPrompt', label: t('injectGlobalPrompt'), hint: t('injectGlobalPromptHint') }
      ];
      react.useEffect(() => {
        if (!open) return undefined;
        let cancelled = false;
        setLoading(!loadedRef.current);
        setError(null);
        (async () => {
          const response = await fetch(INJECTION_SOURCES_ROUTE);
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
          if (cancelled) return;
          setValues({ ...DEFAULTS, ...(data.value || {}) });
          loadedRef.current = true;
        })().catch((reason) => { if (!cancelled) setError(withRestartHint(t, reason?.message ?? reason)); })
          .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
      }, [open]);
      const toggle = async (key, next) => {
        if (busyKey !== '') return;
        const previous = values;
        setValues({ ...previous, [key]: next });
        setBusyKey(key);
        setError(null);
        setNotice('');
        try {
          const response = await fetch(INJECTION_SOURCES_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ [key]: next })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) throw new Error(data.error?.code || data.error || `HTTP ${response.status}`);
          setValues({ ...DEFAULTS, ...(data.value || {}) });
          setNotice(t('injectSaved'));
          window.setTimeout(() => setNotice(''), 1400);
        } catch (reason) {
          setValues(previous);
          setError(`${t('injectFailed')}: ${withRestartHint(t, reason?.message ?? reason)}`);
        } finally {
          setBusyKey('');
        }
      };
      return react.createElement(primitives.Modal, {
        open,
        onClose,
        shortcutModal: 'settings',
        title: t('injectTitle'),
        closeLabel: t('archiveClose'),
        className: 'dsh-session-kit-inject-modal',
        children: react.createElement('div', { className: 'dsh-session-kit-inject' },
          notice !== '' && react.createElement('div', { role: 'status', className: 'dsh-session-kit-compaction-success' }, notice),
          error && react.createElement('div', { role: 'alert', className: 'dsh-session-kit-compaction-error' }, error),
          react.createElement('p', { className: 'dsh-session-kit-compaction-desc' }, t('injectDesc')),
          loading && !loadedRef.current && react.createElement('div', { className: 'dsh-session-kit-archive-empty' }, t('archiveLoading')),
          (!loading || loadedRef.current) && react.createElement('div', { className: 'dsh-session-kit-inject-list' },
            rows.map((row) => react.createElement('label', { key: row.id, className: 'dsh-session-kit-inject-row', title: row.hint },
              react.createElement('input', {
                type: 'checkbox',
                checked: values[row.id] === true,
                disabled: busyKey !== '',
                onChange: (event) => void toggle(row.id, event.currentTarget.checked)
              }),
              react.createElement('span', { className: 'dsh-session-kit-inject-label' }, row.label),
              react.createElement('small', { className: 'dsh-session-kit-inject-hint' }, row.hint)
            )))
        ),
        footer: react.createElement(primitives.Button, { variant: 'outline', onClick: onClose }, t('archiveClose'))
      });
    }


    /* ============ 排序共用件（工作区管理 / 会话搬家两个面板共用，2026-10-11） ============
       落点算法必须与宿主一致：宿主 dsh-workspace 的 insertBefore/insertSessionBefore 是
       「从数组里摘掉被移项，再在 anchor 的位置插回去，anchor 为空 = 追加到末尾」，
       所以 anchor 一定要在「去掉被移项之后」的数组里找，否则差一位（踩过一次）。
       拖动用 Pointer Events + setPointerCapture（手机触摸也吃），手柄 touch-action:none
       所以从手柄起拖不会滚页；整行长按 320ms 也能起拖；↑↓ 按钮是稳的兜底。 */

    /** 落点 → 宿主 anchor。hit={id, after}；after=true 表示插到该行下面。 */

    function apply(ctx) {
      const applyCtx = ctx
      if (!ctx.slots) {
        // 防御：inject 声明链断裂时绝不炸 shell——丢一张卡片远好于崩整页。
        console.warn('[dsh-knowledge-sqlite] ctx.slots unavailable; settings card skipped')
        return
      }
      try {
        if (ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect?.(() => ctx.locale.register(NS, { zh, en }), NS + ': dictionaries')
          const bound = typeof ctx.locale.bind === 'function' ? ctx.locale.bind(NS) : null
          if (bound) t = (key, vars) => {
            let out = bound(key) || zh[key] || key
            if (vars) for (const [k, v] of Object.entries(vars)) out = out.split('{' + k + '}').join(String(v))
            return out
          }
        }
      } catch (e) { try { console.warn('[dsh-knowledge-sqlite] locale init:', e) } catch {} }
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'knowledge-sqlite',
        order: 36,
        locale: NS,
        label: () => t('label'),
      }, () => h(ModelContext.Provider, { value: applyCtx }, h('div', { style: { display: 'grid', gap: 10 } },
        h(Collapsible, { title: t('memCardMemory'), desc: t('memDesc'), defaultOpen: true }, h(MemoryCard)),
        h(Collapsible, { title: t('memCardVec'), desc: t('memCardVecDesc') }, h(VecCard)),
        h(Collapsible, { title: t('memCardModel'), desc: t('memCardModelDesc') }, h(ModelCard)),
        h(Collapsible, { title: t('memCardPrompt'), desc: t('memCardPromptDesc') }, h(PromptCard)),
        h(Collapsible, { title: t('memCardSk'), desc: t('memCardSkDesc') }, h(SkMemoryCard, { ctx: applyCtx })),
        h(Collapsible, { title: t('memCardHealth'), desc: t('memCardHealthDesc') }, h(HealthCard))))))
    }
    exports.apply = apply
    // shell 的 ModuleLoader 按本 bundle 导出的 inject 给 apply 的 ctx 挂服务（OFM/webin 同款）；
    // 缺了它 ctx.slots 是 undefined，配合 immediately:true 会在 shell 初始化期炸整页。
    exports.inject = inject
    return module.exports
  }
})







