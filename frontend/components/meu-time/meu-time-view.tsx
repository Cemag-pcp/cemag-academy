'use client'

import { useEffect, useState } from 'react'
import {
  Search, Users, CheckCircle2, AlertCircle, BadgeCheck, BookOpen, Loader2, ListChecks, Award,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { TablePagination } from '@/components/ui/table-pagination'
import { RespostasTentativasDialog } from '@/components/avaliacoes/respostas-tentativas-dialog'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePaginatedList, useDebouncedValue } from '@/lib/use-paginated-list'

interface Membro {
  id: string
  matricula: string
  nome: string
  cargo: string
  departamento: string
  status: 'ativo' | 'inativo'
  avatar: string | null
  trilhas: number
  concluidas: number
  em_andamento: number
  reprovadas: number
  nao_iniciadas: number
  percentual: number | null
  certificados: number
  eficacia_pendente: number
  ultima_atividade: string | null
}

interface Resumo {
  lider: string
  membros: number
  com_pendencias: number
  trilhas_concluidas: number
  trilhas_pendentes: number
  eficacia_pendente: number
}

interface TrilhaMembro {
  curso_id: string
  curso_titulo: string
  categoria: string
  carga_horaria: number
  tem_prova: boolean
  progresso_id: number | null
  status: 'nao_iniciado' | 'em_andamento' | 'concluido' | 'reprovado'
  percentual: number
  nota: number | null
  status_avaliacao: string | null
  tentativas: number
  data_conclusao: string | null
  certificado: boolean
}

const STATUS: Record<TrilhaMembro['status'], { label: string; cor: string }> = {
  concluido:    { label: 'Concluída',    cor: 'bg-emerald-500/10 text-emerald-600 border-emerald-200' },
  em_andamento: { label: 'Em andamento', cor: 'bg-blue-500/10 text-blue-600 border-blue-200' },
  reprovado:    { label: 'Reprovado',    cor: 'bg-red-500/10 text-red-600 border-red-200' },
  nao_iniciado: { label: 'Não iniciada', cor: 'bg-muted text-muted-foreground border-border' },
}

const iniciais = (nome: string) => nome.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—')

export function MeuTimeView() {
  const [search, setSearch] = useState('')
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [aberto, setAberto] = useState<Membro | null>(null)
  const busca = useDebouncedValue(search.trim())

  const { items, count, page, setPage, pageSize, loading } = usePaginatedList<Membro>(
    '/auth/meu-time/', { search: busca }, { pageSize: 20 },
  )

  useEffect(() => {
    api.get<Resumo>('/auth/meu-time/resumo/').then(setResumo).catch(() => setResumo(null))
  }, [])

  const cards = [
    { label: 'Pessoas no time', valor: resumo?.membros, icon: Users, cor: 'text-primary bg-primary/10' },
    { label: 'Com trilhas pendentes', valor: resumo?.com_pendencias, icon: AlertCircle, cor: 'text-amber-600 bg-amber-500/10' },
    { label: 'Trilhas concluídas', valor: resumo?.trilhas_concluidas, icon: CheckCircle2, cor: 'text-emerald-600 bg-emerald-500/10' },
    { label: 'Eficácia aguardando parecer', valor: resumo?.eficacia_pendente, icon: BadgeCheck, cor: 'text-blue-600 bg-blue-500/10' },
  ]

  return (
    <div className="p-6 space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map(c => (
          <Card key={c.label}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', c.cor)}>
                <c.icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-2xl font-bold leading-tight">{c.valor ?? '—'}</p>
                <p className="text-xs text-muted-foreground">{c.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Buscar por nome, matrícula, cargo ou setor..." value={search}
                 onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
      </div>

      <Card className="py-0 gap-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colaborador</TableHead>
                <TableHead className="min-w-44">Trilhas concluídas</TableHead>
                <TableHead>Pendências</TableHead>
                <TableHead>Certificados</TableHead>
                <TableHead>Última atividade</TableHead>
                <TableHead className="text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 6 }).map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-24" /></TableCell>)}
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    {busca ? 'Ninguém encontrado com essa busca.' : 'Nenhuma pessoa tem você como líder. O RH define o líder no cadastro do usuário.'}
                  </TableCell>
                </TableRow>
              ) : items.map(m => (
                <TableRow key={m.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => setAberto(m)}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      {m.avatar
                        ? <img src={m.avatar} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                        : <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center flex-shrink-0">{iniciais(m.nome)}</div>}
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{m.nome}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {m.matricula}{m.departamento ? ` · ${m.departamento}` : ''}{m.cargo ? ` · ${m.cargo}` : ''}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {m.trilhas === 0 ? (
                      <span className="text-xs text-muted-foreground">Nenhuma trilha</span>
                    ) : (
                      <div className="space-y-1">
                        <Progress value={m.percentual ?? 0} className="h-1.5" />
                        <p className="text-xs text-muted-foreground">{m.concluidas} de {m.trilhas} ({m.percentual ?? 0}%)</p>
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {m.reprovadas > 0 && <Badge className={cn('text-[10px] border', STATUS.reprovado.cor)}>{m.reprovadas} reprovada(s)</Badge>}
                      {m.em_andamento > 0 && <Badge className={cn('text-[10px] border', STATUS.em_andamento.cor)}>{m.em_andamento} em andamento</Badge>}
                      {m.nao_iniciadas > 0 && <Badge className={cn('text-[10px] border', STATUS.nao_iniciado.cor)}>{m.nao_iniciadas} não iniciada(s)</Badge>}
                      {m.eficacia_pendente > 0 && <Badge variant="outline" className="text-[10px] text-blue-600 border-blue-200">{m.eficacia_pendente} eficácia</Badge>}
                      {!m.reprovadas && !m.em_andamento && !m.nao_iniciadas && !m.eficacia_pendente && (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">
                    <span className="inline-flex items-center gap-1"><Award className="w-3.5 h-3.5 text-muted-foreground" />{m.certificados}</span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{fmt(m.ultima_atividade)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={e => { e.stopPropagation(); setAberto(m) }}>
                      <BookOpen className="w-3.5 h-3.5" /> Ver trilhas
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageSize={pageSize} count={count} onPageChange={setPage} loading={loading} />
      </Card>

      <TrilhasDoMembro membro={aberto} onClose={() => setAberto(null)} />
    </div>
  )
}

function TrilhasDoMembro({ membro, onClose }: { membro: Membro | null; onClose: () => void }) {
  const [trilhas, setTrilhas] = useState<TrilhaMembro[] | null>(null)
  const [erro, setErro] = useState('')
  const [respostasDe, setRespostasDe] = useState<number | null>(null)

  useEffect(() => {
    if (!membro) return
    setTrilhas(null); setErro('')
    api.get<{ trilhas: TrilhaMembro[] }>(`/auth/meu-time/${membro.id}/trilhas/`)
      .then(r => setTrilhas(r.trilhas))
      .catch((e: any) => setErro(e?.message ?? 'Não foi possível carregar as trilhas.'))
  }, [membro])

  return (
    <>
      <Dialog open={!!membro} onOpenChange={o => { if (!o) onClose() }}>
        <DialogContent className="max-w-3xl flex flex-col overflow-hidden p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b">
            <DialogTitle>{membro?.nome}</DialogTitle>
            <DialogDescription>
              {membro && `${membro.matricula}${membro.departamento ? ` · ${membro.departamento}` : ''}${membro.cargo ? ` · ${membro.cargo}` : ''}`}
              {membro && membro.trilhas > 0 && ` — ${membro.concluidas} de ${membro.trilhas} trilha(s) concluída(s)`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            {!trilhas && !erro && (
              <div className="flex items-center justify-center py-10 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>
            )}
            {trilhas && trilhas.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-8">Nenhuma trilha disponível para esta pessoa.</p>
            )}
            {trilhas && trilhas.length > 0 && (
              <ul className="divide-y divide-border">
                {trilhas.map(t => (
                  <li key={t.curso_id} className="py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-sm font-medium truncate">{t.curso_titulo}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge className={cn('text-[10px] border', STATUS[t.status].cor)}>{STATUS[t.status].label}</Badge>
                        {t.status !== 'nao_iniciado' && t.status !== 'concluido' && <span>{t.percentual}%</span>}
                        {t.nota != null && <span>Nota {Number(t.nota.toFixed(2)).toLocaleString('pt-BR')}</span>}
                        {t.tentativas > 0 && <span>{t.tentativas} tentativa(s)</span>}
                        {t.data_conclusao && <span>Concluída em {fmt(t.data_conclusao)}</span>}
                        {t.certificado && <span className="inline-flex items-center gap-1"><Award className="w-3 h-3" /> Certificado</span>}
                        {t.carga_horaria > 0 && <span>{t.carga_horaria} h</span>}
                      </div>
                    </div>
                    {t.tem_prova && t.progresso_id && t.tentativas > 0 && (
                      <Button size="sm" variant="ghost" className="gap-1.5 text-xs flex-shrink-0" onClick={() => setRespostasDe(t.progresso_id)}>
                        <ListChecks className="w-3.5 h-3.5" /> Respostas
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <RespostasTentativasDialog
        progressoId={respostasDe ? String(respostasDe) : null}
        open={!!respostasDe}
        onOpenChange={o => { if (!o) setRespostasDe(null) }}
      />
    </>
  )
}
