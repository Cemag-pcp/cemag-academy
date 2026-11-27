"""
"Meu Time": o gestor acompanha os colaboradores que têm ele como líder (User.lider).

  GET /auth/meu-time/                → liderados ativos (paginado; ?search=)
                                       com o resumo das trilhas de cada um
  GET /auth/meu-time/resumo/         → totais do time
  GET /auth/meu-time/<id>/trilhas/   → trilhas de um liderado (inclui as não iniciadas)

RH também usa (vê os próprios liderados) e pode consultar o time de qualquer
líder com ?lider=<id>.
"""
from django.db.models import Q
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.filters import SearchFilter
from rest_framework.response import Response

from .models import User
from .permissions import IsRHOrGestor


def _cursos_publicados():
    from apps.courses.models import Course
    return Course.objects.filter(publicado=True).prefetch_related('colaboradores_alvo').order_by('titulo')


class MeuTimeViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsRHOrGestor]
    filter_backends    = [SearchFilter]
    search_fields      = ['nome', 'matricula', 'cargo', 'departamento']

    def _lider(self):
        lider_id = self.request.query_params.get('lider')
        if lider_id and self.request.user.role == 'rh':
            return User.objects.filter(pk=lider_id).first() or self.request.user
        return self.request.user

    def get_queryset(self):
        # Desativado sai do time (o histórico continua no cadastro e nos relatórios do RH)
        return User.objects.filter(lider=self._lider(), status=User.Status.ATIVO).order_by('nome')

    def _membro(self, pk):
        membro = self.get_queryset().filter(pk=pk).first()
        if membro is None:
            raise NotFound('Essa pessoa não faz parte do seu time.')
        return membro

    @staticmethod
    def _stats(membros):
        """Resumo das trilhas de cada membro (poucas consultas para a página inteira)."""
        from apps.certificates.models import Certificate
        from apps.courses.visibilidade import Visibilidade
        from apps.eficacia.models import AvaliacaoEficacia
        from apps.progress.models import CourseProgress

        ids = [m.pk for m in membros]
        vis = Visibilidade(_cursos_publicados())
        progresso = {}
        for p in CourseProgress.objects.filter(colaborador_id__in=ids).values(
                'colaborador_id', 'curso_id', 'status', 'atualizado_em'):
            progresso.setdefault(p['colaborador_id'], {})[p['curso_id']] = p
        certificados = {}
        for uid in Certificate.objects.filter(colaborador_id__in=ids).values_list('colaborador_id', flat=True):
            certificados[uid] = certificados.get(uid, 0) + 1
        eficacia = {}
        for uid in AvaliacaoEficacia.objects.filter(colaborador_id__in=ids).filter(
                Q(eficaz_chefia__isnull=True) | Q(eficaz_rh__isnull=True)).values_list('colaborador_id', flat=True):
            eficacia[uid] = eficacia.get(uid, 0) + 1

        saida = {}
        for m in membros:
            disponiveis = {c.id for c in vis.cursos_de(m)}
            prog = progresso.get(m.pk, {})
            ids_cursos = disponiveis | set(prog)  # inclui trilhas feitas antes de mudar de setor
            status = [prog[c]['status'] if c in prog else 'nao_iniciado' for c in ids_cursos]
            datas = [p['atualizado_em'] for p in prog.values() if p['atualizado_em']]
            total = len(ids_cursos)
            concluidas = status.count('concluido')
            saida[m.pk] = {
                'trilhas': total,
                'concluidas': concluidas,
                'em_andamento': status.count('em_andamento'),
                'reprovadas': status.count('reprovado'),
                'nao_iniciadas': status.count('nao_iniciado'),
                'percentual': round(concluidas / total * 100) if total else None,
                'certificados': certificados.get(m.pk, 0),
                'eficacia_pendente': eficacia.get(m.pk, 0),
                'ultima_atividade': max(datas) if datas else None,
            }
        return saida

    @staticmethod
    def _dados(m, stats):
        return {
            'id': str(m.pk), 'matricula': m.matricula, 'nome': m.nome, 'cargo': m.cargo,
            'departamento': m.departamento, 'role': m.role, 'status': m.status,
            'avatar': m.avatar.url if m.avatar else None, **stats,
        }

    def list(self, request, *args, **kwargs):
        qs = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(qs)
        membros = page if page is not None else list(qs)
        stats = self._stats(membros)
        dados = [self._dados(m, stats[m.pk]) for m in membros]
        return self.get_paginated_response(dados) if page is not None else Response(dados)

    @action(detail=False, methods=['get'])
    def resumo(self, request):
        membros = list(self.get_queryset())
        stats = self._stats(membros).values()
        return Response({
            'lider': self._lider().nome,
            'membros': len(membros),
            'com_pendencias': sum(1 for s in stats if s['nao_iniciadas'] or s['em_andamento'] or s['reprovadas']),
            'trilhas_concluidas': sum(s['concluidas'] for s in stats),
            'trilhas_pendentes': sum(s['nao_iniciadas'] + s['em_andamento'] + s['reprovadas'] for s in stats),
            'eficacia_pendente': sum(s['eficacia_pendente'] for s in stats),
        })

    @action(detail=True, methods=['get'])
    def trilhas(self, request, pk=None):
        """Trilhas do liderado: disponíveis para ele + as que já tem progresso."""
        from apps.courses.visibilidade import Visibilidade
        from apps.progress.models import CourseProgress

        membro = self._membro(pk)
        vis = Visibilidade(_cursos_publicados())
        progresso = {p.curso_id: p for p in CourseProgress.objects.filter(colaborador=membro).select_related('curso')}
        cursos = {c.id: c for c in vis.cursos_de(membro)}
        for cid, p in progresso.items():
            cursos.setdefault(cid, p.curso)
        ordem = {'reprovado': 0, 'em_andamento': 1, 'nao_iniciado': 2, 'concluido': 3}
        linhas = []
        for c in cursos.values():
            p = progresso.get(c.id)
            linhas.append({
                'curso_id': str(c.id), 'curso_titulo': c.titulo, 'categoria': c.categoria,
                'carga_horaria': c.carga_horaria, 'tem_prova': bool(c.avaliacao_id),
                'progresso_id': p.pk if p else None,
                'status': p.status if p else 'nao_iniciado',
                'percentual': round(p.percentual) if p else 0,
                'nota': p.nota_avaliacao if p else None,
                'status_avaliacao': p.status_avaliacao if p else None,
                'tentativas': p.tentativas_realizadas if p else 0,
                'data_conclusao': p.data_conclusao if p else None,
                'certificado': bool(p and p.certificado_gerado),
            })
        linhas.sort(key=lambda x: (ordem.get(x['status'], 9), x['curso_titulo']))
        return Response({'membro': self._dados(membro, self._stats([membro])[membro.pk]), 'trilhas': linhas})
