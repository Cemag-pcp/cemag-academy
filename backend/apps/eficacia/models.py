"""
Avaliação de eficácia do treinamento.

Depois que o colaborador conclui uma trilha, ele mesmo responde se o treinamento
foi eficaz (autoavaliação, última etapa da trilha). A chefia (gestor do setor) e o
RH também registram "eficaz / não eficaz" e uma justificativa. A avaliação está
concluída quando chefia e RH responderam.
"""
import uuid

from django.conf import settings
from django.db import models


class AvaliacaoEficacia(models.Model):
    class Status(models.TextChoices):
        PENDENTE  = 'pendente',  'Pendente'
        CONCLUIDA = 'concluida', 'Concluída'

    id          = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    colaborador = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                                    related_name='avaliacoes_eficacia')
    curso       = models.ForeignKey('courses.Course', on_delete=models.CASCADE,
                                    related_name='avaliacoes_eficacia')
    criada_em   = models.DateTimeField(auto_now_add=True)

    # Autoavaliação do próprio colaborador — última etapa da trilha, logo após a prova
    eficaz_colaborador        = models.BooleanField(null=True, blank=True)
    justificativa_colaborador = models.TextField(blank=True, default='', db_default='')
    colaborador_em            = models.DateTimeField(null=True, blank=True)

    # Parecer da chefia
    eficaz_chefia        = models.BooleanField(null=True, blank=True)
    justificativa_chefia = models.TextField(blank=True)
    chefia_por           = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                             null=True, blank=True, related_name='+')
    chefia_em            = models.DateTimeField(null=True, blank=True)

    # Parecer do RH
    eficaz_rh        = models.BooleanField(null=True, blank=True)
    justificativa_rh = models.TextField(blank=True)
    rh_por           = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                         null=True, blank=True, related_name='+')
    rh_em            = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name        = 'Avaliação de Eficácia'
        verbose_name_plural = 'Avaliações de Eficácia'
        ordering            = ['-criada_em']
        unique_together     = [('colaborador', 'curso')]

    def __str__(self):
        return f'{self.colaborador} — {self.curso}'

    @property
    def avaliado_chefia(self) -> bool:
        return self.eficaz_chefia is not None

    @property
    def avaliado_rh(self) -> bool:
        return self.eficaz_rh is not None

    @property
    def status(self) -> str:
        return self.Status.CONCLUIDA if self.avaliado_chefia and self.avaliado_rh else self.Status.PENDENTE


def criar_avaliacao_eficacia(colaborador, curso):
    """Abre a avaliação de eficácia de uma trilha concluída (se ainda não existir)."""
    obj, _ = AvaliacaoEficacia.objects.get_or_create(colaborador=colaborador, curso=curso)
    return obj
