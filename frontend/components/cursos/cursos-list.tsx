'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Search, BookOpen, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { CursoCard } from './curso-card'
import { CursoDetail } from './curso-detail'
import { CursoForm } from './curso-form'
import { api } from '@/lib/api'
import { mapCourse, mapProgress } from '@/lib/use-cursos'
import { useInfiniteList } from '@/lib/use-infinite-list'
import { useDebouncedValue } from '@/lib/use-paginated-list'
import { useAuth } from '@/lib/auth-context'
import type { Course, CourseProgress } from '@/lib/types'

/** Trilha da listagem com o progresso de quem está logado (vem junto da API). */
type CursoComProgresso = Course & { meuProgresso?: CourseProgress }

function mapCursoLista(raw: any): CursoComProgresso {
  return { ...mapCourse(raw), meuProgresso: raw.meu_progresso ? mapProgress(raw.meu_progresso) : undefined }
}

interface Filtros {
  categorias: string[]
  criadores: { id: string; nome: string; avatar?: string | null }[]
}

const POR_PAGINA = 9

export function CursosList() {
  const { user } = useAuth()
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [categoria, setCategoria] = useState('todos')
  const [status, setStatus] = useState('todos')
  const [criadoPorFiltro, setCriadoPorFiltro] = useState('todos')
  const [filtros, setFiltros] = useState<Filtros>({ categorias: [], criadores: [] })
  const [selectedCursoId, setSelectedCursoId] = useState<string | null>(null)
  const [editingCursoId, setEditingCursoId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [recemCriado, setRecemCriado] = useState(false)
  const [duplicando, setDuplicando] = useState(false)
  // Aberto pelo botão "Editar" de dentro da trilha (/cursos?editar=<id>): ao voltar, retorna à trilha
  const [voltarParaTrilha, setVoltarParaTrilha] = useState<string | null>(null)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    // "Ver todas" de "Minhas trilhas pendentes" (home): abre só as trilhas atribuídas a quem está logado
    if (params.get('atribuidas')) {
      setStatus('atribuidas')
      window.history.replaceState(null, '', window.location.pathname)
    }
    const id = params.get('editar')
    if (!id) return
    setEditingCursoId(id)
    setShowForm(true)
    setVoltarParaTrilha(id)
    window.history.replaceState(null, '', window.location.pathname)
  }, [])
  const busca = useDebouncedValue(search.trim())

  // Filtros aplicados no servidor; a lista vem de 9 em 9 conforme a rolagem
  const criadoPor = criadoPorFiltro === '__me__' ? user?.id : criadoPorFiltro === 'todos' ? undefined : criadoPorFiltro
  const {
    items: cursos, setItems: setCursos, count, hasMore, loading, loadingMore, reset, sentinelRef,
  } = useInfiniteList<CursoComProgresso>('/courses/', {
    search: busca,
    categoria: categoria === 'todos' ? undefined : categoria,
    publicado: status === 'publicado' ? 'true' : status === 'rascunho' ? 'false' : undefined,
    obrigatorio: status === 'obrigatorio' ? 'true' : undefined,
    atribuidas: status === 'atribuidas' ? 'true' : undefined,
    criado_por: criadoPor,
  }, { pageSize: POR_PAGINA, map: mapCursoLista })

  function carregarFiltros() {
    api.get<Filtros>('/courses/filtros/').then(setFiltros).catch(() => {})
  }
  useEffect(() => { carregarFiltros() }, [])

  if (!user) return null

  const isAdmin = user.role === 'rh' || user.role === 'gestor'

  function handleEdit(cursoId: string) {
    setEditingCursoId(cursoId)
    setShowForm(true)
  }

  // Cópia em rascunho, sem progresso de ninguém: abre direto para editar
  async function handleDuplicate(cursoId: string) {
    if (duplicando) return
    setDuplicando(true)
    const aviso = toast.loading('Duplicando trilha…')
    try {
      const copia = await api.post<{ id: string; titulo: string }>(`/courses/${cursoId}/duplicar/`)
      toast.success(`"${copia.titulo}" criada como rascunho`, { id: aviso })
      carregarFiltros()
      setEditingCursoId(copia.id)
      setShowForm(true)
    } catch (error: any) {
      toast.error(error?.message ?? 'Erro ao duplicar a trilha', { id: aviso })
    } finally {
      setDuplicando(false)
    }
  }

  async function handleToggleActive(cursoId: string) {
    const curso = cursos.find(c => c.id === cursoId)
    if (!curso) return
    try {
      await api.patch(`/courses/${cursoId}/`, { publicado: !curso.publicado })
      setCursos(prev => prev.map(c => (c.id === cursoId ? { ...c, publicado: !c.publicado } : c)))
      toast.success(curso.publicado ? 'Trilha inativada com sucesso' : 'Trilha ativada com sucesso')
    } catch (error: any) {
      toast.error(error?.message ?? 'Erro ao alterar status da trilha')
    }
  }

  if (showForm) {
    return (
      <CursoForm
        // key força remontar o formulário em modo edição quando o curso é criado
        key={editingCursoId ?? 'novo'}
        cursoId={editingCursoId}
        recemCriado={recemCriado}
        onCreated={id => {
          setEditingCursoId(id)
          setRecemCriado(true)
        }}
        onBack={() => {
          if (voltarParaTrilha) {
            router.push(`/cursos/${voltarParaTrilha}`)
            return
          }
          setShowForm(false)
          setEditingCursoId(null)
          setRecemCriado(false)
          reset()
          carregarFiltros()
        }}
      />
    )
  }

  if (selectedCursoId) {
    return (
      <CursoDetail
        cursoId={selectedCursoId}
        onBack={() => { setSelectedCursoId(null); reset() }}
      />
    )
  }

  return (
    <div className="p-6 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-4">
        {isAdmin && (
          <div className="flex items-center gap-2">
            <Button size="sm" className="gap-1.5" onClick={() => setShowForm(true)}>
              <Plus className="w-3.5 h-3.5" /> Nova Trilha
            </Button>
          </div>
        )}
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar trilhas, tags..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="Categoria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todas as categorias</SelectItem>
            {filtros.categorias.map(cat => (
              <SelectItem key={cat} value={cat}>{cat}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isAdmin && (
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="atribuidas">Atribuídas a mim</SelectItem>
              <SelectItem value="publicado">Publicados</SelectItem>
              <SelectItem value="rascunho">Rascunhos</SelectItem>
              <SelectItem value="obrigatorio">Obrigatórios</SelectItem>
            </SelectContent>
          </Select>
        )}
        {isAdmin && (
          <SearchableSelect
            className="w-full sm:w-56"
            value={criadoPorFiltro}
            onValueChange={setCriadoPorFiltro}
            options={[
              { value: 'todos', label: 'Todos os criadores' },
              { value: '__me__', label: 'Criados por mim' },
              ...filtros.criadores.filter(c => c.id !== user.id).map(c => ({ value: c.id, label: c.nome, avatar: c.avatar ?? null })),
            ]}
            placeholder="Criado por"
            searchPlaceholder="Buscar criador..."
            emptyText="Nenhum criador encontrado."
          />
        )}
      </div>

      {!loading && count > 0 && (
        <p className="text-xs text-muted-foreground">
          {cursos.length < count ? `${cursos.length} de ${count} trilha(s)` : `${count} trilha(s)`}
        </p>
      )}

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      ) : cursos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center mb-4">
            <BookOpen className="w-7 h-7 text-muted-foreground" />
          </div>
          <p className="font-medium text-foreground">Nenhuma trilha encontrada</p>
          <p className="text-sm text-muted-foreground mt-1">Tente ajustar os filtros ou buscar outro termo.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cursos.map(curso => (
              <CursoCard
                key={curso.id}
                curso={curso}
                progresso={curso.meuProgresso}
                onClick={() => setSelectedCursoId(curso.id)}
                isAdmin={user.role === 'rh' || (user.role === 'gestor' && curso.criadoPor === user.id)}
                onEdit={handleEdit}
                onToggleActive={handleToggleActive}
                onDuplicate={isAdmin ? handleDuplicate : undefined}
              />
            ))}
          </div>
          {/* Ao chegar aqui na rolagem, carrega as próximas 9 */}
          {hasMore && <div ref={sentinelRef} className="h-1" />}
          {loadingMore && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando mais trilhas…
            </div>
          )}
        </>
      )}
    </div>
  )
}
