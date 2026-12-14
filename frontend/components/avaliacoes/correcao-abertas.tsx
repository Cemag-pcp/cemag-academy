'use client'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { AvaliacaoItem } from '@/lib/use-avaliacoes'

/** Pontos digitados para cada questão aberta (texto do campo, por questaoId). */
export type PontosAbertas = Record<string, string>

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })

/** Valores iniciais: os pontos já dados numa correção anterior (ou vazio). */
export function pontosIniciais(av: AvaliacaoItem): PontosAbertas {
  return Object.fromEntries(av.respostasComTexto.map(r => [
    r.questaoId, r.pontosRecebidos != null ? String(r.pontosRecebidos) : '',
  ]))
}

/** Erro de uma questão: vazio, não numérico ou fora de 0..peso. */
function erroDaQuestao(valor: string | undefined, peso: number): string | null {
  if (valor === undefined || valor.trim() === '') return 'Informe a pontuação'
  const n = Number(valor.replace(',', '.'))
  if (Number.isNaN(n)) return 'Número inválido'
  if (n < 0 || n > peso) return `Entre 0 e ${fmt(peso)}`
  return null
}

/** Valida tudo e devolve os pontos numéricos, ou null se algum campo estiver errado. */
export function pontosValidos(av: AvaliacaoItem, pontos: PontosAbertas): Record<string, number> | null {
  const saida: Record<string, number> = {}
  for (const r of av.respostasComTexto) {
    if (erroDaQuestao(pontos[r.questaoId], r.peso)) return null
    saida[r.questaoId] = Number(pontos[r.questaoId].replace(',', '.'))
  }
  return saida
}

/** Nota das objetivas = nota atual menos o que as abertas já tinham recebido. */
function notaObjetivas(av: AvaliacaoItem) {
  const anteriores = av.respostasComTexto.reduce((s, r) => s + (r.pontosRecebidos ?? 0), 0)
  return Math.max((av.notaAvaliacao ?? 0) - anteriores, 0)
}

/** Nota final com a pontuação digitada (objetivas + abertas), ou null se algum campo estiver inválido. */
export function notaPrevista(av: AvaliacaoItem, pontos: PontosAbertas): number | null {
  const valida = pontosValidos(av, pontos)
  if (!valida) return null
  return Math.round((notaObjetivas(av) + Object.values(valida).reduce((s, n) => s + n, 0)) * 100) / 100
}

interface Props {
  item: AvaliacaoItem
  pontos: PontosAbertas
  onChange: (pontos: PontosAbertas) => void
  /** false = só leitura (avaliação já corrigida) */
  editavel: boolean
}

/**
 * Respostas abertas com a pontuação de cada uma (0 até o peso da questão)
 * e a nota final calculada (objetivas + abertas).
 */
export function CorrecaoAbertas({ item, pontos, onChange, editavel }: Props) {
  const objetivas = notaObjetivas(item)
  const valida = pontosValidos(item, pontos)
  const abertas = valida ? Object.values(valida).reduce((s, n) => s + n, 0) : null

  return (
    <div className="space-y-5">
      {item.respostasComTexto.map((r, i) => {
        const erro = editavel ? erroDaQuestao(pontos[r.questaoId], r.peso) : null
        return (
          <div key={r.questaoId} className="space-y-2">
            <p className="text-sm font-semibold">
              {i + 1}. {r.questaoTexto}
              <span className="text-xs text-muted-foreground ml-2 font-normal">(vale {fmt(r.peso)} pts)</span>
            </p>
            <div className="bg-muted/40 rounded-lg p-4 text-sm leading-relaxed whitespace-pre-line">{r.resposta}</div>
            {editavel ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Pontos:</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={r.peso}
                  step={0.5}
                  value={pontos[r.questaoId] ?? ''}
                  onChange={e => onChange({ ...pontos, [r.questaoId]: e.target.value })}
                  className={cn('h-8 w-24', erro && pontos[r.questaoId] !== '' && 'border-destructive')}
                  aria-invalid={!!erro}
                />
                <span className="text-xs text-muted-foreground">de {fmt(r.peso)}</span>
                {erro && pontos[r.questaoId] !== '' && (
                  <span className="text-xs text-destructive">{erro}</span>
                )}
              </div>
            ) : r.pontosRecebidos != null && (
              <p className="text-xs text-muted-foreground">Pontos: {fmt(r.pontosRecebidos)} de {fmt(r.peso)}</p>
            )}
          </div>
        )
      })}

      {editavel && (
        <div className="rounded-lg border border-border p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-muted-foreground">Objetivas: <strong className="text-foreground">{fmt(objetivas)}</strong></span>
          <span className="text-muted-foreground">Abertas: <strong className="text-foreground">{abertas == null ? '—' : fmt(abertas)}</strong></span>
          <span className="ml-auto">Nota final: <strong>{abertas == null ? '—' : fmt(Math.min(objetivas + abertas, 10))}</strong></span>
        </div>
      )}
    </div>
  )
}
