from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.utils import timezone
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import OrderingFilter

from .models import CourseProgress, TentativaAvaliacao, RespostaTentativa
from .serializers import (
    CourseProgressSerializer,
    MarkLessonCompleteSerializer,
    SubmitAssessmentSerializer,
)
from apps.accounts.permissions import IsRHOrGestor
from apps.courses.models import Course, Lesson, Question, DriveFile, NOTA_MAXIMA


def _conteudo(progress):
    """(itens de conteúdo concluídos, total de itens): aulas + arquivos do Drive."""
    total = (Lesson.objects.filter(modulo__curso=progress.curso).count()
             + DriveFile.objects.filter(course=progress.curso).count())
    feitos = len(progress.aulas_completas) + len(progress.arquivos_drive_completos)
    return min(feitos, total), total


def conteudo_concluido(progress) -> bool:
    """Todas as aulas e arquivos concluídos (libera a avaliação final)."""
    feitos, total = _conteudo(progress)
    return total > 0 and feitos >= total


def _recalc_percentual(progress):
    """
    Percentual da trilha = etapas concluídas / total de etapas, contando:
    cada aula e arquivo do Drive, a avaliação final (quando aprovada, se a trilha
    tiver prova) e a avaliação de eficácia do colaborador (quando respondida).
    """
    from apps.eficacia.models import AvaliacaoEficacia
    feitos, total = _conteudo(progress)
    if hasattr(progress.curso, 'avaliacao'):
        total += 1
        if progress.status_avaliacao == CourseProgress.EvaluationStatus.APROVADO:
            feitos += 1
    total += 1  # avaliação de eficácia
    if AvaliacaoEficacia.objects.filter(
        colaborador_id=progress.colaborador_id, curso_id=progress.curso_id, eficaz_colaborador__isnull=False,
    ).exists():
        feitos += 1
    progress.percentual = round(min(feitos / total * 100, 100.0), 2)


def _sequencia(curso):
    """Etapas da trilha na ordem obrigatória: aulas (módulo a módulo), depois arquivos do Drive."""
    etapas = [('aula', str(a.id), a.titulo) for a in
              Lesson.objects.filter(modulo__curso=curso).order_by('modulo__ordem', 'modulo__id', 'ordem', 'id')]
    etapas += [('drive', f.drive_id, f.name) for f in DriveFile.objects.filter(course=curso).order_by('order', 'name')]
    return etapas


def _etapa_anterior_pendente(progress, tipo, item_id):
    """Título da primeira etapa anterior ainda não concluída (None = pode concluir esta)."""
    feitas = {('aula', a) for a in progress.aulas_completas} | {('drive', d) for d in progress.arquivos_drive_completos}
    for t, i, titulo in _sequencia(progress.curso):
        if (t, i) == (tipo, item_id):
            return None
        if (t, i) not in feitas:
            return titulo
    return None


def _bloquear_pulo(request, progress, tipo, item_id):
    """Colaborador precisa seguir a ordem da trilha (RH/gestor podem revisar livremente)."""
    if request.user.role in ('rh', 'gestor'):
        return None
    pendente = _etapa_anterior_pendente(progress, tipo, item_id)
    if pendente:
        return Response({'detail': f'Conclua antes a etapa anterior: "{pendente}".'}, status=400)
    return None


def _generate_certificate(progress):
    """Função auxiliar para gerar certificado após aprovação"""
    from apps.certificates.models import Certificate
    from apps.certificates.pdf_generator import generate_certificate_pdf
    from django.core.files.base import ContentFile
    
    try:
        curso = progress.curso
        
        # Criar ou buscar certificado existente
        cert, created = Certificate.objects.get_or_create(
            colaborador=progress.colaborador,
            curso=curso,
            defaults={
                'titulo': curso.titulo,
                'carga_horaria': curso.carga_horaria,
                'data_conclusao': progress.data_conclusao,
                'gestor_nome': getattr(curso.criado_por, 'nome', '') or 'Recursos Humanos',
                'gestor_cargo': getattr(curso.criado_por, 'cargo', '') or 'Recursos Humanos',
            }
        )
        
        # Gerar PDF
        pdf_buffer = generate_certificate_pdf(cert)
        filename = f'certificado_{cert.id}.pdf'
        cert.arquivo.save(filename, ContentFile(pdf_buffer.read()), save=True)
        
        progress.certificado_gerado = True
        progress.save()

        # Trilha concluída: abre a avaliação de eficácia (chefia + RH)
        from apps.eficacia.models import criar_avaliacao_eficacia
        criar_avaliacao_eficacia(progress.colaborador, curso)

        return True
    except Exception as e:
        print(f"Erro ao gerar certificado: {e}")
        return False


def _create_review_notification(progress):
    """Cria notificação para o criador do curso quando há questões abertas para revisar"""
    from apps.notifications.models import Notification
    
    try:
        curso = progress.curso
        
        # Verificar se o curso tem um criador
        if not curso.criado_por:
            return False
        
        # Criar notificação para o criador do curso
        Notification.objects.create(
            tipo='avaliacao_revisao',
            titulo=f'Avaliação aguardando revisão - {curso.titulo}',
            mensagem=f'{progress.colaborador.nome} completou a avaliação da trilha "{curso.titulo}" e está aguardando sua revisão das questões abertas.',
            destinatario=curso.criado_por,
            link=f'/avaliacoes/revisar/{progress.id}'
        )
        
        return True
    except Exception as e:
        print(f"Erro ao criar notificação: {e}")
        return False


def _notify_student_review_result(progress, aprovado):
    """Notifica o aluno sobre o resultado da revisão das questões abertas"""
    from apps.notifications.models import Notification
    
    try:
        curso = progress.curso
        
        if aprovado:
            titulo = f'Avaliação Aprovada - {curso.titulo}'
            mensagem = f'Parabéns! Sua avaliação da trilha "{curso.titulo}" foi aprovada. Nota final: {progress.nota_avaliacao}. Seu certificado está disponível.'
            tipo = 'certificado_emitido'
            link = '/certificados'
        else:
            titulo = f'Avaliação Reprovada - {curso.titulo}'
            mensagem = f'Sua avaliação da trilha "{curso.titulo}" foi reprovada. Nota final: {progress.nota_avaliacao}. Você pode tentar novamente.'
            tipo = 'avaliacao_resultado'
            link = f'/cursos/{curso.id}'
        
        Notification.objects.create(
            tipo=tipo,
            titulo=titulo,
            mensagem=mensagem,
            destinatario=progress.colaborador,
            link=link
        )
        
        return True
    except Exception as e:
        print(f"Erro ao notificar aluno: {e}")
        return False


def _registrar_tentativa(progress, questions, respostas, nota, aprovado):
    """Grava o envio da prova com todas as respostas (histórico e "ver minhas respostas")."""
    tentativa = TentativaAvaliacao.objects.create(
        progresso=progress, numero=progress.tentativas_realizadas,
        realizada_em=timezone.now(), nota=nota, aprovado=aprovado,
    )
    linhas = []
    for i, q in enumerate(questions):
        resposta = respostas.get(str(q.id))
        r = RespostaTentativa(tentativa=tentativa, questao=q, questao_texto=q.texto, tipo=q.tipo,
                              peso=q.peso, ordem=i)
        if q.tipo == Question.Type.MULTIPLA_ESCOLHA:
            opcoes = {str(o.id): o for o in q.opcoes.all()}
            marcada = opcoes.get(str(resposta)) if resposta else None
            r.opcao = marcada
            r.opcao_texto = marcada.texto if marcada else ''
            r.correta = bool(marcada and marcada.correta)
            r.pontos = q.peso if r.correta else 0
        else:
            r.resposta_texto = resposta or ''
            # aberta: pontos e acerto definidos na correção do gestor
        linhas.append(r)
    RespostaTentativa.objects.bulk_create(linhas)
    return tentativa


def _atualizar_ultima_tentativa(progress, pontos_abertas=None):
    """Reflete a correção/decisão do gestor na tentativa mais recente."""
    tentativa = progress.tentativas.order_by('-numero').first()
    if not tentativa:
        return
    if pontos_abertas:
        for r in tentativa.respostas.filter(tipo=Question.Type.ABERTA):
            if str(r.questao_id) in pontos_abertas:
                r.pontos = pontos_abertas[str(r.questao_id)]
                r.correta = r.pontos >= r.peso
                r.save(update_fields=['pontos', 'correta'])
    tentativa.nota = progress.nota_avaliacao
    if progress.status_avaliacao in (CourseProgress.EvaluationStatus.APROVADO, CourseProgress.EvaluationStatus.REPROVADO):
        tentativa.aprovado = progress.status_avaliacao == CourseProgress.EvaluationStatus.APROVADO
    tentativa.save(update_fields=['nota', 'aprovado'])


class CourseProgressViewSet(viewsets.ModelViewSet):
    serializer_class = CourseProgressSerializer
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_fields = ['colaborador', 'curso', 'status', 'status_avaliacao']
    ordering_fields = ['atualizado_em', 'percentual']
    ordering = ['-atualizado_em']

    def get_queryset(self):
        user = self.request.user
        # ?meu=1: só o progresso de quem está logado (tela da trilha). Sem isso, RH/gestor
        # receberiam o progresso de outras pessoas e veriam/alterariam o andamento delas.
        if self.request.query_params.get('meu'):
            return CourseProgress.objects.filter(colaborador=user).select_related('curso')
        if user.role == 'rh':
            return CourseProgress.objects.select_related('colaborador', 'curso').all()
        if user.role == 'gestor':
            # Desativado não aparece para o gestor (o RH continua vendo o histórico)
            return CourseProgress.objects.select_related('colaborador', 'curso').filter(colaborador__status='ativo')
        return CourseProgress.objects.filter(colaborador=user).select_related('curso')

    def _meu_progresso(self):
        """Concluir aulas e fazer a prova só no próprio progresso (vale também para RH/gestor)."""
        from rest_framework.exceptions import PermissionDenied
        progress = self.get_object()
        if progress.colaborador_id != self.request.user.pk:
            raise PermissionDenied('Este progresso é de outra pessoa.')
        return progress

    def get_permissions(self):
        if self.action in ('update', 'partial_update', 'destroy', 'feedback'):
            return [IsRHOrGestor()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        # Auto-set colaborador to current user if not provided or None
        colaborador = serializer.validated_data.get('colaborador') or self.request.user
        data_inicio = serializer.validated_data.get('data_inicio') or timezone.now().date()
        serializer.save(colaborador=colaborador, data_inicio=data_inicio)

    @action(detail=True, methods=['post'], url_path='complete-lesson')
    def complete_lesson(self, request, pk=None):
        progress = self._meu_progresso()
        serializer = MarkLessonCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        aula_id = str(serializer.validated_data['aula_id'])
        tempo   = serializer.validated_data['tempo_gasto']

        bloqueio = _bloquear_pulo(request, progress, 'aula', aula_id)
        if bloqueio:
            return bloqueio

        if aula_id not in progress.aulas_completas:
            progress.aulas_completas.append(aula_id)

        progress.tempo_gasto += tempo

        _recalc_percentual(progress)

        if progress.status == CourseProgress.Status.NAO_INICIADO:
            progress.status = CourseProgress.Status.EM_ANDAMENTO
            if not progress.data_inicio:
                progress.data_inicio = timezone.now().date()

        progress.save()
        return Response(CourseProgressSerializer(progress).data)

    @action(detail=True, methods=['post'], url_path='uncomplete-lesson')
    def uncomplete_lesson(self, request, pk=None):
        progress = self._meu_progresso()
        serializer = MarkLessonCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        aula_id = str(serializer.validated_data['aula_id'])

        if aula_id in progress.aulas_completas:
            progress.aulas_completas.remove(aula_id)

        _recalc_percentual(progress)
        progress.save()
        return Response(CourseProgressSerializer(progress).data)

    @action(detail=True, methods=['post'], url_path='complete-drive-file')
    def complete_drive_file(self, request, pk=None):
        progress = self._meu_progresso()
        drive_id = str(request.data.get('drive_id', '')).strip()
        if not drive_id:
            return Response({'detail': 'drive_id é obrigatório.'}, status=400)

        bloqueio = _bloquear_pulo(request, progress, 'drive', drive_id)
        if bloqueio:
            return bloqueio

        if drive_id not in progress.arquivos_drive_completos:
            progress.arquivos_drive_completos.append(drive_id)

        if progress.status == CourseProgress.Status.NAO_INICIADO:
            progress.status = CourseProgress.Status.EM_ANDAMENTO
            if not progress.data_inicio:
                progress.data_inicio = timezone.now().date()

        _recalc_percentual(progress)
        progress.save()
        return Response(CourseProgressSerializer(progress).data)

    @action(detail=True, methods=['post'], url_path='uncomplete-drive-file')
    def uncomplete_drive_file(self, request, pk=None):
        progress = self._meu_progresso()
        drive_id = str(request.data.get('drive_id', '')).strip()
        if not drive_id:
            return Response({'detail': 'drive_id é obrigatório.'}, status=400)

        if drive_id in progress.arquivos_drive_completos:
            progress.arquivos_drive_completos.remove(drive_id)

        _recalc_percentual(progress)
        progress.save()
        return Response(CourseProgressSerializer(progress).data)

    @action(detail=True, methods=['post'], url_path='submit-assessment')
    def submit_assessment(self, request, pk=None):
        progress = self._meu_progresso()
        curso = progress.curso

        if not hasattr(curso, 'avaliacao') or not curso.avaliacao:
            return Response({'detail': 'Esta trilha não possui avaliação.'}, status=400)

        avaliacao = curso.avaliacao
        questions = avaliacao.questoes.prefetch_related('opcoes').all()

        # Bloquear se já aprovado
        if progress.status_avaliacao == CourseProgress.EvaluationStatus.APROVADO:
            return Response({'detail': 'Avaliação já aprovada. Não é possível refazê-la.'}, status=400)

        # Bloquear se pendente (aguardando revisão do gestor)
        if progress.status_avaliacao == CourseProgress.EvaluationStatus.PENDENTE:
            return Response({'detail': 'Sua avaliação está aguardando revisão do gestor. Aguarde o resultado.'}, status=400)

        # Bloquear se esgotou as tentativas
        if progress.tentativas_realizadas >= avaliacao.tentativas_permitidas:
            return Response({
                'detail': f'Número máximo de tentativas atingido ({avaliacao.tentativas_permitidas}).'
            }, status=400)

        serializer = SubmitAssessmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # Múltipla escolha chega como opcoes_ids (lista com a alternativa marcada);
        # aberta chega como resposta (texto). Questão sem nada marcado fica de fora.
        respostas = {}
        for r in serializer.validated_data['respostas']:
            valor = r.get('resposta')
            if not valor:
                opcoes = r.get('opcoes_ids') or []
                valor = opcoes[0] if isinstance(opcoes, list) and opcoes else None
            if valor:
                respostas[str(r['questao_id'])] = valor

        progress.tentativas_realizadas += 1

        # Abandono: nenhuma resposta enviada → reprovado imediato com nota 0
        if not respostas:
            progress.nota_avaliacao = 0
            progress.status_avaliacao = CourseProgress.EvaluationStatus.REPROVADO
            progress.status = CourseProgress.Status.REPROVADO
            progress.respostas_abertas = []
            progress.save()
            _registrar_tentativa(progress, questions, {}, 0, False)
            return Response(CourseProgressSerializer(progress).data)

        total_weight = sum(q.peso for q in questions)
        earned = 0.0
        respostas_abertas = []
        has_open_questions = False

        for q in questions:
            resposta = respostas.get(str(q.id))
            if q.tipo == Question.Type.MULTIPLA_ESCOLHA:
                correta = q.opcoes.filter(correta=True).values_list('id', flat=True)
                if str(resposta) in [str(c) for c in correta]:
                    earned += q.peso
            else:
                # Questão aberta - precisa de revisão manual
                has_open_questions = True
                respostas_abertas.append({
                    'questao_id': str(q.id), 
                    'resposta': resposta or '',
                    'peso': q.peso
                })

        # Nota = soma dos pontos acertados (escala 0–10; as questões somam no máximo 10).
        # Com questões abertas, aqui entra só a parte objetiva; a revisão soma o resto.
        nota_objetivas = earned
        
        progress.respostas_abertas = respostas_abertas

        # Se há questões abertas, marcar como PENDENTE para revisão
        if has_open_questions:
            progress.nota_avaliacao = round(nota_objetivas, 2)
            progress.status_avaliacao = CourseProgress.EvaluationStatus.PENDENTE
            progress.status = CourseProgress.Status.EM_ANDAMENTO
            progress.save()
            _registrar_tentativa(progress, questions, respostas, progress.nota_avaliacao, None)

            # Criar notificação para o criador do curso
            _create_review_notification(progress)
            
            return Response({
                **CourseProgressSerializer(progress).data,
                'message': 'Avaliação enviada para revisão. Aguarde a correção das questões abertas pelo gestor.'
            })
        
        # Se não há questões abertas, avaliar normalmente
        aprovado = nota_objetivas >= avaliacao.nota_minima_aprovacao
        
        progress.nota_avaliacao = round(nota_objetivas, 2)
        progress.status_avaliacao = (
            CourseProgress.EvaluationStatus.APROVADO if aprovado
            else CourseProgress.EvaluationStatus.REPROVADO
        )
        _registrar_tentativa(progress, questions, respostas, progress.nota_avaliacao, aprovado)

        if aprovado:
            progress.status = CourseProgress.Status.CONCLUIDO
            _recalc_percentual(progress)  # prova aprovada conta como etapa
            progress.data_conclusao = timezone.now().date()
            
            # Gerar certificado automaticamente
            _generate_certificate(progress)
        else:
            progress.status = CourseProgress.Status.REPROVADO

        progress.save()
        return Response(CourseProgressSerializer(progress).data)

    @action(detail=True, methods=['get'], url_path='tentativas')
    def tentativas(self, request, pk=None):
        """
        Histórico das provas com as respostas marcadas. O colaborador só vê o gabarito
        (qual alternativa era a correta) depois de aprovado; RH e gestor sempre veem.
        """
        progress = self.get_object()
        gabarito = (request.user.role in ('rh', 'gestor')
                    or progress.status_avaliacao == CourseProgress.EvaluationStatus.APROVADO)
        tentativas = (progress.tentativas.order_by('-numero')
                      .prefetch_related('respostas__questao__opcoes'))
        saida = []
        for t in tentativas:
            respostas = []
            for r in t.respostas.all():
                opcoes = []
                if r.tipo == Question.Type.MULTIPLA_ESCOLHA:
                    atuais = list(r.questao.opcoes.all()) if r.questao else []
                    if atuais:
                        for o in atuais:
                            item = {'texto': o.texto, 'marcada': o.id == r.opcao_id}
                            if gabarito:
                                item['correta'] = o.correta
                            opcoes.append(item)
                    elif r.opcao_texto:
                        # questão apagada depois: mostra só a alternativa marcada (texto guardado)
                        opcoes.append({'texto': r.opcao_texto, 'marcada': True,
                                       **({'correta': bool(r.correta)} if gabarito else {})})
                respostas.append({
                    'questao_texto': r.questao_texto, 'tipo': r.tipo, 'opcoes': opcoes,
                    'respondida': bool(r.opcao_id or r.opcao_texto or r.resposta_texto),
                    'resposta_texto': r.resposta_texto, 'acertou': r.correta,
                    'pontos': r.pontos, 'peso': r.peso,
                })
            saida.append({
                'numero': t.numero, 'realizada_em': t.realizada_em, 'nota': t.nota,
                'aprovado': t.aprovado, 'origem': t.origem, 'respostas': respostas,
            })
        return Response({
            'mostrar_gabarito': gabarito,
            'colaborador_nome': progress.colaborador.nome,
            'curso_titulo': progress.curso.titulo,
            'tentativas': saida,
        })

    @action(detail=True, methods=['patch'], url_path='feedback', permission_classes=[IsRHOrGestor])
    def feedback(self, request, pk=None):
        progress = self.get_object()
        curso = progress.curso

        # Feedback text
        if 'feedback' in request.data:
            progress.feedback_gestor = request.data['feedback']

        # Correção das questões abertas: pontos de cada uma entre 0 e o peso da questão.
        # A nota final é calculada aqui (objetivas + abertas); a decisão de aprovar/reprovar
        # vem do gestor ou, se ele não mandar, da nota mínima da avaliação.
        respostas_abertas_avaliadas = request.data.get('respostas_abertas_avaliadas')
        novo_status = request.data.get('status_avaliacao')
        if respostas_abertas_avaliadas:
            avaliacao = getattr(curso, 'avaliacao', None)
            if not avaliacao:
                return Response({'detail': 'Esta trilha não tem avaliação.'}, status=400)
            pesos = {str(q.id): q.peso for q in avaliacao.questoes.all()}
            for r in respostas_abertas_avaliadas:
                teto = pesos.get(str(r.get('questao_id')), 0)
                try:
                    pontos = float(r.get('pontos_recebidos') or 0)
                except (TypeError, ValueError):
                    return Response({'detail': 'Pontuação inválida.'}, status=400)
                if pontos < 0 or pontos > teto:
                    return Response({'detail': f'A pontuação de cada questão deve ficar entre 0 e o peso dela ({teto:g}).'},
                                    status=400)
                r['pontos_recebidos'] = pontos

            # Pontos das abertas já somados numa correção anterior (para não contar duas vezes)
            pontos_anteriores = sum(
                float(r.get('pontos_recebidos') or 0) for r in (progress.respostas_abertas or [])
            )
            # Mantém resposta e peso gravados no envio; só acrescenta os pontos
            recebidos = {str(r.get('questao_id')): r['pontos_recebidos'] for r in respostas_abertas_avaliadas}
            progress.respostas_abertas = [
                {**item, 'pontos_recebidos': recebidos.get(str(item.get('questao_id')), item.get('pontos_recebidos') or 0)}
                for item in (progress.respostas_abertas or [])
            ]
            pontos_abertas = sum(float(r.get('pontos_recebidos') or 0) for r in progress.respostas_abertas)
            nota_objetivas = max((progress.nota_avaliacao or 0) - pontos_anteriores, 0)
            progress.nota_avaliacao = min(round(nota_objetivas + pontos_abertas, 2), NOTA_MAXIMA)
            if novo_status not in ('aprovado', 'reprovado'):
                novo_status = 'aprovado' if progress.nota_avaliacao >= avaliacao.nota_minima_aprovacao else 'reprovado'

        # Aprovação/reprovação
        if novo_status in ('aprovado', 'reprovado'):
            progress.status_avaliacao = novo_status
            
            if novo_status == 'aprovado':
                progress.status = CourseProgress.Status.CONCLUIDO
                _recalc_percentual(progress)  # prova aprovada conta como etapa
                if not progress.data_conclusao:
                    progress.data_conclusao = timezone.now().date()
                
                # Gerar certificado se ainda não foi gerado
                if not progress.certificado_gerado:
                    _generate_certificate(progress)
                
                # Notificar aluno sobre aprovação
                _notify_student_review_result(progress, aprovado=True)
            else:
                progress.status = CourseProgress.Status.REPROVADO
                
                # Notificar aluno sobre reprovação
                _notify_student_review_result(progress, aprovado=False)

        # Atualização manual de nota
        nova_nota = request.data.get('nota_avaliacao')
        if nova_nota is not None:
            try:
                nova_nota = float(nova_nota)
            except (ValueError, TypeError):
                return Response({'detail': 'Nota inválida.'}, status=400)
            if not 0 <= nova_nota <= NOTA_MAXIMA:
                return Response({'detail': f'A nota deve ficar entre 0 e {NOTA_MAXIMA}.'}, status=400)
            progress.nota_avaliacao = nova_nota

        progress.save()
        if respostas_abertas_avaliadas or novo_status in ('aprovado', 'reprovado') or nova_nota is not None:
            pontos = {str(r.get('questao_id')): r.get('pontos_recebidos') or 0
                      for r in (respostas_abertas_avaliadas or [])}
            _atualizar_ultima_tentativa(progress, pontos)
        return Response(CourseProgressSerializer(progress).data)
