'use client'

import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Segunda confirmação antes de aprovar/reprovar uma avaliação corrigida:
 * a decisão conclui a trilha (ou não) e avisa o colaborador.
 */
export function ConfirmarDecisao({
  decisao, colaborador, nota, processando, onConfirmar, onCancelar,
}: {
  /** true = aprovar, false = reprovar, null = fechado */
  decisao: boolean | null
  colaborador?: string
  nota: number | null
  processando: boolean
  onConfirmar: () => void
  onCancelar: () => void
}) {
  const aprovar = decisao === true
  return (
    <AlertDialog open={decisao !== null} onOpenChange={o => { if (!o && !processando) onCancelar() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className={cn('flex items-center gap-2', aprovar ? 'text-emerald-600' : 'text-destructive')}>
            {aprovar ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
            {aprovar ? 'Confirmar aprovação?' : 'Confirmar reprovação?'}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                Você vai <strong className="text-foreground">{aprovar ? 'aprovar' : 'reprovar'}</strong> a avaliação
                {colaborador ? <> de <strong className="text-foreground">{colaborador}</strong></> : null}
                {nota != null ? <> com nota final <strong className="text-foreground">{nota.toLocaleString('pt-BR')}</strong></> : null}.
              </p>
              <p>
                {aprovar
                  ? 'A trilha fica concluída para o colaborador e o certificado é gerado.'
                  : 'O colaborador é avisado e, se ainda tiver tentativas, pode refazer a prova.'}
              </p>
              <p>Depois de confirmar, a decisão não pode ser desfeita por aqui.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={processando}>Voltar</AlertDialogCancel>
          <Button
            onClick={onConfirmar}
            disabled={processando}
            className={aprovar ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-destructive hover:bg-destructive/90 text-white'}
          >
            {processando && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
            {aprovar ? 'Sim, aprovar' : 'Sim, reprovar'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
