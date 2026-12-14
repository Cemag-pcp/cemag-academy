'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft, CheckCircle2, Circle, Play, FileText, Image as ImageIcon,
  FileSpreadsheet, Video, Clock, Users, Award, ChevronDown, ChevronRight,
  Star, MessageSquare, BookOpen, CloudIcon, ExternalLink, File, AlertTriangle,
  X, XCircle, Pencil, ShieldAlert, ClipboardList, Loader2, ListChecks, Maximize2, ChevronLeft,
  PanelLeftClose, PanelLeftOpen, Lock, Info, MessageSquareText, Target,
} from 'lucide-react'
import { RespostasTentativasDialog } from '@/components/avaliacoes/respostas-tentativas-dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import type { Course, Lesson, DriveFile } from '@/lib/types'
import { useCursoDetail } from '@/lib/use-cursos'
import { useAuth } from '@/lib/auth-context'
import { usePageTitle } from '@/lib/page-title'
import { DriveSyncPanel } from './drive-sync-panel'
import { DriveFileViewer } from './drive-file-viewer'
import { CursoRespostasPanel } from './curso-respostas-panel'
import { EficaciaEtapa, useMinhaEficacia } from './eficacia-etapa'
import { cn } from '@/lib/utils'
import { Carregando } from '@/components/ui/carregando'

/**
 * Converte links de vídeo para o formato que pode ser exibido dentro da página.
 * O YouTube bloqueia "watch?v=", "youtu.be/" e "shorts/" em iframe — só "/embed/" funciona.
 */
function toVideoEmbedUrl(url: string): string {
  const u = (url || '').trim()
  const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i)
  if (yt) {
    const t = u.match(/[?&](?:t|start)=(\d+)/)
    return `https://www.youtube.com/embed/${yt[1]}${t ? `?start=${t[1]}` : ''}`
  }
  const vimeo = u.match(/vimeo\.com\/(?:video\/)?(\d+)/i)
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`
  return u
}

function toDriveEmbedUrl(conteudo: string): string {
  if (!conteudo) return ''
  // Já é uma URL completa do Drive
  if (conteudo.startsWith('http')) {
    return conteudo
      .replace(/\/(view|edit|pub)(\?.*)?$/, '/preview')
      .replace(/\/preview\?.*$/, '/preview')
  }
  // É apenas o ID — constrói a URL de embed diretamente
  return `https://drive.google.com/file/d/${conteudo}/preview`
}

function extractDriveId(conteudo: string): string {
  if (!conteudo.startsWith('http')) return conteudo
  const m = conteudo.match(/\/d\/([a-zA-Z0-9_-]+)/)
  return m ? m[1] : conteudo
}

function DriveProxyViewer({ conteudo, titulo }: { conteudo: string; titulo: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState('')

  useEffect(() => {
    let objectUrl = ''
    async function load() {
      setLoading(true)
      setError('')
      try {
        const driveId = extractDriveId(conteudo)
        const base    = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000/api/v1'
        const token   = typeof window !== 'undefined' ? localStorage.getItem('@cemag:access') : ''
        const res     = await fetch(`${base}/acervo/drive-proxy/${driveId}/`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) {
          const corpo = await res.json().catch(() => null)
          throw new Error(corpo?.detail || `Erro ${res.status}`)
        }
        const blob = await res.blob()
        objectUrl  = URL.createObjectURL(blob)
        setBlobUrl(objectUrl)
      } catch (e: any) {
        setError(e.message ?? 'Não foi possível carregar o arquivo.')
      } finally {
        setLoading(false)
      }
    }
    load()
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [conteudo])

  if (loading) return (
    <div className="flex items-center justify-center h-60 rounded-xl border border-border gap-3 text-muted-foreground">
      <Loader2 className="w-5 h-5 animate-spin" />
      <span className="text-sm">Carregando arquivo...</span>
    </div>
  )
  if (error) return (
    <div className="flex items-center justify-center h-40 rounded-xl border border-dashed border-destructive/40 text-sm text-destructive gap-2">
      <AlertTriangle className="w-4 h-4" />
      {error}
    </div>
  )
  return (
    <div className="rounded-xl overflow-hidden border border-border">
      <iframe src={blobUrl!} className="w-full h-[600px] border-0" title={titulo} />
    </div>
  )
}

const LESSON_ICONS: Record<string, React.ElementType> = {
  video: Video,
  pdf: FileText,
  imagem: ImageIcon,
  excel: FileSpreadsheet,
  texto: BookOpen,
  drive: CloudIcon,
}

const DRIVE_CATEGORY_ICONS: Record<string, React.ElementType> = {
  video: Video,
  pdf: FileText,
  sheet: FileSpreadsheet,
  doc: FileText,
  slide: FileText,
  image: ImageIcon,
  other: File,
}

const DRIVE_CATEGORY_COLORS: Record<string, string> = {
  video:  'text-blue-500 bg-blue-500/10',
  pdf:    'text-red-500 bg-red-500/10',
  sheet:  'text-green-500 bg-green-500/10',
  doc:    'text-sky-500 bg-sky-500/10',
  slide:  'text-orange-500 bg-orange-500/10',
  image:  'text-purple-500 bg-purple-500/10',
  other:  'text-muted-foreground bg-muted',
}

const DRIVE_CATEGORY_LABELS: Record<string, string> = {
  video: 'Vídeo', pdf: 'PDF', sheet: 'Planilha',
  doc: 'Documento', slide: 'Apresentação', image: 'Imagem', other: 'Arquivo',
}

function formatBytes(bytes?: number | null) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDateTime(dateString: string) {
  const date = new Date(dateString)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  
  // Se foi hoje, mostra apenas o horário
  if (days === 0) {
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
  
  // Se foi ontem
  if (days === 1) {
    return `Ontem às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  }
  
  // Se foi nos últimos 7 dias
  if (days < 7) {
    return `${days} dias atrás`
  }
  
  // Caso contrário, mostra data completa com horário
  return date.toLocaleString('pt-BR', { 
    day: '2-digit', 
    month: '2-digit', 
    year: 'numeric',
    hour: '2-digit', 
    minute: '2-digit' 
  })
}

interface CursoDetailProps {
  cursoId: string
  onBack?: () => void
}

export function CursoDetail({ cursoId, onBack }: CursoDetailProps) {
  const router = useRouter()
  const { user } = useAuth()
  const { curso, progresso, discussions, loading, completeLesson, uncompleteLesson, completeDriveFile, uncompleteDriveFile, submitAssessment, postDiscussion } = useCursoDetail(cursoId)
  usePageTitle(curso?.titulo)

  const [driveMode, setDriveMode] = useState(false)
  const [respostasMode, setRespostasMode] = useState(false)
  const [verRespostas, setVerRespostas] = useState(false)
  const [foco, setFoco] = useState(false)
  // Abertura da trilha (descrição + visão geral dos módulos) antes do primeiro material
  const [apresentacao, setApresentacao] = useState(true)

  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null)
  const [completedLessons, setCompletedLessons] = useState<Set<string>>(new Set())
  const [completedDriveFiles, setCompletedDriveFiles] = useState<Set<string>>(new Set())
  const [openModules, setOpenModules] = useState<Set<string>>(new Set())
  const [openMateriais, setOpenMateriais] = useState(true)
  const [discussao, setDiscussao] = useState('')
  const [avaliando, setAvaliando] = useState(false)
  const [respostas, setRespostas] = useState<Record<string, string>>({})
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string[]>>({})
  const [submitting, setSubmitting] = useState(false)
  const [viewingFile, setViewingFile] = useState<DriveFile | null>(null)
  const [selectedDriveFile, setSelectedDriveFile] = useState<DriveFile | null>(null)
  const [showConfirmAvaliacao, setShowConfirmAvaliacao] = useState(false)
  const [showConfirmAbandonar, setShowConfirmAbandonar] = useState(false)
  // Enquanto marca/desmarca um material, o botão mostra o carregando e ignora novos cliques
  const [salvandoConclusao, setSalvandoConclusao] = useState(false)
  const salvandoRef = useRef(false)

  const isAdmin = user?.role === 'rh' || user?.role === 'gestor'

  // Avaliação de eficácia do próprio usuário: etapa final, depois da prova
  const [eficaciaMode, setEficaciaMode] = useState(false)
  const { dados: minhaEficacia, setDados: setMinhaEficacia } = useMinhaEficacia(
    cursoId, `${progresso?.statusAvaliacao}|${completedLessons.size}|${completedDriveFiles.size}`,
  )

  // Bloqueia saída da página durante avaliação
  useEffect(() => {
    if (!avaliando) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [avaliando])

  // Modo foco: Esc sai, e a página de trás não rola
  useEffect(() => {
    if (!foco) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFoco(false) }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [foco])

  async function handleExitAvaliacao() {
    // Saída sem finalizar → conta como tentativa com nota 0
    try {
      await submitAssessment([])
      toast.error('Avaliação abandonada. Contabilizada como tentativa com nota 0.')
    } catch {
      // ignora erro silencioso
    }
    setAvaliando(false)
    setRespostas({})
    setSelectedOptions({})
  }

  function openConfirmAvaliacao() {
    setShowConfirmAvaliacao(true)
  }

  function startAvaliacao() {
    setShowConfirmAvaliacao(false)
    setRespostas({})
    setSelectedOptions({})
    setAvaliando(true)
    setEficaciaMode(false)
    setDriveMode(false)
    setSelectedDriveFile(null)
    setSelectedLesson(null)
  }

  // Sync completed lessons and initial state when data loads
  useEffect(() => {
    setApresentacao(true)
    if (curso && curso.modulos.length > 0) {
      setSelectedLesson(curso.modulos[0]?.aulas[0] ?? null)
      setOpenModules(new Set([curso.modulos[0]?.id]))
    } else if (curso && curso.driveFiles && curso.driveFiles.length > 0) {
      // Se não há módulos mas há arquivos Drive, seleciona o primeiro arquivo
      setSelectedDriveFile(curso.driveFiles[0])
    }
  }, [curso?.id])

  useEffect(() => {
    if (progresso) {
      setCompletedLessons(new Set(progresso.aulasCompletas))
      setCompletedDriveFiles(new Set(progresso.arquivosDriveCompletos))
    }
  }, [progresso?.aulasCompletas?.length, progresso?.arquivosDriveCompletos?.length])

  if (loading || !curso) {
    return <Carregando />
  }

  const totalAulas = curso.modulos.reduce((acc, m) => acc + m.aulas.length, 0)
  const totalDriveFiles = curso.driveFiles?.length ?? 0
  const totalItens = totalAulas + totalDriveFiles
  const itensFeitos = Math.min(completedLessons.size + completedDriveFiles.size, totalItens)
  // Conteúdo (aulas + arquivos): 100% libera a avaliação final
  const percentualConteudo = totalItens > 0 ? Math.round((itensFeitos / totalItens) * 100) : 0
  // "% concluído" da trilha: conteúdo + avaliação final (aprovada) + avaliação de eficácia (respondida)
  const extrasTotal = (curso.avaliacao ? 1 : 0) + 1
  const extrasFeitos = (curso.avaliacao && progresso?.statusAvaliacao === 'aprovado' ? 1 : 0)
    + (minhaEficacia?.respondida ? 1 : 0)
  const etapasConcluidasTrilha = itensFeitos + extrasFeitos
  const totalEtapasTrilha = totalItens + extrasTotal
  const percentual = Math.min(Math.round((etapasConcluidasTrilha / totalEtapasTrilha) * 100), 100)

  // ── Sequência obrigatória ──────────────────────────────────────────────────
  // Aulas na ordem dos módulos, depois os arquivos do Drive. O colaborador só abre
  // uma etapa depois de concluir todas as anteriores (o servidor confere também).
  // RH e gestor navegam livremente para revisar o conteúdo.
  const etapas: ({ tipo: 'aula'; aula: Lesson; key: string } | { tipo: 'drive'; file: DriveFile; key: string })[] = [
    ...curso.modulos.flatMap(m => m.aulas.map(aula => ({ tipo: 'aula' as const, aula, key: `a-${aula.id}` }))),
    ...(curso.driveFiles ?? []).map(file => ({ tipo: 'drive' as const, file, key: `d-${file.drive_id}` })),
  ]
  const etapaConcluida = (e: (typeof etapas)[number]) =>
    e.tipo === 'aula' ? completedLessons.has(e.aula.id) : completedDriveFiles.has(e.file.drive_id)
  const primeiraPendente = etapas.findIndex(e => !etapaConcluida(e))
  const liberada = (key: string) => {
    if (isAdmin) return true
    const i = etapas.findIndex(e => e.key === key)
    return i >= 0 && (primeiraPendente === -1 || i <= primeiraPendente)
  }
  const MSG_BLOQUEIO = 'Conclua a etapa anterior para liberar esta.'

  function abrirEtapa(e: (typeof etapas)[number]) {
    if (!liberada(e.key)) { toast.info(MSG_BLOQUEIO); return }
    setApresentacao(false)
    setEficaciaMode(false)
    if (e.tipo === 'aula') { setSelectedDriveFile(null); setSelectedLesson(e.aula) }
    else { setSelectedLesson(null); setSelectedDriveFile(e.file) }
  }

  /** "Começar"/"Continuar": abre a primeira etapa ainda não concluída. */
  function continuarTrilha() {
    const e = etapas[primeiraPendente === -1 ? 0 : primeiraPendente]
    if (e) abrirEtapa(e)
  }

  async function comTrava(fn: () => Promise<void>) {
    if (salvandoRef.current) return
    salvandoRef.current = true
    setSalvandoConclusao(true)
    try { await fn() } finally {
      salvandoRef.current = false
      setSalvandoConclusao(false)
    }
  }

  function toggleLesson(id: string) { return comTrava(() => toggleLessonAgora(id)) }
  function toggleDriveFile(driveId: string) { return comTrava(() => toggleDriveFileAgora(driveId)) }

  async function toggleLessonAgora(id: string) {
    const wasCompleted = completedLessons.has(id)
    
    try {
      if (!wasCompleted) {
        // Marcar como concluída
        const result = await completeLesson(id, 0)
        if (result) {
          setCompletedLessons(new Set(result.aulasCompletas))
          toast.success('Aula marcada como concluída!')
        } else {
          toast.error('Erro ao marcar aula como concluída')
        }
      } else {
        // Desmarcar
        const result = await uncompleteLesson(id)
        if (result) {
          setCompletedLessons(new Set(result.aulasCompletas))
          toast.info('Aula desmarcada.')
        } else {
          toast.error('Erro ao desmarcar aula')
        }
      }
    } catch (error: any) {
      toast.error(error?.message ?? 'Erro ao atualizar progresso')
    }
  }

  async function toggleDriveFileAgora(driveId: string) {
    const wasDone = completedDriveFiles.has(driveId)
    try {
      if (!wasDone) {
        const result = await completeDriveFile(driveId)
        if (result) {
          setCompletedDriveFiles(new Set(result.arquivosDriveCompletos))
          toast.success('Material marcado como concluído!')
        }
      } else {
        const result = await uncompleteDriveFile(driveId)
        if (result) {
          setCompletedDriveFiles(new Set(result.arquivosDriveCompletos))
          toast.info('Material desmarcado.')
        }
      }
    } catch (error: any) {
      toast.error(error?.message ?? 'Erro ao atualizar progresso')
    }
  }

  function toggleModule(id: string) {
    setOpenModules(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  async function submitDiscussao() {
    if (!discussao.trim()) return
    try {
      await postDiscussion(discussao.trim())
      toast.success('Comentário enviado com sucesso!')
      setDiscussao('')
    } catch {
      toast.error('Erro ao enviar comentário.')
    }
  }

  function abrirEficacia() {
    setEficaciaMode(true)
    setApresentacao(false)
    setDriveMode(false)
    setRespostasMode(false)
  }

  async function handleSubmitAvaliacao() {
    setSubmitting(true)
    try {
      const respostasPayload = Object.entries(respostas).map(([questao_id, resposta]) => ({
        questao_id, resposta,
      }))
      const opcoesPayload = Object.entries(selectedOptions).map(([questao_id, opcoes_ids]) => ({
        questao_id, opcoes_ids,
      }))
      const all = [...respostasPayload, ...opcoesPayload.filter(o => !respostasPayload.find(r => r.questao_id === o.questao_id))]
      const result = await submitAssessment(all)
      if (result) {
        const nota = result.nota_avaliacao ?? result.notaAvaliacao
        const status = result.status_avaliacao ?? result.statusAvaliacao
        if (status === 'aprovado') {
          toast.success(`Avaliação aprovada! Nota: ${nota}. Agora, a avaliação de eficácia.`)
        } else if (status === 'reprovado') {
          toast.error(`Avaliação reprovada. Nota: ${nota}. Mínimo: ${curso?.avaliacao?.notaMinimaAprovacao ?? 0}`)
        } else {
          toast.success('Avaliação enviada! Aguarde a revisão do gestor. Enquanto isso, responda a avaliação de eficácia.')
        }
        // Feita a prova (qualquer resultado), segue para a última etapa: a avaliação de eficácia
        abrirEficacia()
      }
      setAvaliando(false)
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao enviar avaliação.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Cabeçalho */}
      <div className="flex items-center gap-4 px-6 py-4 border-b border-border bg-card">
        <Button variant="ghost" size="sm" onClick={onBack ?? (() => router.back())} className="gap-1.5 -ml-2">
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Button>
        <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-sm truncate">{curso.titulo}</h2>
            {curso.obrigatorio && (
              <Badge variant="outline" className="text-[10px] border-destructive/40 text-destructive flex-shrink-0">
                Obrigatório
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1">
            <Progress value={percentual} className="w-32 h-1.5" />
            <span className="text-xs text-muted-foreground">{percentual}% concluído</span>
          </div>
        </div>
        {!avaliando && curso.avaliacao && progresso?.progressId && (progresso.tentativasRealizadas ?? 0) > 0 && (
          <Button size="sm" variant="outline" className="flex-shrink-0 gap-1.5 text-xs" onClick={() => setVerRespostas(true)}>
            <ListChecks className="w-3.5 h-3.5" /> Minhas respostas
          </Button>
        )}
        {percentualConteudo === 100 && !avaliando && curso.avaliacao && (() => {
          const st = progresso?.statusAvaliacao
          const tentativasUsadas = progresso?.tentativasRealizadas ?? 0
          const tentativasMax = curso.avaliacao.tentativasPermitidas ?? 3

          if (st === 'aprovado') {
            return (
              <Badge variant="outline" className="flex-shrink-0 gap-1 border-green-500 text-green-600 text-xs px-2 py-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Aprovado
              </Badge>
            )
          }
          if (st === 'pendente') {
            return (
              <Badge variant="outline" className="flex-shrink-0 gap-1 border-yellow-500 text-yellow-600 text-xs px-2 py-1">
                <Clock className="w-3.5 h-3.5" /> Aguardando revisão
              </Badge>
            )
          }
          if (tentativasUsadas >= tentativasMax) {
            return (
              <Badge variant="outline" className="flex-shrink-0 gap-1 border-destructive/50 text-destructive text-xs px-2 py-1">
                <XCircle className="w-3.5 h-3.5" /> Sem tentativas restantes
              </Badge>
            )
          }
          return (
            <Button size="sm" onClick={openConfirmAvaliacao} className="flex-shrink-0">
              {st === 'reprovado' ? 'Tentar Novamente' : 'Fazer Avaliação'}
              {tentativasUsadas > 0 && (
                <span className="ml-1.5 text-[10px] opacity-70">
                  ({tentativasUsadas}/{tentativasMax})
                </span>
              )}
            </Button>
          )
        })()}
        {percentual === 100 && !avaliando && !curso.avaliacao && (
          <Badge variant="outline" className="flex-shrink-0 gap-1 border-green-500 text-green-600 text-xs px-2 py-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Concluído
          </Badge>
        )}
        {!avaliando && !respostasMode && !driveMode && !apresentacao && !eficaciaMode && (selectedLesson || selectedDriveFile) && (
          <Button size="sm" variant="outline" className="flex-shrink-0 gap-1.5" onClick={() => setFoco(true)}
                  title="Mostrar só o material, em tela cheia (Esc para sair)">
            <Maximize2 className="h-4 w-4" /> Modo foco
          </Button>
        )}
        {(user?.role === 'rh' || user?.role === 'gestor') && curso.avaliacao && (
          <Button
            size="sm"
            variant={respostasMode ? 'default' : 'outline'}
            className="flex-shrink-0 gap-1.5"
            onClick={() => { setRespostasMode(m => !m); setDriveMode(false); setAvaliando(false) }}
          >
            <ClipboardList className="h-4 w-4" />
            {respostasMode ? 'Fechar Respostas' : 'Respostas'}
          </Button>
        )}
        {(user?.role === 'rh' || user?.role === 'gestor') && (
          <Button
            size="sm"
            variant={driveMode ? 'default' : 'outline'}
            className="flex-shrink-0 gap-1.5"
            onClick={() => { setDriveMode(m => !m); setRespostasMode(false); setAvaliando(false) }}
          >
            <CloudIcon className="h-4 w-4" />
            {driveMode ? 'Fechar Drive' : 'Arquivos Drive'}
          </Button>
        )}
        {/* Quem criou a trilha (ou o RH) pode editá-la daqui */}
        {(user?.role === 'rh' || (user?.role === 'gestor' && curso.criadoPor === user.id)) && !avaliando && (
          <Button
            size="sm"
            variant="outline"
            className="flex-shrink-0 gap-1.5"
            onClick={() => router.push(`/cursos?editar=${curso.id}`)}
          >
            <Pencil className="h-4 w-4" />
            Editar
          </Button>
        )}
      </div>

      {/* Feedback que o instrutor deixou ao corrigir a avaliação de quem está logado */}
      {!avaliando && progresso?.feedbackGestor?.trim() && (
        <div className="flex items-start gap-3 px-6 py-3 border-b border-border bg-primary/5">
          <MessageSquareText className="w-4 h-4 mt-0.5 text-primary flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">Feedback do instrutor</p>
            <p className="text-sm text-foreground whitespace-pre-line break-words max-h-28 overflow-y-auto mt-0.5">
              {progresso.feedbackGestor.trim()}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar do curso — módulos/aulas + materiais */}
        <div className="w-72 flex-shrink-0 border-r border-border overflow-y-auto bg-muted/20">
          <div className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => { setApresentacao(true); setDriveMode(false); setRespostasMode(false); setEficaciaMode(false) }}
              className={cn(
                'w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-left text-xs font-semibold transition-colors',
                apresentacao && !driveMode && !respostasMode && !eficaciaMode ? 'bg-primary text-primary-foreground' : 'hover:bg-muted/60',
              )}
            >
              <Info className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="flex-1 truncate">Apresentação da trilha</span>
            </button>
            {curso.modulos.map((modulo) => (
              <Collapsible key={modulo.id} open={openModules.has(modulo.id)}>
                <CollapsibleTrigger
                  onClick={() => toggleModule(modulo.id)}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-muted/60 transition-colors text-left"
                >
                  {openModules.has(modulo.id)
                    ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  }
                  <span className="text-xs font-semibold flex-1 truncate">{modulo.titulo}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {modulo.aulas.filter(a => completedLessons.has(a.id)).length}/{modulo.aulas.length}
                  </span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="ml-2 space-y-0.5">
                    {modulo.aulas.map(aula => {
                      const Icon = LESSON_ICONS[aula.tipo] ?? BookOpen
                      const done = completedLessons.has(aula.id)
                      const isSelected = !apresentacao && selectedLesson?.id === aula.id
                      const travada = !liberada(`a-${aula.id}`)
                      return (
                        <div key={aula.id}>
                          <button
                            onClick={() => abrirEtapa({ tipo: 'aula', aula, key: `a-${aula.id}` })}
                            aria-disabled={travada}
                            title={travada ? MSG_BLOQUEIO : undefined}
                            className={cn(
                              'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-all text-xs',
                              isSelected ? 'bg-primary text-primary-foreground'
                                : travada ? 'text-muted-foreground/60 cursor-not-allowed'
                                : 'hover:bg-muted/60 text-foreground/80'
                            )}
                          >
                            {done
                              ? <CheckCircle2 className={cn('w-3.5 h-3.5 flex-shrink-0', isSelected ? 'text-primary-foreground' : 'text-success')} />
                              : travada
                                ? <Lock className="w-3.5 h-3.5 flex-shrink-0" />
                                : <Icon className={cn('w-3.5 h-3.5 flex-shrink-0', isSelected ? 'text-primary-foreground' : 'text-muted-foreground')} />
                            }
                            <span className="truncate flex-1">{aula.titulo}</span>
                            <span className={cn('flex-shrink-0 text-[10px]', isSelected ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                              {aula.duracao}min
                            </span>
                            {isAdmin && (aula as any).arquivos && (aula as any).arquivos.length > 0 && (
                              <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                                {(aula as any).arquivos.length}
                              </Badge>
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            ))}

            {/* Seção Materiais */}
            {curso.driveFiles && curso.driveFiles.length > 0 && (
              <Collapsible open={openMateriais} className="mt-1">
                <CollapsibleTrigger
                  onClick={() => setOpenMateriais(prev => !prev)}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-muted/60 transition-colors text-left"
                >
                  {openMateriais
                    ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  }
                  <File className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  <span className="text-xs font-semibold flex-1 truncate">Materiais</span>
                  <span className="text-[10px] text-muted-foreground">
                    {curso.driveFiles.length}
                  </span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="ml-2 space-y-0.5">
                    {curso.driveFiles.map((f: DriveFile) => {
                      const Icon = DRIVE_CATEGORY_ICONS[f.category] ?? File
                      const colorClass = DRIVE_CATEGORY_COLORS[f.category] ?? DRIVE_CATEGORY_COLORS.other
                      const label = DRIVE_CATEGORY_LABELS[f.category] ?? 'Arquivo'
                      const isSelected = !apresentacao && selectedDriveFile?.id === f.id
                      const canPreview = ['video', 'pdf', 'image', 'sheet', 'doc', 'slide'].includes(f.category)
                      const travada = !liberada(`d-${f.drive_id}`)
                      return (
                        <button
                          key={f.id}
                          onClick={() => abrirEtapa({ tipo: 'drive', file: f, key: `d-${f.drive_id}` })}
                          aria-disabled={travada}
                          title={travada ? MSG_BLOQUEIO : undefined}
                          className={cn(
                            'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-all text-xs',
                            isSelected ? 'bg-primary text-primary-foreground'
                              : travada ? 'text-muted-foreground/60 cursor-not-allowed'
                              : 'hover:bg-muted/60 text-foreground/80'
                          )}
                        >
                          <div className={cn('w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0',
                            isSelected ? 'bg-primary-foreground/20' : travada ? 'bg-muted' : colorClass)}>
                            {completedDriveFiles.has(f.drive_id)
                              ? <CheckCircle2 className={cn('w-3 h-3', isSelected ? 'text-primary-foreground' : 'text-success')} />
                              : travada
                                ? <Lock className="w-3 h-3" />
                                : <Icon className={cn('w-3 h-3', isSelected ? 'text-primary-foreground' : '')} />
                            }
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className={cn('text-xs truncate', isSelected ? 'text-primary-foreground' : '')}>
                              {f.name}
                            </p>
                            <p className={cn('text-[10px] mt-0.5', isSelected ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                              {label}{f.size ? ` · ${formatBytes(f.size)}` : ''}
                            </p>
                          </div>
                          {canPreview && (
                            <Play className={cn('w-3 h-3 flex-shrink-0', isSelected ? 'text-primary-foreground' : 'text-muted-foreground')} />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}

            {/* Avaliação */}
            {curso.avaliacao && (() => {
              const st = progresso?.statusAvaliacao
              const tentativasUsadas = progresso?.tentativasRealizadas ?? 0
              const tentativasMax = curso.avaliacao!.tentativasPermitidas ?? 3
              const podeRefazer = percentualConteudo === 100 && !st && tentativasUsadas < tentativasMax
              const podeRetry = percentualConteudo === 100 && st === 'reprovado' && tentativasUsadas < tentativasMax
              const canOpen = podeRefazer || podeRetry

              return (
                <div
                  className={cn(
                    'flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium',
                    canOpen ? 'text-primary cursor-pointer hover:bg-primary/10' : 'text-muted-foreground'
                  )}
                  onClick={() => { if (canOpen) openConfirmAvaliacao() }}
                >
                  <Award className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Avaliação Final</span>
                  {percentualConteudo < 100 && <span className="ml-auto text-[10px]">Bloqueado</span>}
                  {percentualConteudo === 100 && st === 'aprovado' && <CheckCircle2 className="ml-auto w-3 h-3 text-green-500" />}
                  {percentualConteudo === 100 && st === 'pendente' && <span className="ml-auto text-[10px] text-yellow-600">Revisão</span>}
                  {percentualConteudo === 100 && tentativasUsadas >= tentativasMax && !st && <span className="ml-auto text-[10px] text-destructive">Esgotado</span>}
                </div>
              )
            })()}

            {/* Avaliação de eficácia — última etapa, liberada logo após fazer a prova (ou concluir o conteúdo, sem prova) */}
            <button
              type="button"
              onClick={() => {
                if (!minhaEficacia?.liberada && !minhaEficacia?.respondida) {
                  toast.info(curso.avaliacao
                    ? 'A avaliação de eficácia libera assim que você fizer a avaliação final.'
                    : 'A avaliação de eficácia libera quando você concluir todo o conteúdo.')
                  return
                }
                abrirEficacia()
              }}
              className={cn(
                'w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors',
                eficaciaMode ? 'bg-primary text-primary-foreground'
                  : minhaEficacia?.liberada || minhaEficacia?.respondida ? 'text-primary hover:bg-primary/10'
                    : 'text-muted-foreground',
              )}
            >
              <Target className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="flex-1 truncate">Avaliação de eficácia</span>
              {minhaEficacia?.respondida
                ? <CheckCircle2 className={cn('w-3 h-3', eficaciaMode ? '' : 'text-green-500')} />
                : minhaEficacia?.liberada
                  ? <span className="text-[10px]">Responder</span>
                  : <span className="text-[10px]">Bloqueado</span>}
            </button>
          </div>
        </div>

        {/* Conteúdo principal */}
        <div className="flex-1 overflow-y-auto">
          {respostasMode ? (
            <div className="p-6 max-w-3xl mx-auto">
              <CursoRespostasPanel cursoId={cursoId} />
            </div>
          ) : driveMode ? (
            <div className="p-6 max-w-6xl mx-auto">
              <div className="mb-5">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <CloudIcon className="h-5 w-5 text-primary" />
                  Arquivos do Google Drive
                </h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Sincronize uma pasta do Google Drive para disponibilizar materiais como vídeos, PDFs, planilhas e apresentações.
                </p>
              </div>
              <DriveSyncPanel courseId={cursoId} />
            </div>
          ) : eficaciaMode ? (
            <EficaciaEtapa
              cursoId={cursoId}
              dados={minhaEficacia}
              temProva={!!curso.avaliacao}
              onRespondida={setMinhaEficacia}
            />
          ) : apresentacao ? (
            <ApresentacaoTrilha
              curso={curso}
              percentual={percentual}
              concluidas={etapasConcluidasTrilha}
              totalEtapas={totalEtapasTrilha}
              completedLessons={completedLessons}
              sequencial={!isAdmin}
              onComecar={continuarTrilha}
            />
          ) : selectedDriveFile ? (
            <div className="p-6 max-w-6xl mx-auto">
              <div className="mb-4">
                <div className="flex items-center gap-3">
                  {(() => {
                    const Icon = DRIVE_CATEGORY_ICONS[selectedDriveFile.category] ?? File
                    const colorClass = DRIVE_CATEGORY_COLORS[selectedDriveFile.category] ?? DRIVE_CATEGORY_COLORS.other
                    return (
                      <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0', colorClass)}>
                        <Icon className="w-5 h-5" />
                      </div>
                    )
                  })()}
                  <div className="flex-1">
                    <h3 className="text-lg font-bold">{selectedDriveFile.name}</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {DRIVE_CATEGORY_LABELS[selectedDriveFile.category] ?? 'Arquivo'}
                      {selectedDriveFile.size ? ` · ${formatBytes(selectedDriveFile.size)}` : ''}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(selectedDriveFile.web_view_link, '_blank')}
                    className="gap-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Abrir no Drive
                  </Button>
                </div>
              </div>

              {/* Player/Viewer for Drive File — served via backend proxy (no Google cookie needed) */}
              {['video', 'pdf', 'image', 'sheet', 'doc', 'slide'].includes(selectedDriveFile.category) && (
                <DriveFileViewer file={selectedDriveFile} />
              )}

              {/* Botão concluir material */}
              <div className="flex items-center justify-between pt-4 border-t border-border mt-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className={cn('w-4 h-4', completedDriveFiles.has(selectedDriveFile.drive_id) ? 'text-success' : 'text-muted-foreground')} />
                  {completedDriveFiles.has(selectedDriveFile.drive_id) ? 'Material concluído' : 'Marque como concluído ao terminar'}
                </div>
                <Button
                  onClick={() => toggleDriveFile(selectedDriveFile.drive_id)}
                  variant={completedDriveFiles.has(selectedDriveFile.drive_id) ? 'outline' : 'default'}
                  className="gap-2"
                  disabled={salvandoConclusao}
                >
                  {salvandoConclusao ? (
                    <><Loader2 className="w-4 h-4 animate-spin" /> Salvando…</>
                  ) : completedDriveFiles.has(selectedDriveFile.drive_id) ? (
                    <><CheckCircle2 className="w-4 h-4" /> Concluído</>
                  ) : (
                    <><Circle className="w-4 h-4" /> Marcar como Concluído</>
                  )}
                </Button>
              </div>

              {!['video', 'pdf', 'image', 'sheet', 'doc', 'slide'].includes(selectedDriveFile.category) && (
                <div className="flex items-center justify-center h-64 rounded-xl bg-muted/40 border border-dashed border-border">
                  <div className="text-center">
                    <File className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
                    <p className="text-sm font-medium">Visualização não disponível</p>
                    <p className="text-xs text-muted-foreground mt-1 mb-3">Este tipo de arquivo não pode ser visualizado no navegador</p>
                    <Button 
                      size="sm" 
                      variant="outline"
                      onClick={() => window.open(selectedDriveFile.web_view_link, '_blank')}
                    >
                      Abrir no Google Drive
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : selectedLesson ? (
            <div className="p-6 max-w-6xl mx-auto">
              <Tabs defaultValue="conteudo">
                <TabsList className="mb-4">
                  <TabsTrigger value="conteudo">Conteúdo</TabsTrigger>
                  <TabsTrigger value="discussao">
                    Discussão
                    {discussions.length > 0 && (
                      <span className="ml-1.5 bg-primary text-primary-foreground text-[9px] font-bold px-1.5 py-0.5 rounded-full">
                        {discussions.length}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="conteudo" className="space-y-4">
                  <div>
                    <h3 className="text-lg font-bold">{selectedLesson.titulo}</h3>
                    <p className="text-sm text-muted-foreground mt-1">{selectedLesson.descricao}</p>
                  </div>

                  {/* Renderização do conteúdo */}
                  {selectedLesson.tipo === 'video' && (
                    <div className="aspect-video rounded-xl overflow-hidden bg-black">
                      <iframe
                        src={toVideoEmbedUrl(selectedLesson.conteudo)}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  )}
                  {selectedLesson.tipo === 'pdf' && (
                    <div className="rounded-xl overflow-hidden border border-border bg-muted/20">
                      <iframe
                        src={selectedLesson.conteudo}
                        className="w-full h-[600px]"
                        title={selectedLesson.titulo}
                      />
                    </div>
                  )}
                  {selectedLesson.tipo === 'imagem' && (
                    <div className="rounded-xl overflow-hidden border border-border bg-muted/20 p-4">
                      <img
                        src={selectedLesson.conteudo}
                        alt={selectedLesson.titulo}
                        className="w-full h-auto max-h-[600px] object-contain mx-auto"
                      />
                    </div>
                  )}
                  {selectedLesson.tipo === 'texto' && (
                    <div className="prose prose-sm max-w-none bg-muted/20 rounded-xl p-6 text-sm leading-relaxed text-foreground">
                      {selectedLesson.conteudo}
                    </div>
                  )}
                  {selectedLesson.tipo === 'drive' && (
                    selectedLesson.conteudo
                      ? <DriveProxyViewer conteudo={selectedLesson.conteudo} titulo={selectedLesson.titulo} />
                      : (
                        <div className="flex items-center justify-center h-40 rounded-xl border border-dashed border-border text-sm text-muted-foreground gap-2">
                          <CloudIcon className="w-4 h-4" />
                          Nenhum link do Drive informado para esta aula.
                        </div>
                      )
                  )}

                  <div className="flex items-center justify-between pt-4 border-t border-border">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Clock className="w-4 h-4" />
                      {selectedLesson.duracao} minutos
                    </div>
                    <Button
                      onClick={() => toggleLesson(selectedLesson.id)}
                      variant={completedLessons.has(selectedLesson.id) ? 'outline' : 'default'}
                      className="gap-2"
                      disabled={salvandoConclusao}
                    >
                      {salvandoConclusao ? (
                        <><Loader2 className="w-4 h-4 animate-spin" /> Salvando…</>
                      ) : completedLessons.has(selectedLesson.id) ? (
                        <><CheckCircle2 className="w-4 h-4" /> Concluída</>
                      ) : (
                        <><Circle className="w-4 h-4" /> Marcar como Concluída</>
                      )}
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="discussao" className="space-y-4">
                  {discussions.map(d => (
                    <Card key={d.id}>
                      <CardContent className="pt-4">
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-semibold flex-shrink-0">
                            {d.autorNome.charAt(0)}
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium">{d.autorNome}</p>
                              <span className="text-xs text-muted-foreground">{formatDateTime(d.criadaEm)}</span>
                            </div>
                            <p className="text-sm mt-1 leading-relaxed">{d.mensagem}</p>
                            {d.respostas.map(r => (
                              <div key={r.id} className="mt-3 ml-4 pl-4 border-l-2 border-primary/20">
                                <div className="flex items-center gap-2">
                                  <p className="text-xs font-medium">{r.autorNome}</p>
                                  <span className="text-[10px] text-muted-foreground">{formatDateTime(r.criadaEm)}</span>
                                </div>
                                <p className="text-sm mt-0.5 leading-relaxed">{r.mensagem}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                  <div className="flex gap-3">
                    <Textarea
                      placeholder="Faça uma pergunta ou contribuição..."
                      value={discussao}
                      onChange={e => setDiscussao(e.target.value)}
                      className="min-h-[80px] text-sm"
                    />
                  </div>
                  <Button onClick={submitDiscussao} disabled={!discussao.trim()} className="gap-2">
                    <MessageSquare className="w-4 h-4" /> Enviar Comentário
                  </Button>
                </TabsContent>
              </Tabs>
            </div>
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm font-medium text-foreground">Selecione uma aula ou material para começar</p>
                {curso.driveFiles && curso.driveFiles.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {curso.driveFiles.length} material(is) disponível(is) na seção Materiais
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Avaliação em tela cheia ──────────────────────────────────────────── */}
      {avaliando && curso.avaliacao && (
        <div className="fixed inset-0 z-50 bg-background flex flex-col">
          {/* Header da avaliação */}
          <div className="flex items-center gap-4 px-6 py-4 border-b border-border bg-card shadow-sm flex-shrink-0">
            <div className="flex items-center gap-2 text-primary">
              <Award className="w-5 h-5" />
              <h2 className="font-bold text-base">{curso.avaliacao.titulo}</h2>
            </div>
            <div className="flex-1" />
            <span className="text-xs text-muted-foreground">
              Nota mínima: <strong>{curso.avaliacao.notaMinimaAprovacao}</strong> de 10
              &nbsp;·&nbsp;
              {curso.avaliacao.tentativasPermitidas} tentativa(s) permitida(s)
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => setShowConfirmAbandonar(true)}
            >
              <X className="w-4 h-4" />
              Sair (conta como tentativa)
            </Button>
          </div>

          {/* Alerta fixo */}
          <div className="flex-shrink-0 flex items-center gap-3 px-6 py-3 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800">
            <ShieldAlert className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <p className="text-xs text-amber-700 dark:text-amber-400">
              <strong>Atenção:</strong> Não saia desta tela sem finalizar. Se fechar ou navegar para outra página, a tentativa será registrada com nota 0.
            </p>
          </div>

          {/* Questões */}
          <div className="flex-1 overflow-y-auto">
            <div className="p-6 max-w-4xl mx-auto space-y-6">
              <div className="space-y-6">
                {curso.avaliacao.questoes.map((q, qi) => (
                  <Card key={q.id}>
                    <CardContent className="pt-5">
                      <p className="text-sm font-semibold mb-3">
                        {qi + 1}. {q.texto}
                        <span className="text-xs text-muted-foreground ml-2 font-normal">({q.peso} pts)</span>
                      </p>
                      {q.tipo === 'multipla_escolha' && q.opcoes && (
                        <div className="space-y-2">
                          {q.opcoes.map(op => {
                            const sel = (selectedOptions[q.id] ?? []).includes(op.id)
                            return (
                              <label key={op.id} className={cn(
                                'flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all text-sm',
                                sel ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                              )}>
                                <input
                                  type="radio"
                                  name={`questao-${q.id}`}
                                  checked={sel}
                                  onChange={() => {
                                    // Uma alternativa por questão
                                    setSelectedOptions(prev => ({ ...prev, [q.id]: [op.id] }))
                                  }}
                                  className="accent-primary"
                                />
                                {op.texto}
                              </label>
                            )
                          })}
                        </div>
                      )}
                      {q.tipo === 'aberta' && (
                        <Textarea
                          placeholder="Digite sua resposta aqui..."
                          value={respostas[q.id] ?? ''}
                          onChange={e => setRespostas(prev => ({ ...prev, [q.id]: e.target.value }))}
                          className="min-h-[100px] text-sm"
                        />
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="flex gap-3 pb-8">
                <Button
                  variant="outline"
                  className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setShowConfirmAbandonar(true)}
                >
                  <X className="w-4 h-4" /> Abandonar
                </Button>
                <Button onClick={handleSubmitAvaliacao} disabled={submitting} className="flex-1">
                  {submitting ? 'Enviando...' : 'Enviar Avaliação'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal de confirmação para ABANDONAR avaliação ───────────────────── */}
      <Dialog open={showConfirmAbandonar} onOpenChange={setShowConfirmAbandonar}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="w-5 h-5 text-destructive" />
              Tem certeza que deseja abandonar?
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 p-4 space-y-2">
              <p className="text-sm font-semibold text-destructive">Atenção: esta ação não pode ser desfeita.</p>
              <ul className="text-sm text-destructive/80 space-y-1.5 list-disc list-inside">
                <li>Suas respostas serão <strong>descartadas</strong>.</li>
                <li>A tentativa será registrada com <strong>nota 0</strong>.</li>
                <li>Isso contará para o limite de tentativas permitidas.</li>
              </ul>
            </div>
          </div>
          <div className="flex gap-3 pt-1">
            <Button variant="outline" className="flex-1" onClick={() => setShowConfirmAbandonar(false)}>
              Continuar avaliação
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              onClick={() => { setShowConfirmAbandonar(false); handleExitAvaliacao() }}
            >
              Abandonar mesmo assim
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal de confirmação para iniciar avaliação ─────────────────────── */}
      <Dialog open={showConfirmAvaliacao} onOpenChange={setShowConfirmAvaliacao}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Antes de começar a avaliação
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-4 space-y-2">
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Leia com atenção:</p>
              <ul className="text-sm text-amber-700 dark:text-amber-400 space-y-1.5 list-disc list-inside">
                <li>Você <strong>não poderá sair</strong> da avaliação sem finalizá-la.</li>
                <li>Se fechar a página, navegar para outro local ou clicar em <em>Abandonar</em>, a tentativa será registrada com <strong>nota 0</strong>.</li>
                <li>Responda todas as questões com calma antes de enviar.</li>
              </ul>
            </div>
            {curso?.avaliacao && (
              <p className="text-sm text-muted-foreground">
                Nota mínima para aprovação: <strong>{curso.avaliacao.notaMinimaAprovacao}</strong> de 10 &nbsp;·&nbsp;
                Tentativas permitidas: <strong>{curso.avaliacao.tentativasPermitidas}</strong>
              </p>
            )}
          </div>
          <div className="flex gap-3 pt-1">
            <Button variant="outline" className="flex-1" onClick={() => setShowConfirmAvaliacao(false)}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={startAvaliacao}>
              Entendi, iniciar avaliação
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Media Viewer Dialog */}
      <Dialog open={!!viewingFile} onOpenChange={(open) => !open && setViewingFile(null)}>
        <DialogContent className="max-w-7xl w-[95vw] h-[92vh] p-0">
          <DialogHeader className="px-6 py-3 border-b border-border">
            <DialogTitle className="text-base flex items-center justify-between">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                {viewingFile && (
                  <>
                    {(() => {
                      const Icon = DRIVE_CATEGORY_ICONS[viewingFile.category] ?? File
                      const colorClass = DRIVE_CATEGORY_COLORS[viewingFile.category] ?? DRIVE_CATEGORY_COLORS.other
                      return (
                        <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0', colorClass)}>
                          <Icon className="w-4 h-4" />
                        </div>
                      )
                    })()}
                    <span className="truncate">{viewingFile.name}</span>
                  </>
                )}
              </div>
              {viewingFile && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => window.open(viewingFile.web_view_link, '_blank')}
                  className="gap-2 flex-shrink-0"
                >
                  <ExternalLink className="w-4 h-4" />
                  Abrir no Drive
                </Button>
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-hidden bg-black">
            {viewingFile && (
              <>
                {viewingFile.category === 'video' && viewingFile.embed_url && (
                  <iframe
                    src={viewingFile.embed_url}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                )}
                {viewingFile.category === 'pdf' && (
                  <iframe
                    src={viewingFile.embed_url || `https://drive.google.com/file/d/${viewingFile.id}/preview`}
                    className="w-full h-full bg-white"
                  />
                )}
                {viewingFile.category === 'image' && (
                  <div className="w-full h-full flex items-center justify-center bg-muted/20 p-6">
                    <img
                      src={`https://drive.google.com/thumbnail?id=${viewingFile.id}&sz=w2000`}
                      alt={viewingFile.name}
                      className="max-w-full max-h-full object-contain rounded-lg"
                      onError={(e) => {
                        // Fallback para link de visualização
                        e.currentTarget.src = viewingFile.web_view_link
                      }}
                    />
                  </div>
                )}
                {viewingFile.category === 'sheet' && (
                  <iframe
                    src={viewingFile.embed_url || `https://docs.google.com/spreadsheets/d/${viewingFile.id}/preview`}
                    className="w-full h-full bg-white"
                  />
                )}
                {viewingFile.category === 'doc' && (
                  <iframe
                    src={viewingFile.embed_url || `https://docs.google.com/document/d/${viewingFile.id}/preview`}
                    className="w-full h-full bg-white"
                  />
                )}
                {viewingFile.category === 'slide' && (
                  <iframe
                    src={viewingFile.embed_url || `https://docs.google.com/presentation/d/${viewingFile.id}/preview`}
                    className="w-full h-full bg-white"
                  />
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <RespostasTentativasDialog
        progressoId={progresso?.progressId ?? null}
        open={verRespostas}
        onOpenChange={setVerRespostas}
        proprio
      />

      {foco && (() => {
        // Mesma sequência obrigatória da trilha (etapas), com as mesmas travas
        const itens = etapas
        const idx = itens.findIndex(i =>
          i.tipo === 'aula' ? i.aula.id === selectedLesson?.id && !selectedDriveFile : i.file.drive_id === selectedDriveFile?.drive_id)
        const atual = itens[idx]
        if (!atual) return null
        const irPara = (i: number) => { const item = itens[i]; if (item) abrirEtapa(item) }
        const proximoLiberado = idx < itens.length - 1 && liberada(itens[idx + 1].key)
        const concluido = atual.tipo === 'aula' ? completedLessons.has(atual.aula.id) : completedDriveFiles.has(atual.file.drive_id)
        const titulo = atual.tipo === 'aula' ? atual.aula.titulo : atual.file.name
        // Sumário da coluna esquerda: módulos com as aulas, e os arquivos do Drive no fim
        let n = 0
        const sumario: GrupoFoco[] = curso.modulos.map(m => ({
          titulo: m.titulo,
          itens: m.aulas.map(aula => {
            const i = n++
            return {
              key: `a-${aula.id}`, titulo: aula.titulo, icon: LESSON_ICONS[aula.tipo] ?? BookOpen,
              concluido: completedLessons.has(aula.id), atual: i === idx, travado: !liberada(`a-${aula.id}`), onClick: () => irPara(i),
            }
          }),
        }))
        if (curso.driveFiles?.length) {
          sumario.push({
            titulo: 'Arquivos do Drive',
            itens: curso.driveFiles.map(f => {
              const i = n++
              return {
                key: `d-${f.drive_id}`, titulo: f.name, icon: DRIVE_CATEGORY_ICONS[f.category] ?? File,
                concluido: completedDriveFiles.has(f.drive_id), atual: i === idx, travado: !liberada(`d-${f.drive_id}`), onClick: () => irPara(i),
              }
            }),
          })
        }
        return (
          <ModoFoco
            titulo={titulo}
            trilha={curso.titulo}
            sumario={sumario}
            concluidos={completedLessons.size + completedDriveFiles.size}
            posicao={idx + 1}
            total={itens.length}
            concluido={concluido}
            salvando={salvandoConclusao}
            onAnterior={idx > 0 ? () => irPara(idx - 1) : undefined}
            onProximo={proximoLiberado ? () => irPara(idx + 1) : undefined}
            dicaProximo={idx < itens.length - 1 && !proximoLiberado ? 'Marque este material como concluído para liberar o próximo.' : undefined}
            onConcluir={() => (atual.tipo === 'aula' ? toggleLesson(atual.aula.id) : toggleDriveFile(atual.file.drive_id))}
            onSair={() => setFoco(false)}
          >
            {atual.tipo === 'aula'
              ? <ConteudoAulaFoco aula={atual.aula} />
              : <DriveFileViewer file={atual.file} />}
          </ModoFoco>
        )
      })()}
    </div>
  )
}

// ── Apresentação da trilha ───────────────────────────────────────────────────

/** Abertura da trilha: descrição, dados principais e visão geral dos módulos. */
function ApresentacaoTrilha({
  curso, percentual, concluidas, totalEtapas, completedLessons, sequencial, onComecar,
}: {
  curso: Course
  percentual: number
  concluidas: number
  totalEtapas: number
  completedLessons: Set<string>
  sequencial: boolean
  onComecar: () => void
}) {
  const totalAulas = curso.modulos.reduce((acc, m) => acc + m.aulas.length, 0)
  const rotulo = totalEtapas === 0 ? null
    : concluidas === 0 ? 'Começar a trilha'
    : concluidas >= totalEtapas ? 'Rever a trilha'
    : 'Continuar de onde parei'

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="space-y-3">
        <p className="text-xs font-semibold text-primary uppercase tracking-wide">Apresentação da trilha</p>
        <h2 className="text-2xl font-bold leading-tight">{curso.titulo}</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {curso.cargaHoraria > 0 && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{curso.cargaHoraria} h</span>}
          <span className="inline-flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" />{curso.modulos.length} módulo(s) · {totalAulas} aula(s)</span>
          {(curso.driveFiles?.length ?? 0) > 0 && <span className="inline-flex items-center gap-1"><CloudIcon className="w-3.5 h-3.5" />{curso.driveFiles!.length} material(is) do Drive</span>}
          {curso.avaliacao && <span className="inline-flex items-center gap-1"><Award className="w-3.5 h-3.5" />Avaliação final</span>}
          {curso.criadoPorNome && <span>Criada por {curso.criadoPorNome}</span>}
          {curso.instrutor && <span>Instrutor: {curso.instrutor}</span>}
        </div>
      </div>

      {curso.descricao ? (
        <div className="rounded-xl border bg-card p-5 text-sm leading-relaxed whitespace-pre-line">{curso.descricao}</div>
      ) : (
        <p className="text-sm text-muted-foreground">Esta trilha ainda não tem descrição.</p>
      )}

      {rotulo && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={onComecar} className="gap-2">
            <Play className="w-4 h-4" /> {rotulo}
          </Button>
          {concluidas > 0 && (
            <span className="text-xs text-muted-foreground">{concluidas} de {totalEtapas} etapa(s) concluída(s) · {percentual}%</span>
          )}
        </div>
      )}

      {curso.modulos.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">O que você vai ver</h3>
          <ol className="rounded-xl border divide-y divide-border">
            {curso.modulos.map((m, i) => {
              const feitas = m.aulas.filter(a => completedLessons.has(a.id)).length
              return (
                <li key={m.id} className="flex items-start gap-3 p-4">
                  <span className={cn('w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0',
                    feitas === m.aulas.length && m.aulas.length > 0 ? 'bg-success/15 text-success' : 'bg-primary/10 text-primary')}>
                    {feitas === m.aulas.length && m.aulas.length > 0 ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{m.titulo}</p>
                    {m.descricao && <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{m.descricao}</p>}
                  </div>
                  <span className="text-xs text-muted-foreground flex-shrink-0">{feitas}/{m.aulas.length} aula(s)</span>
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {sequencial && totalEtapas > 1 && (
        <p className="flex items-start gap-2 text-xs text-muted-foreground rounded-md border bg-muted/30 p-3">
          <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          As etapas são liberadas em sequência: conclua cada material para abrir o próximo.
          {curso.avaliacao && ' A avaliação final abre quando todas as etapas estiverem concluídas.'}
        </p>
      )}
    </div>
  )
}

// ── Modo foco ────────────────────────────────────────────────────────────────

interface ItemFoco {
  key: string
  titulo: string
  icon: React.ElementType
  concluido: boolean
  atual: boolean
  travado?: boolean
  onClick: () => void
}
interface GrupoFoco { titulo: string; itens: ItemFoco[] }

/** Coluna esquerda do modo foco: módulos e materiais, com o atual destacado. */
function SumarioFoco({ grupos, concluidos, total }: { grupos: GrupoFoco[]; concluidos: number; total: number }) {
  const atualRef = useRef<HTMLButtonElement | null>(null)
  const chaveAtual = grupos.flatMap(g => g.itens).find(i => i.atual)?.key
  // Mantém o material atual visível na coluna ao avançar/voltar
  useEffect(() => { atualRef.current?.scrollIntoView({ block: 'nearest' }) }, [chaveAtual])

  return (
    <aside className="w-72 flex-shrink-0 border-r border-border bg-card flex flex-col min-h-0">
      <div className="px-4 py-3 border-b border-border">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Conteúdo da trilha</p>
        <div className="flex items-center gap-2 mt-2">
          <Progress value={total ? (concluidos / total) * 100 : 0} className="h-1.5 flex-1" />
          <span className="text-[11px] text-muted-foreground">{concluidos}/{total}</span>
        </div>
      </div>
      <nav className="flex-1 min-h-0 overflow-y-auto py-2">
        {grupos.map((g, gi) => (
          <div key={gi} className="mb-2">
            <p className="px-4 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wide truncate" title={g.titulo}>
              {g.titulo}
            </p>
            {g.itens.map(item => {
              const Icon = item.icon
              return (
                <button
                  key={item.key}
                  ref={item.atual ? atualRef : undefined}
                  type="button"
                  onClick={item.onClick}
                  aria-current={item.atual ? 'true' : undefined}
                  aria-disabled={item.travado}
                  title={item.travado ? 'Conclua a etapa anterior para liberar esta.' : undefined}
                  className={cn(
                    'w-full flex items-start gap-2 px-4 py-2 text-left text-sm transition-colors',
                    item.atual ? 'bg-primary/10 text-primary font-medium border-l-2 border-primary'
                      : item.travado ? 'text-muted-foreground/60 cursor-not-allowed border-l-2 border-transparent'
                      : 'hover:bg-muted/60 border-l-2 border-transparent',
                  )}
                >
                  {item.concluido
                    ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0 text-success" />
                    : item.travado
                      ? <Lock className="w-4 h-4 mt-0.5 flex-shrink-0" />
                      : <Icon className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground" />}
                  <span className="line-clamp-2">{item.titulo}</span>
                </button>
              )
            })}
          </div>
        ))}
      </nav>
    </aside>
  )
}

/** Tela cheia só com o material: barra fina no topo, sumário à esquerda e o conteúdo ocupando o resto. */
function ModoFoco({
  titulo, trilha, sumario, concluidos, posicao, total, concluido, salvando = false, onAnterior, onProximo, dicaProximo, onConcluir, onSair, children,
}: {
  titulo: string
  trilha: string
  sumario: GrupoFoco[]
  concluidos: number
  posicao: number
  total: number
  concluido: boolean
  onAnterior?: () => void
  onProximo?: () => void
  /** Por que o "Próximo" está bloqueado (sequência obrigatória) */
  dicaProximo?: string
  onConcluir: () => void
  /** Marcando/desmarcando o material: mostra o carregando e bloqueia o botão */
  salvando?: boolean
  onSair: () => void
  children: React.ReactNode
}) {
  // Coluna aberta por padrão em telas largas; no celular começa recolhida
  const [sumarioAberto, setSumarioAberto] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024)

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true" aria-label={`Modo foco: ${titulo}`}>
      {/* Os visualizadores têm altura fixa na tela normal; aqui eles ocupam todo o espaço */}
      <style>{`
        #modo-foco-conteudo iframe { width: 100% !important; height: 100% !important; min-height: 0 !important; border: 0; }
        #modo-foco-conteudo img, #modo-foco-conteudo video { max-height: 100% !important; max-width: 100%; object-fit: contain; }
        #modo-foco-conteudo > * { height: 100%; }
        #modo-foco-conteudo > * > * { height: 100%; }
      `}</style>
      <div className="flex items-center gap-2 px-3 h-14 border-b border-border bg-card flex-shrink-0">
        <Button size="sm" variant="ghost" onClick={() => setSumarioAberto(v => !v)}
                title={sumarioAberto ? 'Esconder o conteúdo da trilha' : 'Mostrar o conteúdo da trilha'}>
          {sumarioAberto ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
        </Button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate">{titulo}</p>
          <p className="text-[11px] text-muted-foreground truncate">{trilha} · {posicao} de {total}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onAnterior} disabled={!onAnterior} title="Material anterior">
          <ChevronLeft className="w-4 h-4" /><span className="hidden sm:inline ml-1">Anterior</span>
        </Button>
        <Button size="sm" variant="ghost" onClick={onProximo} disabled={!onProximo} title={dicaProximo ?? 'Próximo material'}>
          <span className="hidden sm:inline mr-1">Próximo</span><ChevronRight className="w-4 h-4" />
        </Button>
        <Button size="sm" variant={concluido ? 'outline' : 'default'} className="gap-1.5" onClick={onConcluir} disabled={salvando}>
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : concluido ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
          <span className="hidden sm:inline">{salvando ? 'Salvando…' : concluido ? 'Concluído' : 'Marcar como concluído'}</span>
        </Button>
        <Button size="sm" variant="ghost" onClick={onSair} title="Sair do modo foco (Esc)" className="gap-1.5">
          <X className="w-4 h-4" /><span className="hidden sm:inline">Sair</span>
        </Button>
      </div>
      <div className="flex-1 min-h-0 flex">
        {sumarioAberto && <SumarioFoco grupos={sumario} concluidos={concluidos} total={total} />}
        <div id="modo-foco-conteudo" className="flex-1 min-w-0 min-h-0 overflow-auto">
          {children}
        </div>
      </div>
    </div>
  )
}

function ConteudoAulaFoco({ aula }: { aula: Lesson }) {
  if (aula.tipo === 'video') {
    return (
      <div className="bg-black">
        <iframe src={toVideoEmbedUrl(aula.conteudo)} allowFullScreen
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
      </div>
    )
  }
  if (aula.tipo === 'pdf' || aula.tipo === 'excel') {
    return <div><iframe src={aula.conteudo} title={aula.titulo} /></div>
  }
  if (aula.tipo === 'imagem') {
    return (
      <div className="flex items-center justify-center p-4 bg-muted/20">
        <img src={aula.conteudo} alt={aula.titulo} />
      </div>
    )
  }
  if (aula.tipo === 'drive') {
    return aula.conteudo
      ? <div><DriveProxyViewer conteudo={aula.conteudo} titulo={aula.titulo} /></div>
      : <div className="flex items-center justify-center text-sm text-muted-foreground">Nenhum link do Drive informado para esta aula.</div>
  }
  // texto
  return (
    <div className="max-w-3xl mx-auto p-8 text-base leading-relaxed whitespace-pre-line" style={{ height: 'auto' }}>
      {aula.conteudo}
    </div>
  )
}
