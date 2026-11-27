"""
Quem tem acesso a qual trilha — regra única, usada na listagem de trilhas do
colaborador e na tela "Meu Time" do gestor.

Uma trilha publicada está disponível para a pessoa quando:
  • ela foi atribuída diretamente (colaboradores_alvo), OU
  • o público-alvo bate: setor E cargo (o que estiver preenchido na trilha), OU
  • o perfil dela está em roles_alvo.
"""
from apps.accounts.models import Cargo, Department


class Visibilidade:
    """Carrega uma vez os ids de setores/cargos e os atribuídos de cada trilha."""

    def __init__(self, cursos):
        self.cursos = list(cursos)
        self.deptos = {nome: str(i) for i, nome in Department.objects.values_list('id', 'nome')}
        self.cargos = {nome: str(i) for i, nome in Cargo.objects.values_list('id', 'nome')}
        self.atribuidos = {c.id: {u.pk for u in c.colaboradores_alvo.all()} for c in self.cursos}

    def tem_acesso(self, curso, user) -> bool:
        if user.pk in self.atribuidos.get(curso.id, ()):
            return True
        if user.role and user.role in (curso.roles_alvo or []):
            return True
        setores = curso.departamentos_alvo or []
        cargos = curso.cargos_alvo or []
        if not setores and not cargos:
            return False
        return ((not setores or self.deptos.get(user.departamento) in setores) and
                (not cargos or self.cargos.get(user.cargo) in cargos))

    def cursos_de(self, user):
        return [c for c in self.cursos if self.tem_acesso(c, user)]
