'use client'

import { useState, useEffect } from 'react'
import {
  Users, UserPlus, Search, Filter, Edit2, Power,
  Mail, Building2, Shield, ChevronDown, MoreHorizontal, KeyRound, Eye, EyeOff
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { useUsuarios, mapUser, type UsuarioFormData } from '@/lib/use-usuarios'
import { usePaginatedList, useDebouncedValue } from '@/lib/use-paginated-list'
import { TablePagination } from '@/components/ui/table-pagination'
import { useCargos } from '@/lib/use-cargos'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { User, Role } from '@/lib/types'
import { cn } from '@/lib/utils'

const ROLE_LABELS: Record<Role, string> = {
  rh: 'RH',
  gestor: 'Gestor',
  colaborador: 'Colaborador',
}

const ROLE_COLORS: Record<Role, string> = {
  rh: 'bg-primary/10 text-primary border-primary/20',
  gestor: 'bg-blue-500/10 text-blue-600 border-blue-200',
  colaborador: 'bg-emerald-500/10 text-emerald-600 border-emerald-200',
}

type FilterRole = Role | 'todos'

const EMPTY_NEW: UsuarioFormData = { matricula: '', nome: '', email: '', cargo: '', departamento: '', role: 'colaborador', password: 'cemag2025' }

export function UsuariosList() {
  const { departments, resumo, createUsuario, updateUsuario, toggleStatus, definirSenha } = useUsuarios()
  // Redefinir senha pelo RH (para quem esqueceu e não tem e-mail cadastrado)
  const [senhaUser, setSenhaUser] = useState<User | null>(null)
  const [novaSenha, setNovaSenha] = useState('')
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const { cargos: cargoOpts, fetchCargos: loadCargos } = useCargos()

  useEffect(() => { loadCargos() }, [loadCargos])

  // Cargos ativos do setor escolhido; `cargoAtual` mantém o cargo já gravado no usuário
  // visível mesmo que ainda não esteja vinculado ao setor
  function cargosDoSetor(setor: string, cargoAtual?: string) {
    return cargoOpts.filter(c =>
      (c.ativo && c.setores_nomes.includes(setor)) || (!!cargoAtual && c.nome === cargoAtual)
    )
  }

  function cargoPertenceAoSetor(cargo: string, setor: string) {
    return cargoOpts.some(c => c.nome === cargo && c.setores_nomes.includes(setor))
  }

  const setorOptions = departments.map(d => ({ value: d.nome, label: d.nome }))

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<FilterRole>('todos')
  const [statusFilter, setStatusFilter] = useState<'todos' | 'ativo' | 'inativo'>('ativo')

  const [addOpen, setAddOpen] = useState(false)
  const [newUser, setNewUser] = useState<UsuarioFormData>(EMPTY_NEW)
  const [saving, setSaving] = useState(false)

  const [editUser, setEditUser] = useState<User | null>(null)
  const [editForm, setEditForm] = useState<Partial<UsuarioFormData>>({})
  const [editSaving, setEditSaving] = useState(false)

  // Lista paginada no servidor: busca e filtros também são aplicados lá
  const busca = useDebouncedValue(search.trim())
  const {
    items: filtered, count, page, setPage, pageSize, loading, reload, updateItem,
  } = usePaginatedList<User>('/auth/users/', {
    search: busca,
    role: roleFilter === 'todos' ? undefined : roleFilter,
    status: statusFilter === 'todos' ? undefined : statusFilter,
    ordering: 'nome',
  }, { map: mapUser })

  async function handleStatusToggle(user: User) {
    try {
      const updated = await toggleStatus(user.id)
      updateItem(u => u.id === updated.id, updated)
      toast.success(`Usuário ${user.nome} ${updated.status === 'ativo' ? 'reativado' : 'desativado'} com sucesso.`)
    } catch {
      toast.error('Erro ao alterar status do usuário.')
    }
  }

  async function handleSaveUser() {
    if (!newUser.matricula || !newUser.nome) { toast.error('Preencha matrícula e nome.'); return }
    setSaving(true)
    try {
      await createUsuario(newUser)
      reload()
      toast.success(`Usuário ${newUser.nome} criado com sucesso.`)
      setAddOpen(false)
      setNewUser(EMPTY_NEW)
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao criar usuário.')
    } finally {
      setSaving(false)
    }
  }

  async function handleEditSave() {
    if (!editUser) return
    setEditSaving(true)
    try {
      const updated = await updateUsuario(editUser.id, editForm)
      updateItem(u => u.id === updated.id, updated)
      toast.success('Dados do usuário atualizados com sucesso.')
      setEditUser(null)
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao atualizar usuário.')
    } finally {
      setEditSaving(false)
    }
  }

  function abrirRedefinirSenha(u: User) {
    setSenhaUser(u)
    setNovaSenha('')
    setMostrarSenha(false)
  }

  async function handleDefinirSenha() {
    if (!senhaUser) return
    if (novaSenha.length < 4) { toast.error('A senha deve ter pelo menos 4 caracteres.'); return }
    setSalvandoSenha(true)
    try {
      await definirSenha(senhaUser.id, novaSenha)
      toast.success(`Senha de ${senhaUser.nome} alterada. Informe a nova senha ao colaborador.`)
      setSenhaUser(null)
    } catch (e: any) {
      toast.error(e?.message ?? 'Erro ao alterar a senha.')
    } finally {
      setSalvandoSenha(false)
    }
  }

  function openEdit(u: User) {
    setEditUser(u)
    setEditForm({ nome: u.nome, email: u.email ?? '', cargo: u.cargo, departamento: u.departamento, role: u.role })
  }

  return (
    <div className="p-6 space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <Users className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-bold">{resumo.total}</p>
                <p className="text-xs text-muted-foreground">Total de usuários</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success/10 flex items-center justify-center">
                <Power className="w-5 h-5 text-success" />
              </div>
              <div>
                <p className="text-2xl font-bold">{resumo.ativos}</p>
                <p className="text-xs text-muted-foreground">Usuários ativos</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center">
                <Shield className="w-5 h-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-2xl font-bold">{resumo.inativos}</p>
                <p className="text-xs text-muted-foreground">Inativos</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtros e ação */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por matrícula, nome, cargo..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={roleFilter} onValueChange={v => setRoleFilter(v as FilterRole)}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Perfil" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os perfis</SelectItem>
            <SelectItem value="rh">RH</SelectItem>
            <SelectItem value="gestor">Gestor</SelectItem>
            <SelectItem value="colaborador">Colaborador</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={v => setStatusFilter(v as typeof statusFilter)}>
          <SelectTrigger className="w-36">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="ativo">Ativos</SelectItem>
            <SelectItem value="inativo">Inativos</SelectItem>
          </SelectContent>
        </Select>
        <Button onClick={() => setAddOpen(true)} className="gap-2 ml-auto">
          <UserPlus className="w-4 h-4" />
          Novo Usuário
        </Button>
      </div>

      {/* Tabela */}
      <Card className="py-0 gap-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colaborador</TableHead>
                <TableHead>Departamento</TableHead>
                <TableHead>Perfil</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Admissão</TableHead>
                <TableHead>Trilhas</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-9 w-48" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-14" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-10" /></TableCell>
                    <TableCell />
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                    Nenhum usuário encontrado
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map(u => (
                  <TableRow key={u.id} className="hover:bg-muted/30">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center justify-center w-9 h-9 rounded-full bg-primary/10 text-primary font-semibold text-sm flex-shrink-0">
                          {u.nome.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-medium">{u.nome}</p>
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Mail className="w-3 h-3" />
                            {u.matricula}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <Building2 className="w-3.5 h-3.5" />
                        {u.departamento}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{u.cargo}</p>
                      {u.liderNome && <p className="text-[11px] text-muted-foreground mt-0.5">Líder: {u.liderNome}</p>}
                    </TableCell>
                    <TableCell>
                      <Badge className={cn('text-[10px] border', ROLE_COLORS[u.role])}>
                        {ROLE_LABELS[u.role]}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={cn(
                        'text-[10px] border',
                        u.status === 'ativo'
                          ? 'bg-success/10 text-success border-success/20'
                          : 'bg-muted text-muted-foreground border-border'
                      )}>
                        {u.status === 'ativo' ? 'Ativo' : 'Inativo'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {u.dataAdmissao ? new Date(u.dataAdmissao).toLocaleDateString('pt-BR') : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">
                        <span className="font-medium text-success">{u.cursosCompletos.length}</span>
                        <span className="text-muted-foreground">/{u.cursosAtribuidos.length}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8">
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEdit(u)} className="gap-2">
                            <Edit2 className="w-3.5 h-3.5" /> Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => abrirRedefinirSenha(u)} className="gap-2">
                            <KeyRound className="w-3.5 h-3.5" /> Redefinir senha
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => handleStatusToggle(u)}
                            className={cn('gap-2', u.status === 'ativo' ? 'text-destructive' : 'text-success')}
                          >
                            <Power className="w-3.5 h-3.5" />
                            {u.status === 'ativo' ? 'Desativar' : 'Reativar'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageSize={pageSize} count={count} onPageChange={setPage} loading={loading} />
      </Card>

      {/* Modal adicionar usuário */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo Usuário</DialogTitle>
            <DialogDescription>Preencha os dados para criar a conta.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Matrícula <span className="text-destructive">*</span></Label>
                <Input className="mt-1" value={newUser.matricula} onChange={e => setNewUser(f => ({ ...f, matricula: e.target.value }))} placeholder="Ex: 00123" />
              </div>
              <div>
                <Label>E-mail <span className="text-xs text-muted-foreground">(usado no "Esqueceu a senha?")</span></Label>
                <Input className="mt-1" type="email" value={newUser.email} onChange={e => setNewUser(f => ({ ...f, email: e.target.value }))} placeholder="nome@cemag.com.br" />
              </div>
              <div className="col-span-2">
                <Label>Nome completo <span className="text-destructive">*</span></Label>
                <Input className="mt-1" value={newUser.nome} onChange={e => setNewUser(f => ({ ...f, nome: e.target.value }))} placeholder="João da Silva" />
              </div>
              <div className="col-span-2">
                <Label>Senha inicial <span className="text-xs text-muted-foreground">(mín. 4 caracteres — pode ser a matrícula)</span></Label>
                <Input className="mt-1" type="password" value={newUser.password ?? ''} onChange={e => setNewUser(f => ({ ...f, password: e.target.value }))} placeholder="cemag2025" />
              </div>
              <div className="col-span-2">
                <Label>Setor</Label>
                <SearchableSelect
                  className="mt-1"
                  value={newUser.departamento}
                  onValueChange={v => setNewUser(f => ({ ...f, departamento: v, cargo: cargoPertenceAoSetor(f.cargo, v) ? f.cargo : '' }))}
                  options={setorOptions}
                  placeholder="Selecione"
                  searchPlaceholder="Buscar setor..."
                  emptyText="Nenhum setor encontrado."
                />
              </div>
              <div className="col-span-2">
                <Label>Cargo</Label>
                <SearchableSelect
                  className="mt-1"
                  value={newUser.cargo}
                  onValueChange={v => setNewUser(f => ({ ...f, cargo: v }))}
                  disabled={!newUser.departamento}
                  options={cargosDoSetor(newUser.departamento).map(c => ({ value: c.nome, label: c.nome }))}
                  placeholder={newUser.departamento ? 'Selecione um cargo' : 'Selecione o setor primeiro'}
                  searchPlaceholder="Buscar cargo..."
                  emptyText="Nenhum cargo encontrado."
                />
              </div>
              <div className="col-span-2">
                <Label>Líder</Label>
                <LiderDoSetor setor={newUser.departamento} departments={departments} />
              </div>
              <div>
                <Label>Perfil de acesso</Label>
                <Select value={newUser.role} onValueChange={v => setNewUser(f => ({ ...f, role: v as Role }))}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="colaborador">Colaborador</SelectItem>
                    <SelectItem value="gestor">Gestor</SelectItem>
                    <SelectItem value="rh">RH</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={handleSaveUser} disabled={saving}>{saving ? 'Criando...' : 'Criar Usuário'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal editar usuário */}
      <Dialog open={!!editUser} onOpenChange={open => !open && setEditUser(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Editar Usuário</DialogTitle>
            <DialogDescription>{editUser?.nome}{editUser?.matricula ? ` — matrícula ${editUser.matricula}` : ''}</DialogDescription>
          </DialogHeader>
          {editUser && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <Label>Nome completo</Label>
                  <Input className="mt-1" value={editForm.nome ?? ''} onChange={e => setEditForm(f => ({ ...f, nome: e.target.value }))} />
                </div>
                <div className="col-span-2">
                  <Label>E-mail <span className="text-xs text-muted-foreground">(usado no "Esqueceu a senha?")</span></Label>
                  <Input className="mt-1" type="email" value={editForm.email ?? ''} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} placeholder="nome@cemag.com.br" />
                </div>
                <div className="col-span-2">
                  <Label>Setor</Label>
                  <SearchableSelect
                    className="mt-1"
                    value={editForm.departamento ?? ''}
                    onValueChange={v => setEditForm(f => ({ ...f, departamento: v, cargo: cargoPertenceAoSetor(f.cargo ?? '', v) ? f.cargo : '' }))}
                    options={setorOptions}
                    placeholder="Selecione"
                    searchPlaceholder="Buscar setor..."
                    emptyText="Nenhum setor encontrado."
                  />
                </div>
                <div className="col-span-2">
                  <Label>Cargo</Label>
                  <SearchableSelect
                    className="mt-1"
                    value={editForm.cargo ?? ''}
                    onValueChange={v => setEditForm(f => ({ ...f, cargo: v }))}
                    disabled={!editForm.departamento}
                    options={cargosDoSetor(editForm.departamento ?? '', editUser?.cargo).map(c => ({ value: c.nome, label: c.nome }))}
                    placeholder={editForm.departamento ? 'Selecione um cargo' : 'Selecione o setor primeiro'}
                    searchPlaceholder="Buscar cargo..."
                    emptyText="Nenhum cargo encontrado."
                  />
                </div>
                <div className="col-span-2">
                  <Label>Líder</Label>
                  <LiderDoSetor setor={editForm.departamento ?? ''} proprioId={editUser.id} departments={departments} />
                </div>
                <div>
                  <Label>Perfil de acesso</Label>
                  <Select value={editForm.role ?? 'colaborador'} onValueChange={v => setEditForm(f => ({ ...f, role: v as Role }))}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="colaborador">Colaborador</SelectItem>
                      <SelectItem value="gestor">Gestor</SelectItem>
                      <SelectItem value="rh">RH</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUser(null)} disabled={editSaving}>Cancelar</Button>
            <Button onClick={handleEditSave} disabled={editSaving}>{editSaving ? 'Salvando...' : 'Salvar Alterações'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Redefinir senha (RH) */}
      <Dialog open={!!senhaUser} onOpenChange={open => !open && setSenhaUser(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Redefinir senha</DialogTitle>
            <DialogDescription>
              {senhaUser?.nome}{senhaUser?.matricula ? ` — matrícula ${senhaUser.matricula}` : ''}.
              A senha atual deixa de funcionar; informe a nova ao colaborador.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="nova-senha-rh">Nova senha</Label>
            <div className="relative">
              <Input
                id="nova-senha-rh"
                type={mostrarSenha ? 'text' : 'password'}
                value={novaSenha}
                onChange={e => setNovaSenha(e.target.value)}
                placeholder="Mínimo de 4 caracteres"
                autoComplete="new-password"
                className="pr-10"
                onKeyDown={e => { if (e.key === 'Enter') handleDefinirSenha() }}
              />
              <button
                type="button"
                onClick={() => setMostrarSenha(m => !m)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={mostrarSenha ? 'Esconder senha' : 'Mostrar senha'}
              >
                {mostrarSenha ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {senhaUser?.matricula && (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => { setNovaSenha(senhaUser.matricula); setMostrarSenha(true) }}
              >
                Usar a matrícula como senha
              </button>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSenhaUser(null)} disabled={salvandoSenha}>Cancelar</Button>
            <Button onClick={handleDefinirSenha} disabled={salvandoSenha || novaSenha.length < 4}>
              {salvandoSenha ? 'Salvando...' : 'Salvar nova senha'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Líder = gestor do setor escolhido. Só leitura: para mudar, troque o gestor em Cadastros › Setores. */
function LiderDoSetor({ setor, proprioId, departments }: {
  setor: string
  proprioId?: string
  departments: { nome: string; gestorId: string | null; gestorNome: string }[]
}) {
  const depto = departments.find(d => d.nome === setor)
  let texto: string
  let aviso = ''
  if (!setor) texto = 'Escolha o setor primeiro'
  else if (!depto?.gestorId) { texto = 'Sem líder'; aviso = `O setor ${setor} está sem gestor. Defina em Cadastros › Setores.` }
  else if (depto.gestorId === proprioId) { texto = 'Sem líder'; aviso = 'Esta pessoa é o gestor do setor.' }
  else texto = depto.gestorNome
  return (
    <>
      <div className="mt-1 flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm text-muted-foreground">
        <span className={cn('truncate', depto?.gestorId && depto.gestorId !== proprioId && 'text-foreground')}>{texto}</span>
      </div>
      <p className={cn('text-[11px] mt-1', aviso ? 'text-warning-foreground' : 'text-muted-foreground')}>
        {aviso || 'Definido pelo gestor do setor. Para mudar, troque o gestor em Cadastros › Setores.'}
      </p>
    </>
  )
}
