'use client'

import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command'
import { PessoaAvatar } from '@/components/ui/pessoa-avatar'

export interface SearchableOption {
  value: string
  label: string
  /** Opção que é uma pessoa: mostra a foto (null/'' = avatar vazio). Ausente = sem avatar. */
  avatar?: string | null
}

const ehPessoa = (o?: SearchableOption) => !!o && 'avatar' in o

interface SearchableSelectProps {
  value: string
  onValueChange: (value: string) => void
  options: SearchableOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  id?: string
}

// Busca sem diferenciar acentos/maiúsculas ("predial" encontra "PREDIAL", "manutencao" encontra "MANUTENÇÃO")
function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Selecione',
  searchPlaceholder = 'Buscar...',
  emptyText = 'Nenhum resultado.',
  disabled,
  className,
  id,
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false)
  const selecionado = options.find(o => o.value === value)

  return (
    // modal: enquanto aberta, a lista "assume" o foco e a rolagem — necessário para funcionar
    // dentro de um Dialog (que bloqueia rolagem e foco fora dele)
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen} modal>
      <PopoverPrimitive.Trigger asChild disabled={disabled}>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'border-input data-[placeholder]:text-muted-foreground dark:bg-input/30 dark:hover:bg-input/50',
            'flex h-9 w-full items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2',
            'text-sm whitespace-nowrap shadow-xs outline-none transition-[color,box-shadow]',
            'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            'disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        >
          <span className={cn('flex items-center gap-2 min-w-0', !selecionado && 'text-muted-foreground')}>
            {ehPessoa(selecionado) && <PessoaAvatar src={selecionado!.avatar} className="size-5" />}
            <span className="truncate">{selecionado?.label ?? placeholder}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverPrimitive.Trigger>
      {/* Portal: a lista abre por cima da página, sem ser cortada pela borda do modal
          (os modais rolam o próprio conteúdo e cortariam a lista) */}
      <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align="start"
        sideOffset={4}
        className={cn(
          'bg-popover text-popover-foreground z-50 rounded-md border shadow-md outline-hidden',
          'w-[var(--radix-popover-trigger-width)] min-w-56 p-0',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        )}
      >
        <Command filter={(item, busca) => (normalizar(item).includes(normalizar(busca)) ? 1 : 0)}>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList className="max-h-64">
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map(option => (
                <CommandItem
                  key={option.value}
                  value={option.label}
                  onSelect={() => {
                    onValueChange(option.value)
                    setOpen(false)
                  }}
                >
                  <Check className={cn('size-4', option.value === value ? 'opacity-100' : 'opacity-0')} />
                  {ehPessoa(option) && <PessoaAvatar src={option.avatar} />}
                  <span className="truncate">{option.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
