'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2, Lock, Target, ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

export interface MinhaEficacia {
  liberada: boolean
  respondida: boolean
  eficaz: boolean | null
  justificativa: string
  respondida_em: string | null
}

/**
 * Autoavaliação de eficácia de quem está logado nesta trilha.
 * `gatilho` muda quando o progresso muda (prova aprovada, conteúdo concluído) e recarrega.
 */
export function useMinhaEficacia(cursoId: string, gatilho: unknown) {
  const [dados, setDados] = useState<MinhaEficacia | null>(null)

  const recarregar = useCallback(() => {
    api.get<MinhaEficacia>(`/eficacia/minha/?curso=${cursoId}`).then(setDados).catch(() => setDados(null))
  }, [cursoId])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { recarregar() }, [recarregar, gatilho])

  return { dados, setDados, recarregar }
}

const PERGUNTA = 'O treinamento foi eficaz para você?'

/** Última etapa da trilha: o colaborador diz se o treinamento foi eficaz e por quê. */
export function EficaciaEtapa({
  cursoId, dados, onRespondida, temProva,
}: {
  cursoId: string
  dados: MinhaEficacia | null
  onRespondida: (d: MinhaEficacia) => void
  temProva: boolean
}) {
  const [eficaz, setEficaz] = useState<boolean | null>(null)
  const [justificativa, setJustificativa] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function enviar() {
    if (eficaz === null) { toast.error('Escolha se o treinamento foi eficaz ou não.'); return }
    if (!justificativa.trim()) { toast.error('Conte o porquê da sua resposta.'); return }
    setEnviando(true)
    try {
      const r = await api.post<MinhaEficacia>('/eficacia/minha/', { curso: cursoId, eficaz, justificativa })
      onRespondida(r)
      toast.success('Avaliação de eficácia enviada. Obrigado!')
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao enviar a avaliação de eficácia.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h3 className="text-lg font-bold flex items-center gap-2">
          <Target className="h-5 w-5 text-primary" /> Avaliação de eficácia
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          Última etapa da trilha: conte se o que você aprendeu está ajudando no seu trabalho.
          Sua chefia e o RH também avaliam a eficácia do treinamento.
        </p>
      </div>

      {!dados ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : dados.respondida ? (
        <div className="rounded-lg border border-green-500/30 bg-green-500/5 p-4 space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-500">
            <CheckCircle2 className="h-4 w-4" /> Resposta enviada
            {dados.respondida_em && (
              <span className="font-normal text-muted-foreground">
                em {new Date(dados.respondida_em).toLocaleDateString('pt-BR')}
              </span>
            )}
          </p>
          <p className="text-sm"><span className="text-muted-foreground">{PERGUNTA}</span>{' '}
            <span className="font-medium">{dados.eficaz ? 'Sim, foi eficaz' : 'Não foi eficaz'}</span>
          </p>
          {dados.justificativa && <p className="text-sm whitespace-pre-line break-words">{dados.justificativa}</p>}
        </div>
      ) : !dados.liberada ? (
        <div className="rounded-lg border border-border bg-muted/30 p-6 text-center space-y-2">
          <Lock className="h-6 w-6 mx-auto text-muted-foreground" />
          <p className="text-sm font-medium">Etapa bloqueada</p>
          <p className="text-sm text-muted-foreground">
            {temProva
              ? 'Ela libera assim que você fizer a avaliação final.'
              : 'Ela libera quando você concluir todo o conteúdo da trilha.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <p className="text-sm font-medium mb-2">{PERGUNTA}</p>
            <div className="grid grid-cols-2 gap-3">
              {([
                { valor: true, rotulo: 'Sim, foi eficaz', Icone: ThumbsUp, cor: 'border-green-500 bg-green-500/10 text-green-700 dark:text-green-500' },
                { valor: false, rotulo: 'Não foi eficaz', Icone: ThumbsDown, cor: 'border-destructive bg-destructive/10 text-destructive' },
              ] as const).map(({ valor, rotulo, Icone, cor }) => (
                <button
                  key={rotulo}
                  type="button"
                  onClick={() => setEficaz(valor)}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-lg border-2 px-4 py-3 text-sm font-medium transition-colors',
                    eficaz === valor ? cor : 'border-border hover:border-primary/40',
                  )}
                  aria-pressed={eficaz === valor}
                >
                  <Icone className="h-4 w-4" /> {rotulo}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-sm font-medium mb-2">Por quê? O que você passou a aplicar no dia a dia?</p>
            <Textarea
              value={justificativa}
              onChange={e => setJustificativa(e.target.value)}
              rows={5}
              maxLength={2000}
              placeholder="Ex.: passei a seguir o procedimento mostrado no treinamento, o que evitou retrabalho…"
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={enviar} disabled={enviando} className="gap-1.5">
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Enviar avaliação de eficácia
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">A resposta é enviada uma única vez.</p>
        </div>
      )}
    </div>
  )
}
