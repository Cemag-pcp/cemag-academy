import { cn } from '@/lib/utils'

/** Carregando padrão do sistema: círculo girando no centro da área (o mesmo da verificação de acesso). */
export function Carregando({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center justify-center h-full min-h-[60vh]', className)} role="status" aria-label="Carregando">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  )
}
