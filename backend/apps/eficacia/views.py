from django.db.models import Q
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Department
from apps.accounts.permissions import IsRHOrGestor
from .models import AvaliacaoEficacia, criar_avaliacao_eficacia
from .serializers import AvaliacaoEficaciaSerializer, AvaliarSerializer


class AvaliacaoEficaciaViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """
    RH vê todas; gestor (chefia) vê as dos seus liderados diretos e dos colaboradores
    dos setores que gerencia (e do próprio setor). O parecer é gravado no campo do papel de quem avalia.

    Filtros: ?status=pendente|concluida  ?pendente_de=chefia|rh  ?curso=<id>  ?setor=<nome>
    """
    serializer_class   = AvaliacaoEficaciaSerializer
    permission_classes = [IsRHOrGestor]
    filter_backends    = [SearchFilter, OrderingFilter]
    search_fields      = ['colaborador__nome', 'colaborador__matricula', 'curso__titulo']
    ordering_fields    = ['criada_em', 'colaborador__nome', 'curso__titulo']
    ordering           = ['-criada_em']

    def _base(self):
        user = self.request.user
        qs = AvaliacaoEficacia.objects.select_related('colaborador', 'curso', 'chefia_por', 'rh_por')
        if user.role == 'rh':
            return qs
        # Chefia = líder direto (User.lider) ou gestor do setor do colaborador
        setores = set(Department.objects.filter(gestor=user).values_list('nome', flat=True))
        if user.departamento:
            setores.add(user.departamento)
        return qs.filter(
            Q(colaborador__lider=user) | Q(colaborador__departamento__in=setores),
            colaborador__status='ativo',  # desativado não aparece para o gestor
        ).exclude(colaborador=user)

    def get_queryset(self):
        qs = self._base()
        p = self.request.query_params
        if p.get('status') == 'concluida':
            qs = qs.filter(eficaz_chefia__isnull=False, eficaz_rh__isnull=False)
        elif p.get('status') == 'pendente':
            qs = qs.filter(Q(eficaz_chefia__isnull=True) | Q(eficaz_rh__isnull=True))
        if p.get('pendente_de') == 'chefia':
            qs = qs.filter(eficaz_chefia__isnull=True)
        elif p.get('pendente_de') == 'rh':
            qs = qs.filter(eficaz_rh__isnull=True)
        if p.get('curso'):
            qs = qs.filter(curso_id=p['curso'])
        if p.get('setor'):
            qs = qs.filter(colaborador__departamento=p['setor'])
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['datas_conclusao'] = getattr(self, '_datas_conclusao', {})
        return ctx

    def list(self, request, *args, **kwargs):
        qs = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(qs)
        itens = page if page is not None else list(qs)
        # Data de conclusão da trilha (uma consulta para a página inteira)
        from apps.progress.models import CourseProgress
        pares = CourseProgress.objects.filter(
            colaborador_id__in={a.colaborador_id for a in itens}, curso_id__in={a.curso_id for a in itens},
        ).values_list('colaborador_id', 'curso_id', 'data_conclusao')
        self._datas_conclusao = {(c, k): d for c, k, d in pares}
        ser = self.get_serializer(itens, many=True)
        return self.get_paginated_response(ser.data) if page is not None else Response(ser.data)

    @action(detail=False, methods=['get'])
    def resumo(self, request):
        qs = self._base()
        papel = 'rh' if request.user.role == 'rh' else 'chefia'
        return Response({
            'total': qs.count(),
            'concluidas': qs.filter(eficaz_chefia__isnull=False, eficaz_rh__isnull=False).count(),
            'pendentes_meu_parecer': qs.filter(**{f'eficaz_{papel}__isnull': True}).count(),
            'nao_eficazes': qs.filter(Q(eficaz_chefia=False) | Q(eficaz_rh=False)).count(),
            'papel': papel,
        })

    @action(detail=False, methods=['get', 'post'], url_path='minha', permission_classes=[IsAuthenticated])
    def minha(self, request):
        """
        Autoavaliação de eficácia de quem está logado numa trilha (?curso=<id> / {"curso": id}).
        Liberada logo depois que a pessoa faz a prova (qualquer resultado) ou, sem prova, ao concluir todo o conteúdo.
        É respondida uma vez só.
        """
        from apps.courses.models import Course
        from apps.progress.models import CourseProgress
        from apps.progress.views import _recalc_percentual, conteudo_concluido
        curso_id = request.query_params.get('curso') or request.data.get('curso')
        curso = Course.objects.filter(pk=curso_id).select_related('avaliacao').first() if curso_id else None
        if not curso:
            return Response({'detail': 'Trilha não encontrada.'}, status=status.HTTP_404_NOT_FOUND)

        progresso = CourseProgress.objects.filter(colaborador=request.user, curso=curso).first()
        tem_prova = hasattr(curso, 'avaliacao') and curso.avaliacao is not None
        if not progresso:
            liberada = False
        elif tem_prova:
            # Libera assim que a prova é feita (aprovada, reprovada ou aguardando correção)
            liberada = bool(progresso.status_avaliacao)
        else:
            liberada = conteudo_concluido(progresso)
        avaliacao = AvaliacaoEficacia.objects.filter(colaborador=request.user, curso=curso).first()

        if request.method == 'POST':
            if not liberada:
                return Response({'detail': 'A avaliação de eficácia libera depois que você faz a avaliação final.'},
                                status=status.HTTP_400_BAD_REQUEST)
            if avaliacao and avaliacao.eficaz_colaborador is not None:
                return Response({'detail': 'Você já respondeu a avaliação de eficácia desta trilha.'},
                                status=status.HTTP_400_BAD_REQUEST)
            dados = AvaliarSerializer(data=request.data)
            dados.is_valid(raise_exception=True)
            avaliacao = avaliacao or criar_avaliacao_eficacia(request.user, curso)
            avaliacao.eficaz_colaborador = dados.validated_data['eficaz']
            avaliacao.justificativa_colaborador = dados.validated_data.get('justificativa', '').strip()
            avaliacao.colaborador_em = timezone.now()
            avaliacao.save(update_fields=['eficaz_colaborador', 'justificativa_colaborador', 'colaborador_em'])
            # A eficácia é a última etapa: entra no percentual da trilha
            _recalc_percentual(progresso)
            progresso.save(update_fields=['percentual', 'atualizado_em'])

        respondida = bool(avaliacao and avaliacao.eficaz_colaborador is not None)
        return Response({
            'liberada': liberada,
            'respondida': respondida,
            'eficaz': avaliacao.eficaz_colaborador if respondida else None,
            'justificativa': avaliacao.justificativa_colaborador if respondida else '',
            'respondida_em': avaliacao.colaborador_em if respondida else None,
        })

    @action(detail=True, methods=['post'])
    def avaliar(self, request, pk=None):
        """Registra o parecer de quem está logado (RH → parecer do RH; gestor → parecer da chefia)."""
        avaliacao = self.get_object()
        dados = AvaliarSerializer(data=request.data)
        dados.is_valid(raise_exception=True)
        papel = 'rh' if request.user.role == 'rh' else 'chefia'
        setattr(avaliacao, f'eficaz_{papel}', dados.validated_data['eficaz'])
        setattr(avaliacao, f'justificativa_{papel}', dados.validated_data.get('justificativa', '').strip())
        setattr(avaliacao, f'{papel}_por', request.user)
        setattr(avaliacao, f'{papel}_em', timezone.now())
        avaliacao.save()
        return Response(self.get_serializer(avaliacao).data)
