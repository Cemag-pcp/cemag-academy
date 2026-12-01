'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Eye, EyeOff, GraduationCap, KeyRound, Loader2, MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'

const SENHA_MINIMA = 4

function parametro(nome: string) {
  if (typeof window === 'undefined') return ''
  return new URLSearchParams(window.location.search).get(nome) ?? ''
}

function Moldura({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-8">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary">
            <GraduationCap className="w-6 h-6 text-primary-foreground" />
          </div>
          <p className="text-lg font-bold">CEMAG Treinamentos</p>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-foreground">{titulo}</h1>
          <p className="text-sm text-muted-foreground mt-1">{subtitulo}</p>
        </div>
        {children}
        <Link href="/login/" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          <ArrowLeft className="w-4 h-4" /> Voltar para o login
        </Link>
      </div>
    </div>
  )
}

function Aviso({ tipo, children }: { tipo: 'erro' | 'ok'; children: React.ReactNode }) {
  return (
    <div className={tipo === 'erro'
      ? 'rounded-lg bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive'
      : 'rounded-lg bg-primary/10 border border-primary/20 px-4 py-3 text-sm'}>
      {children}
    </div>
  )
}

/** Pede o link por e-mail informando a matrícula (ou o e-mail). */
export function EsqueciSenhaForm() {
  const [identificador, setIdentificador] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState('')
  const [erro, setErro] = useState('')

  // Vem preenchida quando a pessoa já digitou a matrícula na tela de login
  useEffect(() => { setIdentificador(parametro('matricula')) }, [])

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    setEnviando(true)
    try {
      const res = await api.post<{ detail: string }>('/auth/esqueci-senha/',
        { identificador: identificador.trim() }, { skipAuth: true })
      setEnviado(res.detail)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível enviar agora. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Moldura
      titulo="Esqueceu a senha?"
      subtitulo="Informe sua matrícula. Enviaremos um link para o e-mail cadastrado para você criar uma nova senha."
    >
      {enviado ? (
        <Aviso tipo="ok">
          <div className="flex gap-3">
            <MailCheck className="w-5 h-5 shrink-0 text-primary" />
            <p>{enviado}</p>
          </div>
        </Aviso>
      ) : (
        <form onSubmit={enviar} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="identificador">Matrícula ou e-mail</Label>
            <Input
              id="identificador"
              value={identificador}
              onChange={e => setIdentificador(e.target.value)}
              placeholder="Ex: 00123"
              required
              autoComplete="username"
              className="h-11"
            />
          </div>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <Button type="submit" className="w-full h-11 gap-2" disabled={enviando || !identificador.trim()}>
            {enviando ? <><Loader2 className="w-4 h-4 animate-spin" /> Enviando...</> : 'Enviar link'}
          </Button>
          <p className="text-xs text-muted-foreground">
            Não tem e-mail cadastrado? Procure o RH para trocar a senha.
          </p>
        </form>
      )}
    </Moldura>
  )
}

/** Página aberta pelo link do e-mail: confere o link e grava a nova senha. */
export function RedefinirSenhaForm() {
  const [uid, setUid] = useState('')
  const [token, setToken] = useState('')
  const [estado, setEstado] = useState<'conferindo' | 'valido' | 'invalido' | 'concluido'>('conferindo')
  const [nome, setNome] = useState('')
  const [matricula, setMatricula] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    const u = parametro('uid'), t = parametro('token')
    setUid(u); setToken(t)
    if (!u || !t) { setEstado('invalido'); setErro('Link incompleto. Abra o link exatamente como veio no e-mail.'); return }
    api.get<{ nome: string; matricula: string }>(
      `/auth/redefinir-senha/?uid=${encodeURIComponent(u)}&token=${encodeURIComponent(t)}`, { skipAuth: true })
      .then(r => { setNome(r.nome); setMatricula(r.matricula); setEstado('valido') })
      .catch(err => { setErro(err instanceof Error ? err.message : 'Link inválido.'); setEstado('invalido') })
  }, [])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    if (senha.length < SENHA_MINIMA) { setErro(`A senha deve ter pelo menos ${SENHA_MINIMA} caracteres.`); return }
    if (senha !== confirmacao) { setErro('As duas senhas não são iguais.'); return }
    setSalvando(true)
    try {
      await api.post('/auth/redefinir-senha/', { uid, token, nova_senha: senha }, { skipAuth: true })
      setEstado('concluido')
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.')
    } finally {
      setSalvando(false)
    }
  }

  const primeiroNome = nome ? nome.split(' ')[0].charAt(0) + nome.split(' ')[0].slice(1).toLowerCase() : ''

  return (
    <Moldura
      titulo="Criar nova senha"
      subtitulo={estado === 'valido' && primeiroNome
        ? `Olá, ${primeiroNome}! Escolha a nova senha da matrícula ${matricula}.`
        : 'Escolha a nova senha para entrar na plataforma.'}
    >
      {estado === 'conferindo' && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" /> Conferindo o link...
        </p>
      )}

      {estado === 'invalido' && (
        <div className="space-y-4">
          <Aviso tipo="erro">{erro}</Aviso>
          <Button asChild variant="outline" className="w-full h-11">
            <Link href="/esqueci-senha/">Pedir um novo link</Link>
          </Button>
        </div>
      )}

      {estado === 'concluido' && (
        <div className="space-y-4">
          <Aviso tipo="ok">
            <div className="flex gap-3">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-primary" />
              <p>Senha alterada! Entre com a matrícula <strong>{matricula}</strong> e a nova senha.</p>
            </div>
          </Aviso>
          <Button asChild className="w-full h-11">
            <Link href="/login/">Ir para o login</Link>
          </Button>
        </div>
      )}

      {estado === 'valido' && (
        <form onSubmit={salvar} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="nova-senha">Nova senha</Label>
            <div className="relative">
              <Input
                id="nova-senha"
                type={mostrar ? 'text' : 'password'}
                value={senha}
                onChange={e => setSenha(e.target.value)}
                placeholder={`Mínimo de ${SENHA_MINIMA} caracteres`}
                required
                autoComplete="new-password"
                className="h-11 pr-10"
              />
              <button
                type="button"
                onClick={() => setMostrar(!mostrar)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={mostrar ? 'Esconder senha' : 'Mostrar senha'}
              >
                {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmacao">Repita a nova senha</Label>
            <Input
              id="confirmacao"
              type={mostrar ? 'text' : 'password'}
              value={confirmacao}
              onChange={e => setConfirmacao(e.target.value)}
              required
              autoComplete="new-password"
              className="h-11"
            />
          </div>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <Button type="submit" className="w-full h-11 gap-2" disabled={salvando}>
            {salvando
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Salvando...</>
              : <><KeyRound className="w-4 h-4" /> Salvar nova senha</>}
          </Button>
        </form>
      )}
    </Moldura>
  )
}
