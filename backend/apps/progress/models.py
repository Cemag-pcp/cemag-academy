from django.db import models
from django.conf import settings


class CourseProgress(models.Model):
    class Status(models.TextChoices):
        NAO_INICIADO = 'nao_iniciado', 'Não Iniciado'
        EM_ANDAMENTO = 'em_andamento', 'Em Andamento'
        CONCLUIDO    = 'concluido',    'Concluído'
        REPROVADO    = 'reprovado',    'Reprovado'

    class EvaluationStatus(models.TextChoices):
        PENDENTE  = 'pendente',  'Pendente'
        APROVADO  = 'aprovado',  'Aprovado'
        REPROVADO = 'reprovado', 'Reprovado'

    colaborador         = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='progresso_cursos'
    )
    curso               = models.ForeignKey(
        'courses.Course', on_delete=models.CASCADE, related_name='progressos'
    )
    status              = models.CharField(max_length=20, choices=Status.choices, default=Status.NAO_INICIADO)
    percentual          = models.FloatField(default=0.0)
    aulas_completas          = models.JSONField(default=list, blank=True, help_text='Lista de IDs de aulas')
    arquivos_drive_completos = models.JSONField(default=list, blank=True, help_text='Lista de drive_id de arquivos Drive concluídos')
    tempo_gasto         = models.PositiveIntegerField(default=0, help_text='Minutos gastos')
    nota_avaliacao      = models.FloatField(null=True, blank=True)
    status_avaliacao    = models.CharField(
        max_length=20, choices=EvaluationStatus.choices, null=True, blank=True
    )
    respostas_abertas   = models.JSONField(default=list, blank=True)
    tentativas_realizadas = models.PositiveSmallIntegerField(default=0)
    feedback_gestor     = models.TextField(blank=True)
    data_inicio         = models.DateField(null=True, blank=True)
    data_conclusao      = models.DateField(null=True, blank=True)
    certificado_gerado  = models.BooleanField(default=False)
    atualizado_em       = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Progresso de Curso'
        verbose_name_plural = 'Progressos de Cursos'
        unique_together = [('colaborador', 'curso')]
        ordering = ['-atualizado_em']

    def __str__(self):
        return f'{self.colaborador} — {self.curso} ({self.percentual:.0f}%)'


class TentativaAvaliacao(models.Model):
    """
    Cada envio da prova de uma trilha, com todas as respostas — comprovação do
    treinamento e "ver minhas respostas". Os textos da questão/alternativa ficam
    copiados, para o histórico não mudar se a prova for editada depois.
    """
    ORIGEM_ACADEMY = 'academy'
    ORIGEM_LEGADO  = 'legado'   # migrada do Academy antigo (só a última resposta de cada questão)

    progresso    = models.ForeignKey(CourseProgress, on_delete=models.CASCADE, related_name='tentativas')
    numero       = models.PositiveSmallIntegerField()
    realizada_em = models.DateTimeField()
    nota         = models.FloatField(null=True, blank=True)
    # None = aguardando correção das questões abertas
    aprovado     = models.BooleanField(null=True, blank=True)
    origem       = models.CharField(max_length=10, default=ORIGEM_ACADEMY,
                                    choices=[(ORIGEM_ACADEMY, 'Academy'), (ORIGEM_LEGADO, 'Academy antigo')])

    class Meta:
        verbose_name        = 'Tentativa de Avaliação'
        verbose_name_plural = 'Tentativas de Avaliação'
        ordering            = ['progresso', 'numero']

    def __str__(self):
        return f'{self.progresso} — tentativa {self.numero}'


class RespostaTentativa(models.Model):
    tentativa      = models.ForeignKey(TentativaAvaliacao, on_delete=models.CASCADE, related_name='respostas')
    questao        = models.ForeignKey('courses.Question', on_delete=models.SET_NULL, null=True, blank=True,
                                       related_name='respostas_registradas')
    questao_texto  = models.TextField()
    tipo           = models.CharField(max_length=20)            # multipla_escolha | aberta
    opcao          = models.ForeignKey('courses.QuestionOption', on_delete=models.SET_NULL, null=True,
                                       blank=True, related_name='respostas_registradas')
    opcao_texto    = models.CharField(max_length=500, blank=True)  # alternativa marcada
    resposta_texto = models.TextField(blank=True)                  # questão aberta
    correta        = models.BooleanField(null=True, blank=True)    # None = aberta ainda não corrigida
    pontos         = models.FloatField(null=True, blank=True)
    peso           = models.FloatField(default=1.0)
    ordem          = models.PositiveSmallIntegerField(default=0)

    class Meta:
        verbose_name        = 'Resposta da Tentativa'
        verbose_name_plural = 'Respostas das Tentativas'
        ordering            = ['tentativa', 'ordem']
