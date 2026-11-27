'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, XCircle, Circle, Loader2, History, Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

interface Opcao { texto: string; marcada: boolean; correta?: boolean }
interface Resposta {
  questao_texto: string
  tipo: 'multipla_escolha' | 'aberta'
  opcoes: Opcao[]
  respondida: boolean
  resposta_texto: string
  acertou: boolean | null
  pontos: number | null
  peso: number
}
interface Tentativa {
  numero: number
  realizada_em: string
  nota: number | null
  aprovado: boolean | null
  origem: 'academy' | 'legado'
  respostas: Resposta[]
}
interface Dados {
  mostrar_gabarito: boolean
  colaborador_nome: string
  curso_titulo: string
  tentativas: Tentativa[]
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const num = (n: number | null) => (n == null ? '—' : Number(n.toFixed(2)).toLocaleString('pt-BR'))

interface Props {
  progressoId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** true na visão do próprio colaborador ("Minhas respostas") */
  proprio?: boolean
}

/** Histórico das provas de uma trilha com as alternativas marcadas (e o gabarito, quando liberado). */
export function RespostasTentativasDialog({ progressoId, open, onOpenChange, proprio }: Props) {
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')
  const [atual, setAtual] = useState(0)

  useEffect(() => {
    if (!open || !progressoId) return
    setDados(null); setErro(''); setAtual(0)
    api.get<Dados>(`/progress/${progressoId}/tentativas/`)
      .then(setDados)
      .catch((e: any) => setErro(e?.message ?? 'Não foi possível carregar as respostas.'))
  }, [open, progressoId])

  const t = dados?.tentativas[atual]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl flex flex-col overflow-hidden p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle>{proprio ? 'Minhas respostas' : 'Respostas da avaliação'}</DialogTitle>
          <DialogDescription>
            {dados ? `${proprio ? '' : `${dados.colaborador_nome} — `}${dados.curso_titulo}` : 'Carregando…'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {erro && <p className="text-sm text-destructive">{erro}</p>}
          {!dados && !erro && (
            <div className="flex items-center justify-center py-10 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>
          )}
          {dados && dados.tentativas.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">
              Nenhuma resposta registrada. As provas feitas antes desta atualização guardaram só a nota.
            </p>
          )}

          {dados && dados.tentativas.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {dados.tentativas.map((x, i) => (
                <button key={x.numero} type="button" onClick={() => setAtual(i)}
                        className={cn('text-xs px-2.5 py-1 rounded-full border transition-colors',
                          i === atual ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted')}>
                  Tentativa {x.numero}
                </button>
              ))}
            </div>
          )}

          {t && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">{fmt(t.realizada_em)}</span>
                <Badge variant="secondary">Nota {num(t.nota)}</Badge>
                {t.aprovado === true && <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-200">Aprovado</Badge>}
                {t.aprovado === false && <Badge className="bg-red-500/10 text-red-600 border border-red-200">Reprovado</Badge>}
                {t.aprovado === null && <Badge variant="outline">Aguardando correção</Badge>}
                {t.origem === 'legado' && (
                  <Badge variant="outline" className="gap-1" title="Prova feita no Academy antigo: ficou registrada a última resposta de cada questão.">
                    <History className="w-3 h-3" /> Academy antigo
                  </Badge>
                )}
              </div>

              {!dados!.mostrar_gabarito && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground rounded-md border bg-muted/30 p-2">
                  <Lock className="w-3.5 h-3.5 flex-shrink-0" />
                  O gabarito (a alternativa correta) aparece depois que você for aprovado.
                </p>
              )}

              <ol className="space-y-3">
                {t.respostas.map((r, i) => (
                  <li key={i} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <span className="text-xs font-semibold text-muted-foreground mt-0.5">{i + 1}.</span>
                      <p className="text-sm font-medium flex-1 whitespace-pre-line">{r.questao_texto}</p>
                      {r.acertou === true && <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
                      {r.acertou === false && <XCircle className="w-4 h-4 text-red-600 flex-shrink-0" />}
                    </div>

                    {r.tipo === 'multipla_escolha' ? (
                      <ul className="space-y-1 pl-5">
                        {r.opcoes.map((o, j) => (
                          <li key={j} className={cn('flex items-start gap-2 text-sm rounded px-2 py-1',
                            o.marcada && o.correta === false && 'bg-red-500/10',
                            o.correta && 'bg-emerald-500/10',
                            o.marcada && o.correta === undefined && 'bg-muted')}>
                            {o.marcada
                              ? <CheckCircle2 className={cn('w-4 h-4 mt-0.5 flex-shrink-0', o.correta === false ? 'text-red-600' : 'text-primary')} />
                              : <Circle className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground/50" />}
                            <span className="flex-1">{o.texto}</span>
                            {o.marcada && <span className="text-[10px] text-muted-foreground mt-0.5">{proprio ? 'sua resposta' : 'marcada'}</span>}
                            {o.correta && <span className="text-[10px] text-emerald-600 mt-0.5">correta</span>}
                          </li>
                        ))}
                        {!r.respondida && <li className="text-xs text-muted-foreground px-2">Não respondida</li>}
                      </ul>
                    ) : (
                      <div className="pl-5 space-y-1">
                        <p className="text-sm whitespace-pre-line rounded bg-muted/40 p-2">{r.resposta_texto || 'Não respondida'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {r.pontos == null ? 'Aguardando correção' : `${num(r.pontos)} de ${num(r.peso)} ponto(s)`}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
