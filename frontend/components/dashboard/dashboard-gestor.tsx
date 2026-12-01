'use client'

import { CheckCircle2, AlertTriangle, Users, ClipboardCheck } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouter } from 'next/navigation'
import { useDashboardGestor } from '@/lib/use-dashboard'
import { MinhasTrilhasPendentes } from './minhas-trilhas-pendentes'

export function DashboardGestor() {
  const router = useRouter()
  const { data, loading } = useDashboardGestor()

  if (loading || !data) {
    return (
      <div className="p-6 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-14 w-full" /></CardContent></Card>
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  // Membros com trilhas ainda não concluídas, mais pendências primeiro
  const comPendencia = data.progressoEquipe
    .filter(m => m.totalCursos > m.concluidos)
    .sort((a, b) => (b.totalCursos - b.concluidos) - (a.totalCursos - a.concluidos) || a.nome.localeCompare(b.nome))

  return (
    <div className="p-6 space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <Users className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-bold">{data.totalEquipe}</p>
                <p className="text-xs text-muted-foreground">Membros na equipe</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-success" />
              </div>
              <div>
                <p className="text-2xl font-bold">{data.conclusoesEquipe}</p>
                <p className="text-xs text-muted-foreground">Conclusões na equipe</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-warning">
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-warning/10 flex items-center justify-center">
                <ClipboardCheck className="w-5 h-5 text-warning-foreground" />
              </div>
              <div>
                <p className="text-2xl font-bold text-warning-foreground">{data.avaliacoesPendentes}</p>
                <p className="text-xs text-muted-foreground">Avaliações para revisar</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-bold">{data.prazosVencendo}</p>
                <p className="text-xs text-muted-foreground">Prazos vencendo em 7 dias</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <MinhasTrilhasPendentes />

      {/* Progresso da equipe (compacto, com rolagem) + Pendências ao lado */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <Card className="lg:col-span-2 gap-0">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Progresso da Equipe</CardTitle>
            <CardDescription>Acompanhamento individual de treinamentos</CardDescription>
          </CardHeader>
          <CardContent>
            {data.progressoEquipe.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">Nenhum colaborador encontrado no seu departamento.</p>
            ) : (
              <div className="max-h-[420px] overflow-y-auto -mx-2 px-2 divide-y divide-border">
                {data.progressoEquipe.map(membro => (
                  <div key={membro.id} className="flex items-center gap-3 py-2">
                    <div className="flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary font-semibold text-[11px] flex-shrink-0">
                      {membro.nome.split(' ').map((n: string) => n[0]).join('').slice(0, 2)}
                    </div>
                    <div className="min-w-0 w-40 sm:w-56 flex-shrink-0">
                      <p className="text-xs font-medium truncate" title={membro.nome}>{membro.nome}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{membro.cargo}</p>
                    </div>
                    <Progress value={membro.media} className="flex-1 h-1.5" />
                    <span className="text-xs font-medium w-9 text-right">{membro.media}%</span>
                    <span className="text-[11px] text-muted-foreground w-12 text-right" title="Trilhas concluídas / atribuídas">
                      {membro.concluidos}/{membro.totalCursos}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="gap-0">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Pendências</CardTitle>
            <CardDescription>O que precisa da sua atenção</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Provas com questões abertas esperando correção */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Avaliações para corrigir ({data.avaliacoesPendentesDetalhe.length})
                </p>
                {data.avaliacoesPendentesDetalhe.length > 0 && (
                  <Button size="sm" variant="ghost" className="h-6 text-xs px-2" onClick={() => router.push('/avaliacoes')}>
                    Ver todas
                  </Button>
                )}
              </div>
              {data.avaliacoesPendentesDetalhe.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhuma avaliação aguardando.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.avaliacoesPendentesDetalhe.slice(0, 4).map(p => (
                    <button
                      key={p.progressoId}
                      type="button"
                      onClick={() => router.push(`/avaliacoes/revisar/${p.progressoId}`)}
                      className="w-full flex items-center gap-2 p-2 rounded-md bg-warning/5 border border-warning/20 text-left hover:bg-warning/10 transition-colors"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 text-warning-foreground flex-shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{p.colaborador}</span>
                        <span className="block text-[10px] text-muted-foreground truncate">{p.curso}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quem do time ainda tem trilhas a concluir */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                Com trilhas a concluir ({comPendencia.length})
              </p>
              {comPendencia.length === 0 ? (
                <p className="text-xs text-muted-foreground">O time está em dia.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {comPendencia.map(m => (
                    <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate" title={m.nome}>{m.nome}</span>
                      <Badge variant="outline" className="text-[10px] flex-shrink-0 border-warning/40">
                        {m.totalCursos - m.concluidos} {m.totalCursos - m.concluidos === 1 ? 'pendente' : 'pendentes'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
