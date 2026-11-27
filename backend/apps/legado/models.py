"""
Controle da migração do Cemag Academy antigo (outro servidor Postgres) para este.

Cada linha liga um registro do sistema antigo (tabela + id) ao registro criado aqui,
o que torna o comando `migrar_academy_antigo` repetível: rodar de novo só traz o
que ainda não foi migrado (útil para a carga final no dia da virada).
"""
from django.db import models


class MigracaoLegado(models.Model):
    tabela_antiga = models.CharField(max_length=80)
    id_antigo     = models.CharField(max_length=64)
    modelo_novo   = models.CharField(max_length=80)
    id_novo       = models.CharField(max_length=64)
    migrado_em    = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name        = 'Registro migrado'
        verbose_name_plural = 'Registros migrados'
        unique_together     = [('tabela_antiga', 'id_antigo')]
        indexes             = [models.Index(fields=['tabela_antiga'])]

    def __str__(self):
        return f'{self.tabela_antiga}#{self.id_antigo} → {self.modelo_novo}#{self.id_novo}'
