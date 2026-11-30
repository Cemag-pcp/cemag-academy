'use client'

import { useState, useEffect, useCallback } from 'react'
import { api } from './api'
import type { User, Role } from './types'

export function mapUser(raw: any): User {
  return {
    id: String(raw.id),
    matricula: raw.matricula ?? '',
    nome: raw.nome ?? '',
    email: raw.email ?? '',
    cargo: raw.cargo ?? '',
    departamento: raw.departamento ?? '',
    role: raw.role as Role,
    status: raw.status ?? 'ativo',
    avatar: raw.avatar ?? null,
    dataAdmissao: raw.data_admissao ?? raw.date_joined ?? '',
    liderId: raw.lider ? String(raw.lider) : null,
    liderNome: raw.lider_nome ?? '',
    cursosAtribuidos: [],
    cursosCompletos: [],
    permissions: raw.permissions ?? {},
  }
}

export interface UsuarioFormData {
  matricula: string
  nome: string
  email: string
  cargo: string
  departamento: string
  role: Role
  password?: string
  /** id do líder ('' = sem líder) */
  lider?: string
}

export interface LiderOpcao {
  id: string
  nome: string
  matricula: string
  departamento: string
  role: Role
}

export interface ApiDepartment {
  id: string
  nome: string
  /** Gestor do setor: vira o líder sugerido ao escolher o setor no cadastro */
  gestorId: string | null
}

export interface ResumoUsuarios {
  total: number
  ativos: number
  inativos: number
}

/**
 * Apoio da tela de usuários: setores (para os selects), totais dos cards e ações.
 * A lista em si é paginada no servidor (usePaginatedList em /auth/users/).
 */
export function useUsuarios() {
  const [departments, setDepartments] = useState<ApiDepartment[]>([])
  const [resumo, setResumo] = useState<ResumoUsuarios>({ total: 0, ativos: 0, inativos: 0 })
  const [lideres, setLideres] = useState<LiderOpcao[]>([])

  const loadLideres = useCallback(async () => {
    try { setLideres(await api.get<LiderOpcao[]>('/auth/users/lideres/')) } catch { setLideres([]) }
  }, [])

  const loadResumo = useCallback(async () => {
    try {
      setResumo(await api.get<ResumoUsuarios>('/auth/users/resumo/'))
    } catch {
      // cards ficam zerados; a tabela continua funcionando
    }
  }, [])

  useEffect(() => {
    loadResumo()
    loadLideres()
    api.get<any>('/auth/departments/?page_size=500&ordering=nome')
      .then(res => {
        const deps: any[] = res?.results ?? res ?? []
        setDepartments(deps.map(d => ({ id: String(d.id), nome: d.nome, gestorId: d.gestor ? String(d.gestor) : null })))
      })
      .catch(() => setDepartments([]))
  }, [loadResumo, loadLideres])

  async function createUsuario(form: UsuarioFormData) {
    const raw = await api.post<any>('/auth/users/', {
      matricula: form.matricula,
      nome: form.nome,
      email: form.email,
      cargo: form.cargo,
      departamento: form.departamento,
      role: form.role,
      status: 'ativo',
      password: form.password ?? 'cemag2025',
      lider: form.lider || null,
    })
    loadResumo()
    if (form.role !== 'colaborador') loadLideres()
    return mapUser(raw)
  }

  async function updateUsuario(id: string, form: Partial<UsuarioFormData>) {
    const raw = await api.patch<any>(`/auth/users/${id}/`, {
      nome: form.nome,
      cargo: form.cargo,
      departamento: form.departamento,
      role: form.role,
      ...(form.lider !== undefined ? { lider: form.lider || null } : {}),
    })
    loadLideres()
    return mapUser(raw)
  }

  async function toggleStatus(id: string) {
    const raw = await api.patch<any>(`/auth/users/${id}/toggle-status/`)
    loadResumo()
    return mapUser(raw)
  }

  return { departments, resumo, lideres, createUsuario, updateUsuario, toggleStatus }
}
