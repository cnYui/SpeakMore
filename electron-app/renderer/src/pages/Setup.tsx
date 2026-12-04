import { useEffect, useMemo, useState } from 'react'
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Typography } from '@mui/material'
import CloudDownloadIcon from '@mui/icons-material/CloudDownload'
import SettingsIcon from '@mui/icons-material/Settings'
import RefreshIcon from '@mui/icons-material/Refresh'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import DownloadIcon from '@mui/icons-material/Download'
import DeleteIcon from '@mui/icons-material/Delete'
import { glassItemSx, glassSectionSx, pageSx, pageTitleSx, typo } from '../uiTokens'
import { useI18n, type TranslationKey } from '../i18n'
import {
  chooseModelCacheDirectory,
  deleteVoiceModel,
  downloadVoiceModelOnly,
  getVoiceModelStatus,
  startVoiceModelDownload,
  type VoiceModelOption,
  type VoiceModelStatus,
} from '../services/modelSetupStore'
import { ASR_MODELS, loadSettings, saveSettings, type LocalSettings } from '../services/settingsStore'

type SetupProps = {
  onOpenSettings: () => void
}

const sectionSx = {
  ...glassSectionSx,
}

const rowSx = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 2,
  py: 0.75,
}

const modelCardSx = {
  ...glassItemSx,
  borderRadius: '16px',
  px: 2,
  py: 1.5,
}

function isModelBusy(status: VoiceModelStatus | null) {
  return status?.status === 'downloading' || status?.status === 'loading'
}

function formatBytes(bytes = 0) {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`
}

function getStatusKey(status: VoiceModelStatus | null): TranslationKey {
  if (status?.status === 'downloading') return 'setup.modelStatus.downloading'
  if (status?.status === 'loading') return 'setup.modelStatus.loading'
  if (status?.status === 'ready') return 'setup.modelStatus.ready'
  if (status?.status === 'failed') return 'setup.modelStatus.failed'
  if (status?.status === 'unavailable') return 'setup.modelStatus.unavailable'
  if (status?.cached) return 'setup.modelStatus.cached'
  return 'setup.modelStatus.idle'
}

function getModelOptionStatusKey(option: VoiceModelOption): TranslationKey {
  if (option.status === 'downloading') return 'setup.modelStatus.downloading'
  if (option.status === 'loading') return 'setup.modelStatus.loading'
  if (option.status === 'failed') return 'setup.modelStatus.failed'
  if (option.active && option.status === 'ready') return 'setup.modelStatus.ready'
  return option.cached ? 'setup.modelStatus.cached' : 'setup.modelNotDownloaded'
}

// 只有下载好并且正在加载 / 已就绪的当前模型才算“在用”；设置里选中但还没下载或没加载的不算。
function isModelInUse(option: VoiceModelOption) {
  return option.active && option.cached && (option.status === 'ready' || option.status === 'loading')
}

// 后端不可用时也要能列出模型，用共享元数据兜底。
function getModelOptions(status: VoiceModelStatus | null, activeModelId: string): VoiceModelOption[] {
  if (status?.models?.length) return status.models
  return ASR_MODELS.map((model) => ({
    model_id: model.id,
    repo_id: model.repoId,
    label: model.label,
    variant: model.variant,
    runtime: model.runtime,
    size_bytes: model.sizeBytes,
    active: model.id === activeModelId,
    cached: false,
    status: 'idle',
    detail: '',
    downloaded_bytes: 0,
    total_bytes: 0,
    progress_percent: null,
    downloaded_files: 0,
    total_files: 0,
    file_progress_percent: null,
  }))
}

function getModelDescriptionKey(modelId: string): TranslationKey | null {
  if (modelId === 'sensevoice-small') return 'setup.modelDesc.sensevoice-small'
  if (modelId === 'sensevoice-small-int8') return 'setup.modelDesc.sensevoice-small-int8'
  return null
}

export default function Setup({ onOpenSettings }: SetupProps) {
  const { t } = useI18n()
  const [modelStatus, setModelStatus] = useState<VoiceModelStatus | null>(null)
  const [settings, setSettings] = useState<LocalSettings | null>(null)
  const [isStartingDownload, setIsStartingDownload] = useState(false)
  // 删除模型：等待用户确认的模型、删除进行中。
  const [deleteTarget, setDeleteTarget] = useState<VoiceModelOption | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  // 模型列表上方的操作结果提示（下载没开始、删除失败、别处还有一份）。
  const [listNotice, setListNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)

  const currentProvider = useMemo(() => (
    settings?.llm.providers.find((provider) => provider.id === settings.llm.providerId)
      ?? settings?.llm.providers[0]
  ), [settings])
  const currentApiKey = currentProvider ? settings?.llm.apiKeys[currentProvider.id]?.trim() : ''
  const apiConfigured = Boolean(currentApiKey)
  const selectedModelCacheDir = settings?.modelCacheDir?.trim() || ''
  const effectiveModelCacheDir = selectedModelCacheDir || modelStatus?.cache_dir || ''
  const activeModelId = modelStatus?.active_model_id || settings?.asrModelId || ''
  const modelOptions = getModelOptions(modelStatus, activeModelId)
  const activeModelOption = modelOptions.find((option) => option.active)

  const refresh = async () => {
    const nextSettings = await loadSettings()
    const nextStatus = await getVoiceModelStatus(nextSettings.modelCacheDir)
    setModelStatus(nextStatus)
    setSettings(nextSettings)
  }

  useEffect(() => {
    let cancelled = false

    const refreshIfMounted = async () => {
      const nextSettings = await loadSettings()
      const nextStatus = await getVoiceModelStatus(nextSettings.modelCacheDir)
      if (cancelled) return
      setModelStatus(nextStatus)
      setSettings(nextSettings)
    }

    void refreshIfMounted()
    const timer = window.setInterval(() => {
      void refreshIfMounted()
    }, 1000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const handleStartDownload = async () => {
    setIsStartingDownload(true)
    try {
      setModelStatus(await startVoiceModelDownload(effectiveModelCacheDir))
    } finally {
      setIsStartingDownload(false)
    }
  }

  // 返回下载请求是否送到了后端；没送到时每秒刷新会盖掉状态，所以单独留一条提示。
  const requestDownload = async (modelId: string) => {
    const nextStatus = await downloadVoiceModelOnly(modelId, effectiveModelCacheDir)
    setModelStatus(nextStatus)
    if (nextStatus.status !== 'unavailable') return true
    setListNotice({ kind: 'error', text: `${t('setup.downloadNotStarted')}${nextStatus.detail}` })
    return false
  }

  const handleDownloadOnly = async (modelId: string) => {
    setListNotice(null)
    await requestDownload(modelId)
  }

  const handleDownloadAll = async () => {
    setListNotice(null)
    for (const option of modelOptions) {
      if (option.cached || option.status === 'downloading') continue
      if (!(await requestDownload(option.model_id))) break
    }
  }

  // 切换：先保存设置（之后的状态查询都带新模型），再让后端加载新模型。
  const handleUseModel = async (modelId: string) => {
    if (!settings) return
    setIsStartingDownload(true)
    try {
      const nextSettings = await saveSettings({ ...settings, asrModelId: modelId })
      setSettings(nextSettings)
      setModelStatus(await startVoiceModelDownload(effectiveModelCacheDir, modelId))
    } finally {
      setIsStartingDownload(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setIsDeleting(true)
    setListNotice(null)
    const result = await deleteVoiceModel(target.model_id, effectiveModelCacheDir)
    setIsDeleting(false)
    setDeleteTarget(null)
    if (!result.ok) {
      setListNotice({ kind: 'error', text: `${t('setup.deleteModelFailed')}${result.detail}` })
      return
    }
    if (result.status) setModelStatus(result.status)
    if (result.externalLocations.length > 0) {
      setListNotice({ kind: 'info', text: t('setup.deleteModelExternal').replace('{paths}', result.externalLocations.join('、')) })
    }
  }

  const handleChooseModelCacheDir = async () => {
    const result = await chooseModelCacheDirectory(effectiveModelCacheDir)
    if (!result.success || result.canceled || !result.path || !settings) return
    const nextSettings = await saveSettings({ ...settings, modelCacheDir: result.path })
    setSettings(nextSettings)
    setModelStatus(await getVoiceModelStatus(nextSettings.modelCacheDir))
  }

  const anyModelDownloading = modelOptions.some((option) => option.status === 'downloading')
  const busy = isModelBusy(modelStatus) || isStartingDownload
  const isDownloaded = Boolean(modelStatus?.cached)
  const hasAnyDownloadedModel = isDownloaded || modelOptions.some((option) => option.cached)
  const isReady = Boolean(modelStatus?.ready || modelStatus?.status === 'ready')
  const canChooseCacheDir = !hasAnyDownloadedModel && !isReady && !busy && !anyModelDownloading
  const canDownloadAll = modelOptions.some((option) => !option.cached && option.status !== 'downloading')
  const downloadProgressPercent = modelStatus?.progress_percent ?? null
  const fileProgressPercent = modelStatus?.file_progress_percent ?? null
  const hasDownloadProgress = modelStatus?.status === 'downloading'
    && typeof downloadProgressPercent === 'number'
    && (modelStatus?.total_bytes ?? 0) > 0
  const hasFileProgress = modelStatus?.status === 'downloading'
    && typeof fileProgressPercent === 'number'
    && (modelStatus?.total_files ?? 0) > 0
  const shouldExplainFileProgressPause = hasFileProgress && (modelStatus?.downloaded_files ?? 0) === 0
  const statusText = t(getStatusKey(modelStatus))
  const modelActionText = isReady
    ? t('setup.modelReady')
    : isDownloaded
      ? t('setup.loadModel')
      : t('setup.startDownload')

  return (
    <Box sx={{ ...pageSx, maxWidth: 760 }}>
      <Typography sx={{ ...pageTitleSx, mb: 1 }}>{t('setup.title')}</Typography>
      <Typography sx={{ ...typo.body, color: 'text.secondary', mb: 3 }}>
        {t('setup.subtitle')}
      </Typography>

      <Box sx={sectionSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
          <Typography sx={{ ...typo.heading }}>{t('setup.model')}</Typography>
          <Chip
            size="small"
            label={statusText}
            color={modelStatus?.status === 'ready' ? 'success' : modelStatus?.status === 'failed' ? 'error' : 'default'}
          />
        </Box>

        <Box sx={rowSx}>
          <Typography sx={{ color: 'text.secondary' }}>{t('setup.modelName')}</Typography>
          <Typography sx={{ textAlign: 'right' }}>
            {activeModelOption
              ? `${activeModelOption.label}${activeModelOption.variant ? ` · ${activeModelOption.variant}` : ''}`
              : modelStatus?.repo_id || 'FunAudioLLM/SenseVoiceSmall'}
          </Typography>
        </Box>
        <Box sx={rowSx}>
          <Typography sx={{ color: 'text.secondary' }}>{t('setup.cacheDir')}</Typography>
          <Typography sx={{ textAlign: 'right', wordBreak: 'break-all' }}>{effectiveModelCacheDir || '-'}</Typography>
        </Box>
        {modelStatus?.detail ? (
          <Typography sx={{ ...typo.caption, color: modelStatus.status === 'failed' ? 'error.main' : 'text.secondary', mt: 1 }}>
            {modelStatus.detail}
          </Typography>
        ) : null}
        {busy ? (
          <Box sx={{ mt: 2 }}>
            <LinearProgress
              variant={hasDownloadProgress ? 'determinate' : 'indeterminate'}
              value={hasDownloadProgress ? downloadProgressPercent : undefined}
            />
            {hasDownloadProgress ? (
              <Typography sx={{ ...typo.caption, color: 'text.secondary', mt: 0.75 }}>
                {`${downloadProgressPercent}% · ${formatBytes(modelStatus?.downloaded_bytes)} / ${formatBytes(modelStatus?.total_bytes)}`}
              </Typography>
            ) : hasFileProgress ? (
              <Typography sx={{ ...typo.caption, color: 'text.secondary', mt: 0.75 }}>
                {`${t('setup.modelFilesProgress')} ${modelStatus?.downloaded_files} / ${modelStatus?.total_files}${shouldExplainFileProgressPause ? ` · ${t('setup.modelFilesProgressHint')}` : ''}`}
              </Typography>
            ) : null}
          </Box>
        ) : null}

        <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
          {canChooseCacheDir ? (
            <Button
              variant="outlined"
              startIcon={<FolderOpenIcon />}
              onClick={() => void handleChooseModelCacheDir()}
            >
              {t('setup.chooseCacheDir')}
            </Button>
          ) : null}
          <Button
            variant="contained"
            startIcon={<CloudDownloadIcon />}
            onClick={() => void handleStartDownload()}
            disabled={busy || modelStatus?.status === 'ready' || activeModelOption?.status === 'downloading'}
          >
            {modelActionText}
          </Button>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => void refresh()}
            disabled={busy}
          >
            {t('setup.refresh')}
          </Button>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 3, mb: 0.5 }}>
          <Typography sx={{ ...typo.bodyMedium }}>{t('setup.modelList')}</Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={() => void handleDownloadAll()}
            disabled={!canDownloadAll}
          >
            {t('setup.downloadAll')}
          </Button>
        </Box>
        <Typography sx={{ ...typo.caption, color: 'text.secondary', mb: 1.5 }}>{t('setup.modelListHint')}</Typography>
        {listNotice ? (
          <Typography sx={{ ...typo.caption, color: listNotice.kind === 'error' ? 'error.main' : 'text.secondary', mb: 1.5 }}>
            {listNotice.text}
          </Typography>
        ) : null}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          {modelOptions.map((option) => {
            const descriptionKey = getModelDescriptionKey(option.model_id)
            const optionDownloading = option.status === 'downloading'
            const optionHasProgress = optionDownloading && typeof option.progress_percent === 'number' && option.total_bytes > 0
            const inUse = isModelInUse(option)
            // 当前模型的进度 / 失败原因如果顶部已经在显示，卡片里就不重复。
            const shownAbove = option.active && modelStatus?.status === option.status
            return (
              <Box key={option.model_id} sx={{ ...modelCardSx, borderColor: inUse ? 'primary.main' : 'var(--glass-border)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                    <Typography sx={{ ...typo.bodyMedium }}>
                      {option.label}{option.variant ? ` · ${option.variant}` : ''}
                    </Typography>
                    <Typography sx={{ ...typo.caption, color: 'text.secondary' }}>
                      {`${t('setup.approxSize')} ${formatBytes(option.size_bytes)}`}
                    </Typography>
                  </Box>
                  <Box sx={{ display: 'flex', gap: 0.75 }}>
                    {inUse ? <Chip size="small" color="primary" label={t('setup.modelInUse')} /> : null}
                    <Chip
                      size="small"
                      variant="outlined"
                      label={t(getModelOptionStatusKey(option))}
                      color={option.status === 'failed' ? 'error' : option.cached ? 'success' : 'default'}
                    />
                  </Box>
                </Box>
                {descriptionKey ? (
                  <Typography sx={{ ...typo.caption, color: 'text.secondary', mt: 0.75 }}>{t(descriptionKey)}</Typography>
                ) : null}
                {!shownAbove && option.detail && option.status === 'failed' ? (
                  <Typography sx={{ ...typo.caption, color: 'error.main', mt: 0.5 }}>{option.detail}</Typography>
                ) : null}
                {optionDownloading && !shownAbove ? (
                  <Box sx={{ mt: 1 }}>
                    <LinearProgress
                      variant={optionHasProgress ? 'determinate' : 'indeterminate'}
                      value={optionHasProgress ? option.progress_percent ?? 0 : undefined}
                    />
                    {optionHasProgress ? (
                      <Typography sx={{ ...typo.caption, color: 'text.secondary', mt: 0.5 }}>
                        {`${option.progress_percent}% · ${formatBytes(option.downloaded_bytes)} / ${formatBytes(option.total_bytes)}`}
                      </Typography>
                    ) : null}
                  </Box>
                ) : null}
                <Box sx={{ display: 'flex', gap: 1, mt: 1.25 }}>
                  {!option.cached ? (
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<DownloadIcon />}
                      onClick={() => void handleDownloadOnly(option.model_id)}
                      // 后端连不上时也可以点：打包态会先拉起后端，仍连不上就在上面提示原因。
                      disabled={optionDownloading || (option.active && busy)}
                    >
                      {t('setup.downloadModel')}
                    </Button>
                  ) : null}
                  {option.cached && !inUse ? (
                    <Button
                      size="small"
                      variant="contained"
                      onClick={() => void handleUseModel(option.model_id)}
                      disabled={busy || optionDownloading || modelStatus?.status === 'unavailable'}
                    >
                      {t('setup.useModel')}
                    </Button>
                  ) : null}
                  {option.cached ? (
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      startIcon={<DeleteIcon />}
                      onClick={() => setDeleteTarget(option)}
                      // 下载 / 加载中不能删（后端也会拒绝），当前模型在加载时同理。
                      disabled={optionDownloading || (option.active && busy) || isDeleting || modelStatus?.status === 'unavailable'}
                    >
                      {t('setup.deleteModel')}
                    </Button>
                  ) : null}
                </Box>
              </Box>
            )
          })}
        </Box>
      </Box>

      <Box sx={sectionSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
          <Typography sx={{ ...typo.heading }}>{t('setup.api')}</Typography>
          <Chip
            size="small"
            label={apiConfigured ? t('setup.apiReady') : t('setup.apiMissing')}
            color={apiConfigured ? 'success' : 'warning'}
          />
        </Box>
        <Typography sx={{ ...typo.caption, color: 'text.secondary', mb: 2 }}>
          {apiConfigured
            ? `${currentProvider?.label || 'DeepSeek'} ${t('setup.apiConfigured')}`
            : t('setup.apiRequired')}
        </Typography>
        <Button variant="outlined" startIcon={<SettingsIcon />} onClick={onOpenSettings}>
          {t('setup.openSettings')}
        </Button>
      </Box>
      <Dialog open={Boolean(deleteTarget)} onClose={() => (isDeleting ? undefined : setDeleteTarget(null))} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ ...typo.heading }}>{t('setup.deleteModelTitle')}</DialogTitle>
        <DialogContent>
          {deleteTarget ? (
            <>
              <Typography sx={{ ...typo.body }}>
                {t('setup.deleteModelBody')
                  .replace('{name}', `${deleteTarget.label}${deleteTarget.variant ? ` · ${deleteTarget.variant}` : ''}`)
                  .replace('{size}', formatBytes(deleteTarget.size_bytes))}
              </Typography>
              {deleteTarget.active ? (
                <Typography sx={{ ...typo.caption, color: 'warning.main', mt: 1.5 }}>{t('setup.deleteModelActiveWarning')}</Typography>
              ) : null}
            </>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button variant="outlined" onClick={() => setDeleteTarget(null)} disabled={isDeleting}>{t('setup.deleteModelCancel')}</Button>
          <Button variant="contained" color="error" onClick={() => void handleConfirmDelete()} disabled={isDeleting}>
            {t('setup.deleteModelConfirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
