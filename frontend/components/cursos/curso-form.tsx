'use client'

import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, Plus, Trash2, Save, Eye, X, File, ClipboardList, PencilLine, CheckCircle2, Check, ChevronLeft, ChevronRight, Cloud, CloudOff, Loader2, History, HardDrive } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useCargos } from '@/lib/use-cargos'
import { SearchableMultiSelect } from '@/components/ui/searchable-multi-select'
import { AssessmentForm } from '@/components/avaliacoes'
import { Carregando } from '@/components/ui/carregando'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth-context'

interface CursoFormProps {
  cursoId?: string | null
  onBack: () => void
  /** Chamado após criar um curso novo, para reabrir o formulário já em modo edição */
  onCreated?: (cursoId: string) => void
  /** Curso acabou de ser criado: mostra os próximos passos (avaliação etc.) */
  recemCriado?: boolean
}

const ETAPAS = ['Informações gerais', 'Participantes', 'Aulas', 'Escopo', 'Avaliação'] as const
const CATEGORIAS = [
  'Normas Regulamentadoras', 'Instruções de Trabalho', 'Documentos', 'Segurança', 'Qualidade',
  'Manutenção', 'Liderança', 'Técnico', 'Compliance', 'Geral',
]

/**
 * Cópia local do formulário (navegador), para não perder nada ao recarregar a página
 * ou cair a conexão. `snapshot` é o JSON dos dados; `idSalvo` é a trilha já criada
 * no servidor pelo salvamento automático, se houver.
 */
interface RascunhoLocal {
  snapshot: string
  etapa: number
  idSalvo: string | null
  em: string
}

function chaveRascunho(userId: string, cursoId?: string | null) {
  return `cemag:rascunho-trilha:${userId}:${cursoId ?? 'nova'}`
}

function lerRascunho(chave: string): RascunhoLocal | null {
  try {
    const bruto = localStorage.getItem(chave)
    return bruto ? JSON.parse(bruto) : null
  } catch {
    return null
  }
}

function gravarRascunho(chave: string, rascunho: RascunhoLocal) {
  try { localStorage.setItem(chave, JSON.stringify(rascunho)) } catch { /* armazenamento cheio/bloqueado */ }
}

function apagarRascunho(chave: string) {
  try { localStorage.removeItem(chave) } catch { /* ignora */ }
}

type EstadoAutosave = 'ocioso' | 'pendente' | 'salvando' | 'salvo' | 'offline' | 'local'

const hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

function StatusAutosave({ estado, em }: { estado: EstadoAutosave; em?: Date }) {
  if (estado === 'ocioso') return null
  const conteudo = {
    pendente: { icone: <Cloud className="h-3 w-3" />, texto: 'Alterações ainda não salvas…' },
    salvando: { icone: <Loader2 className="h-3 w-3 animate-spin" />, texto: 'Salvando rascunho…' },
    salvo: { icone: <Cloud className="h-3 w-3" />, texto: `Rascunho salvo automaticamente${em ? ` às ${hora(em)}` : ''}` },
    offline: { icone: <CloudOff className="h-3 w-3" />, texto: 'Sem conexão com o servidor: alterações guardadas neste navegador. Tentando de novo…' },
    local: { icone: <HardDrive className="h-3 w-3" />, texto: 'Trilha publicada: alterações guardadas neste navegador até você salvar ou publicar.' },
  }[estado]
  return (
    <p className={cn('mt-0.5 flex items-center gap-1 text-xs', estado === 'offline' ? 'text-amber-600' : 'text-muted-foreground')}>
      {conteudo.icone} {conteudo.texto}
    </p>
  )
}

export function CursoForm({ cursoId, onBack, onCreated, recemCriado }: CursoFormProps) {
  const [form, setForm] = useState({
    titulo: '',
    descricao: '',
    escopo: '',
    cargaHoraria: 8,
    categoria: 'Segurança',
    obrigatorio: false,
    prazo: '',
    publicado: false,
    driveFolderId: '',
    modalidade: 'interno',
  })
  const [departamentos, setDepartamentos] = useState<string[]>([])
  const [apiDepartamentos, setApiDepartamentos] = useState<{ id: string; nome: string }[]>([])
  const [cargosAlvo, setCargosAlvo] = useState<string[]>([])
  // Funcionários atribuídos diretamente (além do público por setor/cargo)
  const [colaboradoresAlvo, setColaboradoresAlvo] = useState<string[]>([])
  const [apiUsuarios, setApiUsuarios] = useState<{ id: string; nome: string; matricula: string; departamento: string; ativo: boolean; avatar: string | null }[]>([])
  const { cargos: apiCargos, fetchCargos } = useCargos()
  const [modulos, setModulos] = useState([
    { id: '1', titulo: 'Módulo 1', aulas: [{ id: '1a', titulo: '', tipo: 'video', conteudo: '', duracao: 15, arquivo: null as File | null }] }
  ])
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(!!cursoId)
  const [existingAssessmentId, setExistingAssessmentId] = useState<string | null>(null)
  const [showAssessmentForm, setShowAssessmentForm] = useState(false)
  // Etapas do formulário; recém-criada abre direto na Avaliação (próximo passo após salvar)
  const [etapa, setEtapa] = useState(recemCriado ? 4 : 0)
  const avaliacaoRef = useRef<HTMLDivElement>(null)

  // ── Salvamento automático ──
  // Sempre guarda uma cópia no navegador; trilhas em rascunho também são salvas no servidor
  // (trilha nova é criada como rascunho). Trilha publicada não é salva sozinha, para não
  // despublicar nem remontar as aulas de quem já está fazendo: fica só a cópia local.
  const { user } = useAuth()
  const chave = user ? chaveRascunho(user.id, cursoId) : null
  const idSalvoRef = useRef<string | null>(cursoId ?? null)
  const baseRef = useRef<string | null>(null) // o que já está no servidor
  const precisaBaseRef = useRef(true)
  const salvandoRef = useRef(false)
  const autosavePromiseRef = useRef<Promise<unknown> | null>(null)
  const [autosave, setAutosave] = useState<{ estado: EstadoAutosave; em?: Date }>({ estado: 'ocioso' })
  const [rascunhoLocal, setRascunhoLocal] = useState<RascunhoLocal | null>(null)

  const snapshot = JSON.stringify({
    form, departamentos, cargosAlvo, colaboradoresAlvo,
    modulos: modulos.map(m => ({
      id: m.id, titulo: m.titulo,
      aulas: m.aulas.map(a => ({
        id: a.id, titulo: a.titulo, tipo: a.tipo, conteudo: a.conteudo, duracao: a.duracao,
        arquivo: a.arquivo?.name ?? null,
      })),
    })),
  })

  function escreverLocal() {
    if (!chave) return
    gravarRascunho(chave, { snapshot, etapa, idSalvo: idSalvoRef.current, em: new Date().toISOString() })
  }

  // Ao abrir (ou recarregar a trilha): marca o estado do servidor e procura cópia local não salva
  useEffect(() => {
    if (loading || !precisaBaseRef.current || !chave) return
    precisaBaseRef.current = false
    baseRef.current = snapshot
    const salvo = lerRascunho(chave)
    if (salvo && salvo.snapshot !== snapshot) setRascunhoLocal(salvo)
    else if (salvo) apagarRascunho(chave)
  }, [loading, snapshot, chave])

  // A cada alteração: copia no navegador na hora e, após 3s parado, salva no servidor
  useEffect(() => {
    if (loading || precisaBaseRef.current || rascunhoLocal || !chave) return
    if (snapshot === baseRef.current) return
    escreverLocal()
    const novoEstado: EstadoAutosave = form.publicado ? 'local' : 'pendente'
    setAutosave(s => (s.estado === 'salvando' || s.estado === 'offline' || s.estado === novoEstado) ? s : { estado: novoEstado })
    if (form.publicado || !form.titulo.trim()) return
    const t = setTimeout(() => salvarAutomatico(snapshot), autosave.estado === 'offline' ? 15000 : 3000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, loading, rascunhoLocal, chave, autosave.estado])

  // Mudar de etapa também fica guardado, para voltar no mesmo ponto
  useEffect(() => {
    if (!loading && !precisaBaseRef.current && !rascunhoLocal && snapshot !== baseRef.current) escreverLocal()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etapa])

  async function salvarAutomatico(snap: string) {
    if (salvandoRef.current) return
    salvandoRef.current = true
    setAutosave({ estado: 'salvando' })
    const envio = (async () => {
      const payload = montarPayload(await montarModulos(false), false)
      const id = idSalvoRef.current
      if (id) {
        await api.patch(`/courses/${id}/`, payload)
      } else {
        const criado = await api.post<any>('/courses/', payload)
        idSalvoRef.current = String(criado.id)
      }
    })()
    autosavePromiseRef.current = envio
    try {
      await envio
      baseRef.current = snap
      if (chave) {
        // Guarda o id criado, para um recarregamento continuar na mesma trilha
        const atual = lerRascunho(chave)
        if (atual) gravarRascunho(chave, { ...atual, idSalvo: idSalvoRef.current })
      }
      setAutosave({ estado: 'salvo', em: new Date() })
    } catch {
      setAutosave({ estado: 'offline', em: new Date() })
    } finally {
      salvandoRef.current = false
      autosavePromiseRef.current = null
    }
  }

  function restaurarRascunho() {
    const r = rascunhoLocal
    if (!r) return
    try {
      const d = JSON.parse(r.snapshot)
      setForm(d.form)
      setDepartamentos(d.departamentos ?? [])
      setCargosAlvo(d.cargosAlvo ?? [])
      setColaboradoresAlvo(d.colaboradoresAlvo ?? [])
      setModulos((d.modulos ?? []).map((m: any) => ({
        ...m,
        aulas: (m.aulas ?? []).map((a: any) => ({ ...a, arquivo: null as File | null })),
      })))
      setEtapa(r.etapa ?? 0)
      if (r.idSalvo) idSalvoRef.current = r.idSalvo
      toast.success('Alterações restauradas.')
    } catch {
      toast.error('Não foi possível restaurar as alterações.')
    }
    setRascunhoLocal(null)
  }

  function descartarRascunho() {
    if (chave) apagarRascunho(chave)
    setRascunhoLocal(null)
  }

  // Ao sair: se tudo já está no servidor, a cópia local não serve mais
  function sair() {
    if (chave && !rascunhoLocal && snapshot === baseRef.current) apagarRascunho(chave)
    onBack()
  }

  const arquivosPerdidos = (() => {
    if (!rascunhoLocal) return false
    try {
      return JSON.parse(rascunhoLocal.snapshot).modulos?.some((m: any) => m.aulas?.some((a: any) => a.arquivo))
    } catch { return false }
  })()

  // Recém-criado: rola até o card da avaliação, próximo passo natural
  useEffect(() => {
    if (recemCriado && !loading) {
      avaliacaoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [recemCriado, loading])

  useEffect(() => {
    api.get<any>('/auth/departments/?page_size=500&ordering=nome').then((res: any) => {
      const items = res?.results ?? res ?? []
      setApiDepartamentos(items.map((d: any) => ({ id: d.id, nome: d.nome })))
    }).catch(() => {})
    fetchCargos()
    api.get<any>('/auth/users/?page_size=1000&ordering=nome').then((res: any) => {
      const items = res?.results ?? res ?? []
      setApiUsuarios(items.map((u: any) => ({
        id: String(u.id), nome: u.nome, matricula: u.matricula ?? '',
        departamento: u.departamento ?? '', ativo: u.status === 'ativo', avatar: u.avatar ?? null,
      })))
    }).catch(() => {})
  }, [fetchCargos])

  const nomeDoSetor = new Map(apiDepartamentos.map(d => [d.id, d.nome]))

  // Com setores marcados, só os cargos desses setores fazem sentido no público-alvo
  const cargosDisponiveis = apiCargos.filter(c =>
    (c.ativo || cargosAlvo.includes(c.id)) &&
    (departamentos.length === 0 || c.setores.some(s => departamentos.includes(s)))
  )

  // Lista de cargos agrupada por setor: um cargo de vários setores aparece em cada grupo
  const cargoOptions = cargosDisponiveis
    .flatMap(c => {
      const setoresDoCargo = departamentos.length > 0
        ? c.setores.filter(s => departamentos.includes(s))
        : c.setores
      if (setoresDoCargo.length === 0) return [{ value: c.id, label: c.nome, group: 'Sem setor' }]
      return setoresDoCargo.map(s => ({ value: c.id, label: c.nome, group: nomeDoSetor.get(s) ?? 'Sem setor' }))
    })
    .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label))

  // Funcionários ativos, agrupados por setor; quem já estava atribuído e foi desativado continua na lista
  const colaboradorOptions = apiUsuarios
    .filter(u => u.ativo || colaboradoresAlvo.includes(u.id))
    .map(u => ({
      value: u.id,
      label: `${u.nome}${u.matricula ? ` (${u.matricula})` : ''}${u.ativo ? '' : ' · inativo'}`,
      group: u.departamento || 'Sem setor',
      avatar: u.avatar,
    }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label))
  const nomeDoUsuario = new Map(apiUsuarios.map(u => [u.id, u.nome]))
  const MAX_COLAB_RESUMO = 8

  const setoresSelecionados = apiDepartamentos.filter(d => departamentos.includes(d.id))
  const cargosSelecionados = apiCargos.filter(c => cargosAlvo.includes(c.id))

  function resumoPublico() {
    const nomesSetores = setoresSelecionados.map(s => s.nome).join(', ')
    const n = colaboradoresAlvo.length
    const plural = n !== 1 ? 's' : ''
    if (departamentos.length === 0 && cargosAlvo.length === 0) {
      return n > 0
        ? `Somente ${n === 1 ? 'o funcionário escolhido' : `os ${n} funcionários escolhidos`} abaixo.`
        : 'Nenhum setor, cargo ou funcionário selecionado: a trilha não aparece para nenhum colaborador.'
    }
    const extra = n > 0 ? ` Além disso, ${n} funcionário${plural} escolhido${plural} individualmente.` : ''
    return resumoSetorCargo(nomesSetores) + extra
  }

  function resumoSetorCargo(nomesSetores: string) {
    if (cargosAlvo.length === 0) return `Todos os colaboradores de ${nomesSetores}.`
    if (departamentos.length === 0) return 'Colaboradores com os cargos abaixo, em qualquer setor.'
    return `Colaboradores de ${nomesSetores} que tenham um dos cargos abaixo.`
  }

  function alterarSetoresAlvo(novos: string[]) {
    setDepartamentos(novos)
    // Remove cargos que ficaram fora dos setores escolhidos
    if (novos.length > 0) {
      setCargosAlvo(prev => prev.filter(cid => {
        const cargo = apiCargos.find(c => c.id === cid)
        return !cargo || cargo.setores.some(s => novos.includes(s))
      }))
    }
  }

  useEffect(() => {
    if (cursoId) {
      loadCurso()
    }
  }, [cursoId])

  async function loadCurso() {
    if (!cursoId) return
    precisaBaseRef.current = true
    setLoading(true)
    try {
      const data = await api.get<any>(`/courses/${cursoId}/`)
      setForm({
        titulo: data.titulo ?? '',
        descricao: data.descricao ?? '',
        escopo: data.escopo ?? '',
        cargaHoraria: data.carga_horaria ?? 8,
        categoria: data.categoria ?? 'Segurança',
        obrigatorio: data.obrigatorio ?? false,
        prazo: data.prazo ?? '',
        publicado: data.publicado ?? false,
        driveFolderId: data.drive_folder_id ?? '',
        modalidade: data.modalidade ?? 'interno',
      })
      setExistingAssessmentId(data.avaliacao?.id ? String(data.avaliacao.id) : null)
      setDepartamentos(data.departamentos_alvo ?? [])
      setCargosAlvo(data.cargos_alvo ?? [])
      setColaboradoresAlvo((data.colaboradores_alvo ?? []).map(String))
      if (data.modulos && data.modulos.length > 0) {
        setModulos(data.modulos.map((m: any) => ({
          id: m.id,
          titulo: m.titulo,
          aulas: m.aulas.map((a: any) => ({
            id: a.id,
            titulo: a.titulo,
            tipo: a.tipo,
            conteudo: a.conteudo ?? '',
            duracao: a.duracao ?? 15,
          }))
        })))
      }
    } catch (error: any) {
      toast.error(error?.message ?? 'Erro ao carregar trilha')
      onBack()
    } finally {
      setLoading(false)
    }
  }

  function addModulo() {
    setModulos(prev => [...prev, { id: Date.now().toString(), titulo: `Módulo ${prev.length + 1}`, aulas: [] }])
  }

  function addAula(moduloId: string) {
    setModulos(prev => prev.map(m => m.id === moduloId
      ? { ...m, aulas: [...m.aulas, { id: Date.now().toString(), titulo: '', tipo: 'video', conteudo: '', duracao: 15, arquivo: null as File | null }] }
      : m
    ))
  }

  function removeModulo(id: string) {
    setModulos(prev => prev.filter(m => m.id !== id))
  }

  // Categorias: as padrão + a da trilha atual (trilhas antigas usam outras, ex.: "Normas Regulamentadoras")
  const categoriaOpcoes = Array.from(new Set([...CATEGORIAS, ...(form.categoria ? [form.categoria] : [])]))

  // Tópicos do escopo como vão para o certificado (uma linha = um tópico, sem marcadores digitados)
  const topicosEscopo = form.escopo
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•▸]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)

  function irParaEtapa(destino: number) {
    if (destino < 0 || destino >= ETAPAS.length) return
    // Sem título não dá para seguir: é o único campo obrigatório
    if (destino > 0 && !form.titulo.trim()) {
      toast.error('Informe o título da trilha para continuar.')
      setEtapa(0)
      return
    }
    setEtapa(destino)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Módulos no formato da API; `comUpload` envia os arquivos escolhidos (o salvamento automático não envia). */
  async function montarModulos(comUpload: boolean) {
    return Promise.all(modulos.map(async (m, mi) => {
        const aulasComUrls = await Promise.all(m.aulas.map(async (a, ai) => {
          let conteudoFinal = a.conteudo

          // Normaliza link do Drive: se for só ID, constrói URL completa
          if (a.tipo === 'drive' && conteudoFinal && !conteudoFinal.startsWith('http')) {
            conteudoFinal = `https://drive.google.com/file/d/${conteudoFinal.trim()}/view`
          }

          // Se tem arquivo, fazer upload
          if (comUpload && a.arquivo && ['video', 'pdf', 'imagem', 'excel'].includes(a.tipo)) {
            try {
              const formData = new FormData()
              formData.append('files', a.arquivo)
              formData.append('tipo', a.tipo)
              
              const uploadRes = await api.upload<{ url: string; arquivo: string; nome: string; tipo: string; tamanho: number }>('/courses/upload-lesson-file/', formData)
              
              conteudoFinal = uploadRes.url || uploadRes.arquivo
            } catch (uploadErr: any) {
              toast.error(`Erro ao fazer upload do arquivo da aula "${a.titulo}": ${uploadErr.message}`)
              throw uploadErr
            }
          }
          
          return {
            titulo: a.titulo,
            descricao: '',
            tipo: a.tipo,
            conteudo: conteudoFinal,
            duracao: a.duracao,
            ordem: ai,
          }
        }))
        
        return {
          titulo: m.titulo,
          descricao: '',
          ordem: mi,
          aulas: aulasComUrls,
        }
      }))
  }

  function montarPayload(modulosApi: Awaited<ReturnType<typeof montarModulos>>, publicado: boolean) {
    return {
      titulo: form.titulo,
      descricao: form.descricao,
      escopo: form.escopo,
      carga_horaria: form.cargaHoraria,
      categoria: form.categoria,
      obrigatorio: form.obrigatorio,
      prazo: form.prazo || null,
      publicado,
      drive_folder_id: form.driveFolderId || null,
      modalidade: form.modalidade,
      departamentos_alvo: departamentos,
      cargos_alvo: cargosAlvo,
      colaboradores_alvo: colaboradoresAlvo,
      tags: [],
      modulos: modulosApi,
    }
  }

  async function handleSave(publish = false) {
    if (!form.titulo.trim()) {
      toast.error('O título da trilha é obrigatório.')
      return
    }
    setSaving(true)
    // Espera um salvamento automático em andamento e bloqueia novos enquanto salva
    await autosavePromiseRef.current?.catch(() => {})
    salvandoRef.current = true
    try {
      const payload = montarPayload(await montarModulos(true), publish)
      // Trilha nova pode já ter sido criada como rascunho pelo salvamento automático
      let id = idSalvoRef.current
      if (id) {
        await api.patch(`/courses/${id}/`, payload)
      } else {
        const criado = await api.post<any>('/courses/', payload)
        id = criado?.id ? String(criado.id) : null
        idSalvoRef.current = id
      }
      if (chave) apagarRascunho(chave)
      baseRef.current = snapshot
      if (cursoId) {
        toast.success('Trilha atualizada com sucesso!')
      } else {
        toast.success(publish ? 'Trilha publicada com sucesso!' : 'Trilha salva como rascunho!')
        // Leva quem criou para dentro do curso, para concluir avaliação e demais etapas
        if (onCreated && id) {
          onCreated(id)
          return
        }
      }
      onBack()
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao salvar trilha.')
    } finally {
      salvandoRef.current = false
      setSaving(false)
    }
  }

  if (showAssessmentForm) {
    return (
      <AssessmentForm
        assessmentId={existingAssessmentId}
        prefilledCursoId={cursoId}
        onBack={() => { setShowAssessmentForm(false); loadCurso() }}
      />
    )
  }

  if (loading) {
    return <Carregando />
  }

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      {/* Cabeçalho */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={sair} className="gap-1.5 -ml-2">
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Button>
        <div className="flex-1">
          <h2 className="text-lg font-bold">{cursoId ? 'Editar Trilha' : 'Criar Nova Trilha'}</h2>
          <p className="text-sm text-muted-foreground">Etapa {etapa + 1} de {ETAPAS.length}: {ETAPAS[etapa]}</p>
          <StatusAutosave estado={autosave.estado} em={autosave.em} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => handleSave(false)} disabled={saving}>
            <Save className="w-4 h-4 mr-1.5" /> Salvar Rascunho
          </Button>
          <Button onClick={() => handleSave(true)} disabled={saving}>
            <Eye className="w-4 h-4 mr-1.5" /> Publicar
          </Button>
        </div>
      </div>

      {/* Cópia local de uma edição que não chegou a ser salva (página recarregada, sem conexão…) */}
      {rascunhoLocal && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/40">
          <History className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="flex-1 text-sm">
            <p className="font-medium">Encontramos alterações que não foram salvas</p>
            <p className="mt-0.5 text-muted-foreground">
              Feitas em {new Date(rascunhoLocal.em).toLocaleDateString('pt-BR')} às {hora(new Date(rascunhoLocal.em))}. Deseja continuar de onde parou?
              {arquivosPerdidos && ' Os arquivos escolhidos e ainda não enviados precisarão ser anexados de novo.'}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={descartarRascunho}>Descartar</Button>
            <Button size="sm" onClick={restaurarRascunho}>Restaurar</Button>
          </div>
        </div>
      )}

      {/* Próximos passos logo após criar o curso */}
      {recemCriado && cursoId && (
        <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="flex-1 text-sm">
            <p className="font-medium">Trilha criada! Agora conclua a configuração.</p>
            <p className="mt-0.5 text-muted-foreground">
              {existingAssessmentId
                ? 'A avaliação já foi cadastrada. Revise as aulas e salve quando terminar.'
                : 'Crie a avaliação final da trilha e revise as aulas antes de liberar para os colaboradores.'}
            </p>
          </div>
          {!existingAssessmentId && (
            <Button size="sm" className="gap-1.5 shrink-0" onClick={() => setShowAssessmentForm(true)}>
              <ClipboardList className="w-3.5 h-3.5" /> Criar avaliação
            </Button>
          )}
        </div>
      )}

      {/* Etapas */}
      <nav aria-label="Etapas da trilha" className="flex items-center">
        {ETAPAS.map((nome, i) => {
          const atual = i === etapa
          const feita = i < etapa
          return (
            <div key={nome} className="flex items-center flex-1 last:flex-none">
              <button
                type="button"
                onClick={() => irParaEtapa(i)}
                className="flex items-center gap-2 group"
                aria-current={atual ? 'step' : undefined}
              >
                <span className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-semibold transition-colors',
                  atual ? 'border-primary bg-primary text-primary-foreground'
                    : feita ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground group-hover:border-primary/50',
                )}>
                  {feita ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span className={cn('text-sm whitespace-nowrap hidden sm:inline', atual ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                  {nome}
                </span>
              </button>
              {i < ETAPAS.length - 1 && (
                <div className={cn('mx-3 h-0.5 flex-1 rounded-full', i < etapa ? 'bg-primary' : 'bg-border')} />
              )}
            </div>
          )
        })}
      </nav>

      {etapa === 0 && (
        <>
      {/* Informações gerais */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Informações Gerais</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Identificação */}
          <div className="space-y-4">
            <div>
              <Label htmlFor="titulo">Título da trilha *</Label>
              <Input
                id="titulo"
                value={form.titulo}
                onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))}
                placeholder="Ex.: Segurança em Operações de Campo"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="descricao">Descrição</Label>
              <Textarea
                id="descricao"
                value={form.descricao}
                onChange={e => setForm(p => ({ ...p, descricao: e.target.value }))}
                placeholder="Objetivo e conteúdo da trilha — aparece na apresentação para quem for fazer."
                className="mt-1.5 min-h-[96px]"
              />
            </div>
          </div>

          <Separator />

          {/* Classificação e regras */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <Label>Categoria</Label>
              <Select value={form.categoria} onValueChange={v => setForm(p => ({ ...p, categoria: v }))}>
                <SelectTrigger className="mt-1.5 w-full">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {categoriaOpcoes.map(c => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Modalidade</Label>
              <Select value={form.modalidade} onValueChange={v => setForm(p => ({ ...p, modalidade: v }))}>
                <SelectTrigger className="mt-1.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="interno">Interno</SelectItem>
                  <SelectItem value="externo">Externo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="carga">Carga horária (horas)</Label>
              <Input
                id="carga"
                type="number"
                value={form.cargaHoraria}
                onChange={e => setForm(p => ({ ...p, cargaHoraria: Number(e.target.value) }))}
                className="mt-1.5"
                min={1}
              />
            </div>
            <div>
              <Label htmlFor="prazo">Prazo para concluir</Label>
              <Input
                id="prazo"
                type="date"
                value={form.prazo}
                onChange={e => setForm(p => ({ ...p, prazo: e.target.value }))}
                className="mt-1.5"
              />
            </div>
            <label
              htmlFor="obrigatorio"
              className="sm:col-span-1 lg:col-span-2 flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors self-end"
            >
              <span>
                <span className="block text-sm font-medium">Trilha obrigatória</span>
                <span className="block text-xs text-muted-foreground">Aparece como obrigatória para quem recebe a trilha.</span>
              </span>
              <Switch
                id="obrigatorio"
                checked={form.obrigatorio}
                onCheckedChange={v => setForm(p => ({ ...p, obrigatorio: v }))}
              />
            </label>
          </div>

        </CardContent>
      </Card>
        </>
      )}

      {etapa === 1 && (
        <>
      {/* Participantes: quem recebe a trilha */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Participantes</CardTitle>
          <p className="text-xs text-muted-foreground">Escolha por setor, cargo ou pessoa. Quem se encaixar recebe a trilha.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Público-alvo: setores e cargos */}
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block">Setores Alvo</Label>
                <SearchableMultiSelect
                  values={departamentos}
                  onValuesChange={alterarSetoresAlvo}
                  options={apiDepartamentos.map(d => ({ value: d.id, label: d.nome }))}
                  placeholder="Selecionar setores"
                  searchPlaceholder="Buscar setor..."
                  emptyText="Nenhum setor encontrado."
                  selectedText={n => `${n} setor${n !== 1 ? 'es' : ''} selecionado${n !== 1 ? 's' : ''}`}
                />
              </div>
              <div>
                <Label className="mb-1.5 block">Cargos Alvo</Label>
                <SearchableMultiSelect
                  values={cargosAlvo}
                  onValuesChange={setCargosAlvo}
                  options={cargoOptions}
                  placeholder={departamentos.length > 0 ? 'Todos os cargos dos setores' : 'Selecionar cargos'}
                  searchPlaceholder="Buscar cargo ou setor..."
                  emptyText="Nenhum cargo encontrado."
                  selectedText={n => `${n} cargo${n !== 1 ? 's' : ''} selecionado${n !== 1 ? 's' : ''}`}
                />
              </div>
            </div>

            <div>
              <Label className="mb-1.5 block">Funcionários</Label>
              <SearchableMultiSelect
                values={colaboradoresAlvo}
                onValuesChange={setColaboradoresAlvo}
                options={colaboradorOptions}
                placeholder="Selecionar funcionários (opcional)"
                searchPlaceholder="Buscar por nome, matrícula ou setor..."
                emptyText="Nenhum funcionário encontrado."
                selectedText={n => `${n} funcionário${n !== 1 ? 's' : ''} selecionado${n !== 1 ? 's' : ''}`}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Recebem a trilha mesmo que não sejam dos setores ou cargos acima.
              </p>
            </div>

            {/* Resumo de quem recebe o curso */}
            <div className="rounded-md border bg-muted/30 px-3 py-2.5 text-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Quem recebe esta trilha
              </p>
              <p className="mt-1">{resumoPublico()}</p>

              {(setoresSelecionados.length > 0 || cargosSelecionados.length > 0 || colaboradoresAlvo.length > 0) && (
                <ul className="mt-2 divide-y divide-border/60 border-t border-border/60">
                  {setoresSelecionados.map(s => (
                    <li key={s.id} className="flex items-center gap-2 py-1.5">
                      <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">Setor</span>
                      <span className="flex-1 truncate font-medium">{s.nome}</span>
                      <button
                        type="button"
                        onClick={() => alterarSetoresAlvo(departamentos.filter(id => id !== s.id))}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Remover setor ${s.nome}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                  {cargosSelecionados.map(c => {
                    const setoresDoCargo = departamentos.length > 0
                      ? c.setores.filter(s => departamentos.includes(s)).map(s => nomeDoSetor.get(s) ?? '')
                      : c.setores_nomes
                    return (
                      <li key={c.id} className="flex items-center gap-2 py-1.5">
                        <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">Cargo</span>
                        <span className="min-w-0 flex-1 truncate">
                          <span className="font-medium">{c.nome}</span>
                          <span className="text-muted-foreground">
                            {' — '}{setoresDoCargo.length > 0 ? setoresDoCargo.join(', ') : 'sem setor'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setCargosAlvo(prev => prev.filter(id => id !== c.id))}
                          className="text-muted-foreground hover:text-foreground"
                          aria-label={`Remover cargo ${c.nome}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    )
                  })}
                  {colaboradoresAlvo.slice(0, MAX_COLAB_RESUMO).map(id => (
                    <li key={id} className="flex items-center gap-2 py-1.5">
                      <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">Pessoa</span>
                      <span className="flex-1 truncate font-medium">{nomeDoUsuario.get(id) ?? 'Funcionário'}</span>
                      <button
                        type="button"
                        onClick={() => setColaboradoresAlvo(prev => prev.filter(x => x !== id))}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Remover ${nomeDoUsuario.get(id) ?? 'funcionário'}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                  {colaboradoresAlvo.length > MAX_COLAB_RESUMO && (
                    <li className="py-1.5 text-xs text-muted-foreground">
                      e mais {colaboradoresAlvo.length - MAX_COLAB_RESUMO} funcionário{colaboradoresAlvo.length - MAX_COLAB_RESUMO !== 1 ? 's' : ''} (veja no seletor acima)
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>

        </CardContent>
      </Card>
        </>
      )}

      {etapa === 2 && (
        <>
      {/* Materiais do Google Drive */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Materiais do Google Drive</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Google Drive */}
          <div>
            <Label>ID da Pasta do Google Drive</Label>
            <Input
              value={form.driveFolderId}
              onChange={e => setForm(p => ({ ...p, driveFolderId: e.target.value }))}
              placeholder="Ex: 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms"
              className="mt-1 font-mono text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Você pode sincronizar arquivos do Drive
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Módulos */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Módulos e Aulas</CardTitle>
            <Button variant="outline" size="sm" onClick={addModulo} className="gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Adicionar Módulo
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {modulos.map((modulo, mi) => (
            <div key={modulo.id} className="border border-border rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-3">
                <Badge className="bg-primary/10 text-primary border-primary/20 text-xs font-medium">
                  Módulo {mi + 1}
                </Badge>
                <Input
                  value={modulo.titulo}
                  onChange={e => setModulos(prev => prev.map(m => m.id === modulo.id ? { ...m, titulo: e.target.value } : m))}
                  placeholder="Título do módulo"
                  className="flex-1 h-8 text-sm"
                />
                <Button variant="ghost" size="sm" onClick={() => removeModulo(modulo.id)} className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>

              {modulo.aulas.map((aula, ai) => (
                <div key={aula.id} className="pl-4 space-y-1">
                  {/* Row 1: index · título · tipo · duração · remover */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground w-4 flex-shrink-0">{ai + 1}.</span>
                    <Input
                      value={aula.titulo}
                      onChange={e => setModulos(prev => prev.map(m =>
                        m.id === modulo.id
                          ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, titulo: e.target.value } : a) }
                          : m
                      ))}
                      placeholder="Título da aula"
                      className="flex-1 h-8 text-xs"
                    />
                    <Select
                      value={aula.tipo}
                      onValueChange={v => setModulos(prev => prev.map(m =>
                        m.id === modulo.id
                          ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, tipo: v } : a) }
                          : m
                      ))}
                    >
                      <SelectTrigger className="w-24 h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="video">Vídeo</SelectItem>
                        <SelectItem value="pdf">PDF</SelectItem>
                        <SelectItem value="texto">Texto</SelectItem>
                        <SelectItem value="imagem">Imagem</SelectItem>
                        <SelectItem value="excel">Excel</SelectItem>
                        <SelectItem value="drive">Drive</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      value={aula.duracao}
                      onChange={e => setModulos(prev => prev.map(m =>
                        m.id === modulo.id
                          ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, duracao: Number(e.target.value) } : a) }
                          : m
                      ))}
                      className="w-20 h-8 text-xs"
                      placeholder="min"
                      min={1}
                    />
                    <Button
                      variant="ghost" size="sm"
                      onClick={() => setModulos(prev => prev.map(m =>
                        m.id === modulo.id ? { ...m, aulas: m.aulas.filter(a => a.id !== aula.id) } : m
                      ))}
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                  {/* Row 2: conteúdo (arquivo/URL / texto / drive) */}
                  {aula.tipo === 'texto' ? (
                    <Textarea
                      value={aula.conteudo}
                      onChange={e => setModulos(prev => prev.map(m =>
                        m.id === modulo.id
                          ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, conteudo: e.target.value } : a) }
                          : m
                      ))}
                      placeholder="Conteúdo textual da aula..."
                      className="ml-5 text-xs min-h-[60px] resize-none"
                    />
                  ) : aula.tipo === 'drive' ? (
                    <Input
                      value={aula.conteudo}
                      onChange={e => setModulos(prev => prev.map(m =>
                        m.id === modulo.id
                          ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, conteudo: e.target.value } : a) }
                          : m
                      ))}
                      placeholder="Cole o link do Google Drive (ex.: https://drive.google.com/file/d/…)"
                      className="ml-5 h-8 text-xs"
                    />
                  ) : (
                    <div className="ml-5 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <label className="flex-1">
                          <Input
                            type="file"
                            accept={{
                              video: 'video/*',
                              pdf: 'application/pdf',
                              imagem: 'image/*',
                              excel: '.xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                            }[aula.tipo] ?? '*'}
                            onChange={e => {
                              const file = e.target.files?.[0] || null
                              setModulos(prev => prev.map(m =>
                                m.id === modulo.id
                                  ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, arquivo: file, conteudo: file ? file.name : '' } : a) }
                                  : m
                              ))
                            }}
                            className="h-8 text-xs cursor-pointer"
                          />
                        </label>
                        {aula.arquivo && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setModulos(prev => prev.map(m =>
                              m.id === modulo.id
                                ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, arquivo: null, conteudo: '' } : a) }
                                : m
                            ))}
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                      {aula.arquivo && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <File className="w-3 h-3" />
                          <span>{aula.arquivo.name}</span>
                          <span className="text-[10px]">({(aula.arquivo.size / 1024 / 1024).toFixed(2)} MB)</span>
                        </div>
                      )}
                      <Input
                        value={aula.arquivo ? '' : aula.conteudo}
                        onChange={e => setModulos(prev => prev.map(m =>
                          m.id === modulo.id
                            ? { ...m, aulas: m.aulas.map(a => a.id === aula.id ? { ...a, conteudo: e.target.value } : a) }
                            : m
                        ))}
                        placeholder={aula.arquivo ? 'Arquivo selecionado' : ({
                          video: 'Ou insira URL do vídeo (YouTube, Vimeo…)',
                          pdf: 'Ou insira URL do arquivo PDF',
                          imagem: 'Ou insira URL da imagem',
                          excel: 'Ou insira URL do arquivo Excel',
                        }[aula.tipo] ?? 'Ou insira URL do conteúdo')}
                        disabled={!!aula.arquivo}
                        className="h-7 text-xs"
                      />
                    </div>
                  )}
                </div>
              ))}

              <Button variant="ghost" size="sm" onClick={() => addAula(modulo.id)} className="ml-4 gap-1 text-xs text-muted-foreground">
                <Plus className="w-3 h-3" /> Adicionar Aula
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

        </>
      )}

      {etapa === 3 && (
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-base">Escopo da trilha</CardTitle>
            <p className="text-xs text-muted-foreground">
              Liste tudo o que será visto na trilha, um tópico por linha. Esse conteúdo aparece no
              certificado como &quot;Conteúdo programático&quot;.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <Textarea
              value={form.escopo}
              onChange={e => setForm(p => ({ ...p, escopo: e.target.value }))}
              placeholder={['Conceitos de trabalho em altura', 'Equipamentos de proteção individual', 'Sistemas de ancoragem', 'Procedimentos de resgate'].join('\n')}
              className="min-h-[220px] font-normal leading-relaxed"
            />
            {topicosEscopo.length > 0 ? (
              <div className="rounded-md border bg-muted/30 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                  No certificado · {topicosEscopo.length} {topicosEscopo.length === 1 ? 'tópico' : 'tópicos'}
                </p>
                <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                  {topicosEscopo.map((t, i) => (
                    <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{t}</span></li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Sem escopo, o certificado lista os módulos e materiais da trilha automaticamente.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {etapa === 4 && (
        <>
      {/* Avaliação — só em modo edição */}
      {cursoId && (
        <Card
          ref={avaliacaoRef}
          className={recemCriado && !existingAssessmentId ? 'border-primary/50 ring-2 ring-primary/20' : undefined}
        >
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Avaliação Final</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {existingAssessmentId ? 'Esta trilha já possui uma avaliação.' : 'Nenhuma avaliação cadastrada para esta trilha.'}
                </p>
              </div>
              <Button
                variant={existingAssessmentId ? 'outline' : 'default'}
                size="sm"
                className="gap-1.5"
                onClick={() => setShowAssessmentForm(true)}
              >
                {existingAssessmentId
                  ? <><PencilLine className="w-3.5 h-3.5" /> Editar Avaliação</>
                  : <><ClipboardList className="w-3.5 h-3.5" /> Nova Avaliação</>
                }
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

          {!cursoId && (
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base">Avaliação Final</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  A avaliação é criada depois que a trilha é salva pela primeira vez.
                </p>
              </CardHeader>
              <CardContent>
                <Button className="gap-1.5" onClick={() => handleSave(false)} disabled={saving}>
                  <ClipboardList className="w-3.5 h-3.5" /> Salvar rascunho e criar avaliação
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Navegação entre etapas */}
      <div className="flex items-center justify-between pt-2">
        <Button variant="outline" onClick={() => irParaEtapa(etapa - 1)} disabled={etapa === 0} className="gap-1.5">
          <ChevronLeft className="w-4 h-4" /> Anterior
        </Button>
        {etapa < ETAPAS.length - 1 ? (
          <Button onClick={() => irParaEtapa(etapa + 1)} className="gap-1.5">
            Próximo: {ETAPAS[etapa + 1]} <ChevronRight className="w-4 h-4" />
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => handleSave(false)} disabled={saving}>
              <Save className="w-4 h-4 mr-1.5" /> Salvar Rascunho
            </Button>
            <Button onClick={() => handleSave(true)} disabled={saving}>
              <Eye className="w-4 h-4 mr-1.5" /> Publicar
            </Button>
          </div>
        )}
      </div>

    </div>
  )
}
