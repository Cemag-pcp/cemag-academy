'use client'

import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command'
import { PessoaAvatar } from '@/components/ui/pessoa-avatar'

export interface MultiSelectOption {
  value: string
  label: string
  group?: string   // agrupa a lista (ex.: setor do cargo); um mesmo value pode aparecer em vários grupos
  /** Opção que é uma pessoa: mostra a foto (null/'' = avatar vazio). Ausente = sem avatar. */
  avatar?: string | null
}

interface SearchableMultiSelectProps {
  values: string[]
  onValuesChange: (values: string[]) => void
  options: MultiSelectOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  /** Texto do botão quando há seleção, ex.: n => `${n} cargos` */
  selectedText?: (count: number) => string
  disabled?: boolean
  className?: string
}

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function SearchableMultiSelect({
  values,
  onValuesChange,
  options,
  placeholder = 'Selecione',
  searchPlaceholder = 'Buscar...',
  emptyText = 'Nenhum resultado.',
  selectedText = n => `${n} selecionado${n !== 1 ? 's' : ''}`,
  disabled,
  className,
}: SearchableMultiSelectProps) {
  const [open, setOpen] = React.useState(false)
  const [busca, setBusca] = React.useState('')

  // Opções que aparecem com a busca atual (mesmo critério do filtro da lista)
  const visiveis = React.useMemo(() => {
    const termo = normalizar(busca.trim())
    const vistos = new Set<string>()
    for (const o of options) {
      if (!termo || normalizar(`${o.label} ${o.group ?? ''}`).includes(termo)) vistos.add(o.value)
    }
    return [...vistos]
  }, [options, busca])
  const todosMarcados = visiveis.length > 0 && visiveis.every(v => values.includes(v))
  const algumMarcado = visiveis.some(v => values.includes(v))

  function selecionarTodos() {
    onValuesChange([...new Set([...values, ...visiveis])])
  }
  function limpar() {
    // Com busca, limpa só o que está aparecendo; sem busca, limpa tudo
    onValuesChange(busca.trim() ? values.filter(v => !visiveis.includes(v)) : [])
  }

  const grupos = React.useMemo(() => {
    const mapa = new Map<string, MultiSelectOption[]>()
    for (const option of options) {
      const grupo = option.group ?? ''
      if (!mapa.has(grupo)) mapa.set(grupo, [])
      mapa.get(grupo)!.push(option)
    }
    return [...mapa.entries()]
  }, [options])

  function toggle(value: string) {
    onValuesChange(values.includes(value) ? values.filter(v => v !== value) : [...values, value])
  }

  return (
    // modal + Portal: a lista abre por cima de tudo (não é cortada por modais) e recebe foco e rolagem
    <PopoverPrimitive.Root open={open} onOpenChange={o => { setOpen(o); if (!o) setBusca('') }} modal>
      <PopoverPrimitive.Trigger asChild disabled={disabled}>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'border-input dark:bg-input/30 dark:hover:bg-input/50',
            'flex h-9 w-full items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2',
            'text-sm whitespace-nowrap shadow-xs outline-none transition-[color,box-shadow]',
            'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            'disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        >
          <span className={cn('truncate', values.length === 0 && 'text-muted-foreground')}>
            {values.length === 0 ? placeholder : selectedText(values.length)}
          </span>
          <ChevronDown className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align="start"
        sideOffset={4}
        className={cn(
          'bg-popover text-popover-foreground z-50 rounded-md border shadow-md outline-hidden',
          'w-[var(--radix-popover-trigger-width)] min-w-64 p-0',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        )}
      >
        <Command
          filter={(item, busca, keywords) =>
            normalizar([item, ...(keywords ?? [])].join(' ')).includes(normalizar(busca)) ? 1 : 0
          }
        >
          <CommandInput placeholder={searchPlaceholder} value={busca} onValueChange={setBusca} />
          {visiveis.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b px-2 py-1.5">
              <button
                type="button"
                onClick={selecionarTodos}
                disabled={todosMarcados}
                className="flex items-center gap-2 rounded-sm px-2 py-1 text-sm hover:bg-accent disabled:opacity-60 disabled:hover:bg-transparent"
              >
                <span className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
                  todosMarcados ? 'bg-primary border-primary text-primary-foreground' : 'border-input',
                )}>
                  {todosMarcados && <Check className="size-3" />}
                </span>
                {busca.trim() ? `Selecionar os ${visiveis.length} encontrados` : `Selecionar todos (${visiveis.length})`}
              </button>
              {algumMarcado && (
                <button type="button" onClick={limpar} className="rounded-sm px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                  Limpar
                </button>
              )}
            </div>
          )}
          <CommandList className="max-h-72">
            <CommandEmpty>{emptyText}</CommandEmpty>
            {grupos.map(([grupo, itens]) => (
              <CommandGroup key={grupo || '__sem_grupo__'} heading={grupo || undefined}>
                {itens.map(option => {
                  const marcado = values.includes(option.value)
                  return (
                    <CommandItem
                      key={`${grupo}:${option.value}`}
                      // value precisa ser único na lista: o mesmo cargo pode aparecer em mais de um setor
                      value={`${option.label} · ${grupo}`}
                      keywords={grupo ? [grupo] : undefined}
                      onSelect={() => toggle(option.value)}
                    >
                      <div
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
                          marcado ? 'bg-primary border-primary text-primary-foreground' : 'border-input',
                        )}
                      >
                        {marcado && <Check className="size-3" />}
                      </div>
                      {'avatar' in option && <PessoaAvatar src={option.avatar} />}
                      <span className="truncate">{option.label}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
