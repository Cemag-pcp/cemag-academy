'use client'

import { User as UserIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Foto da pessoa nas listas/seletores; sem foto, um círculo vazio com o ícone de pessoa. */
export function PessoaAvatar({ src, className }: { src?: string | null; className?: string }) {
  if (src) {
    return <img src={src} alt="" className={cn('size-6 rounded-full object-cover shrink-0', className)} />
  }
  return (
    <span className={cn('size-6 rounded-full bg-muted text-muted-foreground flex items-center justify-center shrink-0', className)}>
      <UserIcon className="size-3.5" />
    </span>
  )
}
