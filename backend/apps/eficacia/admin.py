from django.contrib import admin

from .models import AvaliacaoEficacia


@admin.register(AvaliacaoEficacia)
class AvaliacaoEficaciaAdmin(admin.ModelAdmin):
    list_display  = ('colaborador', 'curso', 'eficaz_chefia', 'eficaz_rh', 'criada_em')
    list_filter   = ('eficaz_chefia', 'eficaz_rh')
    search_fields = ('colaborador__nome', 'colaborador__matricula', 'curso__titulo')
    raw_id_fields = ('colaborador', 'curso', 'chefia_por', 'rh_por')
