'use client'

import { useEffect, useState } from 'react'
import { Search, Filter, CheckCircle2, XCircle, Clock, Loader2, ClipboardCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { TablePagination } from '@/components/ui/table-pagination'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth-context'
import { usePaginatedList, useDebouncedValue } from '@/lib/use-paginated-list'

interface Avaliacao {
  id: string
  colaborador_nome: string
  colaborador_matricula: string
  colaborador_setor: string
  curso_titulo: string
  criada_em: string
  data_conclusao: string | null
  status: 'pendente' | 'concluida'
  eficaz_colaborador: boolean | null
  justificativa_colaborador: string
  colaborador_em: string | null
  eficaz_chefia: boolean | null
  justificativa_chefia: string
  chefia_por_nome: string
  chefia_em: string | null
  eficaz_rh: boolean | null
  justificativa_rh: string
  rh_por_nome: string
  rh_em: string | null
}

interface Resumo {
  total: number
  concluidas: number
  pendentes_meu_parecer: number
  nao_eficazes: number
  papel: 'rh' | 'chefia'
}

const TODOS = 'todos'
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—')

function Parecer({ valor, por, em }: { valor: boolean | null; por: string; em: string | null }) {
  if (valor === null) {
    return <Badge variant="outline" className="gap-1 text-[10px] text-amber-600 border-amber-300"><Clock className="w-3 h-3" />Pendente</Badge>
  }
  return (
    <div className="space-y-0.5" title={por ? `${por} · ${fmt(em)}` : undefined}>
      {valor
        ? <Badge className="gap-1 text-[10px] bg-emerald-500/10 text-emerald-600 border border-emerald-200"><CheckCircle2 className="w-3 h-3" />Eficaz</Badge>
        : <Badge className="gap-1 text-[10px] bg-red-500/10 text-red-600 border border-red-200"><XCircle className="w-3 h-3" />Não eficaz</Badge>}
      {por && <p className="text-[10px] text-muted-foreground truncate max-w-32">{por}</p>}
    </div>
  )
}

export function EficaciaView() {
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [filtro, setFiltro] = useState('meu')
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [aberta, setAberta] = useState<Avaliacao | null>(null)
  const busca = useDebouncedValue(search.trim())
  const papel = user?.role === 'rh' ? 'rh' : 'chefia'

  const params: Record<string, string | undefined> = { search: busca }
  if (filtro === 'meu') params.pendente_de = papel
  else if (filtro !== TODOS) params.status = filtro

  const { items, count, page, setPage, pageSize, loading, reload } =
    usePaginatedList<Avaliacao>('/eficacia/', params, { pageSize: 20 })

  async function carregarResumo() {
    try { setResumo(await api.get<Resumo>('/eficacia/resumo/')) } catch { /* cards ficam vazios */ }
  }
  useEffect(() => { carregarResumo() }, [])

  const cards = [
    { label: papel === 'rh' ? 'Aguardando parecer do RH' : 'Aguardando seu parecer', valor: resumo?.pendentes_meu_parecer, cor: 'text-amber-600', filtro: 'meu' },
    { label: 'Concluídas', valor: resumo?.concluidas, cor: 'text-emerald-600', filtro: 'concluida' },
    { label: 'Com parecer "não eficaz"', valor: resumo?.nao_eficazes, cor: 'text-red-600', filtro: TODOS },
    { label: 'Total', valor: resumo?.total, cor: 'text-foreground', filtro: TODOS },
  ]

  return (
    <div className="p-6 space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map(c => (
          <Card key={c.label} className="cursor-pointer hover:border-primary/30 transition-colors" onClick={() => setFiltro(c.filtro)}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className={`text-2xl font-bold ${c.cor}`}>{c.valor ?? '—'}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Buscar por colaborador, matrícula ou trilha..." value={search}
                 onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="w-60">
            <Filter className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="meu">{papel === 'rh' ? 'Aguardando parecer do RH' : 'Aguardando meu parecer'}</SelectItem>
            <SelectItem value="pendente">Pendentes (qualquer parecer)</SelectItem>
            <SelectItem value="concluida">Concluídas</SelectItem>
            <SelectItem value={TODOS}>Todas</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="py-0 gap-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colaborador</TableHead>
                <TableHead>Trilha</TableHead>
                <TableHead>Concluída em</TableHead>
                <TableHead>Autoavaliação</TableHead>
                <TableHead>Chefia</TableHead>
                <TableHead>RH</TableHead>
                <TableHead className="text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 7 }).map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-24" /></TableCell>)}
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                    Nenhuma avaliação de eficácia encontrada
                  </TableCell>
                </TableRow>
              ) : items.map(a => {
                const meu = papel === 'rh' ? a.eficaz_rh : a.eficaz_chefia
                return (
                  <TableRow key={a.id} className="hover:bg-muted/30">
                    <TableCell>
                      <p className="text-sm font-medium">{a.colaborador_nome}</p>
                      <p className="text-xs text-muted-foreground">{a.colaborador_matricula}{a.colaborador_setor ? ` · ${a.colaborador_setor}` : ''}</p>
                    </TableCell>
                    <TableCell className="text-sm max-w-64"><p className="line-clamp-2">{a.curso_titulo}</p></TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{fmt(a.data_conclusao ?? a.criada_em)}</TableCell>
                    <TableCell><Parecer valor={a.eficaz_colaborador} por="" em={a.colaborador_em} /></TableCell>
                    <TableCell><Parecer valor={a.eficaz_chefia} por={a.chefia_por_nome} em={a.chefia_em} /></TableCell>
                    <TableCell><Parecer valor={a.eficaz_rh} por={a.rh_por_nome} em={a.rh_em} /></TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant={meu === null ? 'default' : 'outline'} className="gap-1.5 text-xs" onClick={() => setAberta(a)}>
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {meu === null ? 'Avaliar' : 'Ver / alterar'}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageSize={pageSize} count={count} onPageChange={setPage} loading={loading} />
      </Card>

      <AvaliarDialog
        avaliacao={aberta}
        papel={papel}
        onClose={() => setAberta(null)}
        onSalvo={() => { setAberta(null); reload(); carregarResumo() }}
      />
    </div>
  )
}

type Etapa = 'colaborador' | 'chefia' | 'rh'

// Os três pareceres são independentes: cada um responde quando quiser
const ETAPAS_EFICACIA: { chave: Etapa; titulo: string }[] = [
  { chave: 'colaborador', titulo: 'Autoavaliação do colaborador' },
  { chave: 'chefia', titulo: 'Parecer da chefia' },
  { chave: 'rh', titulo: 'Parecer do RH' },
]

function respostaDa(a: Avaliacao, etapa: Etapa) {
  if (etapa === 'colaborador') {
    return { valor: a.eficaz_colaborador, texto: a.justificativa_colaborador, por: a.colaborador_nome, em: a.colaborador_em }
  }
  if (etapa === 'chefia') {
    return { valor: a.eficaz_chefia, texto: a.justificativa_chefia, por: a.chefia_por_nome, em: a.chefia_em }
  }
  return { valor: a.eficaz_rh, texto: a.justificativa_rh, por: a.rh_por_nome, em: a.rh_em }
}

function SeloResultado({ valor }: { valor: boolean }) {
  return valor
    ? <Badge className="gap-1 text-[11px] bg-emerald-500/10 text-emerald-700 border border-emerald-200 dark:text-emerald-400"><CheckCircle2 className="w-3 h-3" />Eficaz</Badge>
    : <Badge className="gap-1 text-[11px] bg-red-500/10 text-red-700 border border-red-200 dark:text-red-400"><XCircle className="w-3 h-3" />Não eficaz</Badge>
}

function AvaliarDialog({ avaliacao, papel, onClose, onSalvo }: {
  avaliacao: Avaliacao | null
  papel: 'rh' | 'chefia'
  onClose: () => void
  onSalvo: () => void
}) {
  const [eficaz, setEficaz] = useState<boolean | null>(null)
  const [justificativa, setJustificativa] = useState('')
  const [salvando, setSalvando] = useState(false)
  // Parecer já dado: mostra a resposta; "Alterar" abre o formulário preenchido
  const [editando, setEditando] = useState(false)

  useEffect(() => {
    if (!avaliacao) return
    setEficaz(papel === 'rh' ? avaliacao.eficaz_rh : avaliacao.eficaz_chefia)
    setJustificativa((papel === 'rh' ? avaliacao.justificativa_rh : avaliacao.justificativa_chefia) ?? '')
    setEditando(false)
  }, [avaliacao, papel])

  async function salvar() {
    if (!avaliacao || eficaz === null) return
    if (!eficaz && !justificativa.trim()) {
      toast.error('Explique por que o treinamento não foi eficaz.')
      return
    }
    setSalvando(true)
    try {
      await api.post(`/eficacia/${avaliacao.id}/avaliar/`, { eficaz, justificativa })
      toast.success('Parecer registrado.')
      onSalvo()
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao registrar o parecer.')
    } finally {
      setSalvando(false)
    }
  }

  const jaRespondi = avaliacao ? respostaDa(avaliacao, papel).valor !== null : false
  // Formulário aberto: ainda não respondi, ou cliquei em "Alterar" (os três pareceres são independentes)
  const formAberto = !!avaliacao && (!jaRespondi || editando)

  return (
    <Dialog open={!!avaliacao} onOpenChange={o => { if (!o && !salvando) onClose() }}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Avaliação de eficácia</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">{avaliacao?.colaborador_nome}</p>
              <p className="text-xs">
                {[avaliacao?.colaborador_matricula, avaliacao?.colaborador_setor].filter(Boolean).join(' · ')}
              </p>
              <p className="text-xs">
                <span className="text-foreground">{avaliacao?.curso_titulo}</span>
                {avaliacao && <> · concluída em {fmt(avaliacao.data_conclusao ?? avaliacao.criada_em)}</>}
              </p>
            </div>
          </DialogDescription>
        </DialogHeader>

        {avaliacao && (
          <ol className="relative space-y-0">
            {ETAPAS_EFICACIA.map((etapa, i) => {
              const r = respostaDa(avaliacao, etapa.chave)
              const feita = r.valor !== null
              const minha = etapa.chave === papel
              const ultima = i === ETAPAS_EFICACIA.length - 1
              return (
                <li key={etapa.chave} className="relative flex gap-3 pb-5 last:pb-0">
                  {/* Linha ligando as etapas */}
                  {!ultima && <span className={cn('absolute left-[13px] top-7 bottom-0 w-px', feita ? 'bg-primary/40' : 'bg-border')} />}
                  <span className={cn(
                    'relative z-10 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                    feita
                      ? (r.valor ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-red-500 bg-red-500 text-white')
                      : minha ? 'border-primary bg-background text-primary' : 'border-border bg-muted text-muted-foreground',
                  )}>
                    {feita ? (r.valor ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />) : i + 1}
                  </span>

                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{etapa.titulo}</p>
                      {minha && <Badge variant="outline" className="text-[10px]">Você</Badge>}
                      {feita && <SeloResultado valor={!!r.valor} />}
                      {!feita && !minha && (
                        <span className="flex items-center gap-1 text-[11px] text-amber-600"><Clock className="h-3 w-3" /> Pendente</span>
                      )}
                    </div>

                    {feita && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {[etapa.chave !== 'colaborador' ? r.por : null, r.em ? fmt(r.em) : null].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {feita && r.texto?.trim() && !(minha && formAberto) && (
                      <blockquote className="mt-2 rounded-md border-l-2 border-primary/40 bg-muted/40 px-3 py-2 text-sm whitespace-pre-line break-words">
                        {r.texto.trim()}
                      </blockquote>
                    )}
                    {minha && feita && !editando && (
                      <Button variant="link" size="sm" className="h-auto px-0 mt-1 text-xs" onClick={() => setEditando(true)}>
                        Alterar meu parecer
                      </Button>
                    )}

                    {/* Formulário do meu parecer, na minha etapa */}
                    {minha && formAberto && (
                      <div className="mt-3 space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
                        <div>
                          <Label className="mb-2 block text-xs">O treinamento foi eficaz para este colaborador?</Label>
                          <div className="grid grid-cols-2 gap-2">
                            <Button type="button" size="sm" variant={eficaz === true ? 'default' : 'outline'}
                                    className={eficaz === true ? 'bg-emerald-600 hover:bg-emerald-700' : ''} onClick={() => setEficaz(true)}>
                              <CheckCircle2 className="w-4 h-4 mr-1.5" /> Eficaz
                            </Button>
                            <Button type="button" size="sm" variant={eficaz === false ? 'default' : 'outline'}
                                    className={eficaz === false ? 'bg-red-600 hover:bg-red-700' : ''} onClick={() => setEficaz(false)}>
                              <XCircle className="w-4 h-4 mr-1.5" /> Não eficaz
                            </Button>
                          </div>
                        </div>
                        <div>
                          <Label className="text-xs">
                            Justificativa {eficaz === false ? <span className="text-destructive">*</span> : <span className="text-muted-foreground font-normal">(opcional)</span>}
                          </Label>
                          <Textarea className="mt-1 min-h-24 bg-background" value={justificativa} onChange={e => setJustificativa(e.target.value)}
                                    placeholder={papel === 'chefia'
                                      ? 'O colaborador aplica o que foi treinado? O que você observou na prática?'
                                      : 'Considerando a autoavaliação e o parecer da chefia, o treinamento atingiu o objetivo?'} />
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        <DialogFooter>
          {formAberto ? (
            <>
              <Button variant="outline" onClick={() => (editando ? setEditando(false) : onClose())} disabled={salvando}>
                Cancelar
              </Button>
              <Button onClick={salvar} disabled={salvando || eficaz === null}>
                {salvando && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                Registrar parecer
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>Fechar</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
