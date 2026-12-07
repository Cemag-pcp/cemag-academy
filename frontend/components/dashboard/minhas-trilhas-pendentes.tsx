'use client'

import { BookOpen, Play } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useDashboardColaborador } from '@/lib/use-dashboard'

const MAX_VISIVEIS = 5

/**
 * Trilhas atribuídas a quem está logado e ainda não concluídas.
 * Usado na home do RH e do gestor (o colaborador já vê a lista completa no painel dele).
 * Some quando não há nada pendente.
 */
export function MinhasTrilhasPendentes() {
  const router = useRouter()
  const { data, loading } = useDashboardColaborador()

  if (loading || !data) return null
  const pendentes = data.cursos.filter(c =>
    c.status !== 'concluido' && c.status !== 'reprovado' && c.percentual < 100)
  if (pendentes.length === 0) return null

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Minhas trilhas pendentes</CardTitle>
            <CardDescription>
              {pendentes.length} {pendentes.length === 1 ? 'trilha atribuída a você ainda não concluída' : 'trilhas atribuídas a você ainda não concluídas'}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.push('/cursos?atribuidas=1')}>
            Ver todas
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {pendentes.slice(0, MAX_VISIVEIS).map(curso => (
            <button
              key={curso.cursoId}
              type="button"
              className="group flex flex-col text-left rounded-lg border border-border overflow-hidden hover:shadow-sm hover:border-primary/30 transition-all"
              onClick={() => router.push(`/cursos/${curso.cursoId}`)}
            >
              <div className="h-1 bg-primary w-full" />
              <div className="flex flex-col flex-1 w-full p-3 gap-2">
                <div className="flex items-start gap-2">
                  <BookOpen className="w-3.5 h-3.5 text-primary mt-0.5 flex-shrink-0" />
                  <p className="text-xs font-semibold leading-tight line-clamp-2 group-hover:text-primary transition-colors">{curso.titulo}</p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {curso.obrigatorio && (
                    <Badge variant="outline" className="text-[9px] px-1.5 border-destructive/30 text-destructive">Obrigatório</Badge>
                  )}
                  {curso.prazo && (
                    <span className="text-[10px] text-muted-foreground">Prazo: {new Date(curso.prazo).toLocaleDateString('pt-BR')}</span>
                  )}
                </div>
                <div className="mt-auto flex items-center gap-2">
                  <Progress value={curso.percentual} className="flex-1 h-1.5" />
                  <span className="text-[11px] text-muted-foreground w-8 text-right">{curso.percentual}%</span>
                  <Play className="w-3 h-3 text-muted-foreground group-hover:text-primary flex-shrink-0" />
                </div>
              </div>
            </button>
          ))}
        </div>
        {pendentes.length > MAX_VISIVEIS && (
          <p className="text-xs text-muted-foreground text-center pt-3">
            e mais {pendentes.length - MAX_VISIVEIS} em Minhas Trilhas
          </p>
        )}
      </CardContent>
    </Card>
  )
}
